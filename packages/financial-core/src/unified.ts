import {calendarDay, money, type Entry} from './core.js';
import {PrincipalTimeline, type Terms} from './terms.js';
import {CollectionLedger, type Command} from './collections.js';
import {UdhaariLedger, type UdhaariCommand} from './udhaari.js';
import {settlementQuote} from './settlement.js';
import {ManualAccountingBook, accountingReport, type Account} from './accounting.js';

type Medium='cash'|'bank'|'upi';
type EventBase=Readonly<{id:string;date:string}>;
export type FinancialEvent=EventBase & Readonly<
 {kind:'open-loan';loan:string;principal:bigint;terms:Terms;medium:Medium;compoundEnabled:boolean}|
 {kind:'convert-udhaari';source:string;loan:string;amount:bigint;terms:Terms;compoundEnabled:boolean}|
 {kind:'terms';loan:string;effectiveMonth:string;terms:Terms}|
 {kind:'assess';loan:string}|
 {kind:'collect';loan:string;command:Command;effectiveMonth:string|null}|
 {kind:'void-payment';loan:string;target:string;reason:'entry-error-no-funds-received'}|
 {kind:'settle-posted';loan:string;received:bigint;walletApplied:bigint;medium:Medium|'none'}|
 {kind:'udhaari';command:UdhaariCommand}|
 {kind:'manual';entry:Entry}|
 {kind:'reverse-manual';target:string}|
 {kind:'lock';through:string}
