import {calendarDay, Journal, money, type Entry, type Posting} from './core.js';
export type AccountKind='asset'|'liability'|'equity'|'income'|'expense';
export type Account=Readonly<{id:string;kind:AccountKind;liquid:boolean}>;
function id(value:string):string{if(typeof value!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(value))throw new RangeError('ID');return value;}
function chart(accounts:readonly Account[]):Map<string,Account>{
  if(!Array.isArray(accounts)||accounts.length===0||accounts.length>10000)throw new RangeError('CHART');
  const map=new Map<string,Account>();
  for(const a of accounts){const key=id(a.id);if(map.has(key)||!['asset','liability','equity','income','expense'].includes(a.kind)||typeof a.liquid!=='boolean'||(a.liquid&&a.kind!=='asset'))throw new RangeError('ACCOUNT');map.set(key,Object.freeze({id:key,kind:a.kind,liquid:a.liquid}));}
  return map;
}
// Journal च्या नोंदींवरून स्वतंत्र ताळमेळ. प्रत्यक्ष bank statement reconciliation नाही.
export function accountingReport(accounts:readonly Account[],entries:readonly Entry[],from:string,to:string){
  const start=calendarDay(from),end=calendarDay(to);if(end<start)throw new RangeError('DATE_ORDER');
  const catalog=chart(accounts),ids=new Set<string>();
  const totals=new Map([...catalog.keys()].map(k=>[k,{opening:0n,debit:0n,credit:0n}]));
  for(const e of entries){
    const day=calendarDay(e.date),key=id(e.id);if(ids.has(key))throw new Error('DUPLICATE_ENTRY');ids.add(key);
    if(!Array.isArray(e.postings)||e.postings.length<2||e.postings.length>32)throw new RangeError('POSTING_COUNT');
    const seen=new Set<string>();let d=0n,c=0n;
    for(const p of e.postings as readonly Posting[]){const a=totals.get(id(p.account));if(!a||seen.has(p.account)||money(p.debit)<0n||money(p.credit)<0n||(p.debit===0n)===(p.credit===0n))throw new Error('POSTING_INVALID');seen.add(p.account);d+=p.debit;c+=p.credit;
      if(day<start)a.opening+=p.debit-p.credit;else if(day<=end){a.debit+=p.debit;a.credit+=p.credit;}
    }
    if(money(d)!==money(c))throw new Error('UNBALANCED');
  }
  let income=0n,expense=0n,liquidIn=0n,liquidOut=0n,trialDebit=0n,trialCredit=0n;
  const rows=Array.from(catalog,([key,a])=>{
    const t=totals.get(key)!;const closing=t.opening+t.debit-t.credit;
    if(closing>0n)trialDebit+=closing;else trialCredit-=closing;
    if(a.kind==='income')income+=t.credit-t.debit;
    if(a.kind==='expense')expense+=t.debit-t.credit;
    if(a.liquid){liquidIn+=t.debit;liquidOut+=t.credit;}
    return Object.freeze({...a,...t,closing});
  });
  if(trialDebit!==trialCredit)throw new Error('TRIAL_IMBALANCE');
  return Object.freeze({from,to,rows:Object.freeze(rows),trialDebit,trialCredit,income,expense,accrualResult:income-expense,liquidIn,liquidOut,netLiquid:liquidIn-liquidOut});
}
// फक्त स्वतंत्र manual accounting entries; loan/payment/udhaari domain reversal म्हणून वापरू नये.
export class ManualAccountingBook{
  readonly #journal=new Journal();readonly #accounts:Map<string,Account>;
  #entries=new Map<string,Entry>();#reversals=new Map<string,string>();#targets=new Map<string,string>();#locked:string|null=null;#lastDate:string|null=null;#revision=0n;
  constructor(accounts:readonly Account[]){this.#accounts=chart(accounts);}
  get revision(){return this.#revision;}
  entries(){return this.#journal.entries();}
  balance(account:string){if(!this.#accounts.has(id(account)))throw new Error('ACCOUNT_UNKNOWN');return this.#journal.balance(account);}
  #check(expected:bigint,date:string){if(expected!==this.#revision)throw new Error('VERSION_CONFLICT');calendarDay(date);if(this.#locked!==null&&date.slice(0,7)<=this.#locked)throw new Error('MONTH_LOCKED');if(this.#lastDate!==null&&date<this.#lastDate)throw new Error('DATE_ORDER');}
  lockThrough(ym:string,expected:bigint){if(typeof ym!=='string'||!/^\d{4}-\d{2}$/.test(ym))throw new RangeError('MONTH');calendarDay(ym+'-01');if(expected!==this.#revision)throw new Error('VERSION_CONFLICT');if(this.#locked!==null&&ym<this.#locked)throw new Error('LOCK_REWIND');if(ym!==this.#locked){this.#locked=ym;this.#revision++;}}
  append(entry:Entry,expected:bigint):'posted'|'duplicate'{
    const key=id(entry.id);if(this.#targets.has(key))throw new Error('TX_ID_CONFLICT');
    for(const p of entry.postings)if(!this.#accounts.has(id(p.account)))throw new Error('ACCOUNT_UNKNOWN');
    if(this.#entries.has(key))return this.#journal.append(entry,this.#journal.revision);
    this.#check(expected,entry.date);this.#journal.append(entry,this.#journal.revision);
    const saved=this.#journal.entries().at(-1)!;this.#entries.set(key,saved);this.#lastDate=saved.date;this.#revision++;return 'posted';
  }
  reverse(reversalId:string,targetId:string,date:string,expected:bigint):'posted'|'duplicate'{
    const key=id(reversalId),target=id(targetId);calendarDay(date);
    const prior=this.#targets.get(key);
    if(prior!==undefined){if(prior!==target||this.#entries.get(key)?.date!==date)throw new Error('TX_ID_CONFLICT');return 'duplicate';}
    if(this.#entries.has(key))throw new Error('TX_ID_CONFLICT');
    const original=this.#entries.get(target);if(!original||this.#targets.has(target))throw new Error('REVERSAL_TARGET');
    if(this.#reversals.has(target))throw new Error('ALREADY_REVERSED');
    this.#check(expected,date);if(date<original.date)throw new Error('DATE_ORDER');
    this.#journal.append({id:key,date,postings:original.postings.map(p=>({account:p.account,debit:p.credit,credit:p.debit}))},this.#journal.revision);
    const saved=this.#journal.entries().at(-1)!;this.#entries.set(key,saved);this.#targets.set(key,target);this.#reversals.set(target,key);this.#lastDate=date;this.#revision++;return 'posted';
  }
  reversalOf(target:string){return this.#reversals.get(id(target))??null;}
  report(from:string,to:string){return accountingReport([...this.#accounts.values()],this.entries(),from,to);}
  reconcile(){
    const report=this.report('1900-01-01','2199-12-31');
    const mismatches=report.rows.filter(row=>row.closing!==this.balance(row.id)).map(row=>Object.freeze({account:row.id,expected:row.closing,actual:this.balance(row.id)}));
    return Object.freeze({ok:mismatches.length===0,checked:report.rows.length,mismatches:Object.freeze(mismatches)});
  }
}
