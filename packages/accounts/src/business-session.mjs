// Composition root for an authenticated, locally encrypted business session.
// Identity verification and trusted external head/key custody are injected, never inferred from the DB.
import {openWebBusiness} from './web-business.mjs';
import {copyFinancialCommands} from '../../data/src/command-copy.mjs';
const validAnchor=a=>typeof a==='string'&&/^[0-9a-f]{64}$/.test(a);
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
export class BusinessSession {
 #gate;#owner;#name;#service=null;#session=null;#anchor=null;#revision=null;#vault=null;#epoch=0;#busy=false;#clear;
 constructor({gate,owner,name,onClear=()=>{}}){
  if(typeof onClear!=='function'||!['authenticate','unlock','assert','activity','tick','lock','signOut','authorizeCritical','consumeCritical'].every(k=>typeof gate?.[k]==='function'))throw Error('SHELL_CONFIG');
  this.#gate=gate;this.#owner=owner;this.#name=name;this.#clear=onClear;
 }
 lock(){
  this.#epoch++;this.#gate.lock();this.#service?.close();this.#service=null;this.#session=null;this.#anchor=null;this.#revision=null;this.#vault=null;this.#clear();
 }
 async signOut(){this.lock();await this.#gate.signOut();}
 tick(){if(!this.#session)return false;if(this.#gate.tick())return true;this.lock();return false;}
 activity(){if(!this.#session)return false;try{this.#gate.activity(this.#session);return true;}catch{this.lock();return false;}}
 #guard(epoch=this.#epoch){if(epoch!==this.#epoch||!this.#service||!this.#session)throw Error('SHELL_LOCKED');this.#gate.assert(this.#session,this.#owner);}
 async #run(work){
  if(this.#busy)throw Error('SHELL_BUSY');this.#busy=true;const epoch=this.#epoch;
  try{return await work(epoch);}finally{this.#busy=false;}
 }
 async activate({pin,key,mode='resume',anchor,restoreFile,backupSecret,confirmRestore}){
  if(this.#busy)throw Error('SHELL_BUSY');
  if(!['initialize','resume','restore','recover'].includes(mode)||(['resume','recover'].includes(mode)&&!validAnchor(anchor)))throw Error('TRUSTED_ANCHOR_REQUIRED');
  this.lock();
  return this.#run(async epoch=>{
   let service;
   try{
    await this.#gate.authenticate();if(epoch!==this.#epoch)throw Error('SHELL_LOCKED');
    const session=await this.#gate.unlock(pin);
    if(epoch!==this.#epoch)throw Error('SHELL_LOCKED');
    service=await openWebBusiness({name:this.#name,owner:this.#owner,key,gate:this.#gate,session});
    if(epoch!==this.#epoch)throw Error('SHELL_LOCKED');
    this.#service=service;this.#session=session;
    let head;
    if(mode==='initialize')head=(await service.initialize()).anchor;
    else if(mode==='restore'){
     const plan=await service.previewRestore(restoreFile,backupSecret);this.#guard(epoch);
     if(typeof confirmRestore!=='function'||await confirmRestore({revision:plan.revision,pending:plan.pending})!==true)throw Error('RESTORE_CANCELLED');
     this.#guard(epoch);
     const permit=await this.#gate.authorizeCritical(session,'restore',plan.digest,pin);
     const result=await plan.apply(permit);
     if(result.status!=='confirmed'){this.lock();return Object.freeze({recoveryRequired:true,anchor:result.anchor,pendingAnchor:result.pendingAnchor});}
     head=result.anchor;
    }else if(mode==='recover'){
     // Explicit external pending anchor. Not inferred from local recovery status.
     const permit=await this.#gate.authorizeCritical(session,'restore',anchor,pin);
     head=(await service.resumeRecovery(anchor,permit)).anchor;
    }else head=anchor;
    this.#guard(epoch);const state=await service.projection(head);this.#guard(epoch);
    this.#anchor=state.anchor;this.#revision=state.revision;
    this.#vault=service.openVault(()=>{this.#guard(epoch);return this.#anchor;});
    return state;
   }catch(e){service?.close();if(epoch===this.#epoch)this.lock();throw e;}
  });
 }
 async commit(events,revision,getPin){
  const commands=copyFinancialCommands(events);
  return this.#run(async epoch=>{
   this.#guard(epoch);if(revision!==this.#revision)throw Error('BUSINESS_VERSION');
   let posted=false;
   try{
    const plan=await this.#service.prepareCommit(commands,revision,this.#anchor);this.#guard(epoch);
    const permit=plan.action?await this.#permit(plan.action,plan.digest,getPin):undefined;
    this.#guard(epoch);posted=true;
    const result=await plan.commit(permit);this.#guard(epoch);
    // Confirm returned head with canonical replay before displaying new values.
    const state=await this.#service.projection(result.anchor);this.#guard(epoch);
    this.#anchor=state.anchor;this.#revision=state.revision;return state;
   }catch(e){
    // A staged write might have committed; never retry blindly or show a speculative projection.
    if(epoch===this.#epoch&&(posted||/ANCHOR|RECOVERY|CHECKPOINT|SESSION|OWNER|IDENTITY/.test(e.message)||!this.#gate.tick()))this.lock();
    throw e;
   }
  });
 }
 async #permit(action,digest,getPin){
  if(typeof getPin!=='function')throw Error('CRITICAL_PIN_REQUIRED');
  const pin=await getPin();if(pin===null||pin===undefined)throw Error('ACTION_CANCELLED');
  try{return await this.#gate.authorizeCritical(this.#session,action,digest,pin);}catch(e){if(!this.#gate.tick())this.lock();throw e;}
 }
 async authorizePresentationExport(text,getPin){
  return this.#run(async epoch=>{
   this.#guard(epoch);
   if(typeof text!=='string'||text.length>8*1024*1024)throw Error('EXPORT_SIZE');
   const digest=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['business-presentation-export-v1',this.#name,this.#owner,this.#anchor,text]))));
   this.#guard(epoch);const permit=await this.#permit('export',digest,getPin);this.#guard(epoch);
   this.#gate.consumeCritical(this.#session,permit,'export',digest);
  });
 }
 async reviewArchive(file,secret){
  return this.#run(async epoch=>{this.#guard(epoch);const result=await this.#service.reviewArchive(this.#anchor,file,secret);this.#guard(epoch);return result;});
 }
 async recoveryDiagnostics(){
  return this.#run(async epoch=>{
   this.#guard(epoch);
   const result=await this.#service.recoveryDiagnostics(this.#anchor);
   this.#guard(epoch);return result;
  });
 }
 async backupStatus(){
  return this.#run(async epoch=>{this.#guard(epoch);const status=await this.#vault.status(),entries=await this.#vault.listEntries(),weekly=await this.#vault.weeklyReadbackStatus();this.#guard(epoch);return {status,entries,weekly};});
 }
 async scheduleBackup(secret,getPin,onError){
  return this.#run(async epoch=>{
   this.#guard(epoch);
   const plan=await this.#vault.prepareSchedule(secret,()=>{if(epoch===this.#epoch){this.#vault.stop();onError?.();}});
   this.#guard(epoch);const permit=await this.#permit('export',plan.digest,getPin);this.#guard(epoch);
   const result=await plan.start(permit);this.#guard(epoch);return result;
  });
 }
 stopBackup(){this.#guard();this.#vault.stop();}
 async saveBackup(secret,tier,getPin){
  return this.#run(async epoch=>{
   this.#guard(epoch);const plan=await this.#vault.prepareSaveCopy(secret,tier);this.#guard(epoch);
   const permit=await this.#permit('export',plan.digest,getPin);this.#guard(epoch);const result=await plan.save(permit);this.#guard(epoch);return result;
  });
 }
 async configureRetention(secret,halfMonthlyEnabled,getPin){
  return this.#run(async epoch=>{
   this.#guard(epoch);const plan=await this.#vault.prepareConfigureRetention(secret,{halfMonthlyEnabled});
   this.#guard(epoch);const permit=await this.#permit('export',plan.digest,getPin);this.#guard(epoch);
   const result=await plan.apply(permit);this.#guard(epoch);return result;
  });
 }
 async snoozeBackupReminder(days){
  return this.#run(async epoch=>{this.#guard(epoch);const result=await this.#vault.snoozeWeeklyReadback(days);this.#guard(epoch);return result;});
 }
 async reviewBackupReadback(time,secret,device,drive,month){
  return this.#run(async epoch=>{this.#guard(epoch);const result=await this.#vault.reviewReadback(time,secret,device,drive,month);this.#guard(epoch);return result;});
 }
 async downloadBackup(time,getPin){
  return this.#run(async epoch=>{
   this.#guard(epoch);const plan=await this.#vault.prepareDownload(time);this.#guard(epoch);
   const permit=await this.#permit('export',plan.digest,getPin);this.#guard(epoch);return plan.download(permit);
  });
 }
}
