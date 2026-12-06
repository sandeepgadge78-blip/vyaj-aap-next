import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BusinessLedger} from '../../packages/accounts/src/business-ledger.mjs';
import {notificationCentre,messageQueue,dailyClosingSummary,privateTestNotice,istClock,startReminderPolling} from '../../packages/accounts/src/notifications.mjs';
import {parseRate} from '../../dist/finance/core.js';
const owner='demo',date='2026-12-05';
const base=(id,kind,d=date)=>({owner,id,kind,date:d});
const profile=(id='p',mobile='0000000001')=>({...base(id,'profile'),event:{owner,id,date,kind:'create',profile:{id:'c',role:'customer',name:'Synthetic',mobile,jobType:'govt',companyDept:'',retirementDate:'',note:'Private note',guarantorText:'Secret',extraGuarantorsText:''}}});
const open={...base('o','open-account'),customer:'c',label:'Loan',event:{id:'o',date,kind:'open-loan',loan:'l',principal:100000n,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:false}};
const promise=(id='pr',dueDate='2026-12-08',kind='promise-create',d=date)=>({...base(id,kind,d),promise:'promise',account:'l',dueDate,note:'Do not disclose'});
const finance=(id,kind,fields,d=date)=>({...base(id,'finance',d),event:{id,date:d,kind,...fields}});
const pay=finance('pay','collect',{loan:'l',effectiveMonth:null,command:{id:'pay',date,kind:'payment',amount:1000n,medium:'upi',split:{principal:0n,dues:[]},advance:1000n}});
const commit=(b,...events)=>b.commit(events,b.revision);
const seed=(mobile='0000000001')=>{const b=new BusinessLedger(owner);commit(b,profile('p',mobile),open,promise(),pay);return b;};
const centre=(b,time='16:00',d=date)=>notificationCentre(b,{date:d,time});
const mark=(id,r,time='16:00',status='acknowledged',d=date)=>({...base(id,'notice-mark',d),promise:r.promise,generation:r.generation,slotDate:r.date,slotTime:r.time,time,status});
const mmark=(id,d,status='confirmed')=>({...base(id,'message-mark'),messageType:d.type,target:d.target,generation:d.generation,contactGeneration:d.contactGeneration,status});
test('approved 3/1/0 IST schedule, due vs upcoming, offline catch-up and private text',()=>{
 const b=seed(),n=centre(b);
 assert.equal(n.dueCount,2);assert.equal(n.upcomingCount,7);assert.equal(n.slots.length,9);
 assert.deepEqual(n.slots.filter(x=>x.date===date).map(x=>x.time),['10:00','16:00','18:00']);
 assert.equal(centre(b,'09:59').dueCount,0);assert.equal(centre(b,'18:00').dueCount,3);
 assert.equal(centre(b,'18:00','2026-12-09').dueCount,9);assert.equal(centre(b,'18:00','2026-12-09').overdue[0].daysLate,1);
 assert(!JSON.stringify(privateTestNotice()).includes('Synthetic'));assert.equal(privateTestNotice().delivered,false);
});
test('notice mark idempotent, rejects future and duplicate slots, restores history, suppresses stale generation',()=>{
 const b=seed(),[first,second,third]=centre(b).slots;
 assert.throws(()=>commit(b,mark('future',third)),/NOTICE_STALE_OR_FUTURE/);
 commit(b,mark('ack',first));assert.equal(centre(b).dueCount,1);assert.equal(centre(b).history.length,1);
 assert.equal(b.commit([mark('ack',first)],0n).duplicates,1);assert.throws(()=>commit(b,mark('again',first)),/NOTICE_ALREADY_MARKED/);
 assert.throws(()=>commit(b,mark('rewind',second,'15:00')),/NOTICE_STALE_OR_FUTURE|NOTICE_CLOCK_REWIND/);
 commit(b,mark('dismiss',second,'16:00','dismissed'));const d=centre(b);
 assert.equal(d.dueCount,0);assert.equal(d.history.length,2);
 assert.deepEqual(centre(BusinessLedger.restore(owner,b.snapshot())),d);
 commit(b,promise('edit','2026-12-10','promise-edit'));assert.equal(centre(b).slots.length,9);assert.equal(centre(b).dueCount,0);
 assert.throws(()=>commit(b,mark('stale',third,'18:00')),/NOTICE_STALE_OR_FUTURE/);
 commit(b,{...base('done','promise-complete'),promise:'promise'});assert.equal(centre(b).slots.length,0);assert.equal(centre(b).history.length,2);
});
test('promise reopened after elapsed slots does not resurrect old notifications',()=>{
 const b=seed();commit(b,{...base('done','promise-complete'),promise:'promise'});
 commit(b,{...base('reopen','promise-reopen','2026-12-08'),promise:'promise'});
 const n=centre(b,'16:00','2026-12-08');assert.equal(n.slots.length,3);assert(n.slots.every(x=>x.generation==='reopen'&&x.date==='2026-12-08'));
});
test('manual message drafts, next/reset, contact change invalidates previous confirmation, no private note',()=>{
 const b=seed(),q=messageQueue(b);assert.equal(q.pending,2);assert.equal(q.next.type,'promise');
 const r=q.drafts.find(x=>x.type==='receipt');assert.match(r.body,/10\.00/);assert.equal(r.deliveryVerified,false);
 assert(!JSON.stringify(q).includes('Private note'));assert(!JSON.stringify(q).includes('Do not disclose'));
 commit(b,mmark('confirm',r));assert.equal(messageQueue(b).pending,1);assert.equal(messageQueue(b,{status:'confirmed'}).drafts[0].target,'pay');
 assert.throws(()=>commit(b,mmark('again',r)),/MESSAGE_ALREADY_MARKED/);
 commit(b,mmark('reset',r,'pending'));assert.equal(messageQueue(b).pending,2);
 const fields=Object.fromEntries(Object.entries(profile().event.profile).filter(([k])=>!['id','role'].includes(k)));
 commit(b,{...base('new-contact','profile'),event:{owner,id:'new-contact',date,kind:'edit',target:'c',fields:{...fields,mobile:'0000000002'}}});
 assert.throws(()=>commit(b,mmark('stale',r)),/MESSAGE_STALE/);
 assert(messageQueue(b).drafts.every(x=>x.recipient==='0000000002'));
 assert.deepEqual(messageQueue(BusinessLedger.restore(owner,b.snapshot())),messageQueue(b));
});
test('voided receipts and completed promises never remain sendable; missing phone omitted',()=>{
 const b=seed();commit(b,finance('void','void-payment',{loan:'l',target:'pay',reason:'entry-error-no-funds-received'}));
 assert.equal(messageQueue(b,{type:'receipt'}).drafts.length,0);
 commit(b,{...base('complete','promise-complete'),promise:'promise'});assert.equal(messageQueue(b).drafts.length,0);
 assert.equal(messageQueue(seed('')).drafts.length,0);
 const d=dailyClosingSummary(b,date);assert.equal(d.actualIncoming,0n);assert.equal(d.correctionNet,-1000n);assert.equal(d.automaticSend,false);
});
test('IST date rollover and foreground poller stop on lock, no overlapping reads or late callbacks',async()=>{
 assert.deepEqual(istClock(Date.UTC(2026,11,4,20,30)),{date:'2026-12-05',time:'02:00'});
 let next,updates=0,failed=0,reads=0;
 const p=startReminderPolling({now:()=>({date,time:'16:00'}),read:async()=>{if(++reads===2)throw new Error('SESSION_DENIED');return {};},
  onUpdate:()=>updates++,onError:()=>failed++,schedule:fn=>{next=fn;return 1;},cancel:()=>{}});
 await Promise.resolve();assert.equal(updates,1);await next();assert.equal(p.stopped,true);assert.equal(failed,1);assert.equal(reads,2);
 let resolve,late=0;
 const stopped=startReminderPolling({now:()=>({date,time:'16:00'}),read:()=>new Promise(r=>{resolve=r;}),onUpdate:()=>late++,onError:()=>{},schedule:()=>1,cancel:()=>{}});
 stopped.stop();resolve({});await Promise.resolve();assert.equal(late,0);
});
