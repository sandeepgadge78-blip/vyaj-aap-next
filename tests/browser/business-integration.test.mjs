import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './ledger-harness.mjs';
const owner='demo',date='2026-12-05';
const profile={owner,id:'p',date,kind:'profile',event:{owner,id:'p',date,kind:'create',profile:{id:'c',role:'customer',name:'synthetic business',mobile:'',jobType:'',companyDept:'',retirementDate:'',note:'synthetic secret',guarantorText:'',extraGuarantorsText:''}}};
const loan={owner,id:'o',date,kind:'open-account',customer:'c',label:'demo loan',event:{id:'o',date,kind:'open-loan',loan:'l',principal:6500000n,terms:{rate:{num:10n,den:100n},period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:false}};
// Rate shape comes from the authoritative parser in browser, not a duplicated formula.
async function open(f,suffix='a',bytes=f.data.bytes,wallClockTest=false){
 const p=await f.page();
 await p.evaluate(async ({name,bytes,wallClockTest})=>{
  const {AppLockController}=await import('/packages/security/src/app-lock.mjs');
  const {openWebBusiness}=await import('/packages/accounts/src/web-business.mjs');
  const {parseRate}=await import('/dist/finance/core.js');
  let monotonic=0;const gate=new AppLockController({owner:'demo',verifyOwner:async()=> 'demo',verifyPin:async p=>p==='123456',...(wallClockTest?{clock:()=>++monotonic}:{})});
  await gate.authenticate();const session=await gate.unlock('123456');
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(bytes),'AES-GCM',false,['encrypt','decrypt']);
  const service=await openWebBusiness({name,owner:'demo',key,gate,session});
  let plan,backup,restore,vault,head;
  const permit=(action,digest)=>gate.authorizeCritical(session,action,digest,'123456');
  globalThis.app={
   initialize:()=>service.initialize(),inspect:()=>service.inspectRecovery(),lock:()=>gate.lock(),close:()=>service.close(),
   async commit(events,rev,anchor,approved=true){const copy=events.map(e=>((e.kind==='open-account'&&e.event.kind==='open-loan')||e.kind==='convert-account')?{...e,event:{...e.event,terms:{...e.event.terms,rate:parseRate('10')}}}:e);
    plan=await service.prepareCommit(copy,rev,anchor);return plan.commit(plan.action&&approved?await permit(plan.action,plan.digest):{});},
   startVault:async(anchor,secret,approved=true)=>{head=anchor;vault??=service.openVault(()=>head);const p=await vault.prepareSchedule(secret,()=>{});return p.start(approved?await permit('export',p.digest):{});},
   stopVault:()=>vault.stop(),
   vaultStatus:()=>vault.status(),weekly:()=>vault.weeklyReadbackStatus(),snooze:days=>vault.snoozeWeeklyReadback(days),
   vaultList:()=>vault.listEntries(),
   vaultDownload:async(time,approved=true)=>{const p=await vault.prepareDownload(time);const blob=p.download(approved?await permit('export',p.digest):{});return [...new Uint8Array(await blob.arrayBuffer())];},
   master:(anchor,month,asOf)=>service.masterReport(anchor,month,asOf),
   scoped:(anchor,month,asOf,scope)=>service.scopedReport(anchor,month,asOf,scope),annual:(anchor,year,asOf)=>service.annualReport(anchor,year,asOf),
   scopedCsv:async(anchor,month,asOf,scope,approved=true)=>{const p=await service.prepareScopedCsv(anchor,month,asOf,scope);return p.download(approved?await permit('export',p.digest):{}).text()},
   async masterCsv(anchor,month,asOf,approved=true){const plan=await service.prepareMasterCsv(anchor,month,asOf);return plan.download(approved?await permit('export',plan.digest):{}).text();},
   async xlsx(anchor,kind,options,approved=true){const p=await service.prepareXlsx(anchor,kind,options);const file=p.download(approved?await permit('export',p.digest):{});return [...new Uint8Array(await file.arrayBuffer())];},
   bank:(anchor,options)=>service.bankReconciliation(anchor,options),
   reviewBackup:(time,secret,device,drive,month)=>vault.reviewReadback(time,secret,new Blob([Uint8Array.from(device)]),drive===null?null:new Blob([Uint8Array.from(drive)]),month),
   businessProfile:anchor=>service.businessProfile(anchor),cashbookEntries:anchor=>service.cashbookEntries(anchor),
   activity:(anchor,filters)=>service.activityExplorer(anchor,filters),
   async activityCsv(anchor,filters,approved=true){const plan=await service.prepareActivityCsv(anchor,filters);return plan.download(approved?await permit('export',plan.digest):{}).text();},
   documents:(anchor,customer,filters)=>service.documents(anchor,customer,filters),document:(anchor,customer,id)=>service.document(anchor,customer,id),
   customer:(anchor)=>service.customer360(anchor,'c','2026-12'),day:(anchor)=>service.day(anchor,'2026-12-05'),
   correction:(anchor,id)=>service.correctionPreview(anchor,id),
   settlement:(anchor,id)=>service.settlement(anchor,id,"2026-12-05"),receipt:(anchor,id)=>service.receipt(anchor,id),
   reviewArchive:(anchor,bytes,secret)=>service.reviewArchive(anchor,new Blob([Uint8Array.from(bytes)]),secret),recoveryDiagnostics:anchor=>service.recoveryDiagnostics(anchor),portfolioReview:(anchor,asOf,options)=>service.portfolioReview(anchor,asOf,options),smartDraft:(anchor,source,input)=>service.smartDraft(anchor,source,input),guardianQuality:(anchor,asOf)=>service.guardianQuality(anchor,asOf),guardianAudit:anchor=>service.guardianAudit(anchor),guardianCompare:(anchor,from,to)=>service.guardianCompare(anchor,from,to),
   dashboard:(anchor,filters)=>service.dashboard(anchor,filters),
   notices:(anchor,filters)=>service.notificationCentre(anchor,filters),messages:(anchor,filters)=>service.messageQueue(anchor,filters),dailyClosing:(anchor,date)=>service.dailyClosing(anchor,date),
   recover:async (anchor,approved)=>service.resumeRecovery(anchor,approved?await permit('restore',anchor):{}),
   async export(secret,anchor,approved=true){backup=await service.prepareBackup(secret,anchor);const blob=backup.download(approved?await permit('export',backup.digest):{});return [...new Uint8Array(await blob.arrayBuffer())];},
   async restore(bytes,secret,approved=true){restore=await service.previewRestore(new Blob([Uint8Array.from(bytes)]),secret);return restore.apply(approved?await permit('restore',restore.digest):{});},
   async csv(anchor,approved=true){const csv=await service.prepareCsv(anchor,'2026-12-05','2026-12-05');return csv.download(approved?await permit('export',csv.digest):{}).text();}
  };
 },{name:'vyaj-demo-business-'+f.data.name.slice(10)+'-'+suffix,bytes,wallClockTest});
 return p;
}
test('one encrypted commit combines profile and financial account, persists on reload',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor);
 assert.equal(r.revision,2n);await p.close();
 const q=await open(f),v=await f.call(q,'customer',r.anchor);
 assert.equal(v.data.accounts[0].original,6500000n);assert.equal(v.data.profile.name,'synthetic business');
 assert.equal((await f.call(q,'day',r.anchor)).data.outgoing,6500000n);
 const raw=await q.evaluate(name=>new Promise((resolve,reject)=>{const req=indexedDB.open(name,2);req.onerror=()=>reject(req.error);req.onsuccess=()=>{
  const db=req.result,get=db.transaction('checkpoints').objectStore('checkpoints').getAll();get.onsuccess=()=>{db.close();resolve(new TextDecoder().decode(get.result[0].ciphertext));};};}),'vyaj-demo-business-'+f.data.name.slice(10)+'-a');
 assert(!raw.includes('synthetic business'));assert(!raw.includes('synthetic secret'));
});
test('critical month lock and CSV require PIN, stale anchor and locked session fail',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor);
 const lock={owner,id:'lock',date:'2027-01-01',kind:'finance',event:{id:'lock',date:'2027-01-01',kind:'lock',through:'2026-12'}};
 await assert.rejects(f.call(p,'commit',[lock],2n,r.anchor,false),/CRITICAL_DENIED/);
 await assert.rejects(f.call(p,'csv',r.anchor,false),/CRITICAL_DENIED/);
 assert.match(await f.call(p,'csv',r.anchor),/65000\.00/);
 const l=await f.call(p,'commit',[lock],2n,r.anchor);assert.equal(l.revision,3n);
 await assert.rejects(f.call(p,'customer',r.anchor),/ANCHOR_CONFLICT/);
 await f.call(p,'lock');await assert.rejects(f.call(p,'customer',l.anchor),/SESSION_DENIED/);
});
test('combined independently encrypted backup restores profile and exact financial data to empty DB only',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor),secret='ab'.repeat(32);
 await assert.rejects(f.call(p,'export',secret,i.anchor),/ANCHOR_CONFLICT/);
 await assert.rejects(f.call(p,'export',secret,r.anchor,false),/CRITICAL_DENIED/);
 const file=await f.call(p,'export',secret,r.anchor),q=await open(f,'new',Array(32).fill(4));
 await assert.rejects(f.call(q,'restore',file,'ff'.repeat(32)),/OperationError|decrypt/i);
 await assert.rejects(f.call(q,'restore',file,secret,false),/CRITICAL_DENIED/);
 const restored=await f.call(q,'restore',file,secret);
 assert.equal(restored.status,'confirmed');assert.deepEqual((await f.call(q,'customer',restored.anchor)).data,(await f.call(p,'customer',r.anchor)).data);
 await assert.rejects(f.call(q,'restore',file,secret),/RESTORE_TARGET_OCCUPIED/);
});
test('interrupted combined commit survives backup and restores pending without partial application',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize');
 await p.evaluate(()=>{const original=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){const req=original.apply(this,args);
  if(this.name==='checkpoints'){IDBObjectStore.prototype.put=original;req.onsuccess=()=>this.transaction.abort();}return req;};});
 await assert.rejects(f.call(p,'commit',[profile,loan],0n,i.anchor),/DB_ABORT|AbortError/);
 const state=await f.call(p,'inspect');assert.equal(state.status,'awaiting-write');assert.equal(state.head.revision,0);
 const secret='12'.repeat(32),file=await f.call(p,'export',secret,i.anchor),q=await open(f,'pending',Array(32).fill(5));
 const restored=await f.call(q,'restore',file,secret);assert.equal(restored.status,'awaiting-write');
 await assert.rejects(f.call(q,'customer',restored.anchor),/RECOVERY_PENDING/);
 await assert.rejects(f.call(q,'recover',restored.pendingAnchor,false),/CRITICAL_DENIED/);
 const recovered=await f.call(q,'recover',restored.pendingAnchor,true);assert.equal(recovered.revision,2n);
 assert.equal((await f.call(q,'customer',recovered.anchor)).data.accounts[0].principal,6500000n);
});
test('account close, recycle, restore and reopen require separate PIN approvals',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize');
 const openU={owner,id:'u',date,kind:'open-account',customer:'c',label:'demo udhaari',event:{id:'u',date,kind:'udhaari',command:{id:'u',date,kind:'open',account:'u1',amount:10000n,medium:'cash'}}};
 const repay={owner,id:'r',date,kind:'finance',event:{id:'r',date,kind:'udhaari',command:{id:'r',date,kind:'repay',account:'u1',amount:10000n,medium:'cash'}}};
 let a=await f.call(p,'commit',[profile,openU,repay],0n,i.anchor);
 for(const kind of ['close-account','recycle-account','restore-account','reopen-account']){
  const c={owner,id:kind,date,kind,account:'u1'};
  await assert.rejects(f.call(p,'commit',[c],a.revision,a.anchor,false),/CRITICAL_DENIED/);
  a=await f.call(p,'commit',[c],a.revision,a.anchor,true);
 }
 assert.equal((await f.call(p,'customer',a.anchor)).data.accounts[0].status,'active');
});
test('conversion PIN, encrypted restore and correction preview preserve cash and customer links',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize');
 const u={owner,id:'u',date,kind:'open-account',customer:'c',label:'demo udhaari',event:{id:'u',date,kind:'udhaari',command:{id:'u',date,kind:'open',account:'u1',amount:10000n,medium:'cash'}}};
 const r={owner,id:'r',date,kind:'finance',event:{id:'r',date,kind:'udhaari',command:{id:'r',date,kind:'repay',account:'u1',amount:1000n,medium:'cash'}}};
 const a=await f.call(p,'commit',[profile,u,r],0n,i.anchor);
 const c={owner,id:'conv',date,kind:'convert-account',label:'demo conversion',event:{id:'conv',date,kind:'convert-udhaari',source:'u1',loan:'l2',amount:9000n,terms:loan.event.terms,compoundEnabled:false}};
 await assert.rejects(f.call(p,'commit',[c],a.revision,a.anchor,false),/CRITICAL_DENIED/);
 const b=await f.call(p,'commit',[c],a.revision,a.anchor);
 const v=await f.call(p,'customer',b.anchor);assert.equal(v.data.accounts.find(x=>x.id==='u1').status,'converted');assert.equal(v.data.accounts.find(x=>x.id==='l2').principal,9000n);
 const d=await f.call(p,'day',b.anchor);assert.equal(d.data.outgoing,10000n);assert.equal(d.data.incoming,1000n);
 const review=await f.call(p,'correction',b.anchor,'r');assert.equal(review.data.canCommit,false);assert.equal(review.data.laterAccountEvents[0].id,'conv');
 const secret='ac'.repeat(32),file=await f.call(p,'export',secret,b.anchor),q=await open(f,'conv',Array(32).fill(7));
 const restored=await f.call(q,'restore',file,secret);assert.deepEqual((await f.call(q,'customer',restored.anchor)).data,v.data);
});
test('PIN-protected same-day void and full settlement, backup restore and receipt audit',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize');
 const finance=(id,kind,fields)=>({owner,id,date,kind:'finance',event:{id,date,kind,...fields}});
 const a=await f.call(p,'commit',[profile,loan,finance('a','assess',{loan:'l'}),finance('pay','collect',{loan:'l',effectiveMonth:null,command:{id:'pay',date,kind:'payment',amount:10000n,medium:'cash',split:{dues:[{month:'2026-12',amount:5000n}],principal:0n},advance:5000n}})],0n,i.anchor);
 assert.equal((await f.call(p,'correction',a.anchor,'pay')).data.canCommit,true);
 const v=finance('void','void-payment',{loan:'l',target:'pay',reason:'entry-error-no-funds-received'});
 await assert.rejects(f.call(p,'commit',[v],a.revision,a.anchor,false),/CRITICAL_DENIED/);
 const b=await f.call(p,'commit',[v],a.revision,a.anchor);assert.equal((await f.call(p,'receipt',b.anchor,'pay')).data.status,'voided');
 const q=(await f.call(p,'settlement',b.anchor,'l')).data;assert.equal(q.canSettle,true);
 const s={owner,id:'settle',date,kind:'settle-account',event:{id:'settle',date,kind:'settle-posted',loan:'l',received:q.received,walletApplied:q.walletApplied,medium:'upi'}};
 await assert.rejects(f.call(p,'commit',[s],b.revision,b.anchor,false),/CRITICAL_DENIED/);
 const c=await f.call(p,'commit',[s],b.revision,b.anchor);
 assert.equal((await f.call(p,'customer',c.anchor)).data.accounts[0].status,'closed');
 assert.equal((await f.call(p,'receipt',c.anchor,'settle')).data.received,q.received);
 const day=(await f.call(p,'day',c.anchor)).data;assert.equal(day.actualIncoming,q.received);assert.equal(day.correctionNet,-10000n);
 const secret='ad'.repeat(32),file=await f.call(p,'export',secret,c.anchor),r=await open(f,'settle',Array(32).fill(9)),restored=await f.call(r,'restore',file,secret);
 assert.deepEqual((await f.call(r,'day',restored.anchor)).data,day);
});
test('encrypted dashboard is owner session/anchor guarded and historical reads do not mutate',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor);
 const filters={month:'2026-12',asOf:'2026-12-05'};
 const d=await f.call(p,'dashboard',r.anchor,filters);assert.equal(d.data.balances.loanPrincipal,6500000n);assert.equal(d.data.progress.unassessedAccounts,1);assert.equal(d.revision,r.revision);
 const historical=await f.call(p,'dashboard',r.anchor,{month:'2026-11',asOf:'2026-12-05'});assert.equal(historical.data.balances.customers,0);assert.equal(historical.data.revision,0n);
 await assert.rejects(f.call(p,'dashboard',i.anchor,filters),/ANCHOR_CONFLICT/);
 await f.call(p,'lock');await assert.rejects(f.call(p,'dashboard',r.anchor,filters),/SESSION_DENIED/);
});
test('encrypted reminder and manual message history persist through restore with anchor and session checks',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize');
 const person={...profile,event:{...profile.event,profile:{...profile.event.profile,mobile:'0000000001'}}};
 const pr={owner,id:'pr',date,kind:'promise-create',promise:'pr',account:'l',dueDate:'2026-12-08',note:'private'};
 const a=await f.call(p,'commit',[person,loan,pr],0n,i.anchor),filters={date,time:'16:00'};
 const n=(await f.call(p,'notices',a.anchor,filters)).data;assert.equal(n.dueCount,2);
 const r=n.slots[0],draft=(await f.call(p,'messages',a.anchor,{status:'pending'})).data.next;
 const ack={owner,id:'ack',date,kind:'notice-mark',promise:r.promise,generation:r.generation,slotDate:r.date,slotTime:r.time,time:'16:00',status:'acknowledged'};
 const msg={owner,id:'msg',date,kind:'message-mark',messageType:draft.type,target:draft.target,generation:draft.generation,contactGeneration:draft.contactGeneration,status:'confirmed'};
 const b=await f.call(p,'commit',[ack,msg],a.revision,a.anchor);assert.equal((await f.call(p,'notices',b.anchor,filters)).data.dueCount,1);
 assert.equal((await f.call(p,'messages',b.anchor,{status:'confirmed'})).data.drafts[0].deliveryVerified,false);
 await assert.rejects(f.call(p,'notices',a.anchor,filters),/ANCHOR_CONFLICT/);
 const secret='ae'.repeat(32),file=await f.call(p,'export',secret,b.anchor),q=await open(f,'notices',Array(32).fill(6)),restored=await f.call(q,'restore',file,secret);
 assert.deepEqual((await f.call(q,'notices',restored.anchor,filters)).data,(await f.call(p,'notices',b.anchor,filters)).data);
 assert.deepEqual((await f.call(q,'messages',restored.anchor,{status:'all'})).data,(await f.call(p,'messages',b.anchor,{status:'all'})).data);
 assert.equal((await f.call(q,'dailyClosing',restored.anchor,date)).data.automaticSend,false);
 await f.call(q,'lock');await assert.rejects(f.call(q,'messages',restored.anchor,{status:'all'}),/SESSION_DENIED/);
});

