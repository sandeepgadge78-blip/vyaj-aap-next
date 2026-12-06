import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BusinessLedger} from '../../packages/accounts/src/business-ledger.mjs';
import {dayView,monthNotes,passbook,receiptPreview,receiptCorrectionPreview,reminderPreview,rescheduleDate,activityCsv,formatPaise} from '../../packages/accounts/src/business-views.mjs';
import {parseRate} from '../../dist/finance/core.js';
const owner='demo',date='2026-12-05';
const base=(id,kind,d=date)=>({owner,id,date:d,kind});
const profile=(id,target,role='customer',name='नमुना ग्राहक')=>({...base(id,'profile'),event:{owner,id,date,kind:'create',profile:{id:target,role,name,mobile:'9876543210',jobType:'govt',companyDept:'',retirementDate:'',note:'',guarantorText:'',extraGuarantorsText:''}}});
const open=(id,loan,customer='c1',principal=6500000n)=>({...base(id,'open-account'),customer,label:'नमुना कर्ज',event:{id,date,kind:'open-loan',loan,principal,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:true}});
const ud=(id,account,kind,amount)=>{const event={id,date,kind:'udhaari',command:{id,date,kind,account,amount,medium:'upi'}};return kind==='open'?{...base(id,'open-account'),customer:'c1',label:'उधारी',event}:{...base(id,'finance'),event};};
const finance=(id,kind,fields={},d=date)=>({...base(id,'finance',d),event:{id,date:d,kind,...fields}});
const payment=(id,amount,principal,dues=[],effectiveMonth='2027-01',advance=0n)=>finance(id,'collect',{loan:'l1',effectiveMonth,command:{id,date,kind:'payment',amount,medium:'upi',split:{principal,dues},advance}});
const lifecycle=(id,kind,account='l1',d=date)=>({...base(id,kind,d),account});
const promise=(id,p,kind='promise-create',dueDate='2026-12-08')=>({...base(id,kind),promise:p,account:'l1',dueDate,note:'नमुना'});
const commit=(b,...events)=>b.commit(events,b.revision);
const seed=()=>{const b=new BusinessLedger(owner);commit(b,profile('c','c1'),profile('g','g1','guarantor','नमुना जामीनदार'),open('o','l1'));return b;};

