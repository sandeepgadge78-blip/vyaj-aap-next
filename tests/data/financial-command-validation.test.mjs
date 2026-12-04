import {test} from 'node:test';
import assert from 'node:assert/strict';
import {UnifiedLedger} from '../../dist/finance/unified.js';
import {FinancialCheckpointService} from '../../packages/data/src/financial-checkpoint-service.mjs';
import {OwnerSessionGate} from '../../packages/security/src/owner-session.mjs';
import {sameCheckpoint} from '../../packages/data/src/browser-checkpoint.mjs';
const event=(id='a',amount=123n)=>({id,date:'2026-12-05',kind:'manual',entry:{id,date:'2026-12-05',postings:[{account:'cash',debit:amount,credit:0n},{account:'capital',debit:0n,credit:amount}]}});
async function fixture(){
  let row=null,writes=0;
  const port={async initialize(r){if(row)throw new Error('OWNER_EXISTS');row=structuredClone(r);},async load(){return structuredClone(row);},async replace(old,next){if(!sameCheckpoint(old,row))throw new Error('CHECKPOINT_CONFLICT');row=structuredClone(next);writes++;}};
  const gate=new OwnerSessionGate('demo'),session=gate.unlock('demo'),key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const service=new FinancialCheckpointService({port,restore:log=>UnifiedLedger.restore(log),gate,owner:'demo',stream:'ledger',key,session});
  const {anchor}=await service.initialize();return {service,anchor,writes:()=>writes};
}
test('reject command accessors without invoking them',async()=>{const f=await fixture(),e=event();let calls=0;Object.defineProperty(e,'id',{enumerable:true,get(){calls++;return 'a';}});await assert.rejects(f.service.commit([e],0n,f.anchor),/COMMAND_SHAPE/);assert.equal(calls,0);assert.equal(f.writes(),0);});
test('reject hidden and symbol fields instead of stripping them',async()=>{const f=await fixture();for(const key of ['hidden',Symbol('hidden')]){const e=event();Object.defineProperty(e.entry,key,{value:'invalid'});await assert.rejects(f.service.commit([e],0n,f.anchor),/COMMAND_SHAPE/);}assert.equal(f.writes(),0);});
test('reject class instances and extra array properties',async()=>{const f=await fixture();class Command{constructor(){Object.assign(this,event());}}const arr=[event()];arr.extra='invalid';for(const batch of [[new Command()],arr])await assert.rejects(f.service.commit(batch,0n,f.anchor),/COMMAND_SHAPE/);assert.equal(f.writes(),0);});
test('reject sparse nested arrays, cycles and oversized fields without write',async()=>{const f=await fixture(),s=event(),c=event(),b=event();delete s.entry.postings[0];c.loop=c;b.id='x'.repeat(32769);for(const e of [s,c,b])await assert.rejects(f.service.commit([e],0n,f.anchor),/COMMAND_(SHAPE|LIMIT)/);assert.equal(f.writes(),0);assert.equal((await f.service.read(f.anchor)).revision,0n);});
test('valid frozen BigInt command and duplicate retry still work',async()=>{const f=await fixture(),e=event();e.entry.postings=Object.freeze(e.entry.postings.map(Object.freeze));Object.freeze(e.entry);Object.freeze(e);const r=await f.service.commit(Object.freeze([e]),0n,f.anchor);assert.equal(r.revision,1n);const l=UnifiedLedger.restore((await f.service.read(r.anchor)).log);assert.equal(l.report('2026-12-05','2026-12-05').netLiquid,123n);assert.equal((await f.service.commit([e],0n,r.anchor)).anchor,r.anchor);assert.equal(f.writes(),1);});
