// Phase 06 batch 2: ledger मधून read-only view; नवीन आर्थिक व्यवहार तयार होत नाहीत.
import {calendarDay,money} from '../../../dist/finance/core.js';
const day=v=>{calendarDay(v);return v;};
function shift(date,delta){return new Date((calendarDay(date)+delta)*86400000).toISOString().slice(0,10);}
function monthRange(ym){if(typeof ym!=='string'||!/^\d{4}-\d{2}$/.test(ym))throw new Error('VIEW_MONTH');const first=day(ym+'-01');const [y,m]=ym.split('-').map(Number);return [first,new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)];}
function category(c){
  if(c.kind==='cashbook-entry')return 'cashbook-'+c.classification;
  if(c.kind==='convert-account')return 'udhaari-convert';
  if(c.kind==='settle-account')return 'loan-settlement';
  if(c.kind==='open-account')return c.event.kind==='open-loan'?'loan-open':'udhaari-open';
  if(c.kind!=='finance')return c.kind;
  const e=c.event;
  if(e.kind==='collect')return 'loan-'+e.command.kind;
  if(e.kind==='udhaari')return 'udhaari-'+e.command.kind;
  return e.kind;
}
function accountId(c){if(c.kind==='convert-account')return c.event.source;return ['open-account','finance','settle-account'].includes(c.kind)?(c.event.loan??c.event.command?.account??null):c.account??null;}
function cash(e){let incoming=0n,outgoing=0n;for(const p of e?.postings??[]){if(p.account==='cash'||p.account==='bank'){incoming=money(incoming+p.debit);outgoing=money(outgoing+p.credit);}}
  return {incoming,outgoing,net:money(incoming-outgoing)};}
