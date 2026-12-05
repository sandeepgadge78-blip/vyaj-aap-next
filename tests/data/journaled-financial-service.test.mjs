import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync,linkSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {UnifiedLedger} from '../../dist/finance/unified.js';
import {FinancialCheckpointService} from '../../packages/data/src/financial-checkpoint-service.mjs';
import {SqliteCheckpointPort} from '../../packages/data/src/sqlite-checkpoint-port.mjs';
import {CheckpointRecoveryJournal} from '../../packages/data/src/recovery-journal.mjs';
import {openNodeFinancialService} from '../../packages/data/src/node-financial-service.mjs';
import {demoEvent,openDemoLedger} from './fixtures/recovery-process.mjs';

const dirs=[];
after(()=>{for(const dir of dirs)rmSync(dir,{recursive:true,force:true});});
function directory(){
  const dir=mkdtempSync(join(tmpdir(),'vyaj-05j-'));
  dirs.push(dir);
  return dir;
}
async function fixture(t){
  const dir=directory(t),bytes=randomBytes(32);
  async function open(path=dir,key=bytes,owner='demo',stream='ledger'){
    const handle=await openDemoLedger(path,key,owner,stream);
    t.after(()=>handle.close());
    return handle;
  }
  function crash(point,anchor){
    const child=spawnSync(process.execPath,[fileURLToPath(new URL('./fixtures/recovery-process.mjs',import.meta.url))],{
      input:JSON.stringify({dir,hex:bytes.toString('hex'),point,anchor}),encoding:'utf8',timeout:15000
    });
    assert.ifError(child.error);
    if(process.platform==='win32'){
      assert.equal(child.status,1,child.stderr);
      assert.equal(child.stderr,'');
    }else{
      assert.equal(child.signal,'SIGKILL',child.stderr);
    }
  }
  return {dir,bytes,open,crash};
}
async function verifyPayment(service,anchor){
  const state=await service.read(anchor);
  const ledger=UnifiedLedger.restore(state.log);
  assert.equal(state.revision,1n);
  assert.equal(ledger.reconcile().ok,true);
  assert.equal(ledger.report('2026-12-05','2026-12-05').netLiquid,12345678901234567n);
  const retry=await service.commit([demoEvent('payment')],0n,anchor);
  assert.deepEqual(retry,{posted:0,duplicates:1,revision:1n,anchor});
}
function withSql(path,work){
  const db=new DatabaseSync(path);
  try{return work(db);}finally{db.close();}
}

for(const [point,status] of [
  ['before-stage','confirmed'],['after-stage','awaiting-write'],
  ['after-replace','candidate-observed'],['after-confirm','confirmed']
]){
  test('process killed '+point+' reopens with '+status+' and posts exactly once',async t=>{
    const f=await fixture(t),first=await f.open(),initial=await first.service.initialize();
    first.close();
    f.crash(point,initial.anchor);
    const {service,permit}=await f.open();
    const recovery=await service.inspectRecovery();
    assert.equal(recovery.status,status);
    let anchor;
    if(status==='confirmed'){
      assert.equal(recovery.head.revision,point==='before-stage'?0:1);
      anchor=(await service.commit([demoEvent('payment')],0n,recovery.head.anchor)).anchor;
    }else{
      assert.equal(recovery.head.anchor,initial.anchor);
      assert.equal(recovery.pending.revision,1);
      assert.equal('candidate' in recovery,false);
      await assert.rejects(service.read(initial.anchor),/RECOVERY_PENDING/);
      await assert.rejects(service.commit([demoEvent('other')],0n,initial.anchor),/RECOVERY_PENDING/);
      const target=recovery.pending.anchor;
      await assert.rejects(service.resumeRecovery(target,{}),/CRITICAL_DENIED/);
      await assert.rejects(service.resumeRecovery(initial.anchor,await permit(target)),/RECOVERY_INTENT_MISMATCH/);
      const result=await service.resumeRecovery(target,await permit(target));
      assert.deepEqual(result,{revision:1n,anchor:target});
      await assert.rejects(service.resumeRecovery(target,{}),/RECOVERY_INTENT_MISMATCH/);
      anchor=result.anchor;
    }
    assert.equal((await service.inspectRecovery()).head.anchor,anchor);
    await verifyPayment(service,anchor);
  });
}

test('interrupted enrollment can adopt only the stored authentic empty row',async t=>{
  const f=await fixture(t);
  f.crash('after-empty-write');
  const wrong=await f.open(f.dir,randomBytes(32));
  await assert.rejects(wrong.service.enrollExistingEmpty());
  const {service}=await f.open();
  await assert.rejects(service.initialize(),/OWNER_EXISTS/);
  const enrolled=await service.enrollExistingEmpty();
  assert.equal((await service.inspectRecovery()).head.anchor,enrolled.anchor);
  await assert.rejects(service.enrollExistingEmpty(),/JOURNAL_EXISTS/);
  await service.commit([demoEvent('payment')],0n,enrolled.anchor);
  await assert.rejects(service.enrollExistingEmpty(),/INITIAL_REVISION/);
});

