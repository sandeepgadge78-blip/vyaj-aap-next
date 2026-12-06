import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BusinessLedger} from '../../packages/accounts/src/business-ledger.mjs';
import {activityExplorer} from '../../packages/accounts/src/business-views.mjs';
import {presentationPreferences} from '../../packages/accounts/src/preferences.mjs';
const owner='demo',date='2026-12-05',base=(id,kind)=>({owner,id,date,kind});
const entry=(id,classification='expense',medium='cash',amount=12345n)=>({...base(id,'cashbook-entry'),classification,medium,amount,note:'synthetic entry'});
const correction=id=>({...base('reverse','cashbook-correction'),target:id,reason:'entry-error-no-funds-moved'});
const settings={...base('settings','business-profile'),profile:{name:'Sample',address:'Synthetic address',selfWaNumber:'919999999999',upiId:'sample@example',logo:null}};
test('expense and both transfer directions post once, exactly; internal transfers are not external income',()=>{
 const b=new BusinessLedger(owner);
 b.commit([entry('e'),entry('t','transfer','cash'),entry('b','transfer','bank',345n)],0n);
 const r=b.report(date,date),v=activityExplorer(b,{date});
 assert.equal(r.expense,12345n);assert.equal(r.netLiquid,-12345n);assert.equal(r.trialDebit,r.trialCredit);
 assert.equal(v.all.actualIncoming,0n);assert.equal(v.all.actualOutgoing,12345n);assert.equal(v.all.incoming,12690n);
 assert.equal(b.commit([entry('e')],0n).duplicates,1);
 assert.deepEqual(BusinessLedger.restore(owner,b.snapshot()).cashbookEntries(),b.cashbookEntries());
});
test('cashbook invalid entries, reversal bypass, dependencies, and lock fail atomically',()=>{
 const b=new BusinessLedger(owner);
 for(const c of [entry('e','income'),entry('e','expense','upi'),entry('e','expense','cash',0n),entry('e','expense','cash',-1n),{...entry('e'),note:''},{...entry('e'),owner:'foreign'}]){
  assert.throws(()=>b.commit([c],0n));assert.equal(b.revision,0n);
 }
 b.commit([entry('e'),entry('t','transfer')],0n);
 assert.throws(()=>b.commit([correction('e')],2n),/DEPENDENCY/);
 assert.throws(()=>b.commit([{...base('bypass','finance'),event:{id:'bypass',date,kind:'reverse-manual',target:'t'}}],2n),/CORRECTION_REQUIRED/);
 assert.throws(()=>b.commit([{...correction('t'),date:'2026-12-06'}],2n),/DEPENDENCY/);
 b.commit([correction('t')],2n);
 assert.equal(b.cashbookEntries()[1].correctedBy,'reverse');
 assert.equal(activityExplorer(b,{date}).all.actualOutgoing,12345n);
 assert.equal(b.report(date,date).netLiquid,-12345n);
 assert.throws(()=>b.commit([{...correction('t'),id:'again'}],3n),/DEPENDENCY/);
 b.commit([{...base('lock','finance'),date:'2027-01-01',event:{id:'lock',date:'2027-01-01',kind:'lock',through:'2026-12'}}],3n);
 assert.throws(()=>b.commit([entry('new')],4n),/BUSINESS_DATE_ORDER|MONTH_LOCKED/);
});
test('business profile replay is owner-bound and validates payee, phone, logo and unknown fields',()=>{
 const b=new BusinessLedger(owner);assert.equal(b.businessProfile().upiId,'');
 for(const p of [{...settings.profile,upiId:'bad'},{...settings.profile,selfWaNumber:'0000000'}, {...settings.profile,name:''},{...settings.profile,pin:'123456'},{...settings.profile,logo:{name:'x',mime:'image/svg+xml',content:'AAAA'}}]){
  assert.throws(()=>b.commit([{...settings,profile:p}],0n));assert.equal(b.revision,0n);
 }
 const logo={name:'sample.png',mime:'image/png',content:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP3sAAAAASUVORK5CYII='};
 const configured={...settings,profile:{...settings.profile,logo}};
 b.commit([configured],0n);
 assert.deepEqual(b.businessProfile(),configured.profile);
 assert.deepEqual(BusinessLedger.restore(owner,b.snapshot()).businessProfile(),configured.profile);
 assert.equal(b.viewAt('2026-12-04').businessProfile().name,'');
 assert.throws(()=>BusinessLedger.restore('other',b.snapshot()),/OWNER/);
 assert.equal(b.report(date,date).netLiquid,0n);
});
test('legacy preferences default to full presentation; valid modes cannot change security policy',()=>{
 assert.equal(presentationPreferences({theme:'light'}).mode,'enterprise360');
 assert.equal(presentationPreferences({mode:'simple'}).mode,'simple');
 assert.throws(()=>presentationPreferences({mode:'unlocked'}),/PREFERENCES_VALUE/);
 assert.throws(()=>presentationPreferences({mode:'pro',disablePin:true}),/PREFERENCES_FIELDS/);
});