test('encrypted document append, PIN for remove/restore, locked and cross-customer scope, portable replay',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize');
 const content='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP3sAAAAASUVORK5CYII=';
 const doc={owner,id:'doc',date,kind:'document-add',customer:'c',document:'doc',name:'synthetic-photo',mime:'image/png',content};
 const r=await f.call(p,'commit',[profile,loan,doc],0n,i.anchor);
 assert.equal((await f.call(p,'documents',r.anchor,'c')).data[0].name,doc.name);
 await assert.rejects(f.call(p,'document',r.anchor,'x','doc'),/DOCUMENT_STATE/);
 const rem={owner,id:'rem',date,kind:'document-remove',customer:'c',document:'doc'};
 await assert.rejects(f.call(p,'commit',[rem],3n,r.anchor,false),/CRITICAL_DENIED/);
 const rr=await f.call(p,'commit',[rem],3n,r.anchor);
 assert.equal((await f.call(p,'documents',rr.anchor,'c',{removed:true})).data.length,1);
 const secret='ab'.repeat(32),bytes=await f.call(p,'export',secret,rr.anchor),q=await open(f,'docs',Array(32).fill(9)),restored=await f.call(q,'restore',bytes,secret);
 assert.equal((await f.call(q,'documents',restored.anchor,'c',{removed:true})).data.length,1);
 const restore={owner,id:'restore',date,kind:'document-restore',customer:'c',document:'doc'};
 await assert.rejects(f.call(q,'commit',[restore],4n,restored.anchor,false),/CRITICAL_DENIED/);
 const done=await f.call(q,'commit',[restore],4n,restored.anchor);
 assert.equal((await f.call(q,'document',done.anchor,'c','doc')).data.content,content);
 await f.call(q,'lock');await assert.rejects(f.call(q,'document',done.anchor,'c','doc'),/SESSION_DENIED/);
});

