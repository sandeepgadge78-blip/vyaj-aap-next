import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BusinessLedger} from '../../packages/accounts/src/business-ledger.mjs';
import {activityExplorer,activityCsv,shiftActivityDate} from '../../packages/accounts/src/business-views.mjs';
import {parseRate} from '../../dist/finance/core.js';
const owner='demo',date='2026-12-05';
const base=(id,kind,d=date)=>({owner,id,kind,date:d});
const profile=(id,customer,name)=>({...base(id,'profile'),event:{owner,id,date,kind:'create',profile:{id:customer,role:'customer',name,mobile:'',jobType:'govt',companyDept:'',retirementDate:'',note:'',guarantorText:'',extraGuarantorsText:''}}});
const loan=(id,customer,account,principal)=>({...base(id,'open-account'),customer,label:'loan '+account,event:{id,date,kind:'open-loan',loan:account,principal,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:false}});
const finance=(id,kind,fields,d=date)=>({...base(id,'finance',d),event:{id,date:d,kind,...fields}});
const pay=finance('pay','collect',{loan:'l',effectiveMonth:null,command:{id:'pay',date,kind:'payment',amount:1000n,medium:'upi',split:{principal:0n,dues:[]},advance:1000n}});
function seed(){const b=new BusinessLedger(owner);b.commit([profile('p','c','किरण'),profile('q','d','मीरा'),loan('o','c','l',4500000n),loan('o2','d','l2',100000n),finance('a','assess',{loan:'l'}),pay],0n);return b;}
test('day and month global totals independent of search, exact liquid reconciliation, unique groups and drill-down',()=>{
 const b=seed(),v=activityExplorer(b,{date}),m=activityExplorer(b,{month:'2026-12'});
 assert.equal(v.all.incoming,1000n);assert.equal(v.all.outgoing,4600000n);assert.equal(v.all.net,-4599000n);
 assert.equal(v.liquid.find(x=>x.id==='bank').closing,1000n);
 assert.equal(v.trialBalanced,true);assert.equal(v.bankStatementVerified,false);
 assert.equal(Object.values(m.counts).reduce((a,x)=>a+x,0),m.all.rows.length);
 const f=activityExplorer(b,{month:'2026-12',query:'Kiran',bucket:'newAccounts'});
 assert.equal(f.filtered.rows.length,1);assert.equal(f.filtered.rows[0].account,'l');assert.deepEqual(f.all,m.all);
 assert.match(activityCsv(f.filtered),/45000\.00/);assert(!activityCsv(f.filtered).includes('o2'));
 assert.equal(activityExplorer(b,{date,flow:'in'}).filtered.rows.length,1);
 assert.equal(activityExplorer(b,{date,flow:'noncash'}).filtered.rows.length,1);
});
test('correction is not real cash; historical name and new metadata do not leak into older day',()=>{
 const b=seed();b.commit([finance('void','void-payment',{loan:'l',target:'pay',reason:'entry-error-no-funds-received'})],b.revision);
 const v=activityExplorer(b,{date,flow:'correction'});assert.equal(v.filtered.rows.length,2);assert.equal(v.all.actualIncoming,0n);assert.equal(v.filtered.actualIncoming,0n);assert.equal(v.filtered.net,0n);
 assert.equal(activityExplorer(b,{date,flow:'in'}).filtered.rows.length,0);
 const fields=Object.fromEntries(Object.entries(b.profiles({query:'किरण'})[0]).filter(([k])=>!['id','role'].includes(k)));
 const d='2027-01-01';b.commit([{...base('rename','profile',d),event:{owner,id:'rename',date:d,kind:'edit',target:'c',fields:{...fields,name:'Future name'}}}],b.revision);
 assert.equal(activityExplorer(b,{date,query:'Future name'}).filtered.rows.length,0);
 assert(activityExplorer(b,{date,query:'किरण'}).filtered.rows.length>0);
 assert.equal(activityExplorer(b,{date:'2026-12-04'}).all.rows.length,0);
 assert.equal(shiftActivityDate('2024-02-28',1),'2024-02-29');
 assert.throws(()=>activityExplorer(b,{date,month:'2026-12'}),/EXPLORER_RANGE/);
 assert.throws(()=>activityExplorer(b,{date,flow:'bad'}),/EXPLORER_FILTER/);
});
