import {openWebFinancialService} from '../../packages/data/src/web-financial-service.mjs';
import {OwnerSessionGate} from '../../packages/security/src/owner-session.mjs';
const result=document.querySelector('#result'),name='vyaj-demo-finance-'+crypto.randomUUID();let handle,passed=0;
const owner='demo',stream='ledger',gate=new OwnerSessionGate(owner),key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
const event=(id,amount=100n)=>({id,date:'2026-12-05',kind:'manual',entry:{id,date:'2026-12-05',postings:[{account:'cash',debit:amount,credit:0n},{account:'capital',debit:0n,credit:amount}]}});
const open=session=>openWebFinancialService({name,owner,stream,gate,key,session});
function assert(v){if(!v)throw new Error('ASSERT');}
async function rejects(work,code){try{await work();}catch(e){if(e.message.includes(code))return;throw e;}throw new Error('EXPECTED_REJECTION:'+code);}
async function test(name,work){await work();passed++;result.textContent+='\nPASS '+name;}
try{
  let session=gate.unlock(owner);handle=await open(session);let initial,committed;
  await test('initialize and actual UnifiedLedger commit',async()=>{initial=await handle.service.initialize();committed=await handle.service.commit([event('a')],0n,initial.anchor);assert(committed.revision===1n);});
  await test('duplicate retry does not rewrite',async()=>{const retry=await handle.service.commit([event('a')],0n,committed.anchor);assert(retry.duplicates===1&&retry.anchor===committed.anchor);});
  await test('conflicting financial command rejected',async()=>{await rejects(()=>handle.service.commit([event('a',200n)],1n,committed.anchor),'GLOBAL_ID_CONFLICT');assert((await handle.service.read(committed.anchor)).revision===1n);});
  await test('reopen and lock boundary',async()=>{handle.close();gate.lock();await rejects(()=>handle.service.read(committed.anchor),'SESSION_DENIED');session=gate.unlock(owner);handle=await open(session);assert((await handle.service.read(committed.anchor)).revision===1n);});
  result.textContent+='\nPASS '+passed+'/4';document.documentElement.dataset.status='pass';
}catch(e){result.textContent+='\nFAIL '+String(e);document.documentElement.dataset.status='fail';}
finally{handle?.close();gate.lock();indexedDB.deleteDatabase(name);}
