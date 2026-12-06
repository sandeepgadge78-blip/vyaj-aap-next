// Dashboard हा canonical ledger चा read-only snapshot आहे; अंदाजापासून आर्थिक नोंद होत नाही.
import {calendarDay,money} from '../../../dist/finance/core.js';
import {activityView} from './business-views.mjs';
const sum=(items,select)=>items.reduce((s,x)=>money(s+select(x)),0n);
const valid=(value,options)=>{if(!options.includes(value))throw new Error('DASH_FILTER');return value;};
const day=v=>{calendarDay(v);return v;};
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const monthEnd=ym=>{
 if(typeof ym!=='string'||!/^\d{4}-\d{2}$/.test(ym))throw new Error('DASH_MONTH');
 day(ym+'-01');const [y,m]=ym.split('-').map(Number);
 return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
};
const keys=['assessed','cashAllocated','walletAllocated','settled','capitalized','outstanding'];
const paid=c=>money(c.cashAllocated+c.walletAllocated+c.settled);
const basisPoints=(n,d)=>d===0n?null:Number(n*10000n/d);
function totals(collections){
 const result=Object.fromEntries(keys.map(k=>[k,sum(collections,c=>c[k])]));
 const collected=paid(result);
 return Object.freeze({...result,collected,collectionBps:basisPoints(collected,result.assessed),
  resolvedBps:basisPoints(money(collected+result.capitalized),result.assessed),
  assessedAccounts:collections.filter(c=>c.isAssessed).length,unassessedAccounts:collections.filter(c=>!c.isAssessed).length});
}
function paymentStatus(c){
 if(!c.isAssessed)return 'unassessed';
 if(c.assessed===0n)return 'zero-interest';
 if(paid(c)===c.assessed)return 'full';
 if(c.outstanding===0n)return 'resolved-noncash';
 return paid(c)>0n?'partial':'pending';
}
export const DASH_WIDGETS=Object.freeze(['balances','progress','alerts','customers','cash']);
export function widgetLayout(layout=DASH_WIDGETS.map(id=>({id,visible:true}))){
 if(!Array.isArray(layout)||layout.length!==DASH_WIDGETS.length)throw new Error('DASH_WIDGETS');
 const seen=new Set();
 return Object.freeze(Array.from(layout,item=>{
  if(!item||Object.keys(item).length!==2||!DASH_WIDGETS.includes(item.id)||typeof item.visible!=='boolean'||seen.has(item.id))throw new Error('DASH_WIDGETS');
  seen.add(item.id);return Object.freeze({id:item.id,visible:item.visible});
 }));
}
// Revision-bound, bounded in-memory projection; never a second source of financial truth.
const models=new WeakMap();
export function clearDashboardReadModel(ledger){models.delete(ledger);}
function dashboardModel(ledger,month,cutoff){
 let cache=models.get(ledger);
 if(!cache||cache.revision!==ledger.revision){cache={revision:ledger.revision,views:new Map()};models.set(ledger,cache);}
 const key=month+':'+cutoff;
 if(cache.views.has(key))return cache.views.get(key);
 const snapshot=ledger.viewAt(cutoff),accounts=snapshot.accounts(month),profiles=snapshot.profiles({role:'customer'});
 // Account label search हा profile search चा अतिरिक्त पर्याय आहे.
 const byCustomer=new Map(),collections=new Map(),pending=new Map(),accountOwners=new Map();
 for(const a of accounts){
  accountOwners.set(a.id,a.customer);
  if(!byCustomer.has(a.customer))byCustomer.set(a.customer,[]);
  byCustomer.get(a.customer).push(a);
  if(a.type==='loan')collections.set(a.id,snapshot.collection(a.id,month));
 }
 for(const p of snapshot.promises({status:'pending'})){
  const customer=accountOwners.get(p.account);
  if(!pending.has(customer))pending.set(customer,[]);
  pending.get(customer).push(p);
 }
 const customers=profiles.map(p=>{
  const own=byCustomer.get(p.id)??[],open=own.filter(a=>a.status==='active');
  const loans=own.filter(a=>a.type==='loan'),due=sum(loans,a=>a.due??0n);
  const currentDue=sum(loans,a=>collections.get(a.id).outstanding);
  const promises=pending.get(p.id)??[],overdue=promises.filter(x=>x.dueDate<cutoff),today=promises.filter(x=>x.dueDate===cutoff),tomorrow=promises.filter(x=>calendarDay(x.dueDate)-calendarDay(cutoff)===1);
  const signals=Object.freeze([...(overdue.length?['overdue']:[]),...(today.length?['today']:[]),...(tomorrow.length?['tomorrow']:[]),
   ...(due>currentDue?['past-dues']:[]),...(open.some(a=>a.type==='loan'&&!collections.get(a.id).isAssessed)?['unassessed']:[])]);
  return Object.freeze({id:p.id,name:p.name,mobile:p.mobile,jobType:p.jobType,accountCount:own.length,activeAccounts:open.length,
   loanPrincipal:sum(loans,a=>a.principal??0n),udhaari:sum(own.filter(a=>a.type==='udhaari'),a=>a.principal??0n),due,pastDue:money(due-currentDue),
   wallet:sum(loans,a=>a.wallet??0n),overdue:overdue.length,today:today.length,tomorrow:tomorrow.length,signals,
   accounts:Object.freeze(own.map(a=>Object.freeze({id:a.id,label:a.label,type:a.type,status:a.status,payment:a.type==='loan'?paymentStatus(collections.get(a.id)):null})))});
 });
 const collection=totals([...collections.values()].filter(c=>c.isAssessed));
 const progress=Object.freeze({...collection,unassessedAccounts:accounts.filter(a=>a.type==='loan'&&a.status==='active'&&!collections.get(a.id).isAssessed).length});
 const balances=Object.freeze({customers:customers.length,activeCustomers:customers.filter(c=>c.activeAccounts>0).length,
  activeAccounts:accounts.filter(a=>a.status==='active').length,loanPrincipal:sum(customers,c=>c.loanPrincipal),udhaari:sum(customers,c=>c.udhaari),due:sum(customers,c=>c.due),
  pastDue:sum(customers,c=>c.pastDue),wallet:sum(customers,c=>c.wallet)});
 const activity=activityView(snapshot,month+'-01',cutoff);
 const cash=Object.freeze({incoming:activity.incoming,outgoing:activity.outgoing,net:activity.net,actualIncoming:activity.actualIncoming,actualOutgoing:activity.actualOutgoing,correctionNet:activity.correctionNet});
 const alerts=Object.freeze({overdue:sum(customers,c=>BigInt(c.overdue)),today:sum(customers,c=>BigInt(c.today)),tomorrow:sum(customers,c=>BigInt(c.tomorrow)),
  pastDueCustomers:customers.filter(c=>c.signals.includes('past-dues')).length,unassessedCustomers:customers.filter(c=>c.signals.includes('unassessed')).length});
 const model=Object.freeze({snapshot,customers:Object.freeze(customers),balances,progress,cash,alerts});
 if(cache.views.size>=2)cache.views.delete(cache.views.keys().next().value);
 cache.views.set(key,model);return model;
}
export function dashboardView(ledger,{month,asOf,query='',job='all',status='all',type='all',payment='all',alert='all',sort='name'}){
 const end=monthEnd(month);day(asOf);
 if(asOf<month+'-01')throw new Error('DASH_FUTURE_MONTH');
 const cutoff=asOf<end?asOf:end;
 valid(job,['all','','govt','private','business']);valid(status,['all','active','closed','recycled','converted','no-account']);
 valid(type,['all','loan','udhaari']);valid(payment,['all','unassessed','zero-interest','full','partial','pending','resolved-noncash']);
 valid(alert,['all','overdue','today','tomorrow','past-dues','unassessed']);valid(sort,['name','principal-desc','due-desc','overdue-desc']);
 if(typeof query!=='string'||query.length>200)throw new Error('DASH_QUERY');
 const {snapshot,customers,balances,progress,cash,alerts}=dashboardModel(ledger,month,cutoff);
 const matched=new Set(snapshot.profiles({role:'customer',query}).map(p=>p.id));
 const filtered=customers.filter(c=>{
  const own=c.accounts,matching=own.filter(a=>(status==='all'||a.status===status)&&(type==='all'||a.type===type)&&(payment==='all'||a.payment===payment));
  const accountMatch=status==='no-account'?own.length===0&&type==='all'&&payment==='all':status==='all'&&type==='all'&&payment==='all'||matching.length>0;
  return (job==='all'||c.jobType===job)&&accountMatch&&(alert==='all'||c.signals.includes(alert))&&
   (matched.has(c.id)||own.some(a=>a.label.toLowerCase().includes(query.trim().toLowerCase())));
 }).sort((a,b)=>{
  const diff=sort==='principal-desc'?cmp(money(b.loanPrincipal+b.udhaari),money(a.loanPrincipal+a.udhaari)):sort==='due-desc'?cmp(b.due,a.due):sort==='overdue-desc'?cmp(b.overdue,a.overdue):0;
  return diff||a.name.localeCompare(b.name,'mr')||a.id.localeCompare(b.id,'en');
 });
 return Object.freeze({month,asOf:cutoff,revision:snapshot.revision,balances,progress,cash,alerts,customers:Object.freeze(filtered),matchedCustomers:filtered.length});
}

// UI-only paging: totals and filtering remain over the full canonical read model.
export function dashboardPage(view,page=1,size=25){
 if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(size)||size<1||size>100)throw Error('DASH_PAGE');
 const total=view.customers.length,pages=Math.max(1,Math.ceil(total/size)),current=Math.min(page,pages),start=(current-1)*size;
 return Object.freeze({page:current,pages,total,from:total?start+1:0,to:Math.min(start+size,total),customers:Object.freeze(view.customers.slice(start,start+size))});
}
