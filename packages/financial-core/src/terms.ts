import {calendarDay, encodePaise, money, simpleInterest, type Period} from './core.js';

// महिनानिहाय संपूर्ण कालावधीचा हिशोब; मधल्या तारखेचे नियम स्वतंत्र मंजुरीनंतर.
export type Terms = Readonly<{
  rate:bigint; period:Period; method:'flat'|'reducing';
  flatBase:bigint|null; fixedMonthly:bigint|null;
}>;
export type Change = Readonly<
  {id:string; month:string; kind:'add'|'reduce'; amount:bigint} |
  {id:string; month:string; kind:'terms'; terms:Terms}
>;
export type MonthView = Readonly<{
  month:string; original:bigint; principal:bigint; base:bigint;
  terms:Terms; interest:bigint; days:number; locked:boolean;
}>;
function month(value:string):string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}$/.test(value)) throw new RangeError('MONTH_FORMAT');
  calendarDay(value+'-01'); return value;
}
function nonnegative(value:bigint):bigint {
  if(money(value)<0n) throw new RangeError('NEGATIVE_AMOUNT');
  return value;
}
function checkedTerms(t:Terms):Terms {
  const {rate,period,method,flatBase,fixedMonthly}=t;
  simpleInterest(0n,rate,period,0);
  if(method!=='flat'&&method!=='reducing') throw new RangeError('METHOD');
  if(method==='flat') {
    if(flatBase===null) throw new RangeError('FLAT_BASE_REQUIRED');
    nonnegative(flatBase);
  } else if(flatBase!==null) throw new RangeError('FLAT_BASE_UNEXPECTED');
  if(fixedMonthly!==null&&nonnegative(fixedMonthly)===0n) throw new RangeError('FIXED_POSITIVE_OR_NULL');
  return Object.freeze({rate,period,method,flatBase,fixedMonthly});
}
function checkedChange(c:Change):Change {
  const {id,month:ym,kind}=c;
  if(typeof id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(id)) throw new RangeError('CHANGE_ID');
  month(ym);
  if(kind==='terms') return Object.freeze({id,month:ym,kind,terms:checkedTerms(c.terms)});
  if(kind!=='add'&&kind!=='reduce') throw new RangeError('CHANGE_KIND');
  const amount=nonnegative(c.amount);
  if(amount===0n) throw new RangeError('ZERO_CHANGE');
  return Object.freeze({id,month:ym,kind,amount});
}
function key(c:Change):string {
  if(c.kind!=='terms') return JSON.stringify([c.month,c.kind,encodePaise(c.amount)]);
  const t=c.terms;
  return JSON.stringify([c.month,c.kind,t.rate.toString(),t.period,t.method,t.flatBase?.toString()??null,t.fixedMonthly?.toString()??null]);
}
// पुढील 31 दिवसांच्या महिन्यातही गणना सुरक्षित असणे आवश्यक.
function validateAccrual(principal:bigint,t:Terms):void {
  if(t.fixedMonthly===null) simpleInterest(t.method==='flat'?t.flatBase!:principal,t.rate,t.period,t.period==='monthly'?1:31);
}
function calculate(ym:string,original:bigint,principal:bigint,t:Terms,locked:boolean):MonthView {
  const days=new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),0)).getUTCDate();
  const base=t.method==='flat'?t.flatBase!:principal;
  const interest=t.fixedMonthly??simpleInterest(base,t.rate,t.period,t.period==='monthly'?1:days);
  return Object.freeze({month:ym,original,principal,base,terms:t,interest,days,locked});
}
// हा स्वतंत्र memory-only reference आहे. Journal posting, actual payment date आणि Auth यात नाहीत.
export class PrincipalTimeline {
  readonly #original:bigint;
  readonly #start:string;
  readonly #initial:Terms;
  #changes:Change[]=[];
  #byId=new Map<string,Change>();
  #revision=0n;
  #lockedThrough:string|null=null;
  constructor(original:bigint,start:string,terms:Terms) {
    this.#original=nonnegative(original); this.#start=month(start); this.#initial=checkedTerms(terms);
    validateAccrual(this.#original,this.#initial);
  }
  get original():bigint{return this.#original;}
  get revision():bigint{return this.#revision;}
  get lockedThrough():string|null{return this.#lockedThrough;}
  changes():readonly Change[]{return Object.freeze([...this.#changes]);}
  #checkRevision(expected:bigint):void{if(expected!==this.#revision) throw new Error('VERSION_CONFLICT');}
  view(ym:string):MonthView {
    month(ym);
    if(ym<this.#start) throw new RangeError('BEFORE_START');
    let principal=this.#original,terms=this.#initial;
    for(const c of this.#changes){
      if(c.month>ym) break;
      if(c.kind==='terms') terms=c.terms;
      else principal=nonnegative(principal+(c.kind==='add'?c.amount:-c.amount));
    }
    return calculate(ym,this.#original,principal,terms,this.#lockedThrough!==null&&ym<=this.#lockedThrough);
  }
  append(input:Change,expected:bigint):'posted'|'duplicate' {
    const c=checkedChange(input),previous=this.#byId.get(c.id);
    if(previous){if(key(previous)!==key(c)) throw new Error('CHANGE_ID_CONFLICT');return 'duplicate';}
    this.#checkRevision(expected);
    if(c.month<this.#start) throw new RangeError('BEFORE_START');
    if(this.#lockedThrough!==null&&c.month<=this.#lockedThrough) throw new Error('MONTH_LOCKED');
    const last=this.#changes.at(-1);
    if(last&&c.month<last.month) throw new Error('OUT_OF_ORDER');
    const old=this.view(c.month);
    const principal=c.kind==='terms'?old.principal:nonnegative(old.principal+(c.kind==='add'?c.amount:-c.amount));
    const terms=c.kind==='terms'?c.terms:old.terms;
    // संभाव्य गणना अपयशी ठरल्यास कोणतीही नोंद बदलू नका.
    validateAccrual(principal,terms);
    this.#changes.push(c);this.#byId.set(c.id,c);this.#revision++;
    return 'posted';
  }
  lockThrough(ym:string,expected:bigint):void {
    month(ym);this.#checkRevision(expected);
    if(ym<this.#start) throw new RangeError('BEFORE_START');
    if(this.#lockedThrough!==null&&ym<this.#lockedThrough) throw new Error('LOCK_CANNOT_REWIND');
    if(ym===this.#lockedThrough)return;
    // प्रत्येक बदलात कमाल महिन्याची गणना पडताळली आहे; लॉक मागे नेऊ नका.
    this.view(ym);
    this.#lockedThrough=ym;this.#revision++;
  }
}
