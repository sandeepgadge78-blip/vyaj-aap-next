import {test} from 'node:test';
import assert from 'node:assert/strict';
import {UnifiedLedger} from '../../dist/finance/unified.js';
import {FinancialCheckpointService} from '../../packages/data/src/financial-checkpoint-service.mjs';
import {OwnerSessionGate} from '../../packages/security/src/owner-session.mjs';
import {sameCheckpoint} from '../../packages/data/src/browser-checkpoint.mjs';
// Actual financial engine; storage port is deliberately an in-memory CAS fixture.
test('UnifiedLedger financial replay through encrypted service',async()=>{
  let row=null;
  const port={async initialize(r){if(row)throw new Error('OWNER_EXISTS');row=structuredClone(r);},async load(){if(!row)throw new Error('CHECKPOINT_MISSING');return structuredClone(row);},async replace(old,next){if(!sameCheckpoint(old,row))throw new Error('CHECKPOINT_CONFLICT');row=structuredClone(next);}};
  const gate=new OwnerSessionGate('demo'),session=gate.unlock('demo');
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const service=new FinancialCheckpointService({port,restore:log=>UnifiedLedger.restore(log),gate,owner:'demo',stream:'ledger',key,session});
  const initial=await service.initialize();
  const event=(id,amount)=>({id,date:'2026-12-05',kind:'manual',entry:{id,date:'2026-12-05',postings:[{account:'cash',debit:amount,credit:0n},{account:'capital',debit:0n,credit:amount}]}});
  const a=event('a',100n),b=event('b',200n);
  const r=await service.commit([a,b],0n,initial.anchor);
  assert.equal(r.revision,2n);
  const replay=UnifiedLedger.restore((await service.read(r.anchor)).log);
  assert.equal(replay.report('2026-12-05','2026-12-05').netLiquid,300n);
  assert.equal(replay.reconcile().ok,true);
  assert.equal((await service.commit([a,b],0n,r.anchor)).anchor,r.anchor);
  await assert.rejects(service.commit([event('c',100n),event('a',1n)],2n,r.anchor),/GLOBAL_ID_CONFLICT/);
  assert.equal((await service.read(r.anchor)).revision,2n);
});
