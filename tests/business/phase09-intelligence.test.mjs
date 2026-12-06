import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BusinessLedger} from '../../packages/accounts/src/business-ledger.mjs';
import {portfolioReview,reviewPaymentDraft,reviewDraftBatch,draftCandidates,universalSearch,startLocalSpeech} from '../../packages/intelligence/src/readonly-tools.mjs';
import {guardianQuality} from '../../packages/guardian/src/diagnostics.mjs';
import {parseRate} from '../../dist/finance/core.js';
const owner='demo',dec='2026-12-01',jan='2027-01-01';
const base=(id,kind,date=dec)=>({owner,id,kind,date});
const profile=(id,target,mobile='0000000001')=>({...base(id,'profile'),event:{owner,id,date:dec,kind:'create',profile:{id:target,role:'customer',name:'private '+target,mobile,jobType:'',companyDept:'',retirementDate:'',note:'private',guarantorText:'',extraGuarantorsText:''}}});
const assess=(id,date)=>({...base(id,'finance',date),event:{id,date,kind:'assess',loan:'l'}});
function seed(){
 const b=new BusinessLedger(owner);b.commit([profile('p','c'),profile('p2','c2'),profile('p3','c3',''),
 {...base('o','open-account'),customer:'c',label:'private loan',event:{id:'o',date:dec,kind:'open-loan',loan:'l',principal:100000n,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:false}},
 {...base('u','open-account'),customer:'c2',label:'private udhaari',event:{id:'u',date:dec,kind:'udhaari',command:{id:'u',date:dec,kind:'open',account:'ud',amount:5000n,medium:'cash'}}},assess('a',dec),
 {...base('pr','promise-create'),promise:'pr',account:'l',dueDate:'2026-12-15',note:'private'}],0n);return b;
}
test('smart draft exact Marathi and English amount, unknown and ambiguous fields; no receipt or posting',()=>{
 const d=reviewPaymentDraft('voice','रक्कम: १२,३४५.६७ जमा UPI 2026-12-05 UTR: ABC123456');
 assert.equal(d.amount,1234567n);assert.equal(d.direction,'incoming');assert.equal(d.medium,'upi');assert.equal(d.date,'2026-12-05');assert.equal(d.reference,'ABC123456');assert.equal(d.canPost,false);
 assert.equal(reviewPaymentDraft('ocr','amount: 9007199254740993.01').amount,900719925474099301n);
 assert.equal(reviewPaymentDraft('sms','No clear amount, credited and debited').direction,'unknown');
 assert.equal(reviewPaymentDraft('ocr','unreadable').amount,null);
 for(const t of ['INR 5 credited balance INR 10','Rs 1,23.00','₹2.123','₹0','₹1  ₹2','₹5 on 2026-02-30'])assert.throws(()=>reviewPaymentDraft('sms',t));
 assert.throws(()=>reviewPaymentDraft('voice','x'.repeat(4001)));
});
test('UPI request URI never indicates payment success and unsafe or duplicate parameters rejected',()=>{
 const d=reviewPaymentDraft('upi','upi://pay?pa=demo%40bank&am=123.45&cu=INR&tr=ABC123');
 assert.equal(d.amount,12345n);assert(d.request);assert(!d.verified);assert(!d.canPost);assert.equal(d.direction,'unknown');
 for(const t of ['https://example.com','upi://pay?pa=x@y&am=1&am=2','upi://pay?pa=x@y&cu=USD','upi://pay?pa=invalid','upi://pay?pa=x@y&am=-1','upi://pay?pa=x@y#abc'])assert.throws(()=>reviewPaymentDraft('upi',t));
});
test('ageing uses historical posted assessment, wallet allocation and explicit scenario without double counting',()=>{
 const b=seed();b.commit([assess('a2',jan),{...base('pay','finance',jan),event:{id:'pay',date:jan,kind:'collect',loan:'l',effectiveMonth:null,command:{id:'pay',date:jan,kind:'payment',amount:4000n,medium:'cash',split:{principal:0n,dues:[{month:'2026-12',amount:3000n}]},advance:1000n}}}],b.revision);
 const log=b.snapshot(),v=portfolioReview(b,jan,{scenarioPercent:50,horizon:30});assert.deepEqual(v.buckets,{current:10000n,one:7000n,twoToThree:0n,fourPlus:0n});assert.equal(v.eligible,22000n);assert.equal(v.scenarioAmount,11000n);assert.equal(v.wallet,1000n);assert.equal(v.overdue,1);
 assert.equal(portfolioReview(b,'2026-12-10',{customer:'c'}).due,10000n);assert.equal(portfolioReview(b,'2026-12-10',{customer:'c'}).upcoming,1);
 assert.equal(portfolioReview(b,'2027-04-01').buckets.fourPlus,7000n);assert.equal(portfolioReview(b,'2027-04-01').buckets.twoToThree,10000n);
 assert.throws(()=>portfolioReview(b,jan,{scenarioPercent:101}));assert.throws(()=>portfolioReview(b,jan,{horizon:0}));assert.deepEqual(b.snapshot(),log);
});
test('independent guardian journal account balances and redacted shared-phone hints',()=>{
 const b=seed(),v=guardianQuality(b,dec);assert(v.ok);assert.equal(v.checkedBalances,4);assert.equal(v.sharedPhoneGroups,1);assert.equal(v.missingPhones,1);
 assert(!JSON.stringify(v,(_k,x)=>typeof x==='bigint'?String(x):x).includes('private'));
 const mock={viewAt:()=>({revision:b.revision,entries:()=>b.entries().slice(1),accounts:(...a)=>b.accounts(...a),profiles:(...a)=>b.profiles(...a)})};
 assert.equal(guardianQuality(mock,dec).ok,false);assert(guardianQuality(mock,dec).mismatches>0);
});

