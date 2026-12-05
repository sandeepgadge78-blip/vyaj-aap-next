import {daysBetween,money,parseRate,parseRupees,roundHalfUp,simpleInterest} from '../../../dist/finance/core.js';
import {emi} from '../../../dist/finance/calculators.js';
import {formatPaise,receiptPreview,passbook} from './business-views.mjs';
import {buildQrMatrix} from './qr-matrix.mjs';

export const MAX_DOCUMENT_BYTES=12000;
const imageTypes=['image/jpeg','image/png','image/webp'];
export function validateDocument(name,mime,content){
  if(typeof name!=='string'||!name.trim()||name.length>120||/[\p{Cc}\p{Cf}]/u.test(name))throw new Error('DOCUMENT_NAME');
  if(!imageTypes.includes(mime)||typeof content!=='string'||content.length>16000||!content.length||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(content))throw new Error('DOCUMENT_CONTENT');
  const raw=globalThis.atob(content);
  if(raw.length>MAX_DOCUMENT_BYTES||globalThis.btoa(raw)!==content)throw new Error('DOCUMENT_CONTENT');
  const bytes=Array.from(raw,c=>c.charCodeAt(0));
  const png=bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10';
  const jpeg=bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217;
  const webp=raw.startsWith('RIFF')&&raw.slice(8,12)==='WEBP';
  if(!(mime==='image/png'?png:mime==='image/jpeg'?jpeg:webp))throw new Error('DOCUMENT_TYPE');
  return raw.length;
}
function scoped(ledger,customer,account,ym){
  const a=ledger.account(account,ym);if(a.customer!==customer||a.status==='recycled')throw new Error('DOCUMENT_ACCOUNT');
  return a;
}
export function receiptDocument(ledger,customer,tx){
  const r=receiptPreview(ledger,tx);scoped(ledger,customer,r.account,r.date.slice(0,7));
  const body=[r.status==='voided'?'VOIDED — NOT A VALID RECEIPT':'Receipt '+r.transactionId,r.date,(r.status==='voided'?'Originally recorded INR ':'Received INR ')+formatPaise(r.received),r.medium,r.status].join('\n');
  // Voided receipt remains audit-visible but cannot be used as a valid receipt.
  const qr=r.status==='posted'?qrPayload('VYAJ RECEIPT REFERENCE '+r.transactionId+' '+r.date+' INR '+formatPaise(r.received)):null;
  return Object.freeze({...r,body,qr});
}
export function paymentRequest(ledger,customer,account,date,amount,payee=null){
  daysBetween(date,date);const a=scoped(ledger,customer,account,date.slice(0,7));if(a.status!=='active'||money(amount)<=0n)throw new Error('REQUEST_AMOUNT');
  const body='DEMO PAYMENT REQUEST — NOT RECEIVED\nAccount '+account+'\nINR '+formatPaise(amount)+'\n'+date;
  // Demo has no configured payee; an explicit valid payee is required for a real UPI intent.
  if(payee===null)return Object.freeze({body,qr:qrPayload('VYAJ DEMO REQUEST '+account+' INR '+formatPaise(amount)),payable:false,received:false});
  if(typeof payee?.vpa!=='string'||! /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}@[A-Za-z0-9][A-Za-z0-9.-]{0,31}$/.test(payee.vpa)||
    typeof payee.name!=='string'||!payee.name.trim()||payee.name.length>40||/[\p{Cc}\p{Cf}]/u.test(payee.name))throw new Error('REQUEST_PAYEE');
  const query=new globalThis.URLSearchParams({pa:payee.vpa,pn:payee.name,am:formatPaise(amount),cu:'INR'}).toString();
  const uri='upi://pay?'+query;
  if(new TextEncoder().encode(uri).length>208)throw new Error('REQUEST_LENGTH');
  return Object.freeze({body:'PAYMENT REQUEST — NOT RECEIVED\nPayee '+payee.name+' ('+payee.vpa+')\nINR '+formatPaise(amount)+'\n'+date,qr:qrPayload(uri),payable:true,received:false});
}
function qrPayload(value){
  const {grid,size}=buildQrMatrix(value);
  return Object.freeze({value,size,grid:Object.freeze(grid.map(r=>Object.freeze(Array.from(r))))});
}
export function noteDraft(ledger,customer,account,date){
  daysBetween(date,date);const historical=ledger.viewAt(date),a=scoped(historical,customer,account,date.slice(0,7));
  const p=historical.customer360(customer,date.slice(0,7)).profile;
  return Object.freeze({body:['UNSIGNED DEMO — legal/signature review pending','Date: '+date,'Customer: '+p.name,
    'Account: '+account,'Original principal INR '+formatPaise(a.original),'Current outstanding INR '+(a.principal===null?'unavailable':formatPaise(a.principal)),
    'Terms and signatures must be independently verified. No guarantor liability inferred.','Customer signature: __________________','Guarantor signature (if applicable): __________________'].join('\n'),binding:false});
}
export function passbookDraft(ledger,customer,account,from,to,part='all'){
  scoped(ledger,customer,account,to.slice(0,7));const v=passbook(ledger,account,from,to,{part});
  return Object.freeze({view:v,body:['Passbook '+account+' ('+part+')',from+' to '+to,
    ...v.rows.map(r=>[r.date,r.id,r.category,'In '+formatPaise(r.incoming),'Out '+formatPaise(r.outgoing)].join(' | '))].join('\n')});
}
export function interestEstimate({principal,rate,period,method='simple',mode='duration',unit='months',count='1',start,end}){
  const p=parseRupees(principal),r=parseRate(rate);if(p<=0n||!['monthly','daily','yearly'].includes(period)||!['simple','compound'].includes(method)||!['dates','duration'].includes(mode))throw new Error('ESTIMATE_INPUT');
  if(method==='compound'&&period!=='monthly')throw new Error('ESTIMATE_METHOD');
  let days,months,dayMode;
  if(mode==='dates'){days=daysBetween(start,end);months=Math.floor(days/30);dayMode=true;}
  else{
    if(typeof count!=='string'||!/^[1-9]\d{0,4}$/.test(count)||!['days','months'].includes(unit))throw new Error('ESTIMATE_DURATION');
    const n=Number(count);days=unit==='months'?n*30:n;months=unit==='months'?n:Math.floor(n/30);dayMode=unit==='days';
  }
  if(days>10800)throw new Error('ESTIMATE_DURATION');
  let interest;
  if(method==='compound'){
    let balance=p;for(let i=0;i<months;i++)balance=money(balance+simpleInterest(balance,r,'monthly',1));
    if(dayMode&&days%30)balance=money(balance+roundHalfUp(simpleInterest(balance,r,'monthly',1)*BigInt(days%30),30n));
    interest=money(balance-p);
  }else if(period==='monthly'&&dayMode)interest=money(roundHalfUp(simpleInterest(p,r,'monthly',1)*BigInt(days),30n));
  else interest=simpleInterest(p,r,period,period==='monthly'?months:days);
  return Object.freeze({principal:p,interest,total:money(p+interest),days,months,perDay:days?roundHalfUp(interest,BigInt(days)):0n,
    policy:period==='yearly'?'Actual/365':period==='monthly'&&dayMode?'30-day estimate':'explicit duration',estimateOnly:true});
}
export function emiEstimate({principal,rate,months,method}){
  if(typeof months!=='string'||!/^[1-9]\d{0,2}$/.test(months))throw new Error('EMI_INPUT');
  return Object.freeze({...emi(parseRupees(principal),parseRate(rate),Number(months),method),estimateOnly:true});
}
