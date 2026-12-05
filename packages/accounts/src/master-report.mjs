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
  ['Unlinked cashbook','','','','','','','','','','',''].map(csvCell).concat(formatPaise(report.unallocatedCashbook)).join(','),
  ['Journal net','','','','','','','','','','',''].map(csvCell).concat(formatPaise(report.journalNet)).join(',')].join('\r\n');
}
