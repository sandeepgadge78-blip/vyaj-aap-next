import {calendarDay, money, Journal, type Posting} from './core.js';

// स्वतंत्र स्थानिक संदर्भ: प्रत्येक जमा आणि समायोजन स्पष्ट असावे.
type Medium = 'cash'|'bank'|'upi';
type Allocation = Readonly<{month:string; amount:bigint}>;
type Split = Readonly<{dues:readonly Allocation[]; principal:bigint}>;
export type Command = Readonly<{id:string; date:string} & (
  {kind:'disburse'|'refund'; amount:bigint; medium:Medium} |
  {kind:'accrue'|'conversion-open'; amount:bigint} |
  {kind:'payment'; amount:bigint; medium:Medium; split:Split; advance:bigint} |
  {kind:'apply'; amount:bigint; split:Split} |
  {kind:'compound'} |
  {kind:'void-payment'; target:string} |
  {kind:'settle-posted'; received:bigint; walletApplied:bigint; medium:Medium|'none'}
)>;
function nonnegative(n:bigint):bigint { if(money(n)<0n) throw new RangeError('NEGATIVE'); return n; }
function positive(n:bigint):bigint { if(nonnegative(n)===0n) throw new RangeError('ZERO'); return n; }
function month(m:string):string { if(typeof m!=='string'||!/^\d{4}-\d{2}$/.test(m)) throw new RangeError('MONTH'); calendarDay(m+'-01'); return m; }
function medium(m:Medium):Medium { if(m!=='cash'&&m!=='bank'&&m!=='upi') throw new RangeError('MEDIUM'); return m; }
function normalizeSplit(s:Split):Split {
  if(!Array.isArray(s.dues)||s.dues.length>240) throw new RangeError('ALLOCATION_COUNT');
  const seen=new Set<string>();
  const dues=Array.from(s.dues,a=>{const m=month(a.month);if(seen.has(m)) throw new RangeError('DUPLICATE_MONTH');seen.add(m);return Object.freeze({month:m,amount:positive(a.amount)});});
  dues.sort((a,b)=>a.month<b.month?-1:a.month>b.month?1:0);
  return Object.freeze({dues:Object.freeze(dues),principal:nonnegative(s.principal)});
}
function checked(c:Command):Command {
  const {id,date,kind}=c;
  if(typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(id)) throw new RangeError('ID');
  calendarDay(date);
  switch(kind){
    case 'disburse': case 'refund': return Object.freeze({id,date,kind,amount:positive(c.amount),medium:medium(c.medium)});
    case 'conversion-open': case 'accrue': return Object.freeze({id,date,kind,amount:positive(c.amount)});
    case 'payment': return Object.freeze({id,date,kind,amount:positive(c.amount),medium:medium(c.medium),split:normalizeSplit(c.split),advance:nonnegative(c.advance)});
    case 'apply': return Object.freeze({id,date,kind,amount:positive(c.amount),split:normalizeSplit(c.split)});
    case 'compound': return Object.freeze({id,date,kind});
    case 'void-payment':
      if(typeof c.target!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(c.target))throw new RangeError('TARGET');
      return Object.freeze({id,date,kind,target:c.target});
    case 'settle-posted':
      nonnegative(c.received);nonnegative(c.walletApplied);
      if(c.received===0n?c.medium!=='none':c.medium==='none')throw new RangeError('SETTLEMENT_MEDIUM');
      if(c.medium!=='none')medium(c.medium);
      return Object.freeze({id,date,kind,received:c.received,walletApplied:c.walletApplied,medium:c.medium});
    default: throw new RangeError('KIND');
  }
}
function signature(c:Command):string {return JSON.stringify(c,(_k,v)=>typeof v==='bigint'?v.toString():v);}
// Journal बाहेरून बदलता येत नाही. खाते, साठवण आणि Auth पुढील टप्प्यात.
export class CollectionLedger {
  readonly #journal=new Journal();
  readonly #enabled:boolean;
  #dues=new Map<string,bigint>();
  #commands=new Map<string,Command>();
  #compounds=new Set<string>();
  #locked:string|null=null;
  #lastDate:string|null=null;
  #revision=0n;
  constructor(compoundEnabled:boolean){if(typeof compoundEnabled!=='boolean') throw new RangeError('OPT_IN');this.#enabled=compoundEnabled;}
  get revision():bigint{return this.#revision;}
  get principal():bigint{return this.#journal.balance('principal');}
  get wallet():bigint{return -this.#journal.balance('wallet');}
  get interestIncome():bigint{return -this.#journal.balance('income');}
  get netCash():bigint{return this.#journal.balance('cash');}
  get netBank():bigint{return this.#journal.balance('bank');}
  get due():bigint{return this.#journal.balance('interest');}
  dueFor(m:string):bigint{return this.#dues.get(month(m))??0n;}
  dues(){return Object.freeze([...this.#dues].filter(([,amount])=>amount>0n).map(([month,amount])=>Object.freeze({month,amount})).sort((a,b)=>a.month.localeCompare(b.month)));}
  // निवडलेल्या assessment महिन्याची स्वतंत्र reconciliation; cash receipt आणि wallet allocation वेगळे.
  monthCollection(ym:string){
    month(ym);let assessed=0n,cashAllocated=0n,walletAllocated=0n,capitalized=0n,settled=0n,outstanding=0n;
    const payments=new Map<string,bigint>();
    for(const c of this.#commands.values()){
      if(c.kind==='accrue'&&c.date.slice(0,7)===ym){assessed=c.amount;outstanding=c.amount;}
      if(c.kind==='payment'||c.kind==='apply'){
        const allocated=c.split.dues.find(a=>a.month===ym)?.amount??0n;
        if(c.kind==='payment'){cashAllocated=money(cashAllocated+allocated);payments.set(c.id,allocated);}
        else walletAllocated=money(walletAllocated+allocated);
        outstanding=money(outstanding-allocated);
      }
      if(c.kind==='void-payment'){
        const allocated=payments.get(c.target)??0n;
        cashAllocated=money(cashAllocated-allocated);outstanding=money(outstanding+allocated);
      }
      if(c.kind==='compound'&&ym<c.date.slice(0,7)){capitalized=money(capitalized+outstanding);outstanding=0n;}
      // Settlement एकत्रित posting: महिनानिहाय cash vs wallet allocation मंजूर नाही.
      // त्याला स्वतंत्र settled bucket मध्ये ठेवण्यासाठी खालील accumulator वापरा.
      if(c.kind==='settle-posted'){settled=money(settled+outstanding);outstanding=0n;}
    }
    if(outstanding!==this.dueFor(ym)||assessed!==money(cashAllocated+walletAllocated+capitalized+settled+outstanding))throw new Error('COLLECTION_RECONCILIATION');
    return Object.freeze({assessed,cashAllocated,walletAllocated,capitalized,settled,outstanding});
  }
  entries(){return this.#journal.entries();}
  commands():readonly Command[]{return Object.freeze([...this.#commands.values()]);}
  lockThrough(m:string,expected:bigint):void{
    month(m);if(expected!==this.#revision) throw new Error('VERSION_CONFLICT');
    if(this.#locked!==null&&m<this.#locked) throw new Error('LOCK_REWIND');
    if(m!==this.#locked){this.#locked=m;this.#revision++;}
  }
  execute(input:Command,expected:bigint):'posted'|'duplicate'{
    const c=checked(input), prior=this.#commands.get(c.id);
    if(prior){if(signature(prior)!==signature(c)) throw new Error('TX_ID_CONFLICT');return 'duplicate';}
    if(expected!==this.#revision) throw new Error('VERSION_CONFLICT');
    const ym=c.date.slice(0,7);
    if(this.#locked!==null&&ym<=this.#locked) throw new Error('MONTH_LOCKED');
    if(this.#lastDate!==null&&c.date<this.#lastDate) throw new Error('DATE_ORDER');
    const next=new Map(this.#dues), postings:Posting[]=[];
    const post=(account:string,debit:bigint,credit:bigint)=>{if(debit!==0n||credit!==0n)postings.push({account,debit,credit});};
    const fund=(m:Medium)=>m==='cash'?'cash':'bank';
    const allocate=(s:Split):bigint=>{
      if(s.principal>this.principal)throw new Error('PRINCIPAL_EXCESS');
      let total=0n;
      for(const a of s.dues){const due=next.get(a.month);if(a.month>ym||due===undefined||a.amount>due)throw new Error('DUE_EXCESS');next.set(a.month,due-a.amount);total=money(total+a.amount);}
      post('interest',0n,total);post('principal',0n,s.principal);return money(total+s.principal);
    };
    switch(c.kind){
      // फक्त नवीन कर्जात noncash opening; बाहेरील integrated command म्हणून निषिद्ध.
      case 'conversion-open':if(this.#revision!==0n)throw new Error('CONVERSION_OPEN_STATE');post('principal',c.amount,0n);post('conversion-source',0n,c.amount);break;
      case 'disburse':post('principal',c.amount,0n);post(fund(c.medium),0n,c.amount);break;
      case 'accrue':if(next.has(ym))throw new Error('ACCRUAL_EXISTS');next.set(ym,c.amount);post('interest',c.amount,0n);post('income',0n,c.amount);break;
      case 'payment':if(money(allocate(c.split)+c.advance)!==c.amount)throw new Error('ALLOCATION_MISMATCH');post(fund(c.medium),c.amount,0n);post('wallet',0n,c.advance);break;
      case 'apply':if(c.amount>this.wallet)throw new Error('WALLET_EXCESS');if(allocate(c.split)!==c.amount)throw new Error('ALLOCATION_MISMATCH');post('wallet',c.amount,0n);break;
      case 'refund':if(c.amount>this.wallet)throw new Error('WALLET_EXCESS');post('wallet',c.amount,0n);post(fund(c.medium),0n,c.amount);break;
      // चुकीची receipt (प्रत्यक्ष पैसे आलेले नाहीत): मूळ posting जशीच्या तशी उलट करा.
      case 'void-payment':{
        const original=this.#commands.get(c.target),last=[...this.#commands.values()].at(-1);
        if(original?.kind!=='payment'||last?.id!==c.target||original.date!==c.date)throw new Error('VOID_DEPENDENCY');
        if(this.wallet<original.advance)throw new Error('VOID_WALLET');
        for(const a of original.split.dues)next.set(a.month,money((next.get(a.month)??0n)+a.amount));
        const entry=this.#journal.entries().at(-1)!;
        if(entry.id!==c.target)throw new Error('VOID_JOURNAL');
        for(const p of entry.postings)post(p.account,p.credit,p.debit);
        break;
      }
      // फक्त आधीच ledger मध्ये नोंदलेली बाकी; कोणतीही waiver किंवा नवीन व्याज नाही.
      case 'settle-posted':{
        const gross=money(this.principal+this.due);
        if(gross<=0n||this.wallet>gross||c.walletApplied!==this.wallet||money(c.received+c.walletApplied)!==gross)throw new Error('SETTLEMENT_BALANCE');
        for(const [m] of next)next.set(m,0n);
        post('principal',0n,this.principal);post('interest',0n,this.due);
        post('wallet',c.walletApplied,0n);
        if(c.medium!=='none')post(fund(c.medium),c.received,0n);
        break;
      }
      case 'compound':{
        if(!this.#enabled)throw new Error('COMPOUND_DISABLED');if(this.#compounds.has(ym))throw new Error('COMPOUND_EXISTS');
        let total=0n;for(const [m,d] of next)if(m<ym){total=money(total+d);next.set(m,0n);}
        if(total===0n)throw new Error('NO_PAST_DUE');post('principal',total,0n);post('interest',0n,total);break;
      }
    }
    // सर्व आर्थिक तपासण्या पूर्ण झाल्यावरच Journal आणि बाकीचे state बदलतात.
    this.#journal.append({id:c.id,date:c.date,postings},this.#journal.revision);
    this.#dues=next;this.#commands.set(c.id,c);if(c.kind==='compound')this.#compounds.add(ym);
    this.#lastDate=c.date;this.#revision++;return 'posted';
  }
}
