import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {fixture,verify} from './ledger-harness.mjs';

for(const [point,status] of [
  ['beforeStage','confirmed'],['afterStage','awaiting-write'],
  ['afterReplace','candidate-observed'],['afterConfirm','confirmed']
]){
  test('tab closed '+point+' recovers exactly one payment',async t=>{
    const f=await fixture(t),first=await f.open(),initial=await f.call(first,'initialize');
    await f.interrupt(first,point,'commit',initial.anchor);
    const tab=await f.open(),state=await f.call(tab,'inspect');
    assert.equal(state.status,status);
    let anchor;
    if(state.pending){
      assert.equal(state.head.anchor,initial.anchor);
      assert.equal(state.pending.revision,1);
      assert.equal('candidate' in state,false);
      await assert.rejects(f.call(tab,'commit',initial.anchor,'other'),/RECOVERY_PENDING/);
      await assert.rejects(f.call(tab,'total',initial.anchor),/RECOVERY_PENDING/);
      await assert.rejects(f.call(tab,'unauthorised',state.pending.anchor),/CRITICAL_DENIED/);
      await assert.rejects(f.call(tab,'resume',state.pending.anchor,'000000'),/PIN_DENIED/);
      const next=await f.open();
      await assert.rejects(f.call(next,'resume',initial.anchor),/RECOVERY_INTENT_MISMATCH/);
      anchor=(await f.call(next,'resume',state.pending.anchor)).anchor;
      await assert.rejects(f.call(next,'resume',anchor),/RECOVERY_INTENT_MISMATCH/);
      await verify(f,next,anchor);
    }else{
      assert.equal(state.head.revision,point==='beforeStage'?0:1);
      anchor=(await f.call(tab,'commit',state.head.anchor)).anchor;
      await verify(f,tab,anchor);
    }
  });
}

