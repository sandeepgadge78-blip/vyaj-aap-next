// Phase 06 batch 2: ledger मधून read-only view; नवीन आर्थिक व्यवहार तयार होत नाहीत.
import {calendarDay,money} from '../../../dist/finance/core.js';
const day=v=>{calendarDay(v);return v;};
function shift(date,delta){return new Date((calendarDay(date)+delta)*86400000).toISOString().slice(0,10);}
function monthRange(ym){if(typeof ym!=='string'||!/^\d{4}-\d{2}$/.test(ym))throw new Error('VIEW_MONTH');const first=day(ym+'-01');const [y,m]=ym.split('-').map(Number);return [first,new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)];}
function category(c){
  if(c.kind==='convert-account')return 'udhaari-convert';
  if(c.kind==='open-account')return c.event.kind==='open-loan'?'loan-open':'udhaari-open';
  if(c.kind!=='finance')return c.kind;
  const e=c.event;
  if(e.kind==='collect')return 'loan-'+e.command.kind;
  if(e.kind==='udhaari')return 'udhaari-'+e.command.kind;
  return e.kind;
}
function accountId(c){if(c.kind==='convert-account')return c.event.source;return c.kind==='open-account'||c.kind==='finance'?(c.event.loan??c.event.command?.account??null):c.account??null;}
function cash(e){let incoming=0n,outgoing=0n;for(const p of e?.postings??[]){if(p.account==='cash'||p.account==='bank'){incoming=money(incoming+p.debit);outgoing=money(outgoing+p.credit);}}
  return {incoming,outgoing,net:money(incoming-outgoing)};}
