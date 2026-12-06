import {calendarDay,money} from '../../../dist/finance/core.js';
import {activityView,formatPaise} from './business-views.mjs';
export const masterColumns=Object.freeze(['Customer name','Mobile','Guarantor','Original principal','Current principal','Rate','Interest paid','Past due','Total due','Promise','Advance wallet','Udhaari','Cashbook']);
const sum=(list,key)=>list.reduce((s,r)=>money(s+r[key]),0n);
const numeric=['original','principal','interestPaid','pastDue','totalDue','wallet','udhaari','cashbook'];
function rateLabel(t){
 if(!t)return '—';
 const units=t.rate,rate=(units/10000n).toString()+'.'+(units%10000n).toString().padStart(4,'0');
 return rate+'% '+t.period+' '+t.method+(t.fixedMonthly===null?'':' / fixed '+formatPaise(t.fixedMonthly));
}
export function masterMonthlyReport(ledger,month,asOf){
 if(typeof month!=='string'||!/^\d{4}-\d{2}$/.test(month))throw new Error('MASTER_MONTH');
 const from=month+'-01';calendarDay(from);calendarDay(asOf);if(asOf<from)throw new Error('MASTER_FUTURE');
 const [y,m]=month.split('-').map(Number),last=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10),to=asOf<last?asOf:last;
 const b=ledger.viewAt(to),activity=activityView(b,from,to),net=new Map(),profiles=new Map(b.profiles({role:'customer'}).map(p=>[p.id,p]));
 for(const row of activity.rows)if(row.account)net.set(row.account,money((net.get(row.account)??0n)+row.net));
 const promises=new Map();
 for(const p of b.promises({status:'pending'})){if(!promises.has(p.account))promises.set(p.account,[]);promises.get(p.account).push(p.dueDate);}
 const rows=b.accounts(month).map(a=>{
  const p=profiles.get(a.customer),isLoan=a.type==='loan',col=isLoan?b.collection(a.id,month):null,paid=col?money(col.cashAllocated+col.walletAllocated+col.settled):0n;
  return Object.freeze({account:a.id,name:p.name,mobile:p.mobile,guarantor:a.guarantors.map(g=>g.name).join(', '),original:isLoan?a.original:0n,
   principal:isLoan?a.principal:0n,rate:isLoan?rateLabel(a.month?.terms):'—',interestPaid:paid,pastDue:isLoan?money(a.due-col.outstanding):0n,totalDue:isLoan?a.due:0n,
   promise:(promises.get(a.id)??[]).join(', '),wallet:isLoan?a.wallet:0n,udhaari:isLoan?0n:a.principal,cashbook:net.get(a.id)??0n});
 });
 const totals=Object.freeze(Object.fromEntries(numeric.map(k=>[k,sum(rows,k)])));
 const unallocatedCashbook=money(activity.net-totals.cashbook);
 return Object.freeze({month,from,to,rows:Object.freeze(rows),totals,unallocatedCashbook,journalNet:activity.net,
   notes:'Total due = posted interest only (not principal). Interest paid includes cash, wallet and posted settlement allocations, not compound. Cashbook = signed journal net; unlinked entries separate. No unassessed interest or fees invented.'});
}
export function masterCells(r){return [r.name,r.mobile,r.guarantor,formatPaise(r.original),formatPaise(r.principal),r.rate,formatPaise(r.interestPaid),formatPaise(r.pastDue),formatPaise(r.totalDue),r.promise,formatPaise(r.wallet),formatPaise(r.udhaari),formatPaise(r.cashbook)];}
function csvCell(v){let s=String(v);if(/^[\s\uFEFF]*[=+@-]/u.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
export function masterMonthlyCsv(report){
 // Negative numeric cells remain amounts; formula guard applies only to user strings.
 const row=r=>masterCells(r).map((x,i)=>[3,4,6,7,8,10,11,12].includes(i)?x:csvCell(x)).join(',');
 const t=report.totals;
 return [masterColumns.map(csvCell).join(','),...report.rows.map(row),row({...t,name:'Grand total',mobile:'',guarantor:'',rate:'',promise:''}),
  [report.scope?'Outside scope excluded':'Unlinked cashbook','','','','','','','','','','',''].map(csvCell).concat(formatPaise(report.unallocatedCashbook)).join(','),
  [report.scope?'Scoped journal net':'Journal net','','','','','','','','','','',''].map(csvCell).concat(formatPaise(report.journalNet)).join(',')].join('\r\n');
}

// Scoped report uses stable IDs and historical links, not display-name matching.
export function scopedMonthlyReport(ledger,month,asOf,{role,id}){
 if(!['customer','guarantor'].includes(role)||typeof id!=='string')throw Error('REPORT_SCOPE');
 const full=masterMonthlyReport(ledger,month,asOf),view=ledger.viewAt(full.to);
 const profile=view.profiles({role}).find(p=>p.id===id);
 if(!profile)throw Error('REPORT_SCOPE');
 const ids=new Set(view.accounts(month).filter(a=>role==='customer'?a.customer===id:a.guarantors.some(g=>g.id===id)).map(a=>a.id));
 const rows=Object.freeze(full.rows.filter(r=>ids.has(r.account))),totals=Object.freeze(Object.fromEntries(numeric.map(k=>[k,sum(rows,k)])));
 return Object.freeze({...full,scope:Object.freeze({role,id,name:profile.name}),rows,totals,unallocatedCashbook:0n,journalNet:totals.cashbook,
  notes:full.notes+' Scoped linked accounts only; not whole-business cashbook. Guarantor association is not legal liability.'});
}
// Ledger postings, not a projected cash profit or future interest.
export function annualJournalReport(ledger,year,asOf){
 if(typeof year!=='string'||!/^\d{4}$/.test(year))throw Error('REPORT_YEAR');
 calendarDay(year+'-01-01');calendarDay(asOf);if(asOf<year+'-01-01')throw Error('REPORT_FUTURE');
 const end=asOf<year+'-12-31'?asOf:year+'-12-31',view=ledger.viewAt(end),rows=[];
 for(let m=1;m<=12;m++){
  const ym=year+'-'+String(m).padStart(2,'0'),from=ym+'-01';if(from>end)break;
  const last=new Date(Date.UTC(Number(year),m,0)).toISOString().slice(0,10),to=last>end?end:last;
  const r=view.report(from,to);
  rows.push(Object.freeze({month:ym,from,to,income:r.income,expense:r.expense,accrualResult:r.accrualResult,liquidIn:r.liquidIn,liquidOut:r.liquidOut,netLiquid:r.netLiquid}));
 }
 const fields=['income','expense','accrualResult','liquidIn','liquidOut','netLiquid'],totals=Object.freeze(Object.fromEntries(fields.map(k=>[k,sum(rows,k)])));
 const whole=view.report(year+'-01-01',end);if(fields.some(k=>totals[k]!==whole[k]))throw Error('REPORT_YEAR_RECONCILE');
 return Object.freeze({year,to:end,rows:Object.freeze(rows),totals,notes:'Posted accrual income minus expense; not cash profit, tax profit, or future estimate. Cash net separate.'});
}

// Logical print groups with independent exact subtotals (physical page breaks may vary with long labels).
export function masterPages(report,size=10){
 if(!Number.isSafeInteger(size)||size<1||size>50)throw Error('REPORT_PAGE_SIZE');
 const pages=[];
 for(let i=0;i<report.rows.length;i+=size){
  const rows=Object.freeze(report.rows.slice(i,i+size));
  pages.push(Object.freeze({rows,totals:Object.freeze(Object.fromEntries(numeric.map(k=>[k,sum(rows,k)])))}));
 }
 if(numeric.some(k=>sum(pages.map(p=>p.totals),k)!==report.totals[k]))throw Error('REPORT_PAGE_RECONCILE');
 return Object.freeze(pages);
}
