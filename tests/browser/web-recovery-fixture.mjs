import {createBackupRecoveryKey,deriveRestoreLedgerKey} from '../../packages/backup/src/browser-archive.mjs';
import {openWebFinancialService} from '../../packages/data/src/web-financial-service.mjs';
import {IndexedDbCheckpointPort} from '../../packages/data/src/indexeddb-checkpoint.mjs';
import {IndexedDbRecoveryJournal} from '../../packages/data/src/indexeddb-recovery-journal.mjs';
import {AppLockController} from '../../packages/security/src/app-lock.mjs';
import {OwnerSessionGate} from '../../packages/security/src/owner-session.mjs';
import {sealCheckpoint,checkpointAnchor} from '../../packages/data/src/browser-checkpoint.mjs';
import {UnifiedLedger} from '../../dist/finance/unified.js';

const date='2026-12-05',amount=12345678901234567n;
const event=id=>({id,date,kind:'manual',entry:{id,date,postings:[
  {account:'cash',debit:amount,credit:0n},{account:'capital',debit:0n,credit:amount}
]}});
const importKey=bytes=>crypto.subtle.importKey('raw',Uint8Array.from(bytes),'AES-GCM',false,['encrypt','decrypt']);

export async function openFixture({name,bytes,owner='demo',stream='ledger',basic=false,generated=false,fromFile=false,secret,activeTestClock=false}){
  const selectedFile=()=>document.querySelector('input[type=file]').files[0];
  let key;
  if(fromFile)key=await deriveRestoreLedgerKey(selectedFile(),secret,owner,stream);
  else if(generated)key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  else key=await importKey(bytes);
  const gate=basic?new OwnerSessionGate(owner):
    new AppLockController({owner,...(activeTestClock?{clock:()=>100}:{}),verifyOwner:async()=>owner,verifyPin:async pin=>pin==='123456'});
  if(!basic)await gate.authenticate();
  const session=basic?gate.unlock(owner):await gate.unlock('123456');
  const {service,backup,close}=await openWebFinancialService({name,key,owner,stream,gate,session});
  let exportPlan,restorePlan,drivePlan;
  const driveDestination=Object.freeze({accountId:"demo-account",rootId:"demo-root",folderId:"demo-folder"});
  let driveSends=0,driveReservations=0;
  function driveTransport(candidate="demo-file",mode="ok",destination=driveDestination){
    return {destination, reserveId:async()=>{driveReservations++;return candidate;},
      publish:async({file,fingerprint,fileId},guard)=>{
        guard();driveSends++;
        const bytes=new Uint8Array(await file.arrayBuffer());
        if(new TextDecoder().decode(bytes.slice(0,8))!=="VYAJBKP1")throw new Error("NOT_ENCRYPTED");
        if(mode==="lost")throw new Error("DRIVE_NETWORK_RECHECK");
        if(mode==="receipt-fail"){
          const original=IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put=function(...args){
            const request=original.apply(this,args);
            if(this.name==="clocks"){
              IDBObjectStore.prototype.put=original;
              request.onsuccess=()=>this.transaction.abort();
            }
            return request;
          };
        }
        return {status:"verified",fileId,fingerprint,bytes:mode==="bad"?file.size+1:file.size,sent:driveSends};
      }};
  }
  const authorize=(action,digest,pin)=>gate.authorizeCritical(session,action,digest,pin);
  return {
    newSecret:createBackupRecoveryKey,
    async schedule(secret,authorized=true){
      const plan=await backup.vault.prepareSchedule(secret,error=>{document.documentElement.dataset.scheduleError=error.message;});
      const permit=authorized?await authorize('export',plan.digest,'123456'):{};
      return plan.start(permit);
    },
    stopSchedule:()=>backup.vault.stop(),
    listCopies:before=>backup.vault.list(before),
    async previewCopy(time,secret){
      const entry=await backup.vault.prepareDownload(time);
      const file=entry.download(await authorize('export',entry.digest,'123456'));
      return (await backup.previewRestore(file,secret)).summary;
    },
    async driveCopy(time,secret,authorized=true){
      const plan=await backup.vault.prepareDriveUpload(time,secret,driveTransport());
      return plan.upload(authorized?await authorize('export',plan.digest,'123456'):{});
    },
    async prepareDrive(time,secret,candidate,mode='ok',explicitId,destination){
      drivePlan=await backup.vault.prepareDriveUpload(time,secret,driveTransport(candidate,mode,destination),explicitId);
      return {fileId:drivePlan.fileId,digest:drivePlan.digest,receipt:drivePlan.receipt,reservations:driveReservations};
    },
    async uploadDrive(authorized=true){
      return drivePlan.upload(authorized?await authorize('export',drivePlan.digest,'123456'):{});
    },
    driveStatus:(time,destination)=>backup.vault.driveUploadStatus(time,{destination:destination??driveDestination}),
    driveSends:()=>driveSends,
    async corruptDriveIntent(time){
      const status=await backup.vault.driveUploadStatus(time,{destination:driveDestination});
      const db=await openDb('vyaj-backups:'+name,1);
      try{
        const tx=db.transaction('clocks','readwrite');
        tx.objectStore('clocks').put({...status,bytes:-1},[owner,stream,'drive-upload',driveDestination.accountId,
          driveDestination.rootId,driveDestination.folderId,status.fingerprint]);
        await done(tx);
      }finally{db.close();}
    },
    vaultStatus:()=>backup.vault.status(),
    listEntries:opts=>backup.vault.listEntries(opts),
    async configureRetention(secret,halfMonthlyEnabled,authorized=true){
      const plan=await backup.vault.prepareConfigureRetention(secret,{halfMonthlyEnabled});
      const permit=authorized?await authorize('export',plan.digest,'123456'):{};
      return plan.apply(permit);
    },
    async saveProtectedCopy(secret,tier,authorized=true){
      const plan=await backup.vault.prepareSaveCopy(secret,tier);
      const permit=authorized?await authorize('export',plan.digest,'123456'):{};
      return plan.save(permit);
    },
    async finalizeMonth(secret,month,pruneRedundant=false,authorized=true){
      const plan=await backup.vault.prepareMonthlyFinal(secret,month,{pruneRedundant});
      const permit=authorized?await authorize('month-close',plan.digest,'123456'):{};
      return plan.finalize(permit);
    },
    async pruneMonth(secret,month,authorized=true){
      const plan=await backup.vault.preparePruneMonth(secret,month);
      const permit=authorized?await authorize('delete',plan.digest,'123456'):{};
      return plan.prune(permit);
    },
    async tamperVaultCopy(time){
      const db=await openDb('vyaj-backups:'+name,1);
      try{
        const tx=db.transaction('copies','readwrite'),store=tx.objectStore('copies');
        const req=store.get([owner,stream,time]);
        req.onsuccess=()=>{
          const value=req.result;
          value.file=new Blob(['tampered'],{type:'application/octet-stream'});
          store.put(value,[owner,stream,time]);
        };
        await done(tx);
      }finally{db.close();}
    },
    failVaultWrite(){
      const original=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        const request=original.apply(this,args);
        if(this.name==='clocks'){
          IDBObjectStore.prototype.put=original;
          request.onsuccess=()=>this.transaction.abort();
        }
        return request;
      };
    },
    async prepareExport(secret){
      exportPlan=await backup.prepareExport(secret);
      return exportPlan.summary;
    },
    async download(pin='123456'){
      const file=exportPlan.download(await authorize('export',exportPlan.digest,pin));
      const a=document.createElement('a'),url=URL.createObjectURL(file);
      a.href=url;a.download='ledger.vyaj';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    },
    denyExport:()=>exportPlan.download({}),
    async preview(secret){
      restorePlan=await backup.previewRestore(selectedFile(),secret);
      return restorePlan.summary;
    },
    async apply(pin='123456'){return restorePlan.apply(await authorize('restore',restorePlan.digest,pin));},
    denyRestore:()=>restorePlan.apply({}),
    lock:()=>gate.lock(),
    failNext(method){
      const type=method==='replace'?IndexedDbCheckpointPort:IndexedDbRecoveryJournal;
      const original=type.prototype[method];
      type.prototype[method]=function(){type.prototype[method]=original;throw new Error('TEST_INTERRUPTED');};
    },
    abortInstall(){
      const original=IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add=function(...args){
        const request=original.apply(this,args);
        if(this.name==='recoveryHeads'){
          IDBObjectStore.prototype.add=original;
          request.onsuccess=()=>this.transaction.abort();
        }
        return request;
      };
    },
    initialize:()=>service.initialize(),inspect:()=>service.inspectRecovery(),
    commit:(anchor,id='payment',revision=0n)=>service.commit([event(id)],revision,anchor),
    unauthorised:anchor=>service.resumeRecovery(anchor,{}),
    async resume(anchor,pin='123456'){
      const permit=await gate.authorizeCritical(session,'restore',anchor,pin);
      return service.resumeRecovery(anchor,permit);
    },
    async total(anchor){
      const state=await service.read(anchor),ledger=UnifiedLedger.restore(state.log);
      return {revision:state.revision,amount:ledger.report(date,date).netLiquid,balanced:ledger.reconcile().ok};
    },
    enrollEmpty:()=>service.enrollExistingEmpty(),close,
    async directReplace(){
      const port=await IndexedDbCheckpointPort.open(name);
      try{
        const current=await port.load(owner,stream);
        const ledger=new UnifiedLedger();
        ledger.commit([event('payment'),event('other')],0n);
        const next=await sealCheckpoint(owner,stream,ledger.snapshot(),key);
        await port.replace(current,next);
      }finally{port.close();}
    },
    abortConfirmation(){
      const original=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(value,...args){
        const request=original.call(this,value,...args);
        if(this.name==='recoveryHeads'&&value.pending===null&&value.head.revision===1){
          request.onsuccess=()=>this.transaction.abort();
        }
        return request;
      };
    },
    interrupt(point){
      if(point==='duringReplace'){
        const original=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(...args){
          const request=original.apply(this,args);
          if(this.name==='checkpoints'){
            request.onsuccess=()=>{
              // tab बंद होताना IDB transaction सक्रिय असावी म्हणून एक लहान request चालू ठेवा.
              const deadline=performance.now()+10000;
              const keepActive=()=>{
                if(performance.now()>deadline){this.transaction.abort();return;}
                this.getKey([owner,stream]).onsuccess=keepActive;
              };
              keepActive();
              document.documentElement.dataset.interrupted=point;
            };
          }
          return request;
        };
        return;
      }
      const points={
        beforeStage:[IndexedDbRecoveryJournal,'stage',false],
        afterStage:[IndexedDbRecoveryJournal,'stage',true],
        afterReplace:[IndexedDbCheckpointPort,'replace',true],
        afterConfirm:[IndexedDbRecoveryJournal,'confirm',true],
        afterEmpty:[IndexedDbCheckpointPort,'initialize',true]
      };
      const [type,method,after]=points[point],original=type.prototype[method];
      type.prototype[method]=async function(...args){
        if(after)await original.apply(this,args);
        document.documentElement.dataset.interrupted=point;
        // चाचणीचा driver हा tab प्रत्यक्ष बंद करेपर्यंत इथेच थांबा.
        await new Promise(()=>{});
      };
    },
    lockDuringJournalWrite(){
      const original=IndexedDbCheckpointPort.prototype.updateJournal;
      IndexedDbCheckpointPort.prototype.updateJournal=function(row,update,guard){
        return original.call(this,row,update,()=>{gate.lock();guard();});
      };
    }
  };
}

