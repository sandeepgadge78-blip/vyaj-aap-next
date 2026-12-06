import {calendarDay, money, roundHalfUp, simpleInterest} from './core.js';

// आजची तारीख आपोआप निवडू नका; IST business date स्पष्ट द्यावी.
export function lateFee(ym:string,dueDay:number,asOf:string,feePerDay:bigint,paid:boolean,closed:boolean) {
  if(typeof ym!=='string'||!/^\d{4}-\d{2}$/.test(ym)) throw new RangeError('MONTH');
  calendarDay(ym+'-01'); const now=calendarDay(asOf);
  if(!Number.isInteger(dueDay)||dueDay<0||dueDay>31||money(feePerDay)<0n||typeof paid!=='boolean'||typeof closed!=='boolean') throw new RangeError('FEE_INPUT');
  if(dueDay===0) return Object.freeze({dueDate:null,daysLate:0,fee:0n});
  const days=new Date(Date.UTC(Number(ym.slice(0,4)),Number(ym.slice(5,7)),0)).getUTCDate();
  const dueDate=ym+'-'+String(Math.min(days,dueDay)).padStart(2,'0');
  const daysLate=paid||closed||feePerDay===0n?0:Math.max(0,now-calendarDay(dueDate));
  return Object.freeze({dueDate,daysLate,fee:money(feePerDay*BigInt(daysLate))});
}
export type EmiRow=Readonly<{month:number;payment:bigint;principal:bigint;interest:bigint;balance:bigint}>;
// अचूक rational EMI सूत्र; अंतिम हप्ता पैशाच्या rounding नुसार समायोजित.
export function emi(principal:bigint,rate:bigint,months:number,method:'flat'|'reducing') {
  if(money(principal)<=0n||!Number.isInteger(months)||months<1||months>360||(method!=='flat'&&method!=='reducing')) throw new RangeError('EMI_INPUT');
  simpleInterest(0n,rate,'monthly',0);
  const n=BigInt(months),den=1000000n,rows:EmiRow[]=[];
  let balance=principal,totalInterest=0n,totalPayable=0n,nominal=0n;
  const add=(month:number,p:bigint,i:bigint)=>{
    if(p<0n||i<0n||p>balance) throw new Error('EMI_INVARIANT');
    balance-=p;const payment=money(p+i);totalInterest=money(totalInterest+i);totalPayable=money(totalPayable+payment);
    rows.push(Object.freeze({month,payment,principal:p,interest:i,balance}));
  };
  if(method==='flat'||rate===0n){
    const interest=simpleInterest(principal,rate,'monthly',months),total=money(principal+interest);
    nominal=roundHalfUp(total,n);
    let paid=0n,principalPaid=0n;
    for(let month=1;month<=months;month++){
      const cumulative=roundHalfUp(total*BigInt(month),n),p=roundHalfUp(cumulative*principal,total);
      add(month,p-principalPaid,cumulative-paid-(p-principalPaid));paid=cumulative;principalPaid=p;
    }
  }else{
    const a=(den+rate)**n,b=den**n;
    nominal=money(roundHalfUp(principal*rate*a,den*(a-b)));
    for(let month=1;month<=months&&balance>0n;month++){
      const i=simpleInterest(balance,rate,'monthly',1),scheduled=nominal-i;
      if(scheduled<0n) throw new Error('NEGATIVE_AMORTIZATION');
      add(month,month===months||scheduled>=balance?balance:scheduled,i);
    }
  }
  if(balance!==0n||totalPayable!==principal+totalInterest) throw new Error('EMI_INVARIANT');
  return Object.freeze({nominal,totalInterest,totalPayable,schedule:Object.freeze(rows)});
}
