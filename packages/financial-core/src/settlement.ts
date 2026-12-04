import {calendarDay, money, roundHalfUp, simpleInterest} from './core.js';
import type {MonthView} from './terms.js';

// ही फक्त read-only quote आहे; खाते बंद किंवा आर्थिक नोंद करत नाही.
export type SettlementInput=Readonly<{month:MonthView;startDate:string;asOf:string;paidCurrent:bigint;pastDue:bigint;lateFee:bigint;wallet:bigint;proration:'assessed-month'|'rate-days'}>;
function nonnegative(n:bigint):bigint{if(money(n)<0n)throw new RangeError('NEGATIVE');return n;}
export function settlementQuote(input:SettlementInput){
  const {month:m,startDate,asOf,proration}=input;
  const start=calendarDay(startDate),end=calendarDay(asOf);
  if(end<start||asOf.slice(0,7)!==m.month)throw new RangeError('QUOTE_DATE');
  if(typeof m.month!=='string'||!/^\d{4}-\d{2}$/.test(m.month))throw new RangeError('MONTH');
  const first=calendarDay(m.month+'-01');
  const days=new Date(Date.UTC(Number(m.month.slice(0,4)),Number(m.month.slice(5,7)),0)).getUTCDate();
  if(m.days!==days)throw new RangeError('DAYS');
  const elapsed=end-Math.max(first,start)+1;
  const principal=nonnegative(m.principal),assessed=nonnegative(m.interest),paid=nonnegative(input.paidCurrent),past=nonnegative(input.pastDue),fee=nonnegative(input.lateFee),wallet=nonnegative(input.wallet);
  if(proration!=='assessed-month'&&proration!=='rate-days')throw new RangeError('PRORATION');
  let prorated:bigint;
  if(proration==='rate-days'){
    if(m.locked||m.terms.fixedMonthly!==null||m.terms.period==='monthly')throw new Error('RATE_DAYS_UNSUPPORTED');
    if(m.terms.period!=='daily'&&m.terms.period!=='yearly')throw new Error('PERIOD');
    const base=nonnegative(m.base);
    if(simpleInterest(base,m.terms.rate,m.terms.period,days)!==assessed)throw new Error('ASSESSMENT_MISMATCH');
    prorated=simpleInterest(base,m.terms.rate,m.terms.period,elapsed);
  }else prorated=money(roundHalfUp(assessed*BigInt(elapsed),BigInt(days)));
  const option=(interest:bigint)=>{
    const pending=interest>paid?interest-paid:0n;
    const excessPaid=paid>interest?paid-interest:0n;
    const gross=money(principal+past+fee+pending);
    const walletApplied=wallet<gross?wallet:gross;
    return Object.freeze({interest,pending,excessPaid,gross,walletApplied,payable:gross-walletApplied,walletRemaining:wallet-walletApplied});
  };
  return Object.freeze({asOf,daysElapsed:elapsed,daysInMonth:days,principal,pastDue:past,lateFee:fee,full:option(assessed),proRata:option(prorated)});
}
