import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,amount} from './ledger-harness.mjs';

const start=Date.UTC(2026,11,5),fiveHours=18000000;
async function setup(t,activeTestClock=false){
  const f=await fixture(t),p=await f.open({activeTestClock});
  await p.clock.install({time:new Date(start)});
  await p.clock.pauseAt(new Date(start+1000));
  const now=start+1000;
  const initial=await f.call(p,'initialize');
  const secret=await f.call(p,'newSecret');
  return {f,p,now,initial,secret};
}
test('a running session saves a changed ledger on its five-hour timer, and skips identical content',async t=>{
  const {f,p,now,secret,initial}=await setup(t,true);
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
  await f.call(p,'commit',initial.anchor);
  await p.clock.fastForward(fiveHours-1);
  assert.deepEqual(await f.call(p,'listCopies'),[now]);
  await p.clock.fastForward(1);
  await waitForCopies(f,p,2);
  assert.deepEqual(await f.call(p,'listCopies'),[now+fiveHours,now]);
  assert.equal((await f.call(p,'previewCopy',now+fiveHours,secret)).confirmedLiquidPaise,amount);
  await p.clock.fastForward(fiveHours);
  await waitForCheck(p,f.data.name,now+2*fiveHours);
  assert.deepEqual(await f.call(p,'listCopies'),[now+fiveHours,now]);
  assert.deepEqual(await f.call(p,'listCopies',now+fiveHours),[now]);
});
async function waitForCopies(f,p,count){
  for(let i=0;i<100;i++){
    if((await f.call(p,'listCopies')).length===count)return;
    await new Promise(r=>setTimeout(r,20));
  }
  assert.fail('copy count');
}
async function waitForCheck(p,name,expected){
  for(let i=0;i<100;i++){
    const value=await p.evaluate(name=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('vyaj-backups:'+name,1);
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result,r=db.transaction('clocks').objectStore('clocks').get(['demo','ledger']);
        r.onsuccess=()=>{db.close();resolve(r.result?.checked);};
      };
    }),name);
    if(value===expected)return;
    await new Promise(r=>setTimeout(r,20));
  }
  assert.fail('scheduled check');
}
test('two tabs catch up without duplicate copies, pending transactions are backed up',async t=>{
  const {f,p,now,initial,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await f.call(p,'failNext','replace');
  await assert.rejects(f.call(p,'commit',initial.anchor),/TEST_INTERRUPTED/);
  const b=await f.open();
  for(const tab of [p,b])await tab.clock.setFixedTime(new Date(now+2*fiveHours));
  const results=await Promise.all([f.call(p,'schedule',secret),f.call(b,'schedule',secret)]);
  assert.equal(results.filter(r=>r.status==='saved').length,1);
  const times=await f.call(b,'listCopies');
  assert.deepEqual(times,[now+2*fiveHours,now]);
  const pending=await f.call(b,'previewCopy',times[0],secret);
  assert.equal(pending.status,'awaiting-write');
  assert.equal(pending.afterPendingLiquidPaise,amount);
  const other=await f.open({owner:'other'});
  assert.deepEqual(await f.call(other,'listCopies'),[]);
});
test('failed archive transaction preserves last good copy and the overdue attempt can retry',async t=>{
  const {f,p,now,initial,secret}=await setup(t);
  await f.call(p,'schedule',secret);await f.call(p,'stopSchedule');
  await f.call(p,'commit',initial.anchor);
  await p.clock.setFixedTime(new Date(now+fiveHours));
  await f.call(p,'failVaultWrite');
  await assert.rejects(f.call(p,'schedule',secret),/VAULT_ABORT|AbortError/);
  assert.deepEqual(await f.call(p,'listCopies'),[now]);
  assert.equal((await f.call(p,'previewCopy',now,secret)).confirmedEvents,0);
  assert.equal((await f.call(p,'schedule',secret)).status,'saved');
});
test('permission, same recovery key, session lock and clock rollback checks',async t=>{
  const {f,p,now,secret}=await setup(t,true);
  await assert.rejects(f.call(p,'schedule',secret,false),/CRITICAL_DENIED/);
  assert.deepEqual(await f.call(p,'listCopies'),[]);
  await f.call(p,'schedule',secret);
  await assert.rejects(f.call(p,'schedule',await f.call(p,'newSecret')),/VAULT_KEY_CHANGED/);
  await p.clock.setFixedTime(new Date(now-1));
  await assert.rejects(f.call(p,'schedule',secret),/VAULT_CLOCK/);
  await p.clock.setFixedTime(new Date(now));
  await f.call(p,'schedule',secret);
  await f.call(p,'lock');
  await p.clock.fastForward(fiveHours);
  assert.match(await p.locator('html').getAttribute('data-schedule-error'),/SESSION_DENIED/);
  const other=await f.open();
  assert.deepEqual(await f.call(other,'listCopies'),[now]);
});

test('a closed handle cancels its timer; a newly authorized session catches up once on reopen',async t=>{
  const {f,p,now,secret,initial}=await setup(t,true);
  await f.call(p,'schedule',secret);
  await f.call(p,'commit',initial.anchor);
  await f.call(p,'close');
  await p.clock.fastForward(2*fiveHours);
  const next=await f.open();
  await next.clock.setFixedTime(new Date(now+2*fiveHours));
  assert.deepEqual(await f.call(next,'listCopies'),[now]);
  assert.equal((await f.call(next,'schedule',secret)).status,'saved');
  assert.equal((await f.call(next,'schedule',secret)).status,'not-due');
  assert.equal((await f.call(next,'previewCopy',now+2*fiveHours,secret)).afterPendingLiquidPaise,amount);
});
