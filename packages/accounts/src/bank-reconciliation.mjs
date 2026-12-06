import {calendarDay,money,parseRupees} from '../../../dist/finance/core.js';
import {activityView} from './business-views.mjs';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(x);
const add=(a,b)=>money(a+b);
export function parseStatement(text){
 if(typeof text!=='string'||text.length>200000)throw Error('BANK_STATEMENT_LIMIT');
 const lines=text.trim().split(/\r?\n/);if(lines.shift()!=='Date,Reference,Direction,Amount'||lines.length>2000)throw Error('BANK_STATEMENT_HEADER');
 return Object.freeze(lines.map(line=>{
  const fields=line.split(',');if(fields.length!==4)throw Error('BANK_STATEMENT_FIELDS');
  const [date,reference,direction,amount]=fields;
  return Object.freeze({date,reference,direction,amount:parseRupees(amount)});
 }));
}
export function reconcileBank(ledger,{from,to,opening,closing,rows}){
 calendarDay(from);calendarDay(to);money(opening);money(closing);
 if(from>to||!Array.isArray(rows)||rows.length>2000)throw Error('BANK_RANGE');
 const b=ledger.viewAt(to),report=b.report(from,to),bank=report.rows.find(x=>x.id==='bank')??{opening:0n,closing:0n,debit:0n,credit:0n};
 const actual=activityView(b,from,to).rows,corrected=new Set(actual.filter(r=>r.correction).map(r=>r.target)),entries=[];
 for(const r of actual){
  if(r.correction||corrected.has(r.id))continue;
  for(const p of r.postings)if(p.account==='bank'){
   if(p.debit)entries.push({id:r.id,date:r.date,direction:'in',amount:p.debit});
   if(p.credit)entries.push({id:r.id,date:r.date,direction:'out',amount:p.credit});
  }
 }
 const refs=new Set(),key=x=>x.date+'|'+x.direction+'|'+x.amount;
 const statementGroups=new Map(),ledgerGroups=new Map();
 let computed=opening;
 const put=(map,row)=>{const k=key(row);if(!map.has(k))map.set(k,[]);map.get(k).push(row);};
 for(const r of rows){
  if(!r||Object.keys(r).length!==4||!id(r.reference)||refs.has(r.reference)||!['in','out'].includes(r.direction)||money(r.amount)<=0n)throw Error('BANK_STATEMENT_ROW');
  calendarDay(r.date);if(r.date<from||r.date>to)throw Error('BANK_RANGE');refs.add(r.reference);
  const copy={date:r.date,reference:r.reference,direction:r.direction,amount:r.amount};put(statementGroups,copy);
  computed=add(computed,r.direction==='in'?r.amount:-r.amount);
 }
 for(const r of entries)put(ledgerGroups,r);
 const candidates=[],ambiguous=[],statementOnly=[],ledgerOnly=[];
 for(const k of new Set([...statementGroups.keys(),...ledgerGroups.keys()])){
  const s=statementGroups.get(k)??[],l=ledgerGroups.get(k)??[];
  if(s.length===1&&l.length===1)candidates.push({statement:s[0],ledger:l[0]});
  else if(s.length&&l.length)ambiguous.push({statement:s,ledger:l});
  else if(s.length)statementOnly.push(...s);else ledgerOnly.push(...l);
 }
 return {from,to,statementOpening:opening,statementClosing:closing,computedClosing:computed,ledgerOpening:bank.opening,ledgerClosing:bank.closing,
  statementBalanced:computed===closing,openingMatches:opening===bank.opening,closingMatches:closing===bank.closing,
  candidates,ambiguous,statementOnly,ledgerOnly,exactCandidateSet:computed===closing&&opening===bank.opening&&closing===bank.closing&&!ambiguous.length&&!statementOnly.length&&!ledgerOnly.length,
  independentlyVerified:false};
}