test('a store that returns success without writing cannot advance the journal',async t=>{
  const f=await fixture(t),owner='demo',stream='ledger';
  const {service:normal,gate,session,key,permit}=await f.open();
  const initial=await normal.initialize();
  const port=new SqliteCheckpointPort(join(f.dir,'ledger.db'));
  const journal=new CheckpointRecoveryJournal(join(f.dir,'journal.db'),owner,stream);
  t.after(()=>{port.close();journal.close();});
  const faulty=new FinancialCheckpointService({
    port:{load:port.load.bind(port),initialize:port.initialize.bind(port),replace:()=>1},
    restore:UnifiedLedger.restore,gate,owner,stream,key,session,journal
  });
  await assert.rejects(faulty.commit([demoEvent('payment')],0n,initial.anchor),/CHECKPOINT_READBACK_CONFLICT/);
  const recovery=await normal.inspectRecovery();
  assert.equal(recovery.status,'awaiting-write');
  assert.equal(recovery.head.anchor,initial.anchor);
  await assert.rejects(faulty.resumeRecovery(recovery.pending.anchor,await permit(recovery.pending.anchor)),/CHECKPOINT_READBACK_CONFLICT/);
  const result=await normal.resumeRecovery(recovery.pending.anchor,await permit(recovery.pending.anchor));
  await verifyPayment(normal,result.anchor);
});

