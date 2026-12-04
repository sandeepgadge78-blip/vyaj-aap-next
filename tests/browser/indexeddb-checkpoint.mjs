import {IndexedDbCheckpointPort} from '../../packages/data/src/indexeddb-checkpoint.mjs';
import {sealCheckpoint,openCheckpoint,checkpointAnchor} from '../../packages/data/src/browser-checkpoint.mjs';
const result=document.querySelector('#result');
const name='vyaj-demo-test-'+crypto.randomUUID();
let a,b,passed=0;
function assert(v){if(!v)throw new Error('ASSERT');}
async function rejects(work,code){try{await work();}catch(e){if(e.message.includes(code))return;throw e;}throw new Error('EXPECTED_REJECTION:'+code);}
async function test(name,work){await work();passed++;result.textContent+='\nPASS '+name;}
try{
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const first=await sealCheckpoint('owner','stream',[],key),next=await sealCheckpoint('owner','stream',['synthetic'],key);
  a=await IndexedDbCheckpointPort.open(name);b=await IndexedDbCheckpointPort.open(name);
  await test('missing checkpoint rejected',()=>rejects(()=>a.load('owner','stream'),'CHECKPOINT_MISSING'));
  await test('initialization and duplicate rejection',async()=>{assert(await a.initialize(first)===0);await rejects(()=>b.initialize(first),'OWNER_EXISTS');});
  await test('atomic compare and replace across connections',async()=>{const r=await Promise.allSettled([a.replace(first,next),b.replace(first,next)]);assert(r.filter(x=>x.status==='fulfilled').length===1);assert(r.filter(x=>x.status==='rejected'&&x.reason.message==='CHECKPOINT_CONFLICT').length===1);});
  await test('reopen and authenticate persisted checkpoint',async()=>{a.close();b.close();a=await IndexedDbCheckpointPort.open(name);const stored=await a.load('owner','stream');const x=await openCheckpoint(stored,'owner','stream',key,await checkpointAnchor(next));assert(x.log.length===1&&x.log[0]==='synthetic');});
  await test('owner and stream separation',async()=>{await rejects(()=>a.load('other','stream'),'CHECKPOINT_MISSING');await rejects(()=>a.load('owner','other'),'CHECKPOINT_MISSING');});
  await test('stale CAS does not erase saved checkpoint',async()=>{const candidate=await sealCheckpoint('owner','stream',['other'],key);await rejects(()=>a.replace(first,candidate),'CHECKPOINT_CONFLICT');assert((await openCheckpoint(await a.load('owner','stream'),'owner','stream',key)).log[0]==='synthetic');});
  result.textContent+='\nPASS '+passed+'/6';document.documentElement.dataset.status='pass';
}catch(e){result.textContent+='\nFAIL '+String(e);document.documentElement.dataset.status='fail';}
finally{a?.close();b?.close();indexedDB.deleteDatabase(name);}
