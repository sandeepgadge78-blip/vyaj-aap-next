import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OwnerSessionGate} from '../../packages/security/src/owner-session.mjs';
import {FinancialCheckpointService} from '../../packages/data/src/financial-checkpoint-service.mjs';
import {sameCheckpoint,sealCheckpoint,checkpointAnchor} from '../../packages/data/src/browser-checkpoint.mjs';
// फक्त contract tests: actual UnifiedLedger किंवा IndexedDB नाही.
class FixtureLedger{
  constructor(log){this.log=[...log];if(log.some(w=>!/^event-[a-z]+$/.test(w)))throw new Error('BAD_WIRE');}
  get revision(){return BigInt(this.log.length);}
  snapshot(){return [...this.log];}
  reconcile(){return {ok:true};}
  commit(events,expected){const add=events.filter(e=>!this.log.includes(e));if(add.length&&expected!==this.revision)throw new Error('VERSION_CONFLICT');this.log.push(...add);return {posted:add.length,duplicates:events.length-add.length,revision:this.revision};}
}
class FixturePort{
  row=null;writes=0;beforeLoad=null;beforeReplace=null;
  async initialize(row){if(this.row)throw new Error('OWNER_EXISTS');this.row=structuredClone(row);}
  async load(){if(this.beforeLoad)await this.beforeLoad();if(!this.row)throw new Error('CHECKPOINT_MISSING');return structuredClone(this.row);}
  async replace(old,next){if(this.beforeReplace)await this.beforeReplace();if(!sameCheckpoint(this.row,old))throw new Error('CHECKPOINT_CONFLICT');this.row=structuredClone(next);this.writes++;}
}
async function fixture(restore=log=>new FixtureLedger(log)){
  let time=0;const gate=new OwnerSessionGate('owner',{clock:()=>time}),session=gate.unlock('owner'),port=new FixturePort(),key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const service=new FinancialCheckpointService({port,restore,gate,owner:'owner',stream:'stream',key,session});
  const initial=await service.initialize();return {gate,session,service,port,key,initial,setTime:v=>time=v};
}
test('locked by default and wrong owner rejected',()=>{const g=new OwnerSessionGate('owner');assert.throws(()=>g.assert(null,'owner'));assert.throws(()=>g.unlock('other'),/OWNER_DENIED/);const s=g.unlock('owner');assert.throws(()=>g.assert(s,'other'));});
test('session capability not forgeable by copy; lock and re-unlock invalidate old',()=>{const g=new OwnerSessionGate('owner'),s=g.unlock('owner');assert.throws(()=>g.assert({...s},'owner'));g.lock();assert.throws(()=>g.assert(s,'owner'));const b=g.unlock('owner');assert.throws(()=>g.assert(s,'owner'));assert.equal(g.assert(b,'owner'),true);});
test('idle timeout at 60 seconds and explicit activity',()=>{let t=0;const g=new OwnerSessionGate('owner',{clock:()=>t}),s=g.unlock('owner');t=59000;g.activity(s);t=118999;assert.equal(g.assert(s,'owner'),true);t=119000;assert.throws(()=>g.assert(s,'owner'),/SESSION_EXPIRED/);});
test('clock rewind fails closed',()=>{let t=10;const g=new OwnerSessionGate('owner',{clock:()=>t}),s=g.unlock('owner');t=20;g.assert(s,'owner');t=19;assert.throws(()=>g.assert(s,'owner'),/SESSION_CLOCK/);assert.throws(()=>g.assert(s,'owner'),/SESSION_DENIED/);});
test('append, replay and duplicate retry preserve ciphertext',async()=>{const {service,initial,port}=await fixture();const r=await service.commit(['event-a'],0n,initial.anchor);assert.equal(r.revision,1n);assert.deepEqual((await service.read(r.anchor)).log,['event-a']);const retry=await service.commit(['event-a'],0n,r.anchor);assert.equal(retry.anchor,r.anchor);assert.equal(port.writes,1);});
test('required anchor and stale anchor reject without write',async()=>{const {service,initial,port}=await fixture();await assert.rejects(service.read(),/ANCHOR_REQUIRED/);await service.commit(['event-a'],0n,initial.anchor);await assert.rejects(service.commit(['event-b'],1n,initial.anchor),/ANCHOR_CONFLICT/);assert.equal(port.writes,1);});
test('invalid financial log is rejected even when authentic ciphertext',async()=>{const {service,port,key}=await fixture();port.row=await sealCheckpoint('owner','stream',['bad'],key);await assert.rejects(service.read(await checkpointAnchor(port.row)),/BAD_WIRE/);assert.equal(port.writes,0);});
test('nonappend mutation refused before storage',async()=>{const {service,initial,port}=await fixture(log=>{const l=new FixtureLedger(log);if(log.length)l.commit=()=>{l.log=['event-z','event-b'];return {posted:1,duplicates:0,revision:2n};};return l;});const r=await service.commit(['event-a'],0n,initial.anchor);await assert.rejects(service.commit(['event-b'],1n,r.anchor),/NON_APPEND/);assert.equal(port.writes,1);});
test('lock during async read prevents write',async()=>{const {service,gate,port,initial}=await fixture();port.beforeLoad=()=>gate.lock();await assert.rejects(service.commit(['event-a'],0n,initial.anchor),/SESSION_DENIED/);assert.equal(port.writes,0);});
test('lock during write reports ambiguous commit, does not claim rollback',async()=>{const {service,gate,port,initial}=await fixture();port.beforeReplace=()=>gate.lock();await assert.rejects(service.commit(['event-a'],0n,initial.anchor),/SESSION_CHANGED_WRITE_MAY_HAVE_COMMITTED/);assert.equal(port.writes,1);});
test('single service rejects overlap, releases busy state',async()=>{const {service,port,initial}=await fixture();let release;port.beforeLoad=()=>new Promise(r=>{release=r;});const p=service.read(initial.anchor);await assert.rejects(service.read(initial.anchor),/SERVICE_BUSY/);release();await p;port.beforeLoad=null;assert.equal((await service.read(initial.anchor)).revision,0n);});
test('storage error leaves previous checkpoint and releases busy state',async()=>{const {service,port,initial}=await fixture();port.beforeReplace=()=>{throw new Error('SQL_SIMULATED');};await assert.rejects(service.commit(['event-a'],0n,initial.anchor),/SQL_SIMULATED/);assert.equal((await service.read(initial.anchor)).revision,0n);port.beforeReplace=null;assert.equal((await service.commit(['event-a'],0n,initial.anchor)).revision,1n);});
test('two service instances cannot overwrite a concurrent accepted checkpoint',async()=>{const {service,initial,port,key,gate,session}=await fixture();const second=new FinancialCheckpointService({port,restore:log=>new FixtureLedger(log),gate,owner:'owner',stream:'stream',key,session});let arrivals=0,release;const barrier=new Promise(r=>{release=r;});port.beforeReplace=async()=>{if(++arrivals===2)release();await barrier;};const results=await Promise.allSettled([service.commit(['event-a'],0n,initial.anchor),second.commit(['event-b'],0n,initial.anchor)]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected'&&x.reason.message==='CHECKPOINT_CONFLICT').length,1);assert.equal(port.writes,1);const winner=results.find(x=>x.status==='fulfilled').value;assert.equal((await service.read(winner.anchor)).revision,1n);});
test('caller changes array during awaited read cannot change accepted payload',async()=>{const {service,port,initial}=await fixture();let release;port.beforeLoad=()=>new Promise(r=>{release=r;});const events=['event-a'];const pending=service.commit(events,0n,initial.anchor);events[0]='event-b';release();const r=await pending;port.beforeLoad=null;assert.deepEqual((await service.read(r.anchor)).log,['event-a']);});
test('stale revision rejected by ledger without replacing checkpoint',async()=>{const {service,port,initial}=await fixture();const r=await service.commit(['event-a'],0n,initial.anchor);await assert.rejects(service.commit(['event-b'],0n,r.anchor),/VERSION_CONFLICT/);assert.equal(port.writes,1);assert.deepEqual((await service.read(r.anchor)).log,['event-a']);});