test('competing connections can only post one batch at the same anchor',async t=>{
  const f=await fixture(t),a=await f.open(),b=await f.open();
  const initial=await a.service.initialize();
  const outcomes=await Promise.allSettled([
    a.service.commit([demoEvent('a')],0n,initial.anchor),b.service.commit([demoEvent('b')],0n,initial.anchor)
  ]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  const verified=await b.service.inspectRecovery();
  assert.equal(verified.status,'confirmed');
  assert.equal((await b.service.read(verified.head.anchor)).log.length,1);
});

test('two authorized resumes preserve one physical write and one confirmation',async t=>{
  const f=await fixture(t),a=await f.open(),initial=await a.service.initialize(),b=await f.open();
  f.crash('after-stage',initial.anchor);
  const {pending}=await a.service.inspectRecovery();
  const [pa,pb]=await Promise.all([a.permit(pending.anchor),b.permit(pending.anchor)]);
  const outcomes=await Promise.allSettled([a.service.resumeRecovery(pending.anchor,pa),b.service.resumeRecovery(pending.anchor,pb)]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  await verifyPayment(b.service,pending.anchor);
});

test('locked session, wrong key and wrong owner cannot resume a staged payment',async t=>{
  const f=await fixture(t),a=await f.open(),initial=await a.service.initialize();
  f.crash('after-stage',initial.anchor);
  const {pending}=await a.service.inspectRecovery();
  const permit=await a.permit(pending.anchor);
  a.gate.lock();
  await assert.rejects(a.service.resumeRecovery(pending.anchor,permit),/SESSION_DENIED/);
  const wrong=await f.open(f.dir,randomBytes(32));
  await assert.rejects(wrong.service.inspectRecovery());
  const other=await f.open(f.dir,f.bytes,'other');
  await assert.rejects(other.service.inspectRecovery(),/CHECKPOINT_MISSING/);
  const fresh=await f.open();
  await assert.rejects(fresh.service.resumeRecovery(pending.anchor,permit),/CRITICAL_DENIED/);
  assert.equal((await fresh.service.inspectRecovery()).status,'awaiting-write');
});

test('unrelated stored ciphertext stops recovery without changing the pending intent',async t=>{
  const f=await fixture(t),a=await f.open(),initial=await a.service.initialize();
  f.crash('after-stage',initial.anchor);
  const {pending}=await a.service.inspectRecovery(),permit=await a.permit(pending.anchor);
  withSql(join(f.dir,'ledger.db'),db=>db.exec('UPDATE checkpoints SET ciphertext=zeroblob(length(ciphertext))'));
  await assert.rejects(a.service.inspectRecovery());
  await assert.rejects(a.service.resumeRecovery(pending.anchor,permit));
  const head=withSql(join(f.dir,'journal.db'),db=>db.prepare('SELECT rev,next_anchor FROM recovery_heads').get());
  assert.equal(head.rev,0);
  assert.equal(head.next_anchor,pending.anchor);
});

test('missing ledger with enrolled journal refuses silent reinitialization',async t=>{
  const f=await fixture(t),a=await f.open();
  await a.service.initialize();
  withSql(join(f.dir,'ledger.db'),db=>db.exec('DELETE FROM checkpoints'));
  await assert.rejects(a.service.initialize(),/JOURNAL_EXISTS/);
  await assert.rejects(a.service.enrollExistingEmpty(),/CHECKPOINT_MISSING/);
  await assert.rejects(a.service.inspectRecovery(),/CHECKPOINT_MISSING/);
});

test('offline copy of both closed databases recovers pending payment in separate sandbox',async t=>{
  const f=await fixture(t),source=await f.open(),initial=await source.service.initialize();
  source.close();
  f.crash('after-stage',initial.anchor);
  const sandbox=directory(t);
  for(const file of ['ledger.db','journal.db'])copyFileSync(join(f.dir,file),join(sandbox,file));
  const trial=await f.open(sandbox),{pending}=await trial.service.inspectRecovery();
  const result=await trial.service.resumeRecovery(pending.anchor,await trial.permit(pending.anchor));
  trial.close();
  await verifyPayment((await f.open(sandbox)).service,result.anchor);
  assert.equal((await (await f.open()).service.inspectRecovery()).status,'awaiting-write');
});

test('unknown schema is preserved and an identical path is refused',async t=>{
  const f=await fixture(t),path=join(f.dir,'existing.db');
  withSql(path,db=>db.exec("CREATE TABLE original(id TEXT); INSERT INTO original VALUES('demo')"));
  assert.throws(()=>new SqliteCheckpointPort(path),/UNKNOWN_SCHEMA/);
  assert.equal(withSql(path,db=>db.prepare('SELECT id FROM original').get().id),'demo');
  const {gate,session,key}=await f.open();
  assert.throws(()=>openNodeFinancialService({gate,session,key,owner:'demo',stream:'ledger',ledgerPath:path,journalPath:path}),/JOURNAL_PATH/);
});

for(const [method,expectedStatus] of [['stage','confirmed'],['confirm','candidate-observed']]){
  test('session locked at the '+method+' SQL boundary keeps recoverable state',async t=>{
    const f=await fixture(t),owner='demo',stream='ledger';
    const {service,gate,session,key}=await f.open(),first=await service.initialize();
    const port=new SqliteCheckpointPort(join(f.dir,'ledger.db'));
    const journal=new CheckpointRecoveryJournal(join(f.dir,'journal.db'),owner,stream);
    t.after(()=>{port.close();journal.close();});
    const write=journal[method].bind(journal);
    journal[method]=(...args)=>{
      const guard=args.pop();
      return write(...args,()=>{gate.lock();guard();});
    };
    const guarded=new FinancialCheckpointService({port,journal,gate,session,key,owner,stream,restore:UnifiedLedger.restore});
    await assert.rejects(guarded.commit([demoEvent('payment')],0n,first.anchor),/SESSION_DENIED/);
    const next=await f.open(),recovery=await next.service.inspectRecovery();
    assert.equal(recovery.head.anchor,first.anchor);
    assert.equal(recovery.status,expectedStatus);
    const result=recovery.pending
      ? await next.service.resumeRecovery(recovery.pending.anchor,await next.permit(recovery.pending.anchor))
      : await next.service.commit([demoEvent('payment')],0n,first.anchor);
    await verifyPayment(next.service,result.anchor);
  });
}

test('a missing journal cannot enroll over a nonempty financial history',async t=>{
  const f=await fixture(t),a=await f.open(),first=await a.service.initialize();
  const posted=await a.service.commit([demoEvent('payment')],0n,first.anchor);
  a.close();
  const sandbox=directory(t);
  copyFileSync(join(f.dir,'ledger.db'),join(sandbox,'ledger.db'));
  const {service}=await f.open(sandbox);
  await assert.rejects(service.inspectRecovery(),/JOURNAL_MISSING/);
  await assert.rejects(service.enrollExistingEmpty(),/INITIAL_REVISION/);
  await assert.rejects(service.initialize(),/OWNER_EXISTS/);
  await assert.rejects(service.commit([demoEvent('other')],1n,posted.anchor),/JOURNAL_MISSING/);
  const port=new SqliteCheckpointPort(join(sandbox,'ledger.db'));
  try{assert.equal(port.load('demo','ledger').revision,1);}finally{port.close();}
});

test('a crash during an authorized resume can confirm the saved payment after reopening',async t=>{
  const f=await fixture(t),first=await f.open(),initial=await first.service.initialize();
  first.close();
  f.crash('after-stage',initial.anchor);
  f.crash('after-resume-replace');
  const {service,permit}=await f.open(),state=await service.inspectRecovery();
  assert.equal(state.status,'candidate-observed');
  await service.resumeRecovery(state.pending.anchor,await permit(state.pending.anchor));
  await verifyPayment(service,state.pending.anchor);
});

test('a second path to the same SQLite file cannot serve as its recovery journal',async t=>{
  const f=await fixture(t),original=await f.open(),initial=await original.service.initialize();
  const ledgerPath=join(f.dir,'ledger.db'),journalPath=join(f.dir,'alias.db');
  linkSync(ledgerPath,journalPath);
  const {gate,session,key}=original;
  assert.throws(()=>openNodeFinancialService({gate,session,key,owner:'demo',stream:'ledger',ledgerPath,journalPath}),/JOURNAL_PATH/);
  assert.equal((await original.service.inspectRecovery()).head.anchor,initial.anchor);
});