>;
const MAX_EVENTS=2000, MAX_BATCH=64, MAX_WIRE=32768;
function id(s:string,max=80):string{if(typeof s!=='string'||s.length>max||!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(s))throw new RangeError('ID');return s;}
function month(s:string):string{if(typeof s!=='string'||!/^\d{4}-\d{2}$/.test(s))throw new RangeError('MONTH');calendarDay(s+'-01');return s;}
function nextMonth(s:string):string{const y=Number(s.slice(0,4)),m=Number(s.slice(5));return String(m===12?y+1:y)+'-'+String(m===12?1:m+1).padStart(2,'0');}
// JSON मध्ये BigInt चे canonical decimal encoding; कोणतेही अस्पष्ट/अतिरिक्त JS प्रकार नाहीत.
function pack(value:unknown):string{
  let nodes=0;
  const encode=(v:unknown,depth:number):string=>{
    if(++nodes>4096||depth>16)throw new RangeError('WIRE_LIMIT');
    if(typeof v==='string'&&v.length>MAX_WIRE)throw new RangeError('WIRE_LIMIT');
    if(v===null||typeof v==='boolean'||typeof v==='string')return JSON.stringify(v);
    if(typeof v==='bigint')return '{"$bigint":'+JSON.stringify(money(v).toString())+'}';
    if(typeof v!=='object')throw new RangeError('WIRE_TYPE');
    if(Array.isArray(v)){if(v.length>256||Object.keys(v).length!==v.length)throw new RangeError('WIRE_LIMIT');return '['+Array.from(v,x=>encode(x,depth+1)).join(',')+']';}
    if(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)throw new RangeError('WIRE_OBJECT');
    const keys=Object.keys(v).sort();if(keys.length>64||keys.some(k=>['$bigint','__proto__','constructor','prototype'].includes(k)))throw new RangeError('WIRE_KEY');
    return '{'+keys.map(k=>{const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!('value'in d))throw new RangeError('WIRE_ACCESSOR');return JSON.stringify(k)+':'+encode(d.value,depth+1);}).join(',')+'}';
  };
  const result=encode(value,0);if(result.length>MAX_WIRE)throw new RangeError('WIRE_LIMIT');return result;
}
function unpack(wire:string):FinancialEvent{
  if(typeof wire!=='string'||wire.length>MAX_WIRE)throw new RangeError('WIRE_LIMIT');
  const v:unknown=JSON.parse(wire,(_k,x:unknown)=>{
    if(x!==null&&typeof x==='object'&&Object.hasOwn(x,'$bigint')){
      const raw=(x as {$bigint:unknown}).$bigint;
      if(Object.keys(x).length!==1||typeof raw!=='string'||! /^(0|-?[1-9]\d{0,23})$/.test(raw))throw new RangeError('WIRE_BIGINT');
      return money(BigInt(raw));
    }return x;
  });
  if(pack(v)!==wire)throw new RangeError('WIRE_CANONICAL');
  if(v===null||typeof v!=='object'||Array.isArray(v))throw new RangeError('EVENT');
  const e=v as FinancialEvent;
  // replay मध्ये अनोळखी field किंवा अपूर्ण command स्वीकारू नका.
  const exact=(obj:unknown,keys:string[])=>{
    if(obj===null||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).length!==keys.length||!keys.every(k=>Object.hasOwn(obj,k)))throw new RangeError('EVENT_FIELDS');
  };
  const base=['id','date','kind'];
  const terms=(t:Terms)=>exact(t,['rate','period','method','flatBase','fixedMonthly']);
  switch(e.kind){
    case 'open-loan':exact(e,[...base,'loan','principal','terms','medium','compoundEnabled']);terms(e.terms);break;
    case 'convert-udhaari':exact(e,[...base,'source','loan','amount','terms','compoundEnabled']);terms(e.terms);break;
    case 'terms':exact(e,[...base,'loan','effectiveMonth','terms']);terms(e.terms);break;
    case 'assess':exact(e,[...base,'loan']);break;
    case 'collect':{
      exact(e,[...base,'loan','command','effectiveMonth']);const c=e.command;
      switch(c.kind){
        case 'disburse':case 'refund':exact(c,[...base,'amount','medium']);break;
        case 'payment':case 'apply':
          exact(c,c.kind==='payment'?[...base,'amount','medium','split','advance']:[...base,'amount','split']);
          exact(c.split,['dues','principal']);if(!Array.isArray(c.split.dues))throw new RangeError('EVENT_FIELDS');
          for(const a of c.split.dues)exact(a,['month','amount']);break;
        case 'compound':exact(c,base);break;
        case 'accrue':exact(c,[...base,'amount']);break;
        default:throw new RangeError('EVENT_KIND');
      }break;
    }
    case 'void-payment':exact(e,[...base,'loan','target','reason']);break;
    case 'settle-posted':exact(e,[...base,'loan','received','walletApplied','medium']);break;
    case 'udhaari':exact(e,[...base,'command']);exact(e.command,[...base,'account','amount',e.command.kind==='convert'?'destination':'medium']);break;
    case 'manual':exact(e,[...base,'entry']);exact(e.entry,['id','date','postings']);if(!Array.isArray(e.entry.postings))throw new RangeError('EVENT_FIELDS');for(const p of e.entry.postings)exact(p,['account','debit','credit']);break;
    case 'reverse-manual':exact(e,[...base,'target']);break;
    case 'lock':exact(e,[...base,'through']);break;
    default:throw new RangeError('EVENT_KIND');
  }
  return e;
}
const manualChart:readonly Account[]=[{id:'cash',kind:'asset',liquid:true},{id:'bank',kind:'asset',liquid:true},{id:'capital',kind:'equity',liquid:false},{id:'expense',kind:'expense',liquid:false}];
type Loan={timeline:PrincipalTimeline;ledger:CollectionLedger;assessed:Set<string>;effective:string;start:string;opened:string};
class Projection{
  constructor(private readonly linkedConversion:boolean){}
  readonly loans=new Map<string,Loan>();readonly udhaari=new UdhaariLedger();readonly manual=new ManualAccountingBook(manualChart);
  readonly ids=new Map<string,string>();readonly journal:Entry[]=[];readonly catalog=new Map(manualChart.map(a=>[a.id,a]));
  readonly udIds=new Set<string>();last:string|null=null;locked:string|null=null;
  #loan(key:string){const l=this.loans.get(id(key));if(!l)throw new Error('LOAN_UNKNOWN');return l;}
  #entry(e:Entry,loan:string|null=null){
    const postings=e.postings.map(p=>{
      let account=p.account;let kind:Account['kind']='asset';
      if(loan!==null&&account!=='cash'&&account!=='bank'){
        if(account==='income'){account='interest-income';kind='income';}
        else{if(account==='wallet')kind='liability';account='L:'+loan+':'+account;}
      }else if(account==='capital')kind='equity';else if(account==='expense')kind='expense';
      if(!this.catalog.has(account))this.catalog.set(account,Object.freeze({id:account,kind,liquid:false}));
      return Object.freeze({...p,account});
    });
    this.journal.push(Object.freeze({id:e.id,date:e.date,postings:Object.freeze(postings)}));
  }
  #effective(l:Loan,effective:string,ym:string){month(effective);if(effective!==ym&&effective!==nextMonth(ym))throw new Error('EFFECTIVE_MONTH');if(effective<l.effective)throw new Error('EFFECTIVE_ORDER');}
  apply(wire:string):boolean{
    const e=unpack(wire),key=id(e.id,128);calendarDay(e.date);const ym=e.date.slice(0,7);
    const prior=this.ids.get(key);if(prior!==undefined){if(prior!==wire)throw new Error('GLOBAL_ID_CONFLICT');return false;}
    if(this.ids.size>=MAX_EVENTS)throw new RangeError('EVENT_LIMIT');
    if(this.last!==null&&e.date<this.last)throw new Error('DATE_ORDER');
    if(this.locked!==null&&ym<=this.locked)throw new Error('MONTH_LOCKED');
    switch(e.kind){
      case 'open-loan':{
        const loan=id(e.loan);if(this.loans.has(loan))throw new Error('LOAN_EXISTS');
        const timeline=new PrincipalTimeline(e.principal,ym,e.terms),ledger=new CollectionLedger(e.compoundEnabled);
        ledger.execute({id:key,date:e.date,kind:'disburse',amount:e.principal,medium:e.medium},0n);
        this.loans.set(loan,{timeline,ledger,assessed:new Set(),effective:ym,start:ym,opened:e.date});this.#entry(ledger.entries().at(-1)!,loan);break;
      }
      case 'convert-udhaari':{
        if(!this.linkedConversion)throw new Error('CONVERSION_REQUIRES_LINKED_LEDGER');
        const source=id(e.source),loan=id(e.loan);
        if(source===loan||this.loans.has(loan)||this.udIds.has(loan))throw new Error('CONVERSION_DESTINATION');
        if(!this.udIds.has(source))throw new Error('ACCOUNT_STATE');
        const timeline=new PrincipalTimeline(e.amount,ym,e.terms),ledger=new CollectionLedger(e.compoundEnabled);
        this.udhaari.execute({id:key,date:e.date,kind:'convert',account:source,destination:loan,amount:e.amount},this.udhaari.revision);
        ledger.execute({id:key,date:e.date,kind:'conversion-open',amount:e.amount},0n);
        this.loans.set(loan,{timeline,ledger,assessed:new Set(),effective:ym,start:ym,opened:e.date});
        // एकच global journal: उधारी asset कमी, कर्ज principal वाढ; रोख हालचाल नाही.
        const entry=this.udhaari.entries().at(-1)!;
        this.#entry({...entry,postings:entry.postings.map(p=>({...p,account:p.account==='loan:'+loan?'L:'+loan+':principal':p.account}))});
        break;
      }
      case 'terms':{
        const l=this.#loan(e.loan);this.#effective(l,e.effectiveMonth,ym);
        l.timeline.append({id:key,month:e.effectiveMonth,kind:'terms',terms:e.terms},l.timeline.revision);l.effective=e.effectiveMonth;break;
      }
      case 'assess':{
        const l=this.#loan(e.loan);if(l.assessed.has(ym))throw new Error('ASSESSMENT_EXISTS');
        const amount=l.timeline.view(ym).interest;
        if(amount>0n){l.ledger.execute({id:key,date:e.date,kind:'accrue',amount},l.ledger.revision);this.#entry(l.ledger.entries().at(-1)!,e.loan);}
        l.timeline.lockThrough(ym,l.timeline.revision);l.assessed.add(ym);break;
      }
      case 'collect':{
        const l=this.#loan(e.loan),c=e.command;if(c.id!==key||c.date!==e.date||c.kind==='accrue')throw new Error('COMMAND_BINDING');
        const before=l.ledger.principal;l.ledger.execute(c,l.ledger.revision);const delta=l.ledger.principal-before;
        if(delta!==0n){if(e.effectiveMonth===null)throw new Error('EFFECTIVE_REQUIRED');this.#effective(l,e.effectiveMonth,ym);l.timeline.append({id:key,month:e.effectiveMonth,kind:delta>0n?'add':'reduce',amount:delta>0n?delta:-delta},l.timeline.revision);l.effective=e.effectiveMonth;}
        else if(e.effectiveMonth!==null)throw new Error('EFFECTIVE_UNEXPECTED');
        this.#entry(l.ledger.entries().at(-1)!,e.loan);break;
      }
      case 'void-payment':{
        if(!this.linkedConversion)throw new Error('LINKED_LEDGER_REQUIRED');
        const l=this.#loan(e.loan),target=id(e.target,128);
        const originalWire=this.ids.get(target);
        if(e.reason!=='entry-error-no-funds-received'||!originalWire||[...this.ids.keys()].at(-1)!==target)throw new Error('VOID_DEPENDENCY');
        const original=unpack(originalWire);
        if(original.kind!=='collect'||original.loan!==e.loan||original.command.kind!=='payment'||original.date!==e.date)throw new Error('VOID_TARGET');
        const delta=original.command.split.principal;
        if(delta>0n){
          const effective=original.effectiveMonth;if(effective===null)throw new Error('EFFECTIVE_REQUIRED');
          this.#effective(l,effective,ym);
          l.timeline.append({id:key,month:effective,kind:'add',amount:delta},l.timeline.revision);
        }
        l.ledger.execute({id:key,date:e.date,kind:'void-payment',target},l.ledger.revision);
        this.#entry(l.ledger.entries().at(-1)!,e.loan);break;
      }
      case 'settle-posted':{
        if(!this.linkedConversion)throw new Error('LINKED_LEDGER_REQUIRED');
        const l=this.#loan(e.loan),preview=this.settlement(e.loan,e.date);
        if(!preview.canSettle)throw new Error('SETTLEMENT_NOT_READY:'+preview.reason);
        const principal=l.ledger.principal;
        l.ledger.execute({id:key,date:e.date,kind:'settle-posted',received:e.received,walletApplied:e.walletApplied,medium:e.medium},l.ledger.revision);
        if(principal>0n){
          const effective=nextMonth(ym);this.#effective(l,effective,ym);
          l.timeline.append({id:key,month:effective,kind:'reduce',amount:principal},l.timeline.revision);l.effective=effective;
        }
        this.#entry(l.ledger.entries().at(-1)!,e.loan);break;
      }
      case 'udhaari':{
        const c=e.command;if(c.id!==key||c.date!==e.date)throw new Error('COMMAND_BINDING');
        if(c.kind==='convert')throw new Error('CONVERSION_NOT_INTEGRATED');
        this.udhaari.execute(c,this.udhaari.revision);this.udIds.add(c.account);this.#entry(this.udhaari.entries().at(-1)!);break;
      }
      case 'manual':if(e.entry.id!==key||e.entry.date!==e.date)throw new Error('COMMAND_BINDING');this.manual.append(e.entry,this.manual.revision);this.#entry(this.manual.entries().at(-1)!);break;
      case 'reverse-manual':this.manual.reverse(key,id(e.target,128),e.date,this.manual.revision);this.#entry(this.manual.entries().at(-1)!);break;
      case 'lock':{
        const through=month(e.through);if(through>=ym||(this.locked!==null&&through<=this.locked))throw new Error('LOCK_ORDER');
        for(const l of this.loans.values()){l.ledger.lockThrough(through,l.ledger.revision);const locked=l.timeline.lockedThrough;if(through>=l.start&&(locked===null||through>locked))l.timeline.lockThrough(through,l.timeline.revision);}
        this.udhaari.lockThrough(through,this.udhaari.revision);this.manual.lockThrough(through,this.manual.revision);this.locked=through;
        break;
      }
      default:throw new RangeError('EVENT_KIND');
    }
    this.ids.set(key,wire);this.last=e.date;return true;
  }
  settlement(key:string,date:string){
    calendarDay(date);const l=this.#loan(key),ym=date.slice(0,7);
    if(date<l.opened||(this.last!==null&&date<this.last))throw new Error('QUOTE_DATE_ORDER');
    const missing:string[]=[];for(let m=l.start;m<=ym;m=nextMonth(m))if(!l.assessed.has(m))missing.push(m);
    const principal=l.ledger.principal,due=l.ledger.due,wallet=l.ledger.wallet,gross=money(principal+due);
    const reason=this.locked!==null&&ym<=this.locked?'MONTH_LOCKED':missing.length?'UNASSESSED_MONTHS':l.effective>ym?'FUTURE_TERMS_OR_PRINCIPAL':wallet>gross?'WALLET_SURPLUS':gross===0n?'NOTHING_DUE':principal>0n&&ym==='2199-12'?'DATE_RANGE':null;
    const m=l.timeline.view(ym),paidCurrent=l.assessed.has(ym)?money(m.interest-l.ledger.dueFor(ym)):0n;
    const quote=settlementQuote({month:{...m,principal},startDate:l.opened,asOf:date,paidCurrent,pastDue:money(due-l.ledger.dueFor(ym)),lateFee:0n,wallet,proration:'assessed-month'});
    return Object.freeze({date,principal,due,wallet,gross,dues:l.ledger.dues(),missingMonths:Object.freeze(missing),canSettle:reason===null,reason,
      received:wallet<=gross?gross-wallet:0n,walletApplied:wallet<=gross?wallet:gross,quote,quoteOnly:true});
  }
  report(from:string,to:string){return accountingReport([...this.catalog.values()],this.journal,from,to);}
  reconcile(){
    const r=this.report('1900-01-01','2199-12-31'),balances=new Map(r.rows.map(x=>[x.id,money(x.closing)]));
    const check=(account:string,expected:bigint)=>{if((balances.get(account)??0n)!==expected)throw new Error('RECONCILIATION:'+account);};
    let cash=this.udhaari.netCash+this.manual.balance('cash'),bank=this.udhaari.netBank+this.manual.balance('bank'),income=0n;
    for(const [key,l] of this.loans){check('L:'+key+':principal',l.ledger.principal);check('L:'+key+':wallet',-l.ledger.wallet);check('L:'+key+':interest',l.ledger.due);if(l.timeline.view(l.effective).principal!==l.ledger.principal)throw new Error('PRINCIPAL_RECONCILIATION');cash+=l.ledger.netCash;bank+=l.ledger.netBank;income+=l.ledger.interestIncome;}
    for(const key of this.udIds)check('ud:'+key,this.udhaari.view(key)!.outstanding);
    check('cash',cash);check('bank',bank);check('interest-income',-income);check('capital',this.manual.balance('capital'));check('expense',this.manual.balance('expense'));
    return Object.freeze({ok:true,events:this.ids.size,entries:this.journal.length,accounts:balances.size});
  }
  collection(key:string,ym:string){
    const l=this.#loan(key);month(ym);
    return Object.freeze({isAssessed:l.assessed.has(ym),...l.ledger.monthCollection(ym)});
  }
  loan(key:string,ym:string){const l=this.#loan(key);return Object.freeze({actualPrincipal:l.ledger.principal,wallet:l.ledger.wallet,due:l.ledger.due,month:l.timeline.view(ym)});}
}
// संपूर्ण batch स्वतंत्र projection मध्ये replay; त्रुटी आल्यास मूळ state अजिबात बदलत नाही.
export class UnifiedLedger{
  #state:Projection;#log:string[]=[];
  // जुने स्वतंत्र streams हे feature स्वीकारणार नाहीत; linked BusinessLedger स्पष्ट opt-in करतो.
  constructor(private readonly linkedConversion=false){
    if(typeof linkedConversion!=='boolean')throw new RangeError('CONVERSION_OPT_IN');
    this.#state=new Projection(linkedConversion);
  }
  get revision(){return BigInt(this.#log.length);}
  static restore(log:readonly string[],linkedConversion=false):UnifiedLedger{if(!Array.isArray(log)||log.length>MAX_EVENTS)throw new RangeError('EVENT_LIMIT');const l=new UnifiedLedger(linkedConversion);const s=new Projection(linkedConversion);for(const w of log){if(!s.apply(w))throw new Error('DUPLICATE_LOG');}s.reconcile();l.#state=s;l.#log=[...log];return l;}
  // A detached replay owns its projection exclusively until finish. Reuse the already validated
  // prefix instead of replaying it again for every business event. Reconciliation remains
  // mandatory after each batch; any failed append permanently poisons the builder.
  static replayBuilder(linkedConversion=false){
    if(typeof linkedConversion!=='boolean')throw new RangeError('CONVERSION_OPT_IN');
    const state=new Projection(linkedConversion),log:string[]=[];let active=true;
    const check=()=>{if(!active)throw new Error('REPLAY_BUILDER_CLOSED');};
    return Object.freeze({
      get revision(){check();return BigInt(log.length);},
      commit(events:readonly FinancialEvent[],expected:bigint){
        check();
        try{
          if(!Array.isArray(events)||events.length<1||events.length>MAX_BATCH)throw new RangeError('BATCH_LIMIT');
          if(typeof expected!=='bigint'||expected!==BigInt(log.length))throw new Error('VERSION_CONFLICT');
          const wires=Array.from(events,pack);
          let posted=0;
          for(const w of wires){if(state.apply(w)){log.push(w);posted++;}}
          state.reconcile();
          return Object.freeze({posted,duplicates:wires.length-posted,revision:BigInt(log.length)});
        }catch(error){active=false;throw error;}
      },
      loan(key:string,ym:string){check();return state.loan(key,ym);},
      udhaari(key:string){check();return state.udhaari.view(key);},
      finish(){
        check();active=false;state.reconcile();
        const ledger=new UnifiedLedger(linkedConversion);ledger.#state=state;ledger.#log=[...log];return ledger;
      }
    });
  }
  commit(events:readonly FinancialEvent[],expected:bigint){
    if(!Array.isArray(events)||events.length<1||events.length>MAX_BATCH)throw new RangeError('BATCH_LIMIT');
    if(typeof expected!=='bigint'||expected<0n)throw new RangeError('REVISION');
    const wires=Array.from(events,pack);const s=new Projection(this.linkedConversion);for(const w of this.#log)s.apply(w);
    const added:string[]=[];for(const w of wires){if(s.apply(w))added.push(w);}
    if(added.length&&expected!==this.revision)throw new Error('VERSION_CONFLICT');
    s.reconcile();this.#state=s;this.#log=[...this.#log,...added];return Object.freeze({posted:added.length,duplicates:wires.length-added.length,revision:this.revision});
  }
  snapshot():readonly string[]{return Object.freeze([...this.#log]);}
  entries():readonly Entry[]{return Object.freeze([...this.#state.journal]);}
  collection(key:string,ym:string){return this.#state.collection(key,ym);}
  loan(key:string,ym:string){return this.#state.loan(key,ym);}
  settlement(key:string,date:string){return this.#state.settlement(key,date);}
  udhaari(key:string){return this.#state.udhaari.view(key);}
  report(from:string,to:string){return this.#state.report(from,to);}
  reconcile(){return this.#state.reconcile();}
}