test('Marathi spoken amount and exact name/phone candidates, duplicate batch references never select or post',()=>{
 const b=seed();assert.equal(reviewPaymentDraft('voice','private c अडीच हजार रुपये फोनपे जमा').amount,250000n);
 assert.equal(reviewPaymentDraft('voice','१.२५ हजार रुपये रोख जमा').amount,125000n);
 assert.equal(reviewPaymentDraft('voice','private c १२५० रुपये जमा').amount,125000n);
 assert.equal(reviewPaymentDraft('voice','0000000001').amount,null);
 assert.equal(draftCandidates(b,dec,'private c ₹100').filter(x=>x.matched).length,1);
 assert.equal(draftCandidates(b,dec,'0000000001').filter(x=>x.matched).length,2);
 assert.equal(reviewDraftBatch('sms','INR 5 credited UTR ABC123\n\nINR 6 credited UTR ABC456').length,2);
 assert.throws(()=>reviewDraftBatch('sms','INR 5 credited UTR ABC123\n\nINR 6 credited UTR abc123'),/SMART_DUPLICATE_REFERENCE/);
 assert.throws(()=>reviewPaymentDraft('sms','-₹100'));
 const v=portfolioReview(b,dec);assert.equal(v.health.safety,null);assert.equal(v.health.score,null);assert.equal(v.rows[0].repaymentPct,null);
});

test('universal search uses scoped known fields and bounded metadata; no raw profile or document content',()=>{
 const b=seed(),log=b.snapshot(),v=universalSearch(b,dec,'private c');
 assert.equal(v.profiles.total,3);assert.equal(v.accounts.total,2);assert.equal(universalSearch(b,dec,'1000.00').accounts.total,1);
 assert.equal(universalSearch(b,dec,'promise-create').audit.total,1);
 assert.deepEqual(universalSearch(b,dec,'').accounts,{total:0,rows:[]});
 assert.equal(universalSearch(b,'2026-11-30','private').profiles.total,0);
 assert(!Object.hasOwn(v.profiles.rows[0],'note'));assert.deepEqual(b.snapshot(),log);
});
test('local speech adapter never falls back to cloud, handles cancellation without late transcript',async()=>{
 let instance,active=true,output=[],end=[];
 class Local{processLocally=false;static async available(opts){assert.deepEqual(opts,{langs:['mr-IN'],processLocally:true});return 'available';}
  start(){instance=this;assert.equal(this.processLocally,true);assert.equal(this.lang,'mr-IN');}
  abort(){this.aborted=true;}
 }
 const opts={active:()=>active,onText:x=>output.push(x),onEnd:x=>end.push(x)};
 await assert.rejects(startLocalSpeech(class Remote{},'mr-IN',opts),/SMART_LOCAL_VOICE_UNAVAILABLE/);
 const cancel=await startLocalSpeech(Local,'mr-IN',opts);const late=instance.onresult;active=false;cancel();late({results:[[{transcript:'private'}]]});
 assert.deepEqual(output,[]);assert(instance.aborted);assert.deepEqual(end,['cancelled']);
 active=true;await startLocalSpeech(Local,'mr-IN',opts);instance.onresult({results:[[{transcript:'दीड हजार'}]]});assert.deepEqual(output,['दीड हजार']);
 assert(instance.aborted);assert.equal(end.at(-1),'finished');
});