test('activity explorer and filtered CSV enforce owner session, anchor and critical export',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor);
 const filters={date,query:'synthetic',bucket:'newAccounts'};
 const v=await f.call(p,'activity',r.anchor,filters);assert.equal(v.data.filtered.rows.length,1);assert.equal(v.data.all.outgoing,6500000n);
 await assert.rejects(f.call(p,'activityCsv',r.anchor,filters,false),/CRITICAL_DENIED/);
 assert.match(await f.call(p,'activityCsv',r.anchor,filters),/65000\.00/);
 await assert.rejects(f.call(p,'activity',i.anchor,filters),/ANCHOR_CONFLICT/);
 await f.call(p,'lock');await assert.rejects(f.call(p,'activity',r.anchor,filters),/SESSION_DENIED/);
});

test('master report encrypted anchor and PIN CSV export',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor);
 assert.equal((await f.call(p,'master',r.anchor,'2026-12',date)).data.totals.original,6500000n);
 await assert.rejects(f.call(p,'masterCsv',r.anchor,'2026-12',date,false),/CRITICAL_DENIED/);
 assert.match(await f.call(p,'masterCsv',r.anchor,'2026-12',date),/65000\.00/);
 await assert.rejects(f.call(p,'master',i.anchor,'2026-12',date),/ANCHOR_CONFLICT/);
 await f.call(p,'lock');await assert.rejects(f.call(p,'master',r.anchor,'2026-12',date),/SESSION_DENIED/);
});

