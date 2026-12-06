// Redacted read-only diagnostics. No repair, retry, rollback or production writes.
import {BusinessLedger} from '../../accounts/src/business-ledger.mjs';
import {calendarDay} from '../../../dist/finance/core.js';
function totals(b){
 let debit=0n,credit=0n,cashNet=0n,balanced=true;
 const ids=new Set();
 for(const e of b.entries()){
  let d=0n,c=0n;
  if(ids.has(e.id))balanced=false;ids.add(e.id);
  for(const p of e.postings){
   d+=p.debit;c+=p.credit;
   if(p.account==='cash'||p.account==='bank')cashNet+=p.debit-p.credit;
  }
  if(d!==c)balanced=false;
  debit+=d;credit+=c;
 }
 return Object.freeze({entries:ids.size,debit,credit,cashNet,balanced});
}
function snapshot(b,date){
 calendarDay(date);
 const view=b.viewAt(date),accounts=view.accounts(date.slice(0,7));
 return Object.freeze({date,revision:view.revision,accounts:accounts.length,
  principal:accounts.reduce((s,a)=>s+(a.type==='loan'?(a.principal??0n):0n),0n),
  due:accounts.reduce((s,a)=>s+(a.due??0n),0n),
  wallet:accounts.reduce((s,a)=>s+(a.wallet??0n),0n),
  udhaari:accounts.reduce((s,a)=>s+(a.type==='udhaari'?(a.principal??0n):0n),0n),
  cashNet:totals(view).cashNet});
}
export function guardianAudit(b,owner){
 const log=b.snapshot(),ledger=b.reconcile(),replayed=BusinessLedger.restore(owner,log);
 const journal=totals(b),fresh=totals(replayed);
 const replayMatches=replayed.revision===b.revision&&JSON.stringify(replayed.snapshot())===JSON.stringify(log)&&
 Object.keys(journal).every(k=>journal[k]===fresh[k]);
 const kinds=new Map();
 for(const c of b.history())kinds.set(c.kind,(kinds.get(c.kind)??0)+1);
 return Object.freeze({ok:ledger.ok&&journal.balanced&&replayMatches,revision:b.revision,accounts:ledger.accounts,
  journal,replayMatches,eventCounts:Object.freeze([...kinds].map(([kind,count])=>Object.freeze({kind,count})))});
}
export function guardianCompare(b,baseline,asOf){
 calendarDay(baseline);calendarDay(asOf);if(baseline>asOf)throw new Error('GUARDIAN_DATE_ORDER');
 const before=snapshot(b,baseline),after=snapshot(b,asOf);
 return Object.freeze({before,after,delta:Object.freeze(Object.fromEntries(['revision','principal','due','wallet','udhaari','cashNet'].map(k=>[k,after[k]-before[k]])))});
}

// Independent raw posting aggregation (not accountingReport or finance.reconcile).
// Redacted counts only; matching phone is not proof of duplicate identity.
export function guardianQuality(b,asOf){
 calendarDay(asOf);const view=b.viewAt(asOf),balances=new Map(),expected=new Map(),ids=new Set(),phones=new Map();
 let invalidEntries=0;
 for(const e of view.entries()){
  let credit=0n,debit=0n,invalid=ids.has(e.id)||e.postings.length<2||e.postings.length>32;ids.add(e.id);const seen=new Set();
  for(const p of e.postings){
   if(seen.has(p.account))invalid=true;seen.add(p.account);
   if(p.debit<0n||p.credit<0n||p.debit>0n&&p.credit>0n||p.debit===0n&&p.credit===0n)invalid=true;
   credit+=p.credit;debit+=p.debit;balances.set(p.account,(balances.get(p.account)??0n)+p.debit-p.credit);
  }
  if(invalid||credit!==debit)invalidEntries++;
 }
 for(const a of view.accounts(asOf.slice(0,7))){
  if(a.type==='loan'){expected.set('L:'+a.id+':principal',a.principal);expected.set('L:'+a.id+':interest',a.due);expected.set('L:'+a.id+':wallet',-a.wallet);}
  else expected.set('ud:'+a.id,a.principal);
 }
 let mismatches=0,unmapped=0;
 for(const [key,value] of expected)if((balances.get(key)??0n)!==value)mismatches++;
 for(const key of balances.keys())if((key.startsWith('L:')||key.startsWith('ud:'))&&!expected.has(key))unmapped++;
 let missingPhones=0;
 for(const p of view.profiles({})){
  const phone=p.mobile.replace(/[^0-9]/g,'');if(!phone){missingPhones++;continue;}
  phones.set(phone,(phones.get(phone)??0)+1);
 }
 return Object.freeze({asOf,revision:view.revision,ok:invalidEntries===0&&mismatches===0&&unmapped===0,checkedEntries:ids.size,checkedBalances:expected.size,invalidEntries,mismatches,unmapped,
  missingPhones,sharedPhoneGroups:[...phones.values()].filter(n=>n>1).length});
}
