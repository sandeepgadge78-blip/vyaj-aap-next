import {calendarDay, money, Journal} from './core.js';
type Medium='cash'|'bank'|'upi';
export type UdhaariCommand=Readonly<{id:string;account:string;date:string;amount:bigint}&({kind:'open'|'topup'|'repay';medium:Medium}|{kind:'convert';destination:string})>;
export type UdhaariView=Readonly<{original:bigint;given:bigint;repaid:bigint;converted:bigint;destination:string|null;outstanding:bigint;status:'pending'|'partial'|'paid'|'converted'}>;
function id(v:string,max=100):string {if(typeof v!=='string'||v.length>max||!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(v))throw new RangeError('ID');return v;}
function checked(c:UdhaariCommand):UdhaariCommand {
  const common={id:id(c.id,128),account:id(c.account),date:c.date,amount:money(c.amount)};
  calendarDay(common.date);if(common.amount<=0n)throw new RangeError('AMOUNT');
  if(c.kind==='convert')return Object.freeze({...common,kind:c.kind,destination:id(c.destination)});
  if(c.kind!=='open'&&c.kind!=='topup'&&c.kind!=='repay')throw new RangeError('KIND');
  if(c.medium!=='cash'&&c.medium!=='bank'&&c.medium!=='upi')throw new RangeError('MEDIUM');
  return Object.freeze({...common,kind:c.kind,medium:c.medium});
}
function sig(c:UdhaariCommand):string{return JSON.stringify(c,(_k,v)=>typeof v==='bigint'?v.toString():v);}
// स्वतंत्र memory-only ledger; conversion ही noncash journal नोंद आहे, प्रत्यक्ष loan creation नाही.
export class UdhaariLedger {
  readonly #journal=new Journal();
  #accounts=new Map<string,UdhaariView>();
  #commands=new Map<string,UdhaariCommand>();
  #destinations=new Set<string>();
  #lastDate:string|null=null;
  #locked:string|null=null;
  #revision=0n;
  get revision(){return this.#revision;}
  get netCash(){return this.#journal.balance('cash');}
  get netBank(){return this.#journal.balance('bank');}
  entries(){return this.#journal.entries();}
  commands(){return Object.freeze([...this.#commands.values()]);}
  view(account:string):UdhaariView|undefined{return this.#accounts.get(id(account));}
  convertedBalance(destination:string):bigint{return this.#journal.balance('loan:'+id(destination));}
  lockThrough(ym:string,expected:bigint):void {
    if(typeof ym!=='string'||!/^\d{4}-\d{2}$/.test(ym))throw new RangeError('MONTH');calendarDay(ym+'-01');
    if(expected!==this.#revision)throw new Error('VERSION_CONFLICT');
    if(this.#locked!==null&&ym<this.#locked)throw new Error('LOCK_REWIND');
    if(ym!==this.#locked){this.#locked=ym;this.#revision++;}
  }
  execute(input:UdhaariCommand,expected:bigint):'posted'|'duplicate' {
    const c=checked(input),prior=this.#commands.get(c.id);
    if(prior){if(sig(prior)!==sig(c))throw new Error('TX_ID_CONFLICT');return 'duplicate';}
    if(expected!==this.#revision)throw new Error('VERSION_CONFLICT');
    if(this.#locked!==null&&c.date.slice(0,7)<=this.#locked)throw new Error('MONTH_LOCKED');
    if(this.#lastDate!==null&&c.date<this.#lastDate)throw new Error('DATE_ORDER');
    const old=this.#accounts.get(c.account),asset='ud:'+c.account;
    if(c.kind==='open'?old!==undefined:old===undefined)throw new Error('ACCOUNT_STATE');
    if(old?.status==='converted')throw new Error('ACCOUNT_CONVERTED');
    let original=old?.original??c.amount,given=old?.given??0n,repaid=old?.repaid??0n,converted=0n,destination:string|null=null;
    let debit:string,credit:string;
    if(c.kind==='convert'){
      if(c.amount!==old!.outstanding||this.#destinations.has(c.destination))throw new Error('CONVERSION_CONFLICT');
      converted=c.amount;destination=c.destination;debit='loan:'+destination;credit=asset;
    }else{
      const fund=c.medium==='cash'?'cash':'bank';
      if(c.kind==='repay'){
        if(c.amount>old!.outstanding)throw new Error('REPAY_EXCESS');repaid=money(repaid+c.amount);debit=fund;credit=asset;
      }else{given=money(given+c.amount);debit=asset;credit=fund;}
    }
    const outstanding=money(given-repaid-converted);
    const next:UdhaariView=Object.freeze({original,given,repaid,converted,destination,outstanding,status:destination!==null?'converted':outstanding===0n?'paid':repaid>0n?'partial':'pending'});
    this.#journal.append({id:c.id,date:c.date,postings:[{account:debit,debit:c.amount,credit:0n},{account:credit,debit:0n,credit:c.amount}]},this.#journal.revision);
    this.#accounts.set(c.account,next);this.#commands.set(c.id,c);if(destination!==null)this.#destinations.add(destination);
    this.#lastDate=c.date;this.#revision++;return 'posted';
  }
}