test('06L Guardian reads encrypted anchored ledger and rejects stale anchor or lock',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor);
 const a=await f.call(p,'guardianAudit',r.anchor);assert(a.data.ok);assert.equal(a.data.journal.cashNet,-6500000n);
 const v=await f.call(p,'guardianCompare',r.anchor,'2026-12-04',date);assert.equal(v.data.delta.principal,6500000n);
 await assert.rejects(f.call(p,'guardianAudit',i.anchor));
 await f.call(p,'lock');await assert.rejects(f.call(p,'guardianCompare',r.anchor,'2026-12-04',date),/SESSION_DENIED|APP_LOCKED/);
});

test('combined vault 5-hour schedule, dated archive restore, PIN and owner anchor',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor),secret='cd'.repeat(32);
 await assert.rejects(f.call(p,'startVault',r.anchor,secret,false),/CRITICAL_DENIED/);
 const first=await f.call(p,'startVault',r.anchor,secret);assert.equal(first.status,'saved');await f.call(p,'stopVault');
 const second=await f.call(p,'startVault',r.anchor,secret);assert.equal(second.status,'not-due');await f.call(p,'stopVault');
 const stat=await f.call(p,'vaultStatus');assert.equal(stat.counts.total,1);assert.equal(stat.counts['monthly-permanent'],0);
 const list=await f.call(p,'vaultList');await assert.rejects(f.call(p,'vaultDownload',list[0].time,false),/CRITICAL_DENIED/);
 const bytes=await f.call(p,'vaultDownload',list[0].time);const q=await open(f,'restore-vault');
 const restored=await f.call(q,'restore',bytes,secret);assert.equal((await f.call(q,'customer',restored.anchor)).data.accounts[0].original,6500000n);
 await assert.rejects(f.call(q,'restore',bytes,secret),/RESTORE_TARGET_OCCUPIED/);
 await f.call(p,'lock');await assert.rejects(f.call(p,'vaultStatus'),/SESSION_DENIED|APP_LOCKED/);
});