test('tab closed during first enrollment can finish with the original empty row',async t=>{
  const f=await fixture(t),tab=await f.open();
  await f.interrupt(tab,'afterEmpty','initialize');
  const next=await f.open();
  await assert.rejects(f.call(next,'inspect'),/JOURNAL_MISSING/);
  const initial=await f.call(next,'enrollEmpty');
  assert.equal(initial.revision,0n);
  await verify(f,next,(await f.call(next,'commit',initial.anchor)).anchor);
});
test('recovery itself survives closing the tab after physical replacement',async t=>{
  const f=await fixture(t),a=await f.open(),first=await f.call(a,'initialize');
  await f.interrupt(a,'afterStage','commit',first.anchor);
  const b=await f.open(),state=await f.call(b,'inspect');
  await f.interrupt(b,'afterReplace','resume',state.pending.anchor);
  const c=await f.open();
  assert.equal((await f.call(c,'inspect')).status,'candidate-observed');
  await verify(f,c,(await f.call(c,'resume',state.pending.anchor)).anchor);
});
test('two tabs racing on the same anchor can post only one event',async t=>{
  const f=await fixture(t),a=await f.open(),b=await f.open(),initial=await f.call(a,'initialize');
  const results=await Promise.allSettled([f.call(a,'commit',initial.anchor),f.call(b,'commit',initial.anchor)]);
  const won=results.filter(r=>r.status==='fulfilled');
  assert.equal(won.length,1);
  await verify(f,b,won[0].value.anchor);
});
test('two authorized tabs recover one pending event',async t=>{
  const f=await fixture(t),old=await f.open(),initial=await f.call(old,'initialize');
  await f.interrupt(old,'afterStage','commit',initial.anchor);
  const a=await f.open(),b=await f.open(),{pending}=await f.call(a,'inspect');
  const results=await Promise.allSettled([f.call(a,'resume',pending.anchor),f.call(b,'resume',pending.anchor)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  await verify(f,a,pending.anchor);
});
test('pending recovery requires the original key, partition and critical gate',async t=>{
  const f=await fixture(t),old=await f.open(),initial=await f.call(old,'initialize');
  await f.interrupt(old,'afterStage','commit',initial.anchor);
  const weak=await f.open({basic:true}),{pending}=await f.call(weak,'inspect');
  await assert.rejects(f.call(weak,'unauthorised',pending.anchor),/CRITICAL_DENIED/);
  for(const partition of [{owner:'other'},{stream:'other'}]){
    await assert.rejects(f.call(await f.open(partition),'inspect'),/CHECKPOINT_MISSING/);
  }
  await assert.rejects(f.call(await f.open({bytes:[...randomBytes(32)]}),'inspect'),/OperationError/);
  const valid=await f.open();
  await verify(f,valid,(await f.call(valid,'resume',pending.anchor)).anchor);
});
test('session lost inside an IndexedDB journal write aborts the transaction',async t=>{
  const f=await fixture(t),old=await f.open(),initial=await f.call(old,'initialize');
  await f.call(old,'lockDuringJournalWrite');
  await assert.rejects(f.call(old,'commit',initial.anchor),/SESSION_DENIED/);
  const next=await f.open();
  assert.deepEqual(await f.call(next,'inspect'),{status:'confirmed',head:{revision:0,anchor:initial.anchor},pending:null});
});
for(const kind of ['pending','ledger','format']){
  test('modified '+kind+' blocks inspection and recovery',async t=>{
    const f=await fixture(t),old=await f.open(),initial=await f.call(old,'initialize');
    await f.interrupt(old,'afterStage','commit',initial.anchor);
    const tab=await f.open(),{pending}=await f.call(tab,'inspect');
    await tab.evaluate(([name,kind])=>globalThis.fixture.damage(name,kind),[f.data.name,kind]);
    const failure={pending:/ANCHOR_CONFLICT/,ledger:/OperationError/,format:/JOURNAL_FORMAT/}[kind];
    await assert.rejects(f.call(tab,'inspect'),failure);
    await assert.rejects(f.call(tab,'resume',pending.anchor),failure);
  });
}
test('missing journal cannot bootstrap over a nonempty v2 ledger',async t=>{
  const f=await fixture(t),tab=await f.open(),initial=await f.call(tab,'initialize');
  const saved=await f.call(tab,'commit',initial.anchor);
  await tab.evaluate(name=>globalThis.fixture.damage(name,'missing'),f.data.name);
  await assert.rejects(f.call(tab,'total',saved.anchor),/JOURNAL_MISSING/);
  await assert.rejects(f.call(tab,'initialize'),/OWNER_EXISTS/);
  await assert.rejects(f.call(tab,'enrollEmpty'),/INITIAL_REVISION/);
  assert.equal((await tab.evaluate(name=>globalThis.fixture.databaseInfo(name),f.data.name)).anchor,saved.anchor);
});
test('v1 history enrolls only against its existing trusted anchor and keeps identical ciphertext',async t=>{
  const f=await fixture(t),initial=await f.page();
  const anchor=await initial.evaluate(config=>globalThis.fixture.seedLegacy(config),f.data);
  const wrongKey=await f.open({bytes:[...randomBytes(32)]});
  await assert.rejects(f.call(wrongKey,'inspect'),/OperationError/);
  const tab=await f.open({basic:true});
  assert.equal((await f.call(tab,'inspect')).status,'legacy');
  await assert.rejects(f.call(tab,'total','0'.repeat(64)),/ANCHOR_CONFLICT/);
  assert.equal((await f.call(tab,'inspect')).status,'legacy');
  await verify(f,tab,anchor);
  assert.equal((await tab.evaluate(name=>globalThis.fixture.databaseInfo(name),f.data.name)).anchor,anchor);
  await assert.rejects(tab.evaluate(name=>globalThis.fixture.holdV1(name),f.data.name),/VersionError/);
});
test('blocked or unrecognized v1 upgrade preserves the original database',async t=>{
  const f=await fixture(t),p=await f.page();
  const anchor=await p.evaluate(config=>globalThis.fixture.seedLegacy(config),f.data);
  await p.evaluate(async name=>{globalThis.release=await globalThis.fixture.holdV1(name);},f.data.name);
  await assert.rejects(f.open(),/DB_BLOCKED/);
  await p.evaluate(()=>globalThis.release());
  const info=await p.evaluate(name=>globalThis.fixture.databaseInfo(name),f.data.name);
  assert.deepEqual(info,{version:1,stores:['checkpoints'],anchor});
  await verify(f,await f.open(),anchor);
  const extra={...f.data,name:'vyaj-demo-'+randomUUID(),extra:true};
  const original=await p.evaluate(config=>globalThis.fixture.seedLegacy(config),extra);
  await assert.rejects(f.open(extra),/DB_SCHEMA/);
  assert.deepEqual(await p.evaluate(name=>globalThis.fixture.databaseInfo(name),extra.name),
    {version:1,stores:['checkpoints','unknown'],anchor:original});
});

test('tab closes with a checkpoint write transaction still active',async t=>{
  const f=await fixture(t),first=await f.open(),initial=await f.call(first,'initialize');
  await f.interrupt(first,'duringReplace','commit',initial.anchor);
  const next=await f.open(),state=await f.call(next,'inspect');
  assert.ok(['awaiting-write','candidate-observed'].includes(state.status),state.status);
  assert.equal(state.head.anchor,initial.anchor);
  await verify(f,next,(await f.call(next,'resume',state.pending.anchor)).anchor);
});
test('aborted IndexedDB confirmation retains intent and forbids an unstaged overwrite',async t=>{
  const f=await fixture(t),first=await f.open(),initial=await f.call(first,'initialize');
  await f.call(first,'abortConfirmation');
  await assert.rejects(f.call(first,'commit',initial.anchor),/DB_ABORT|AbortError/);
  const next=await f.open(),state=await f.call(next,'inspect');
  assert.equal(state.status,'candidate-observed');
  const anchor=(await f.call(next,'resume',state.pending.anchor)).anchor;
  await assert.rejects(f.call(next,'directReplace'),/RECOVERY_INTENT_MISMATCH/);
  await verify(f,next,anchor);
});