test('atomic profile creation and two loans + udhaari under stable customer',()=>{
 const b=seed();commit(b,open('o2','l2','c1',100000n),ud('u','u1','open',50000n));
 const v=b.customer360('c1','2026-12');assert.equal(v.accounts.length,3);assert.equal(v.accounts[0].original,6500000n);
 assert.equal(b.reconcile().ok,true);assert.equal(b.accounts('2026-12',{type:'udhaari'}).length,1);
});
test('unlinked financial openings, missing customer and cross-domain batch failure leave no mutations',()=>{
 const b=new BusinessLedger(owner),before=b.snapshot();
 assert.throws(()=>commit(b,profile('c','c1'),open('o','l1','missing')),/BUSINESS_CUSTOMER_REQUIRED/);
 assert.deepEqual(b.snapshot(),before);
 assert.throws(()=>commit(b,finance('o','open-loan',{})),/BUSINESS_ACCOUNT_LINK_REQUIRED/);
});
test('exact financial history and original principal remain after reduction',()=>{
 const b=seed();commit(b,finance('a','assess',{loan:'l1'}),payment('p',2000000n,2000000n));
 const now=b.account('l1','2026-12'),next=b.account('l1','2027-01');
 assert.equal(now.original,6500000n);assert.equal(now.principal,4500000n);assert.equal(now.month.interest,650000n);
 assert.equal(next.month.interest,450000n);assert.equal(now.due,650000n);
});
test('account label/profile/guarantee change creates no journal or principal movement',()=>{
 const b=seed(),prior=b.report(date,date);
 commit(b,{...base('r','rename-account'),account:'l1',label:'शाळा'},{...base('l','link-guarantor'),account:'l1',guarantor:'g1'});
 assert.equal(b.account('l1','2026-12').guarantors[0].id,'g1');assert.deepEqual(b.report(date,date),prior);
 assert.equal(b.accounts('2026-12',{query:'शाळा'}).length,1);
 commit(b,{...base('ul','unlink-guarantor'),account:'l1',guarantor:'g1'});
 assert.equal(b.account('l1','2026-12').guarantors.length,0);
});
test('close requires zero balances and no pending promise; recycle/restore immutable',()=>{
 const b=seed();assert.throws(()=>commit(b,lifecycle('c0','close-account')),/BUSINESS_NONZERO/);
 commit(b,promise('p1','p'),payment('p2',6500000n,6500000n,[],'2026-12'));
 assert.throws(()=>commit(b,lifecycle('c0','close-account')),/BUSINESS_PENDING_PROMISE/);
 commit(b,{...base('done','promise-complete'),promise:'p'},lifecycle('close','close-account'),lifecycle('bin','recycle-account'));
 assert.equal(b.account('l1','2026-12').status,'recycled');
 assert.throws(()=>commit(b,payment('blocked',100n,0n,[],null,100n)),/BUSINESS_ACCOUNT_INACTIVE/);
 commit(b,lifecycle('restore','restore-account'),lifecycle('reopen','reopen-account'));
 assert.equal(b.account('l1','2026-12').status,'active');assert.equal(b.account('l1','2026-12').original,6500000n);
});
test('nonzero dues and wallet independently block closure; month lock prevents backdating',()=>{
 const b=seed();commit(b,finance('a','assess',{loan:'l1'}),payment('p',6500100n,6500000n,[],'2027-01',100n));
 assert.throws(()=>commit(b,lifecycle('close','close-account')),/BUSINESS_NONZERO/);
 commit(b,finance('lock','lock',{through:'2026-12'},'2027-01-01'));
 assert.throws(()=>commit(b,lifecycle('cl','close-account')),/BUSINESS_DATE_ORDER|MONTH_LOCKED/);
});
test('owner, global transaction ID, idempotence, stale revisions, canonical restore',()=>{
 const b=seed(),o=open('o','l1');assert.equal(b.commit([o],0n).duplicates,1);
 assert.throws(()=>commit(b,{...o,customer:'other'}),/BUSINESS_ID_CONFLICT/);
 assert.throws(()=>commit(b,{...profile('wrong','cx'),owner:'other'}),/BUSINESS_OWNER/);
 assert.throws(()=>b.commit([open('x','l2')],0n),/BUSINESS_VERSION/);
 const r=BusinessLedger.restore(owner,b.snapshot());assert.deepEqual(r.customer360('c1','2026-12'),b.customer360('c1','2026-12'));
 for(const bad of [[...b.snapshot(),b.snapshot()[0]],[b.snapshot()[0]+' ']])assert.throws(()=>BusinessLedger.restore(owner,bad));
 assert.throws(()=>BusinessLedger.restore('other',b.snapshot()),/BUSINESS_OWNER/);
});
test('udhaari repayment and closure are exact; unsupported conversion stays blocked',()=>{
 const b=seed();commit(b,ud('u','u1','open',100000n),ud('r','u1','repay',25000n));
 assert.equal(b.account('u1','2026-12').principal,75000n);
 assert.throws(()=>commit(b,finance('conv','udhaari',{command:{id:'conv',date,kind:'convert',account:'u1',amount:75000n,destination:'l2'}})),/CONVERSION_NOT_INTEGRATED/);
 assert.throws(()=>commit(b,lifecycle('close','close-account','u1')),/BUSINESS_NONZERO/);
 commit(b,ud('r2','u1','repay',75000n),lifecycle('close','close-account','u1'));
 assert.equal(b.account('u1','2026-12').status,'closed');
});
test('promise edit/complete/reopen/cancel, due filters and reminder schedule',()=>{
 const b=seed();commit(b,promise('p1','p'),promise('p2','p','promise-edit','2026-12-06'));
 assert.equal(b.promises({status:'upcoming',asOf:date}).length,1);
 const reminders=reminderPreview(b,date);assert.deepEqual(reminders.map(r=>r.time),['10:00','16:00','18:00']);
 assert(reminders.every(r=>r.zone==='Asia/Kolkata'&&!Object.hasOwn(r,'note')));
 commit(b,{...base('done','promise-complete'),promise:'p'});assert.equal(reminderPreview(b,date).length,0);
 commit(b,{...base('re','promise-reopen'),promise:'p'});
 assert.equal(b.promises({status:'overdue',asOf:'2026-12-07'}).length,1);
 commit(b,{...base('cancel','promise-cancel'),promise:'p'});assert.equal(b.promises({status:'cancelled'}).length,1);
 assert.equal(rescheduleDate('2028-02-26',3),'2028-02-29');
});
test('daily and monthly activity avoid cash duplication; receipt only represents actual payment',()=>{
 const b=seed();commit(b,finance('a','assess',{loan:'l1'}),payment('p',100000n,0n,[{month:'2026-12',amount:50000n}],null,50000n));
 commit(b,finance('apply','collect',{loan:'l1',effectiveMonth:null,command:{id:'apply',date,kind:'apply',amount:50000n,split:{principal:0n,dues:[{month:'2026-12',amount:50000n}]}}}));
 const view=dayView(b,date);assert.equal(view.incoming,100000n);assert.equal(view.outgoing,6500000n);assert.equal(view.net,-6400000n);
 assert.equal(monthNotes(b,'2026-12').net,view.net);assert.equal(monthNotes(b,'2026-12').buckets.newAccounts.length,1);
 assert.equal(receiptPreview(b,'p').received,100000n);assert.equal(receiptPreview(b,'p').advance,50000n);
 assert.throws(()=>receiptPreview(b,'apply'),/RECEIPT_NOT_PAYMENT/);assert.equal(passbook(b,'l1',date,date,{part:'interest'}).rows.length,3);
});
test('exact CSV/large BigInt formatting, range checks, no formula injection in text fields',()=>{
 const b=seed(),v=dayView(b,date);assert.equal(formatPaise(12345678901234567n),'123456789012345.67');assert.equal(formatPaise(-1n),'-0.01');
 assert.match(activityCsv(v),/65000\.00,-65000\.00/);
 assert.match(activityCsv({rows:[{date:'=evil()',id:'a',account:'b',category:'x',incoming:0n,outgoing:0n,net:0n}]}),/"'=evil\(\)"/);
 assert.throws(()=>dayView(b,'2026-02-30'));assert.throws(()=>monthNotes(b,'2026-13'));
});
test('account view before opening month does not fabricate historic balances',()=>{
 const b=seed();const a=b.account('l1','2026-11');assert.equal(a.principal,null);assert.equal(a.due,null);
});
const convert=(id='conv',amount=75000n,source='u1',loan='l2')=>({...base(id,'convert-account'),label:'Converted',event:{id,date,kind:'convert-udhaari',source,loan,amount,terms:open('x','y').event.terms,compoundEnabled:false}});
test('conversion preserves customer, original udhaari and guarantee; both passbooks link exactly one noncash row',()=>{
 const b=seed();commit(b,ud('u','u1','open',100000n),ud('r','u1','repay',25000n),{...base('g2','link-guarantor'),account:'u1',guarantor:'g1'});
 const before=dayView(b,date);commit(b,convert());
 const a=b.account('u1','2026-12'),l=b.account('l2','2026-12');
 assert.equal(a.original,100000n);assert.equal(a.status,'converted');assert.equal(a.convertedTo,'l2');assert.equal(a.principal,0n);assert.equal(a.guarantors.length,1);
 assert.equal(l.original,75000n);assert.equal(l.principal,75000n);assert.equal(l.convertedFrom,'u1');assert.equal(l.customer,a.customer);assert.equal(l.guarantors.length,0);
 const after=dayView(b,date);assert.equal(after.net,before.net);assert.equal(after.incoming,before.incoming);assert.equal(after.outgoing,before.outgoing);
 assert.equal(after.rows.filter(r=>r.category==='udhaari-convert').length,1);
 for(const account of ['u1','l2'])assert.equal(passbook(b,account,date,date,{part:'principal'}).rows.filter(r=>r.id==='conv').length,1);
 assert.equal(monthNotes(b,'2026-12').buckets.udhaari.filter(r=>r.id==='conv').length,1);
 assert.match(activityCsv(after),/"u1","udhaari-convert",0.00,0.00,0.00,"l2"/);
 assert.throws(()=>receiptPreview(b,'conv'),/RECEIPT_NOT_PAYMENT/);
 assert.equal(b.accounts('2026-12',{status:'converted'}).length,1);
 assert.throws(()=>commit(b,lifecycle('re','reopen-account','u1')),/BUSINESS_STATUS/);
 assert.throws(()=>commit(b,ud('top','u1','topup',1n)),/BUSINESS_ACCOUNT_INACTIVE/);
 assert.deepEqual(BusinessLedger.restore(owner,b.snapshot()).customer360('c1','2026-12'),b.customer360('c1','2026-12'));
});
test('conversion blocks outstanding promises, bad binding, wrong account and partial without mutation',()=>{
 const b=seed();commit(b,ud('u','u1','open',75000n),{...promise('p1','p'),account:'u1'});const before=b.snapshot();
 assert.throws(()=>commit(b,convert()),/BUSINESS_PENDING_PROMISE/);assert.deepEqual(b.snapshot(),before);
 commit(b,{...base('cancel','promise-cancel'),promise:'p'});const ready=b.snapshot();
 assert.throws(()=>commit(b,convert('bad-conv',1n)),/CONVERSION_CONFLICT/);
 assert.throws(()=>commit(b,convert('bad-conv',75000n,'l1')),/BUSINESS_ACCOUNT_TYPE/);
 assert.throws(()=>commit(b,convert('bad-conv',75000n,'u1','l1')),/BUSINESS_ACCOUNT_EXISTS/);
 assert.throws(()=>commit(b,finance('conv','convert-udhaari',convert().event)),/BUSINESS_ACCOUNT_LINK_REQUIRED/);
 assert.deepEqual(b.snapshot(),ready);
 commit(b,convert());assert.equal(b.commit([convert()],0n).duplicates,1);
});
test('correction review preserves exact original receipt, shows later account events and locked source, no write',()=>{
 const b=seed();commit(b,finance('a','assess',{loan:'l1'}),payment('p',10000n,0n,[{month:'2026-12',amount:10000n}],null),payment('p2',10000n,0n,[{month:'2026-12',amount:10000n}],null),finance('lock','lock',{through:'2026-12'},'2027-01-01'));
 const log=b.snapshot(),r=receiptCorrectionPreview(b,'p');
 assert.equal(r.receipt.received,10000n);assert.equal(r.sourceMonthLocked,true);assert.equal(r.canCommit,false);assert.equal(r.laterAccountEvents[0].id,'p2');
 assert.equal(r.originalPostings.reduce((s,p)=>s+p.debit-p.credit,0n),0n);assert.deepEqual(b.snapshot(),log);
 assert.throws(()=>receiptCorrectionPreview(b,'a'),/RECEIPT_NOT_PAYMENT/);
});
const voidReceipt=(id,target='p',loan='l1',d=date)=>finance(id,'void-payment',{loan,target,reason:'entry-error-no-funds-received'},d);
const settle=(id,received,walletApplied=0n,medium='cash',loan='l1',d=date)=>({...base(id,'settle-account',d),event:{id,date:d,kind:'settle-posted',loan,received,walletApplied,medium}});
test('same-day latest receipt void reverses principal, interest, advance and bank exactly without deleting receipt',()=>{
 const b=seed();commit(b,finance('a','assess',{loan:'l1'}));
 const before=b.account('l1','2026-12'),net=b.report(date,date).netLiquid;
 commit(b,payment('p',15000n,5000n,[{month:'2026-12',amount:7000n}],'2027-01',3000n));
 assert.equal(receiptCorrectionPreview(b,'p').canCommit,true);
 commit(b,voidReceipt('v'));assert.deepEqual(b.account('l1','2026-12'),before);assert.equal(b.account('l1','2027-01').month.principal,6500000n);
 assert.equal(b.report(date,date).netLiquid,net);
 assert.equal(receiptPreview(b,'p').status,'voided');assert.equal(receiptPreview(b,'p').voidedBy,'v');
 assert.equal(receiptCorrectionPreview(b,'p').canCommit,false);
 const view=dayView(b,date);assert.equal(view.correctionNet,-15000n);assert.equal(view.actualIncoming,0n);assert.equal(view.actualOutgoing,6500000n);
 assert.equal(b.commit([voidReceipt('v')],0n).duplicates,1);
 assert.throws(()=>commit(b,voidReceipt('v2')),/VOID_DEPENDENCY/);
 assert.deepEqual(BusinessLedger.restore(owner,b.snapshot()).report(date,date),b.report(date,date));
});
test('void rejects wrong reason, account, date and later metadata without mutation',()=>{
 const b=seed();commit(b,payment('p',500n,0n,[],null,500n));const log=b.snapshot();
 assert.throws(()=>commit(b,finance('v','void-payment',{loan:'l1',target:'p',reason:'refund'})),/VOID_DEPENDENCY/);
 assert.throws(()=>commit(b,voidReceipt('v','p','l1','2026-12-06')),/VOID_TARGET/);
 assert.deepEqual(b.snapshot(),log);
 commit(b,{...base('rename','rename-account'),account:'l1',label:'new'});
 assert.throws(()=>commit(b,voidReceipt('v')),/BUSINESS_VOID_DEPENDENCY/);
});
test('full posted settlement derives actual dues and wallet, closes atomically and preserves original/historical terms',()=>{
 const b=seed();assert.equal(b.settlement('l1',date).reason,'UNASSESSED_MONTHS');
 commit(b,finance('a','assess',{loan:'l1'}),payment('p',50000n,0n,[],null,50000n));
 const q=b.settlement('l1',date);assert.equal(q.canSettle,true);assert.equal(q.gross,7150000n);assert.equal(q.received,7100000n);assert.equal(q.walletApplied,50000n);
 const log=b.snapshot();assert.throws(()=>commit(b,settle('s',q.received-1n,q.walletApplied)),/SETTLEMENT_BALANCE/);assert.deepEqual(b.snapshot(),log);
 commit(b,settle('s',q.received,q.walletApplied,'bank'));
 const a=b.account('l1','2026-12');assert.equal(a.status,'closed');assert.equal(a.principal,0n);assert.equal(a.due,0n);assert.equal(a.wallet,0n);assert.equal(a.original,6500000n);assert.equal(a.month.principal,6500000n);
 assert.equal(b.account('l1','2027-01').month.principal,0n);
 assert.equal(receiptPreview(b,'s').received,q.received);assert.equal(receiptPreview(b,'s').walletApplied,50000n);
 assert.equal(dayView(b,date).incoming,7150000n);
 assert.throws(()=>commit(b,lifecycle('re','reopen-account')),/SETTLED_REOPEN_POLICY/);
 assert.equal(b.commit([settle('s',q.received,q.walletApplied,'bank')],0n).duplicates,1);
 assert.deepEqual(BusinessLedger.restore(owner,b.snapshot()).account('l1','2027-01'),b.account('l1','2027-01'));
});
test('settlement refuses missing months, pending promise, wallet surplus, direct finance bypass, and supports wallet-only',()=>{
 const b=seed();commit(b,finance('a','assess',{loan:'l1'}),promise('pp','pr'));
 assert.equal(b.settlement('l1',date).reason,'BUSINESS_PENDING_PROMISE');
 assert.throws(()=>commit(b,settle('s',7150000n)),/BUSINESS_PENDING_PROMISE/);
 commit(b,{...base('cancel','promise-cancel'),promise:'pr'},payment('p',7150001n,0n,[],null,7150001n));
 assert.equal(b.settlement('l1',date).reason,'WALLET_SURPLUS');
 assert.equal(b.settlement('l1','2027-02-01').missingMonths.length,2);
 commit(b,finance('refund','collect',{loan:'l1',effectiveMonth:null,command:{id:'refund',date,kind:'refund',amount:1n,medium:'cash'}}));
 assert.throws(()=>commit(b,finance('bad','settle-posted',{loan:'l1',received:0n,walletApplied:7150000n,medium:'none'})),/BUSINESS_ACCOUNT_LINK_REQUIRED/);
 commit(b,settle('s',0n,7150000n,'none'));assert.equal(dayView(b,date).rows.find(r=>r.id==='s').incoming,0n);
 assert.throws(()=>receiptPreview(b,'s'),/RECEIPT_NOT_PAYMENT/);
});