test('scoped and annual anchored reports, PIN-gated scoped CSV',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor),scope={role:'customer',id:'c'};
 const c=await f.call(p,'scoped',r.anchor,'2026-12',date,scope);assert.equal(c.data.totals.principal,6500000n);
 const annual=await f.call(p,'annual',r.anchor,'2026',date);assert.equal(annual.data.totals.netLiquid,-6500000n);
 await assert.rejects(f.call(p,'scopedCsv',r.anchor,'2026-12',date,scope,false),/CRITICAL_DENIED/);
 assert.match(await f.call(p,'scopedCsv',r.anchor,'2026-12',date,scope),/Scoped journal net/);
 await f.call(p,'lock');await assert.rejects(f.call(p,'annual',r.anchor,'2026',date),/SESSION_DENIED|APP_LOCKED/);
});

test('cashbook and profile encrypted commit, critical approval, and archive round trip',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize');
 const settings={owner,id:'settings',date,kind:'business-profile',profile:{name:'Synthetic profile',address:'',selfWaNumber:'',upiId:'sample@example',logo:null}};
 await assert.rejects(f.call(p,'commit',[settings],0n,i.anchor,false),/CRITICAL_DENIED/);
 const a=await f.call(p,'commit',[settings],0n,i.anchor);
 const entry={owner,id:'expense',date,kind:'cashbook-entry',classification:'expense',medium:'bank',amount:10001n,note:'synthetic expense'};
 const b=await f.call(p,'commit',[entry],1n,a.anchor);
 const reverse={owner,id:'reverse',date,kind:'cashbook-correction',target:'expense',reason:'entry-error-no-funds-moved'};
 await assert.rejects(f.call(p,'commit',[reverse],2n,b.anchor,false),/CRITICAL_DENIED/);
 const c=await f.call(p,'commit',[reverse],2n,b.anchor);
 assert.equal((await f.call(p,'cashbookEntries',c.anchor)).data[0].correctedBy,'reverse');
 const secret='ab'.repeat(32),file=await f.call(p,'export',secret,c.anchor),q=await open(f,'new',Array(32).fill(5));
 const restored=await f.call(q,'restore',file,secret);
 assert.deepEqual((await f.call(q,'businessProfile',restored.anchor)).data,settings.profile);
 assert.deepEqual((await f.call(q,'cashbookEntries',restored.anchor)).data,(await f.call(p,'cashbookEntries',c.anchor)).data);
 assert.equal((await f.call(q,'day',restored.anchor)).data.net,0n);
});