function rows(ledger,from,to){
  day(from);day(to);if(from>to)throw new Error('VIEW_RANGE');
  const entries=new Map(ledger.entries().map(e=>[e.id,e]));
  return ledger.history().filter(c=>c.date>=from&&c.date<=to).map(c=>{
    const journal=entries.get(c.id);
    const amount=c.kind==='cashbook-entry'?c.amount:c.event?.kind==='settle-posted'?c.event.received:c.event?.kind==='convert-udhaari'?c.event.amount:c.event?.kind==='collect'?c.event.command.amount??null:c.event?.kind==='udhaari'?c.event.command.amount:c.event?.kind==='open-loan'?c.event.principal:null;
    return Object.freeze({id:c.id,date:c.date,category:category(c),account:accountId(c),relatedAccount:c.kind==='convert-account'?c.event.loan:null,amount,financial:!!journal,
      correction:c.kind==='cashbook-correction'||c.event?.kind==='void-payment',target:c.kind==='cashbook-correction'?c.target:c.event?.kind==='void-payment'?c.event.target:null,internalTransfer:c.kind==='cashbook-entry'&&c.classification==='transfer',...cash(journal),postings:Object.freeze(journal?.postings??[])});
  });
}
export function activityView(ledger,from,to,{account,category:cat}={}){
  if(account!==undefined&&typeof account!=='string'||cat!==undefined&&typeof cat!=='string')throw new Error('VIEW_FILTER');
  const selected=rows(ledger,from,to).filter(r=>(account===undefined||(r.account===account||r.relatedAccount===account))&&(cat===undefined||r.category===cat));
  return summarize(ledger,from,to,selected);
}
function summarize(ledger,from,to,selected){
  let incoming=0n,outgoing=0n;for(const r of selected){incoming=money(incoming+r.incoming);outgoing=money(outgoing+r.outgoing);}
  const correctionNet=selected.reduce((s,r)=>money(s+(r.correction?r.net:0n)),0n);
  const correctedIds=new Set(ledger.history().filter(c=>c.kind==='cashbook-correction'||c.event?.kind==='void-payment').map(c=>c.target??c.event.target));
  const physical=selected.filter(r=>!r.correction&&!r.internalTransfer&&!correctedIds.has(r.id));
  return Object.freeze({from,to,rows:Object.freeze(selected),incoming,outgoing,net:money(incoming-outgoing),correctionNet,
    actualIncoming:physical.reduce((s,r)=>money(s+r.incoming),0n),actualOutgoing:physical.reduce((s,r)=>money(s+r.outgoing),0n)});
}
export function dayView(ledger,date,filters){day(date);return activityView(ledger,date,date,filters);}
function bucketOf(r){
  if(r.category.startsWith('udhaari-'))return 'udhaari';
  if(r.category==='loan-open')return 'newAccounts';
  if(['loan-disburse','loan-compound'].includes(r.category)||r.postings.some(p=>/^L:[^:]+:principal$/.test(p.account)))return 'principalAndCompound';
  if(r.financial||['assess','terms','lock'].includes(r.category))return 'interestAndOther';
  return 'metadata';
}
export function monthNotes(ledger,ym){
  const [from,to]=monthRange(ym),all=activityView(ledger,from,to);
  const buckets={newAccounts:[],principalAndCompound:[],interestAndOther:[],udhaari:[],metadata:[]};
  for(const r of all.rows)buckets[bucketOf(r)].push(r);
  return Object.freeze({...all,buckets:Object.freeze(Object.fromEntries(Object.entries(buckets).map(([k,v])=>[k,Object.freeze(v)])))});
}
export function activityExplorer(ledger,{date,month:ym,query='',bucket='all',flow='all',category:cat='all'}){
  if((date===undefined)===(ym===undefined))throw new Error('EXPLORER_RANGE');
  const [from,to]=ym!==undefined?monthRange(ym):[day(date),date];
  if(typeof query!=='string'||query.length>200||typeof cat!=='string'||cat.length>80||
    !['all','newAccounts','principalAndCompound','interestAndOther','udhaari','metadata'].includes(bucket)||
    !['all','in','out','noncash','correction','metadata'].includes(flow))throw new Error('EXPLORER_FILTER');
  const snapshot=ledger.viewAt(to),all=activityView(snapshot,from,to);
  const profiles=new Map(snapshot.profiles({}).map(p=>[p.id,p])),matched=new Set(snapshot.profiles({query}).map(p=>p.id));
  const accounts=new Map(snapshot.accounts(to.slice(0,7)).map(a=>[a.id,a]));
  const history=new Map(snapshot.history().map(c=>[c.id,c])),promises=new Map(snapshot.promises().map(p=>[p.id,p]));
  const q=query.trim().toLowerCase(),counts={newAccounts:0,principalAndCompound:0,interestAndOther:0,udhaari:0,metadata:0};
  const corrected=new Set(snapshot.history().filter(c=>c.kind==='cashbook-correction'||c.event?.kind==='void-payment').map(c=>c.target??c.event.target));
  const detailed=all.rows.map(r=>{
    const c=history.get(r.id),account=r.account??promises.get(c.promise)?.account??null,a=accounts.get(account),customer=a?.customer??c.customer??(c.kind==='profile'?(c.event.profile?.id??c.event.target):null);
    const group=bucketOf(r),name=profiles.get(customer)?.name??'',label=a?.label??'';
    counts[group]++;
    return Object.freeze({...r,account,customer,name,label,group,origin:'recorded-event',voided:corrected.has(r.id)});
  });
  const selected=detailed.filter(r=>(bucket==='all'||bucket===r.group)&&(cat==='all'||cat===r.category)&&
    (flow==='all'||flow==='in'&&r.incoming>0n&&!r.correction&&!r.voided&&!r.internalTransfer||flow==='out'&&r.outgoing>0n&&!r.correction&&!r.voided&&!r.internalTransfer||
    flow==='noncash'&&r.financial&&r.incoming===0n&&r.outgoing===0n||flow==='correction'&&(r.correction||r.voided)||flow==='metadata'&&!r.financial)&&
    (!q||matched.has(r.customer)||[r.id,r.account,r.relatedAccount,r.category,r.label].some(x=>String(x??'').toLowerCase().includes(q))));
  const report=snapshot.report(from,to);
  const liquid=Object.freeze(report.rows.filter(r=>r.liquid).map(r=>Object.freeze({id:r.id,opening:r.opening,incoming:r.debit,outgoing:r.credit,closing:r.closing})));
  if(report.liquidIn!==all.incoming||report.liquidOut!==all.outgoing)throw new Error('EXPLORER_RECONCILIATION');
  return Object.freeze({from,to,all,filtered:summarize(snapshot,from,to,selected),counts:Object.freeze(counts),categories:Object.freeze([...new Set(detailed.map(r=>r.category))].sort()),liquid,trialBalanced:report.trialDebit===report.trialCredit,bankStatementVerified:false});
}
export function shiftActivityDate(date,delta){
  if(delta!==-1&&delta!==1)throw new Error('EXPLORER_SHIFT');
  return day(shift(date,delta));
}
export function passbook(ledger,account,from,to,{part='all'}={}){
  if(!['all','principal','interest','wallet'].includes(part))throw new Error('VIEW_PART');
  day(from);day(to);ledger.account(account,to.slice(0,7));
  const all=activityView(ledger,from,to,{account});
  const selected=all.rows.filter(r=>r.financial&&(part==='all'||r.postings.some(p=>p.account==='L:'+account+':'+part||(part==='principal'&&p.account==='ud:'+account))));
  return summarize(ledger,from,to,selected);
}
export function receiptPreview(ledger,txId){
  const history=ledger.history(),e=history.find(c=>c.id===txId);if(!e)throw new Error('RECEIPT_UNKNOWN');
  if(e.kind==='settle-account'){
    const row=rows(ledger,e.date,e.date).find(r=>r.id===txId),event=e.event;
    if(event.received<=0n)throw new Error('RECEIPT_NOT_PAYMENT');
    if(!row?.financial||row.incoming!==event.received||row.outgoing!==0n)throw new Error('RECEIPT_RECONCILIATION');
    return Object.freeze({transactionId:txId,date:e.date,account:event.loan,received:event.received,medium:event.medium,
      allocation:null,advance:0n,walletApplied:event.walletApplied,status:'posted',voidedBy:null});
  }
  if(e.kind!=='finance'||!(e.event.kind==='collect'&&e.event.command.kind==='payment'||e.event.kind==='udhaari'&&e.event.command.kind==='repay'))throw new Error('RECEIPT_NOT_PAYMENT');
  const row=rows(ledger,e.date,e.date).find(r=>r.id===txId),command=e.event.command;
  if(!row?.financial||row.incoming!==command.amount||row.outgoing!==0n)throw new Error('RECEIPT_RECONCILIATION');
  const voidedBy=history.find(c=>c.event?.kind==='void-payment'&&c.event.target===txId)?.id??null;
  return Object.freeze({transactionId:txId,date:e.date,account:row.account,received:row.incoming,medium:command.medium,
    allocation:command.split??null,advance:command.advance??0n,status:voidedBy?'voided':'posted',voidedBy});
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
  const original=history[index],sourceMonthLocked=lockedThrough!==null&&receipt.date.slice(0,7)<=lockedThrough;
  const eligible=original.event?.kind==='collect'&&original.event.command.kind==='payment'&&receipt.status==='posted'&&!sourceMonthLocked&&index===history.length-1&&ledger.account(receipt.account,receipt.date.slice(0,7)).status==='active';
  // चुकीची receipt आणि प्रत्यक्ष पैसे परत देणे यांचा फरक मंजूर धोरणाशिवाय ठरवू नका.
  return Object.freeze({receipt,originalPostings:journal.postings,lockedThrough,
    sourceMonthLocked,
    laterAccountEvents:Object.freeze(related.map(c=>Object.freeze({id:c.id,date:c.date,category:category(c)}))),
    canCommit:eligible,reason:eligible?null:receipt.status==='voided'?'ALREADY_VOIDED':sourceMonthLocked?'MONTH_LOCKED':original.event?.kind!=='collect'?'CORRECTION_TYPE_UNSUPPORTED':'VOID_DEPENDENCY',allowedReason:'entry-error-no-funds-received'});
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
  const header=['Date','Transaction ID','Account','Category','In (INR)','Out (INR)','Net (INR)','Related account','Correction target'];
  return [header.map(csvCell).join(','),...view.rows.map(r=>[...[r.date,r.id,r.account,r.category].map(csvCell),formatPaise(r.incoming),formatPaise(r.outgoing),formatPaise(r.net),csvCell(r.relatedAccount),csvCell(r.target)].join(','))].join('\r\n');
}
