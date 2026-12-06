// Offline deterministic review only. Input is never evidence of payment or a financial command.
import {calendarDay,parseRupees,roundHalfUp} from '../../../dist/finance/core.js';
const freeze=Object.freeze;
const digits=t=>t.replace(/[०-९]/g,x=>String(x.charCodeAt(0)-0x966));
// Only supported explicit Marathi spoken amounts. Do not treat arbitrary phone/date digits as money.
const spoken=[['साडे तीन हजार','3500'],['साडेतीन हजार','3500'],['साडे दोन हजार','2500'],['अडीच हजार','2500'],['दीड हजार','1500'],['सव्वा हजार','1250'],['पन्नास हजार','50000'],['पंचवीस हजार','25000'],['वीस हजार','20000'],['पंधरा हजार','15000'],['दहा हजार','10000'],...['एक','दोन','तीन','चार','पाच','सहा','सात','आठ','नऊ'].map((x,i)=>[x+' हजार',String((i+1)*1000)]),['शंभर','100'],...['दोनशे','तीनशे','चारशे','पाचशे','सहाशे','सातशे','आठशे','नऊशे'].map((x,i)=>[x,String((i+2)*100)])];
function spokenAmount(text){
 // Prefer longest exact phrase; a phrase followed by another amount is rejected by multi-marker validation.
 for(const [phrase,num] of spoken)text=text.replace(new RegExp('(?<![\\p{L}\\p{M}])'+phrase+'(?![\\p{L}\\p{M}])','gu'),' ₹'+num+' ');
 // Strict numeric amount with explicit scale, no floating point.
 return text.replace(/(?<![\d.,])(\d+(?:\.\d{1,2})?)\s*हजार(?![\p{L}\p{M}])/gu,(_m,n)=>' ₹'+String(parseRupees(n)*10n)+' ');
}
const sum=(rows,key)=>rows.reduce((s,r)=>s+r[key],0n);
const day=t=>{calendarDay(t);return t;};
export function reviewPaymentDraft(source,input){
 if(!['voice','ocr','sms','upi'].includes(source)||typeof input!=='string'||input.length>4000||!input.trim())throw Error('SMART_INPUT');
 let text=source==='upi'?input.trim():digits(input.trim());if(source==='voice')text=spokenAmount(text);
 let amount=null,direction='unknown',reference=null,medium=null,date=null,request=false;
 if(source==='upi'){
  let uri;try{uri=new URL(text);}catch{throw Error('SMART_UPI_FORMAT');}
  if(uri.protocol!=='upi:'||uri.hostname!=='pay'||uri.username||uri.password||uri.port||uri.hash||!['','/'].includes(uri.pathname))throw Error('SMART_UPI_FORMAT');
  for(const k of ['am','cu','pa','tr'])if(uri.searchParams.getAll(k).length>1)throw Error('SMART_AMBIGUOUS');
  const pa=uri.searchParams.get('pa');if(!pa||!/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(pa)||uri.searchParams.has('cu')&&uri.searchParams.get('cu')!=='INR')throw Error('SMART_UPI_FORMAT');
  if(uri.searchParams.has('am'))amount=parseRupees(uri.searchParams.get('am'));
  reference=uri.searchParams.get('tr');medium='upi';request=true;
 }else{
  // Only explicit currency/amount markers; never choose between several amounts.
  if(/-\s*(?:₹|INR|Rs\.?)|(?:₹|INR|Rs\.?)\s*-/i.test(text))throw Error('SMART_AMOUNT');
  const values=[...text.matchAll(/(?:₹|\bINR\b|\bRs\.?|\bamount\s*[:=]|रक्कम\s*[:=])\s*([0-9][0-9,]*(?:\.[0-9]+)?)(?![0-9.,])/giu)].map(m=>m[1]);
  if(!values.length&&source==='voice')values.push(...[...text.matchAll(/(?<![\d.,])([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:रुपये|रुपया|rupees)(?![\p{L}\p{M}])/giu)].map(m=>m[1]));
  if(values.length>1)throw Error('SMART_AMBIGUOUS_AMOUNT');
  if(values.length===1){
   const v=values[0];if(v.includes(',')&&!/^(?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d?(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(v))throw Error('SMART_AMOUNT_GROUPING');
   amount=parseRupees(v.replaceAll(',',''));
  }
  const incoming=/\b(?:credited|received|credit)\b|जमा|मिळाले/iu.test(text),outgoing=/\b(?:debited|sent|debit)\b|वजा|पाठवले/iu.test(text);
  if(incoming&&!outgoing)direction='incoming';else if(outgoing&&!incoming)direction='outgoing';
  const refs=[...text.matchAll(/\b(?:UTR|RRN|reference|ref)\s*[:=#]?\s*([A-Za-z0-9-]{6,40})\b/gi)].map(m=>m[1]);
  if(refs.length>1)throw Error('SMART_AMBIGUOUS_REFERENCE');if(refs.length===1)reference=refs[0];
  const dates=[...text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map(m=>m[0]);
  if(dates.length>1)throw Error('SMART_AMBIGUOUS_DATE');if(dates.length===1)date=day(dates[0]);
  const methods=[['upi',/\b(?:upi|phonepe|gpay|paytm)\b|यूपीआय|युपिआय|फोनपे/iu],['cash',/\bcash\b|रोख|नगद|कॅश/iu],['bank',/\b(?:bank|neft|rtgs|imps|cheque)\b|बँक|बैंक|चेक/iu]].filter(([,r])=>r.test(text)).map(([k])=>k);
  if(methods.length===1)medium=methods[0];
 }
 if(amount!==null&&amount<=0n)throw Error('SMART_AMOUNT');
 if(reference!==null&&!/^[A-Za-z0-9._-]{1,80}$/.test(reference))throw Error('SMART_REFERENCE');
 return freeze({source,amount,direction,reference,medium,date,request,verified:false,canPost:false});
}
// Blank-line separated SMS drafts. Never identify an owner by an amount or choose ambiguous names.
export function reviewDraftBatch(source,input){
 if(typeof input!=='string'||input.length>4000)throw Error('SMART_INPUT');
 const parts=source==='sms'?input.trim().split(/\n\s*\n/):[input];
 if(parts.length>20)throw Error('SMART_BATCH_LIMIT');
 const seen=new Set();
 return freeze(parts.map(raw=>{const draft=reviewPaymentDraft(source,raw),key=draft.reference?.toUpperCase();
  if(key&&seen.has(key))throw Error('SMART_DUPLICATE_REFERENCE');if(key)seen.add(key);return freeze({raw,draft});}));
}
export function draftCandidates(ledger,asOf,input,customer){
 day(asOf);if(typeof input!=='string'||input.length>4000)throw Error('SMART_INPUT');
 const text=digits(input).normalize('NFC').toLowerCase(),b=ledger.viewAt(asOf),accounts=b.accounts(asOf.slice(0,7),{customer,status:'active'}),profiles=new Map(b.profiles({role:'customer'}).map(p=>[p.id,p]));
 const normalized=' '+text.replace(/[^\p{L}\p{M}\p{N}]+/gu,' ')+' ';
 const tokens=new Set(text.match(/(?<![0-9])[0-9]{10}(?![0-9])/g)??[]);
 return freeze(accounts.map(a=>{const p=profiles.get(a.customer),phone=p.mobile.replace(/[^0-9]/g,'').slice(-10),name=p.name.normalize('NFC').toLowerCase().trim();
  // Full-name token boundaries; never choose between same-name accounts or shared phones.
  const match=name.length>=3&&normalized.includes(' '+name.replace(/[^\p{L}\p{M}\p{N}]+/gu,' ')+' ')||phone.length===10&&tokens.has(phone);
  return freeze({id:a.id,customer:a.customer,label:p.name+' · '+a.label,matched:match});}));
}
const band=age=>age===0?'current':age===1?'one':age<=3?'twoToThree':'fourPlus';
const monthIndex=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7));
// Age is based on assessed month, not an invented contractual due date.
export function portfolioReview(ledger,asOf,{customer,scenarioPercent= null,horizon=30}={}){
 day(asOf);if(!Number.isSafeInteger(horizon)||horizon<1||horizon>90||scenarioPercent!==null&&(!Number.isSafeInteger(scenarioPercent)||scenarioPercent<0||scenarioPercent>100))throw Error('SMART_SCENARIO');
 const b=ledger.viewAt(asOf),ym=asOf.slice(0,7),months=new Map(),promises=new Map();
 for(const c of b.history())if(c.kind==='finance'&&c.event.kind==='assess'){
  const k=c.event.loan;if(!months.has(k))months.set(k,new Set());months.get(k).add(c.date.slice(0,7));
 }
 for(const p of b.promises({status:'pending'})){if(!promises.has(p.account))promises.set(p.account,[]);promises.get(p.account).push(p);}
 const rows=b.accounts(ym,{customer,status:'active'}).map(a=>{
  const buckets={current:0n,one:0n,twoToThree:0n,fourPlus:0n};let pastMonths=0,fullyPaid=0,partialPaid=0,priorOutstanding=0;
  if(a.type==='loan')for(const m of months.get(a.id)??[]){const age=monthIndex(ym)-monthIndex(m);if(age<0)throw Error('SMART_AGE');const c=b.collection(a.id,m);buckets[band(age)]+=c.outstanding;
   if(age>0&&c.outstanding>0n)priorOutstanding++;
   if(age>0&&age<=24&&c.isAssessed&&c.assessed>0n){pastMonths++;const paid=c.cashAllocated+c.walletAllocated+c.settled;if(paid===c.assessed)fullyPaid++;else if(paid>0n)partialPaid++;}
  }
  if(Object.values(buckets).reduce((s,v)=>s+v,0n)!==a.due)throw Error('SMART_AGE_RECONCILIATION');
  const ps=promises.get(a.id)??[],overdue=ps.filter(p=>p.dueDate<asOf).length,upcoming=ps.filter(p=>{const d=calendarDay(p.dueDate)-calendarDay(asOf);return d>=0&&d<=horizon;}).length;
  const current=a.type==='loan'?b.collection(a.id,ym):null,unassessed=current!==null&&!current.isAssessed;
  const repaymentPct=pastMonths?Number(roundHalfUp(BigInt(2*fullyPaid+partialPaid)*50n,BigInt(pastMonths))):null;
  // Legacy repayment-only weights, excluding invented due dates and unassessed periods.
  let score=priorOutstanding>=3?58:priorOutstanding===2?46:priorOutstanding===1?(current.assessed>0n&&buckets.one+buckets.twoToThree+buckets.fourPlus<current.assessed?18:32):0;
  if(pastMonths>=2&&repaymentPct<45)score+=22;else if(pastMonths>=2&&repaymentPct<75)score+=10;
  if(overdue&&(a.due>0n||a.type==='udhaari'&&a.principal>0n))score+=(overdue>=2?24:14)/(ps.some(p=>p.dueDate>=asOf)?2:1);
  if(current&&current.outstanding>0n&&current.cashAllocated+current.walletAllocated+current.settled>0n)score+=6;
  score=Math.min(100,score);
  const risk=score>=50?'high':score>=20?'medium':score>0?'follow-up':pastMonths>=2?'low observed':'insufficient history';
  return freeze({id:a.id,customer:a.customer,label:a.label,type:a.type,principal:a.principal,due:a.due,wallet:a.wallet,buckets:freeze(buckets),overdue,upcoming,unassessed,risk,score,pastMonths,fullyPaid,partialPaid,repaymentPct,
   signals:freeze([...(overdue?['overdue promise']:[]),...(buckets.one+buckets.twoToThree+buckets.fourPlus>0n?['prior assessed dues']:[]),...(unassessed?['current month not assessed']:[]),...(a.type==='udhaari'&&a.principal>0n?['udhaari outstanding; no maturity inferred']:[])])});
 });
 const buckets=freeze(Object.fromEntries(['current','one','twoToThree','fourPlus'].map(k=>[k,rows.reduce((s,r)=>s+r.buckets[k],0n)])));
 const due=sum(rows,'due'),udhaari=sum(rows.filter(r=>r.type==='udhaari'),'principal'),eligible=due+udhaari;
 const loans=rows.filter(r=>r.type==='loan'),currentCollections=loans.map(r=>b.collection(r.id,ym)).filter(c=>c.isAssessed),assessed=currentCollections.reduce((s,c)=>s+c.assessed,0n),paid=currentCollections.reduce((s,c)=>s+c.cashAllocated+c.walletAllocated+c.settled,0n);
 const prior=due-buckets.current,overdue=rows.reduce((s,r)=>s+r.overdue,0),upcoming=rows.reduce((s,r)=>s+r.upcoming,0);
 const count=BigInt(loans.length),high=BigInt(loans.filter(r=>r.risk==='high').length),medium=BigInt(loans.filter(r=>r.risk==='medium').length);
 const cap=(n,d,max)=>Number(roundHalfUp(n>=d?BigInt(max)*d:BigInt(max)*n,d));
 // Historical collection, arrears, repayment risk and promise pillars; no fictitious cloud/backup score.
 const health=freeze({collection:assessed>0n?cap(paid,assessed,30):null,
  pastDue:assessed>0n?25-cap(prior,assessed*2n,25):null,
  risk:count&&loans.every(r=>r.risk!=='insufficient history')?20-cap((high*5n+medium*2n)*3n,count*10n,20):null,
  promise:rows.length?15-cap(BigInt(overdue)*3n,BigInt(rows.length),15):null,safety:null,score:null});

 return freeze({asOf,revision:b.revision,rows:freeze(rows),buckets,due,udhaari,health,loanPrincipal:sum(rows.filter(r=>r.type==='loan'),'principal'),wallet:sum(rows,'wallet'),
  overdue,upcoming,horizon,eligible,scenarioPercent,scenarioAmount:scenarioPercent===null?null:roundHalfUp(eligible*BigInt(scenarioPercent),100n)});
}

// Search only known fields and metadata, never raw document content or secrets.
export function universalSearch(ledger,asOf,query){
 day(asOf);if(typeof query!=='string'||query.length>200)throw Error('SMART_QUERY');
 const q=digits(query).normalize('NFC').trim().toLowerCase(),b=ledger.viewAt(asOf);
 const empty=()=>freeze({rows:freeze([]),total:0});
 if(!q)return freeze({accounts:empty(),profiles:empty(),cashbook:empty(),audit:empty()});
 const includes=(...values)=>values.some(v=>digits(String(v??'')).normalize('NFC').toLowerCase().includes(q));
 const amount=v=>v===null||v===undefined?'':String(v/100n)+'.'+String(v%100n).padStart(2,'0');
 const profiles=b.profiles({}),byId=new Map(profiles.map(p=>[p.id,p]));
 const matches=new Set(b.profiles({query}).map(p=>p.id));
 const select=(list,f,map,limit)=>{const hits=list.filter(f);return freeze({total:hits.length,rows:freeze(hits.slice(0,limit).map(x=>freeze(map(x))))});};
 return freeze({
  profiles:select(profiles,p=>matches.has(p.id)||includes(p.id,p.name,p.mobile,p.note,p.companyDept,p.guarantorText,p.extraGuarantorsText),p=>({id:p.id,role:p.role,name:p.name}),20),
  accounts:select(b.accounts(asOf.slice(0,7)),a=>matches.has(a.customer)||includes(a.id,a.label,a.type,a.status,amount(a.principal),amount(a.due),...a.guarantors.map(g=>g.name)),
    a=>({id:a.id,customer:a.customer,name:byId.get(a.customer)?.name,label:a.label,type:a.type,status:a.status,principal:a.principal,due:a.due}),35),
  cashbook:select(b.cashbookEntries(),c=>includes(c.id,c.note,c.medium,c.classification,c.date,amount(c.amount)),c=>({id:c.id,date:c.date,note:c.note,classification:c.classification,medium:c.medium,amount:c.amount,corrected:!!c.correctedBy}),15),
  audit:select(b.history(),c=>includes(c.id,c.date,c.kind,c.event?.kind,c.event?.command?.kind),c=>({id:c.id,date:c.date,kind:c.kind,event:c.event?.kind??null}),15)
 });
}

// Browser-provided on-device recognition only; never fall back to a remote speech service.
export async function startLocalSpeech(Recognition,lang,{active,onText,onEnd}){
 if(!['mr-IN','en-IN'].includes(lang)||typeof active!=='function'||typeof onText!=='function'||typeof onEnd!=='function')throw Error('SMART_VOICE_CONFIG');
 if(typeof Recognition!=='function'||typeof Recognition.available!=='function')throw Error('SMART_LOCAL_VOICE_UNAVAILABLE');
 if(await Recognition.available({langs:[lang],processLocally:true})!=='available'||!active())throw Error('SMART_LOCAL_VOICE_UNAVAILABLE');
 const r=new Recognition();if(!('processLocally' in r))throw Error('SMART_LOCAL_VOICE_UNAVAILABLE');
 r.processLocally=true;if(r.processLocally!==true||!active())throw Error('SMART_LOCAL_VOICE_UNAVAILABLE');r.lang=lang;r.continuous=false;r.interimResults=false;
 let stopped=false;const finish=(reason,abort=false)=>{
  if(stopped)return;stopped=true;r.onresult=r.onerror=r.onend=null;
  if(abort)try{r.abort();}catch{/* already stopped */}
  onEnd(reason);
 };
 r.onresult=e=>{if(stopped)return;if(!active()){finish('cancelled',true);return;}
  const value=e.results?.[0]?.[0]?.transcript;if(typeof value==='string'&&value.length<=4000)onText(value);
  finish('finished',true);
 };
 r.onerror=()=>finish('unavailable',true);r.onend=()=>finish('finished');
 try{r.start();}catch{finish('unavailable',true);throw Error('SMART_LOCAL_VOICE_UNAVAILABLE');}
 return ()=>finish('cancelled',true);
}