test('Phase 08 owner-bound XLSX export requires PIN, bank review is read-only and backup bytes require independent proof',async t=>{
 const f=await fixture(t),p=await open(f,'a',f.data.bytes,true),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor);
 const opts={month:'2026-12',asOf:date};
 await assert.rejects(f.call(p,'xlsx',r.anchor,'master',opts,false),/CRITICAL_DENIED/);
 const bytes=await f.call(p,'xlsx',r.anchor,'master',opts);assert.deepEqual(bytes.slice(0,4),[80,75,3,4]);
 const bank=await f.call(p,'bank',r.anchor,{from:date,to:date,opening:0n,closing:0n,rows:[]});
 assert(bank.data.exactCandidateSet);assert(!bank.data.independentlyVerified);assert.equal(bank.revision,2n);
 const secret='ab'.repeat(32);
 await p.clock.setFixedTime(new Date('2026-12-30T06:00:00Z'));
 assert.equal((await f.call(p,'startVault',r.anchor,secret)).status,'saved');await f.call(p,'stopVault');
 await p.clock.setFixedTime(new Date('2026-12-31T06:00:00Z'));
 assert.equal((await f.call(p,'startVault',r.anchor,secret)).status,'saved');await f.call(p,'stopVault');
 await p.clock.setFixedTime(new Date('2026-12-31T12:00:00Z'));
 assert.equal((await f.call(p,'startVault',r.anchor,secret)).status,'unchanged');await f.call(p,'stopVault');
 assert.equal((await f.call(p,'vaultList')).length,2);
 const [entry]=await f.call(p,'vaultList'),archive=await f.call(p,'vaultDownload',entry.time);
 assert((await f.call(p,'weekly')).due);assert(!(await f.call(p,'snooze',1)).due);await assert.rejects(f.call(p,'snooze',100),/VAULT_SNOOZE/);
 await assert.rejects(f.call(p,'reviewBackup',entry.time,secret,archive.slice(1),null,entry.businessDate.slice(0,7)),/READBACK_MISMATCH/);
 const proof=await f.call(p,'reviewBackup',entry.time,secret,archive,archive,entry.businessDate.slice(0,7));
 assert(proof.exactHead&&proof.deviceBytesMatched&&proof.driveBytesMatched);const weekly=await f.call(p,'weekly');assert(weekly.verifiedAt!==null&&!weekly.due&&weekly.snoozedUntil===null);assert(!proof.permanentEligible&&!proof.cleanupEligible&&!proof.sourceProvenanceVerified);
 assert.equal((await f.call(p,'vaultStatus')).counts['monthly-permanent'],0);
 await p.clock.setFixedTime(new Date('2027-01-01T06:00:00Z'));
 const lock={owner,id:'close-dec',date:'2027-01-01',kind:'finance',event:{id:'close-dec',date:'2027-01-01',kind:'lock',through:'2026-12'}};
 const closed=await f.call(p,'commit',[lock],2n,r.anchor);
 await f.call(p,'startVault',closed.anchor,secret);await f.call(p,'stopVault');
 const monthProof=await f.call(p,'reviewBackup',entry.time,secret,archive,archive,'2026-12');
 assert(monthProof.monthEnd&&monthProof.monthLocked);assert(!monthProof.exactHead&&!monthProof.cleanupEligible);
 await f.call(p,'lock');await assert.rejects(f.call(p,'reviewBackup',entry.time,secret,archive,null,entry.businessDate.slice(0,7)),/SESSION_DENIED|APP_LOCKED/);
});
test('intelligence and independent diagnostics respect trusted head and lock, no writes',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),r=await f.call(p,'commit',[profile,loan],0n,i.anchor);
 const v=await f.call(p,'portfolioReview',r.anchor,date,{scenarioPercent:50});assert.equal(v.data.loanPrincipal,6500000n);assert.equal(v.data.scenarioAmount,0n);
 assert((await f.call(p,'guardianQuality',r.anchor,date)).data.ok);
 const recovery=await f.call(p,'recoveryDiagnostics',r.anchor);assert.deepEqual(recovery,{status:'confirmed',confirmedRevision:2,pendingEvents:0,cloudSyncVerified:false});
 await assert.rejects(f.call(p,'recoveryDiagnostics',i.anchor),/ANCHOR_CONFLICT/);
 const draft=await f.call(p,'smartDraft',r.anchor,'sms','INR 500 credited UPI');assert.equal(draft.data.amount,50000n);assert.equal(draft.data.canPost,false);assert.equal(draft.revision,r.revision);
 await assert.rejects(f.call(p,'portfolioReview',i.anchor,date,{}),/ANCHOR_CONFLICT/);
 await f.call(p,'lock');await assert.rejects(f.call(p,'smartDraft',r.anchor,'sms','INR 1'),/SESSION_DENIED|APP_LOCKED/);
});
test('encrypted archive dry run detects older, matching, ahead and divergent prefixes without mutation',async t=>{
 const f=await fixture(t),p=await open(f),i=await f.call(p,'initialize'),secret='a4'.repeat(32);
 const empty=await f.call(p,'export',secret,i.anchor),r=await f.call(p,'commit',[profile,loan],0n,i.anchor),full=await f.call(p,'export',secret,r.anchor);
 const older=await f.call(p,'reviewArchive',r.anchor,empty,secret);assert.equal(older.relationship,'older-prefix');assert.equal(older.current.principal,6500000n);assert.equal(older.archive.principal,0n);assert.equal(older.mayOverwrite,false);assert.equal(older.records.groups.accounts.missing,1);assert.equal(older.records.exact,false);
 const match=await f.call(p,'reviewArchive',r.anchor,full,secret);assert.equal(match.relationship,'matching');assert.equal(match.archive.cashNet,-6500000n);assert.equal(match.archiveConfirmed,2);assert.equal(match.mayAcknowledge,false);assert.equal(match.records.exact,true);
 const q=await open(f,'comparison');const j=await f.call(q,'initialize');
 assert.equal((await f.call(q,'reviewArchive',j.anchor,full,secret)).relationship,'archive-ahead');
 const altered={...profile,event:{...profile.event,profile:{...profile.event.profile,name:'different synthetic customer'}}};
 const s=await f.call(q,'commit',[altered],0n,j.anchor);assert.equal((await f.call(q,'reviewArchive',s.anchor,full,secret)).relationship,'conflict');
 await assert.rejects(f.call(p,'reviewArchive',r.anchor,full,'f0'.repeat(32)));
 await assert.rejects(f.call(p,'reviewArchive',i.anchor,full,secret),/ANCHOR_CONFLICT/);
 assert.equal((await f.call(p,'customer',r.anchor)).data.accounts[0].principal,6500000n);
 await f.call(p,'lock');await assert.rejects(f.call(p,'reviewArchive',r.anchor,full,secret),/SESSION_DENIED|APP_LOCKED/);
});
test('Firebase owner gateway composition revokes actual IndexedDB business session on identity event',async t=>{
 const f=await fixture(t),p=await f.page();
 const result=await p.evaluate(async({name,bytes,profile})=>{
  const {createFirebaseBusinessSession}=await import('/packages/accounts/src/firebase-business-session.mjs');
  const project='vyaj-infinity-x-demo',now=1800000000000;
  const user={uid:'demo',emailVerified:true,isAnonymous:false},auth={app:{options:{projectId:project}},currentUser:user};
  const claims={aud:project,iss:'https://securetoken.google.com/'+project,sub:'demo',email_verified:true,iat:now/1000,auth_time:now/1000,exp:now/1000+3600,firebase:{sign_in_provider:'password'}};
  let observer,clears=0,unsubscribed=0;
  const sdk={onIdTokenChanged(_a,cb){observer=cb;return()=>unsubscribed++;},getIdTokenResult:async()=>({claims,signInProvider:'password'}),signInWithEmailAndPassword:async()=>{},signInWithPopup:async()=>{},GoogleAuthProvider:class{},signOut:async()=>{}};
  const controller=createFirebaseBusinessSession({auth,sdk,owner:'demo',name,verifyPin:async pin=>pin==='123456',clock:()=>now,idleClock:()=>0,onClear:()=>clears++});
  observer(user);const key=await crypto.subtle.importKey('raw',Uint8Array.from(bytes),'AES-GCM',false,['encrypt','decrypt']);
  const {session}=controller,initial=await session.activate({pin:'123456',key,mode:'initialize'});
  const committed=await session.commit([profile],initial.revision);
  const before=clears;observer(user);const cleared=clears>before,locked=!session.tick();
  let denied=false;try{await session.commit([profile],committed.revision);}catch(e){denied=e.message==='SHELL_LOCKED';}
  controller.dispose();return {revision:String(committed.revision),cleared,locked,denied,unsubscribed};
 },{name:'vyaj-demo-business-'+f.data.name.slice(10)+'-firebase',bytes:f.data.bytes,profile});
 assert.deepEqual(result,{revision:'1',cleared:true,locked:true,denied:true,unsubscribed:1});
});
test('read model cannot mask another tab commit or bypass lock',async t=>{
 const f=await fixture(t),p=await open(f),q=await open(f),i=await f.call(p,'initialize');
 const head=await f.call(p,'commit',[profile,loan],0n,i.anchor),filters={month:'2026-12',asOf:date};
 const first=await f.call(p,'dashboard',head.anchor,filters);assert.equal(first.data.balances.loanPrincipal,6500000n);
 const same=await f.call(p,'dashboard',head.anchor,{...filters,query:'synthetic'});assert.deepEqual(first.data.balances,same.data.balances);
 const next=await f.call(q,'commit',[{owner,id:'extra',date,kind:'finance',event:{id:'extra',date,kind:'assess',loan:'l'}}],head.revision,head.anchor);
 await assert.rejects(f.call(p,'dashboard',head.anchor,filters),/ANCHOR_CONFLICT/);
 const updated=await f.call(p,'dashboard',next.anchor,filters);assert.equal(updated.data.balances.due,650000n);
 await f.call(p,'lock');await assert.rejects(f.call(p,'dashboard',next.anchor,filters),/SESSION_DENIED/);
});
test('Chromium Ed25519 verifies the exact canonical business prefix without granting remote ACK',async t=>{
 const f=await fixture(t),p=await f.page();
 const result=await p.evaluate(async command=>{
  const {BusinessLedger}=await import('/packages/accounts/src/business-ledger.mjs');
  const {ledgerHashProof}=await import('/packages/data/src/ledger-hash-chain.mjs');
  const {businessReceiptPayload,verifyBusinessReceipt}=await import('/packages/sync/src/business-receipt.mjs');
  const b=new BusinessLedger(command.owner);b.commit([command],0n);
  const stream='business-integrated-v1',key=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']),log=b.snapshot();
  const {head}=await ledgerHashProof(command.owner,stream,log,b.entries());
  const signature=Array.from(new Uint8Array(await crypto.subtle.sign('Ed25519',key.privateKey,businessReceiptPayload(command.owner,1,head))),x=>x.toString(16).padStart(2,'0')).join('');
  const receipt={owner:command.owner,stream,sequence:1,head,signature};
  const valid=await verifyBusinessReceipt({owner:command.owner,log,receipt,publicKey:key.publicKey});
  let rejected=false;try{await verifyBusinessReceipt({owner:command.owner,log,receipt:{...receipt,head:'0'.repeat(64)},publicKey:key.publicKey});}catch{rejected=true;}
  return {pending:valid.pending.length,mayAcknowledge:valid.mayAcknowledge,rejected};
 },profile);
 assert.deepEqual(result,{pending:0,mayAcknowledge:false,rejected:true});
});
