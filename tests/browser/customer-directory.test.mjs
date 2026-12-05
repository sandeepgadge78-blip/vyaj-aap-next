import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './ledger-harness.mjs';
const owner='demo',date='2026-12-05';
const create=(id,target,role='customer')=>({owner,id,date,kind:'create',profile:{
  id:target,role,name:'synthetic-private-customer',mobile:'9876543210',jobType:'govt',companyDept:'',
  retirementDate:'',note:'synthetic-confidential-note',guarantorText:'',extraGuarantorsText:''}});
const link={owner,id:'link1',date,kind:'link',customer:'c1',guarantor:'g1'};
async function open(f,{owner='demo',bytes=f.data.bytes}={}){
  const p=await f.page();
  await p.evaluate(async ({name,owner,bytes})=>{
    const {AppLockController}=await import('/packages/security/src/app-lock.mjs');
    const {openWebCustomerDirectory}=await import('/packages/customers/src/web-directory.mjs');
    const gate=new AppLockController({owner,verifyOwner:async()=>owner,verifyPin:async p=>p==='123456'});
    await gate.authenticate();const session=await gate.unlock('123456');
    const key=await crypto.subtle.importKey('raw',Uint8Array.from(bytes),'AES-GCM',false,['encrypt','decrypt']);
    const service=await openWebCustomerDirectory({name,owner,key,gate,session});
    globalThis.app={initialize:()=>service.initialize(),commit:(events,rev,anchor)=>service.commit(events,rev,anchor),
      search:(anchor,filters)=>service.search(anchor,filters),linked:(anchor,id)=>service.linked(anchor,id),
      inspect:()=>service.inspectRecovery(),close:()=>service.close(),lock:()=>gate.lock(),
      recover:async (anchor,approved)=>service.resumeRecovery(anchor,approved?await gate.authorizeCritical(session,'restore',anchor,'123456'):{})};
  },{name:'vyaj-demo-customers-'+f.data.name.slice(10),owner,bytes});
  return p;
}
test('encrypted profiles persist after tab closure without touching financial ledger',async t=>{
  const f=await fixture(t),p=await open(f),init=await f.call(p,'initialize');
  const r=await f.call(p,'commit',[create('a','c1'),create('b','g1','guarantor'),link],0n,init.anchor);
  assert.equal(r.revision,3n);assert.equal((await f.call(p,'linked',r.anchor,'c1')).rows[0].id,'g1');
  const raw=await p.evaluate(name=>new Promise((resolve,reject)=>{
    const req=indexedDB.open(name,2);req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{const db=req.result,tx=db.transaction('checkpoints'),get=tx.objectStore('checkpoints').getAll();
      get.onsuccess=()=>{const row=get.result[0];db.close();resolve({keys:Object.keys(row),raw:new TextDecoder().decode(row.ciphertext),stream:row.stream});};};
  }),'vyaj-demo-customers-'+f.data.name.slice(10));
  assert.equal(raw.stream,'customer-directory-v1');
  assert(!raw.raw.includes('synthetic-private-customer'));assert(!raw.raw.includes('synthetic-confidential-note'));
  assert.deepEqual(raw.keys.sort(),['ciphertext','nonce','owner','revision','stream','version']);
  const financial=await f.open(),fi=await f.call(financial,'initialize');
  assert.equal(fi.revision,0n);
  await f.call(p,'close');await p.close();
  const q=await open(f);
  assert.deepEqual((await f.call(q,'search',r.anchor,{role:'customer'})).rows.map(x=>x.id),['c1']);
  assert.equal((await f.call(q,'commit',[create('a','c1')],0n,r.anchor)).duplicates,1);
  assert.equal((await f.call(financial,'inspect')).head.revision,0);
});
test('wrong owner, key, stale anchor, lock, and close deny reads or writes',async t=>{
  const f=await fixture(t),p=await open(f),init=await f.call(p,'initialize');
  const r=await f.call(p,'commit',[create('a','c1')],0n,init.anchor);
  await assert.rejects(f.call(p,'search',init.anchor),/ANCHOR_CONFLICT/);
  const wrong=await open(f,{bytes:Array(32).fill(2)});
  await assert.rejects(f.call(wrong,'search',r.anchor),/OperationError|decrypt/i);
  const other=await open(f,{owner:'other'});
  await assert.rejects(f.call(other,'search',r.anchor),/CHECKPOINT_MISSING/);
  await f.call(p,'lock');
  await assert.rejects(f.call(p,'search',r.anchor),/SESSION_DENIED/);
  const q=await open(f);await f.call(q,'close');
  await assert.rejects(f.call(q,'search',r.anchor),/CUSTOMER_CLOSED/);
});
test('concurrent tabs from same anchor post only one profile batch',async t=>{
  const f=await fixture(t),p=await open(f),q=await open(f),init=await f.call(p,'initialize');
  const outcomes=await Promise.allSettled([f.call(p,'commit',[create('a','c1')],0n,init.anchor),f.call(q,'commit',[create('b','c2')],0n,init.anchor)]);
  const success=outcomes.filter(x=>x.status==='fulfilled');
  assert.equal(success.length,1);
  const head=(await f.call(p,'inspect')).head;
  assert.equal(head.revision,1);assert.equal((await f.call(p,'search',head.anchor)).rows.length,1);
});
test('aborted write leaves encrypted pending intent; new tab retries only with PIN',async t=>{
  const f=await fixture(t),p=await open(f),init=await f.call(p,'initialize');
  await p.evaluate(()=>{
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      const req=original.apply(this,args);
      if(this.name==='checkpoints'){IDBObjectStore.prototype.put=original;req.onsuccess=()=>this.transaction.abort();}
      return req;
    };
  });
  await assert.rejects(f.call(p,'commit',[create('a','c1')],0n,init.anchor),/AbortError|DB_ABORT/);
  await p.close();
  const q=await open(f),info=await f.call(q,'inspect');assert.equal(info.status,'awaiting-write');
  await assert.rejects(f.call(q,'search',init.anchor),/RECOVERY_PENDING/);
  await assert.rejects(f.call(q,'recover',info.pending.anchor,false),/CRITICAL_DENIED/);
  const done=await f.call(q,'recover',info.pending.anchor,true);
  assert.equal(done.revision,1n);assert.equal((await f.call(q,'search',done.anchor)).rows.length,1);
});