function done(tx){
  return new Promise((resolve,reject)=>{
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(tx.error??new Error('ABORT'));
  });
}
async function openDb(name,version,upgrade){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(name,version);
    if(upgrade)req.onupgradeneeded=()=>upgrade(req.result);
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
export async function seedLegacy({name,bytes,extra=false}){
  const db=await openDb(name,1,db=>{
    db.createObjectStore('checkpoints');
    if(extra)db.createObjectStore('unknown');
  });
  try{
    const ledger=new UnifiedLedger();
    ledger.commit([event('payment')],0n);
    const row=await sealCheckpoint('demo','ledger',ledger.snapshot(),await importKey(bytes));
    const tx=db.transaction('checkpoints','readwrite');
    tx.objectStore('checkpoints').add(row,['demo','ledger']);
    await done(tx);
    return checkpointAnchor(row);
  }finally{db.close();}
}
export async function holdV1(name){
  const db=await openDb(name,1);
  return ()=>db.close();
}
export async function databaseInfo(name){
  const db=await openDb(name);
  try{
    const tx=db.transaction('checkpoints'),req=tx.objectStore('checkpoints').get(['demo','ledger']);
    await done(tx);
    return {version:db.version,stores:Array.from(db.objectStoreNames),anchor:await checkpointAnchor(req.result)};
  }finally{db.close();}
}
// फक्त या चाचणीच्या स्वतंत्र demo database मध्ये दोष तयार करा.
export async function damage(name,kind){
  const db=await openDb(name,2),id=['demo','ledger'];
  try{
    const storeName=kind==='ledger'?'checkpoints':'recoveryHeads';
    const tx=db.transaction(storeName,'readwrite'),store=tx.objectStore(storeName);
    if(kind==='missing')store.delete(id);
    else{
      const req=store.get(id);
      req.onsuccess=()=>{
        const value=req.result;
        if(kind==='format')value.head.extra='unexpected';
        else{
          const row=kind==='ledger'?value:value.pending.row;
          row.ciphertext[0]^=1;
        }
        store.put(value,id);
      };
    }
    await done(tx);
  }finally{db.close();}
}