function rows(ledger,from,to){
  day(from);day(to);if(from>to)throw new Error('VIEW_RANGE');
  const entries=new Map(ledger.entries().map(e=>[e.id,e]));
  return ledger.history().filter(c=>c.date>=from&&c.date<=to).map(c=>{
    const journal=entries.get(c.id);
    const amount=c.event?.kind==='convert-udhaari'?c.event.amount:c.event?.kind==='collect'?c.event.command.amount??null:c.event?.kind==='udhaari'?c.event.command.amount:c.event?.kind==='open-loan'?c.event.principal:null;
    return Object.freeze({id:c.id,date:c.date,category:category(c),account:accountId(c),relatedAccount:c.kind==='convert-account'?c.event.loan:null,amount,financial:!!journal,
      ...cash(journal),postings:Object.freeze(journal?.postings??[])});
  });
}
export function activityView(ledger,from,to,{account,category:cat}={}){
  if(account!==undefined&&typeof account!=='string'||cat!==undefined&&typeof cat!=='string')throw new Error('VIEW_FILTER');
  const selected=rows(ledger,from,to).filter(r=>(account===undefined||(r.account===account||r.relatedAccount===account))&&(cat===undefined||r.category===cat));
  let incoming=0n,outgoing=0n;for(const r of selected){incoming=money(incoming+r.incoming);outgoing=money(outgoing+r.outgoing);}
  return Object.freeze({from,to,rows:Object.freeze(selected),incoming,outgoing,net:money(incoming-outgoing)});
}
export function dayView(ledger,date,filters){day(date);return activityView(ledger,date,date,filters);}
export function monthNotes(ledger,ym){
  const [from,to]=monthRange(ym),all=activityView(ledger,from,to);
  const buckets={newAccounts:[],principalAndCompound:[],interestAndOther:[],udhaari:[],metadata:[]};
  for(const r of all.rows){
    if(r.category.startsWith('udhaari-'))buckets.udhaari.push(r);
    else if(r.category==='loan-open')buckets.newAccounts.push(r);
    else if(['loan-disburse','loan-compound'].includes(r.category)||r.postings.some(p=>/^L:[^:]+:principal$/.test(p.account)))buckets.principalAndCompound.push(r);
    else if(r.financial||r.category==='assess'||r.category==='terms'||r.category==='lock')buckets.interestAndOther.push(r);
    else buckets.metadata.push(r);
  }
  return Object.freeze({...all,buckets:Object.freeze(Object.fromEntries(Object.entries(buckets).map(([k,v])=>[k,Object.freeze(v)])))});
}
export function passbook(ledger,account,from,to,{part='all'}={}){
  if(!['all','principal','interest','wallet'].includes(part))throw new Error('VIEW_PART');
  day(from);day(to);ledger.account(account,to.slice(0,7));
  const all=activityView(ledger,from,to,{account});
  const selected=all.rows.filter(r=>r.financial&&(part==='all'||r.postings.some(p=>p.account==='L:'+account+':'+part||(part==='principal'&&p.account==='ud:'+account))));
  return Object.freeze({...all,rows:Object.freeze(selected),incoming:selected.reduce((s,r)=>money(s+r.incoming),0n),
    outgoing:selected.reduce((s,r)=>money(s+r.outgoing),0n),net:selected.reduce((s,r)=>money(s+r.net),0n)});
}
export function receiptPreview(ledger,txId){
  const e=ledger.history().find(c=>c.id===txId);if(!e)throw new Error('RECEIPT_UNKNOWN');
  if(e.kind!=='finance'||!(e.event.kind==='collect'&&e.event.command.kind==='payment'||e.event.kind==='udhaari'&&e.event.command.kind==='repay'))throw new Error('RECEIPT_NOT_PAYMENT');
  const row=rows(ledger,e.date,e.date).find(r=>r.id===txId),command=e.event.command;
  if(!row?.financial||row.incoming!==command.amount||row.outgoing!==0n)throw new Error('RECEIPT_RECONCILIATION');
  return Object.freeze({transactionId:txId,date:e.date,account:row.account,received:row.incoming,medium:command.medium,
    allocation:command.split??null,advance:command.advance??0n});
}
// दुरुस्तीपूर्वी मूळ receipt आणि नंतरचे अवलंबित व्यवहार; कोणतीही write नाही.
export function receiptCorrectionPreview(ledger,txId){
  const receipt=receiptPreview(ledger,txId),history=ledger.history();
  const index=history.findIndex(c=>c.id===txId);
  const subsequent=history.slice(index+1);
  const lockedThrough=history.filter(c=>c.kind==='finance'&&c.event.kind==='lock').at(-1)?.event.through??null;
  const journal=ledger.entries().find(e=>e.id===txId);
  const related=subsequent.filter(c=>accountId(c)===receipt.account||
    (c.kind==='convert-account'&&c.event.loan===receipt.account));
  // चुकीची receipt आणि प्रत्यक्ष पैसे परत देणे यांचा फरक मंजूर धोरणाशिवाय ठरवू नका.
  return Object.freeze({receipt,originalPostings:journal.postings,lockedThrough,
    sourceMonthLocked:lockedThrough!==null&&receipt.date.slice(0,7)<=lockedThrough,
    laterAccountEvents:Object.freeze(related.map(c=>Object.freeze({id:c.id,date:c.date,category:category(c)}))),
    canCommit:false,reason:'CORRECTION_POLICY_NOT_APPROVED'});
}
// मंजूर 3/1/0 दिवस व तीन IST वेळा. फक्त reminder preview; कोणतीही सूचना पाठवत नाही.
export function reminderPreview(ledger,date){
  day(date);const slots=['10:00','16:00','18:00'];
  return Object.freeze(ledger.promises({status:'pending'}).flatMap(p=>{
    const difference=calendarDay(p.dueDate)-calendarDay(date);
    if(![3,1,0].includes(difference))return [];
    return slots.map(time=>Object.freeze({id:p.id+'-'+date+'-'+time,promise:p.id,date,time,zone:'Asia/Kolkata',privateTitle:'व्याज — स्मरणपत्र',dueDate:p.dueDate}));
  }));
}
export function rescheduleDate(date,days){if(days!==3&&days!==7)throw new Error('PROMISE_RESCHEDULE');return day(shift(date,days));}
export function formatPaise(amount){
  money(amount);const neg=amount<0n?'-':'';const a=amount<0n?-amount:amount;return neg+(a/100n).toString()+'.'+(a%100n).toString().padStart(2,'0');
}
function csvCell(v){let s=String(v??'');if(/^[\s\uFEFF]*[=+@-]/u.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
export function activityCsv(view){
  if(!Array.isArray(view?.rows))throw new Error('VIEW_ROWS');
  const header=['Date','Transaction ID','Account','Category','In (INR)','Out (INR)','Net (INR)','Related account'];
  return [header.map(csvCell).join(','),...view.rows.map(r=>[...[r.date,r.id,r.account,r.category].map(csvCell),formatPaise(r.incoming),formatPaise(r.outgoing),formatPaise(r.net),csvCell(r.relatedAccount)].join(','))].join('\r\n');
}
