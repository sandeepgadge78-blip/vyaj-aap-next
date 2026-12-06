import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BusinessLedger} from '../../packages/accounts/src/business-ledger.mjs';
import {dashboardView,dashboardPage} from '../../packages/accounts/src/dashboard.mjs';
import {ledgerHashProof} from '../../packages/data/src/ledger-hash-chain.mjs';
import {businessReceiptPayload,verifyBusinessReceipt} from '../../packages/sync/src/business-receipt.mjs';
import {reconcileBusinessRecords,reviewBusinessArchive} from '../../packages/sync/src/business-review.mjs';
import {parseRate} from '../../dist/finance/core.js';
const owner='demo',stream='business-integrated-v1',date='2026-12-01';
const profile=(n,name='Customer '+String(n).padStart(3,'0'))=>({owner,id:'p'+n,kind:'profile',date,event:{owner,id:'p'+n,date,kind:'create',profile:{id:'c'+n,role:'customer',name,mobile:'',jobType:'private',companyDept:'',retirementDate:'',note:'',guarantorText:'',extraGuarantorsText:''}}});
const open=(id,customer,principal)=>({owner,id,kind:'open-account',date,customer,label:'Loan '+id,event:{id,date,kind:'open-loan',loan:id,principal,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:true}});
const make=(...events)=>{const b=new BusinessLedger(owner);if(events.length)b.commit(events,0n);return b;};
test('large customer paging is bounded, complete, and preserves exact full-ledger totals and filtering',()=>{
 const b=new BusinessLedger(owner);
 for(let i=0;i<125;i+=25)b.commit(Array.from({length:25},(_,j)=>profile(i+j)),b.revision);
 b.commit([open('l1','c0',123456789n)],b.revision);
 const d=dashboardView(b,{month:'2026-12',asOf:date});
 assert.equal(d.balances.loanPrincipal,123456789n);assert.equal(d.matchedCustomers,125);
 const ids=Array.from({length:5},(_,i)=>dashboardPage(d,i+1)).flatMap(p=>p.customers.map(c=>c.id));
 assert.equal(new Set(ids).size,125);assert.equal(dashboardPage(d,999).page,5);assert.throws(()=>dashboardPage(d,0),/DASH_PAGE/);
 const empty=dashboardView(b,{month:'2026-12',asOf:date,query:'not found'});
 assert.equal(dashboardPage(empty,5).from,0);assert.equal(dashboardPage(empty,5).page,1);assert.deepEqual(empty.balances,d.balances);
});
test('signed receipt accepts only independently keyed canonical prefix, never approves sync or drops suffix',async()=>{
 const key=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']),other=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
 const b=make(profile(1),open('l1','c1',250000n)),log=b.snapshot(),prefix=BusinessLedger.restore(owner,log.slice(0,1));
 const sign=async(sequence,head)=>({owner,stream,sequence,head,signature:Buffer.from(await crypto.subtle.sign('Ed25519',key.privateKey,businessReceiptPayload(owner,sequence,head))).toString('hex')});
 const first=await sign(1,(await ledgerHashProof(owner,stream,prefix.snapshot(),prefix.entries())).head);
 const last=await sign(2,(await ledgerHashProof(owner,stream,log,b.entries())).head);
 const verify=(receipt,extra={})=>verifyBusinessReceipt({owner,log,receipt,publicKey:key.publicKey,...extra});
 const approved=await verify(first);assert.equal(approved.pending.length,1);assert.equal(approved.mayAcknowledge,false);assert.equal(approved.mayApply,false);
 assert.equal((await verify(last,{previous:first})).pending.length,0);
 await assert.rejects(verify(first,{previous:last}),/RECEIPT_REWIND/);
 await assert.rejects(verify(first,{publicKey:other.publicKey}),/RECEIPT_SIGNATURE/);
 await assert.rejects(verify({...first,owner:'other'}),/RECEIPT_BINDING/);
 await assert.rejects(verify(await sign(1,'0'.repeat(64))),/RECEIPT_PREFIX/);
 await assert.rejects(verify(first,{log:make(profile(1,'Different')).snapshot()}),/RECEIPT_PREFIX/);
 await assert.rejects(verify(await sign(3,'0'.repeat(64))),/RECEIPT_SEQUENCE/);
 assert.deepEqual(b.snapshot(),log);
});
test('record reconciliation detects equal-aggregate but redistributed accounts, name and event changes',()=>{
 const a=make(profile(1),profile(2),open('l1','c1',100000n),open('l2','c2',200000n));
 const b=make(profile(1,'Renamed'),profile(2),open('l1','c1',200000n),open('l2','c2',100000n));
 const r=reviewBusinessArchive(a,b,4,'confirmed');
 assert.equal(r.current.principal,r.archive.principal);assert.equal(r.records.exact,false);
 assert.equal(r.records.groups.accounts.changed,2);assert.equal(r.records.groups.profiles.changed,1);assert.equal(r.records.groups.months.changed,1);assert.equal(r.records.groups.events.changed,3);
 assert.equal(r.mayOverwrite,false);assert.equal(r.sourceProvenanceVerified,false);
 assert.equal(reconcileBusinessRecords(a,BusinessLedger.restore(owner,a.snapshot())).exact,true);
 const missing=reconcileBusinessRecords(a,make(profile(1),open('l1','c1',100000n)));
 assert.equal(missing.groups.accounts.missing,1);assert.equal(missing.groups.events.missing,2);
});
test('synthetic 2000-event stream boundary: 500 accounts, exact totals, read model, hash proof and rejected overflow',async t=>{
 const start=performance.now(),wires=[];
 for(let i=0;i<500;i+=16){
  const events=[];
  for(let j=i;j<Math.min(i+16,500);j++){
   const loan='l'+j,aid='a'+j,pid='pay'+j;
   events.push(profile(j),open(loan,'c'+j,100000n),
    {owner,id:aid,date,kind:'finance',event:{id:aid,date,kind:'assess',loan}},
    {owner,id:pid,date,kind:'finance',event:{id:pid,date,kind:'collect',loan,effectiveMonth:null,command:{id:pid,date,kind:'payment',amount:5000n,medium:'cash',split:{principal:0n,dues:[{month:'2026-12',amount:5000n}]},advance:0n}}});
  }
  wires.push(...make(...events).snapshot());
 }
 const afterFixture=performance.now(),b=BusinessLedger.restore(owner,wires),afterRestore=performance.now();
 const d=dashboardView(b,{month:'2026-12',asOf:date});
 assert.equal(d.matchedCustomers,500);assert.equal(d.balances.loanPrincipal,50000000n);assert.equal(d.balances.due,2500000n);assert.equal(d.progress.cashAllocated,2500000n);
 assert.equal(dashboardPage(d,20).customers.length,25);const afterView=performance.now();
 const proof=await ledgerHashProof(owner,stream,wires,b.entries());assert.equal(proof.revision,2000);assert.equal(proof.journalEntries,1500);
 assert.throws(()=>b.commit([profile(501)],b.revision),/BUSINESS_LIMIT/);assert.equal(b.revision,2000n);
 t.diagnostic('fixture '+Math.round(afterFixture-start)+'ms, replay '+Math.round(afterRestore-afterFixture)+'ms, projection '+Math.round(afterView-afterRestore)+'ms, proof '+Math.round(performance.now()-afterView)+'ms; synthetic on execution host, not physical device SLA');
});
