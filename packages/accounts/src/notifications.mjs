import {calendarDay} from '../../../dist/finance/core.js';
import {dayView,formatPaise} from './business-views.mjs';
import {clock,scheduleSlots} from './notification-policy.mjs';
const freeze=Object.freeze;
// Offline catch-up: due slots are calculated at each read; no repeated write or assumed delivery.
export function notificationCentre(ledger,{date,time,status='all'}){
 calendarDay(date);clock(time);
 if(!['all','due','upcoming','history'].includes(status))throw new Error('NOTICE_FILTER');
 const snapshot=ledger.viewAt(date),history=snapshot.noticeHistory(),marks=new Map(history.map(h=>[h.key,h]));
 const current=snapshot.promises({status:'pending'}),now=date+'T'+time;
 // Same-day prefix has no trusted operation time for legacy events. Mark time is explicit.
 const activeHistory=history.filter(h=>h.markedDate+'T'+h.markedTime<=now),activeMarks=new Set(activeHistory.map(h=>h.key));
 const slots=current.flatMap(p=>scheduleSlots(p)).filter(s=>!activeMarks.has(s.key)).map(s=>freeze({...s,status:s.date+'T'+s.time<=now?'due':'upcoming'}))
  .sort((a,b)=>(a.date+a.time+a.key).localeCompare(b.date+b.time+b.key));
 const overdue=current.filter(p=>p.dueDate<date).map(p=>freeze({promise:p.id,account:p.account,dueDate:p.dueDate,daysLate:calendarDay(date)-calendarDay(p.dueDate)}));
 const due=slots.filter(s=>s.status==='due'),upcoming=slots.filter(s=>s.status==='upcoming');
 return freeze({date,time,zone:'Asia/Kolkata',privateTitle:'व्याज — स्मरणपत्र',dueCount:due.length,upcomingCount:upcoming.length,
  slots:freeze(status==='history'?[]:status==='due'?due:status==='upcoming'?upcoming:slots),overdue:freeze(overdue),
  history:freeze(status==='all'||status==='history'?activeHistory.map(h=>marks.get(h.key)):[])});
}
export function messageQueue(ledger,{type='all',status='pending'}={}){
 if(!['all','promise','receipt'].includes(type)||!['all','pending','confirmed'].includes(status))throw new Error('MESSAGE_FILTER');
 const drafts=ledger.messageDrafts().filter(d=>(type==='all'||d.type===type)&&(status==='all'||d.status===status)).map(d=>{
  // फक्त आवश्यक मजकूर. बाकी शिल्लक/जामीनदार/खाजगी note पाठवू नका.
  const body=d.type==='promise'?'नमस्कार. आपल्या ठरलेल्या वायद्याची तारीख '+d.event.dueDate+' आहे. कृपया संपर्क साधावा.':
   'नमस्कार. दिनांक '+d.event.date+' रोजी ₹'+formatPaise(d.event.received)+' प्राप्त झाले. व्यवहार क्रमांक: '+d.target+'. माध्यम: '+d.event.medium+'.';
  return freeze({key:d.key,type:d.type,target:d.target,generation:d.generation,contactGeneration:d.contactGeneration,customer:d.customer,account:d.account,
   recipient:d.recipient,name:d.name,body,status:d.status,deliveryVerified:false});
 });
 return freeze({drafts:freeze(drafts),pending:drafts.filter(d=>d.status==='pending').length,history:ledger.messageHistory(),next:drafts.find(d=>d.status==='pending')??null});
}
export function dailyClosingSummary(ledger,date){
 calendarDay(date);const snapshot=ledger.viewAt(date),v=dayView(snapshot,date);
 return freeze({date,revision:snapshot.revision,incoming:v.incoming,outgoing:v.outgoing,net:v.net,correctionNet:v.correctionNet,
  actualIncoming:v.actualIncoming,actualOutgoing:v.actualOutgoing,financialEntries:v.rows.filter(r=>r.financial).length,
  overdue:snapshot.promises({status:'overdue',asOf:date}).length,today:snapshot.promises({status:'today',asOf:date}).length,automaticSend:false});
}
export function privateTestNotice(){return freeze({title:'व्याज — स्मरणपत्र',body:'हे फक्त स्थानिक चाचणी पूर्वदर्शन आहे.',delivered:false});}
// Foreground polling फक्त authenticated read वर. Browser बंद/lock झाल्यावर push ची हमी नाही.
export function istClock(epoch=Date.now()){
 if(!Number.isSafeInteger(epoch))throw new Error('NOTICE_CLOCK');
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(epoch)).map(p=>[p.type,p.value]));
 const date=parts.year+'-'+parts.month+'-'+parts.day,time=parts.hour+':'+parts.minute;
 calendarDay(date);clock(time);return freeze({date,time});
}
export function startReminderPolling({read,onUpdate,onError,now=istClock,schedule=setTimeout,cancel=clearTimeout,interval=60000}){
 if(![read,onUpdate,onError,now,schedule,cancel].every(fn=>typeof fn==='function')||!Number.isSafeInteger(interval)||interval<1000||interval>60000)throw new Error('NOTICE_POLLER');
 let stopped=false,timer=null,last='';
 const stop=()=>{stopped=true;if(timer!==null){cancel(timer);timer=null;}};
 const tick=async()=>{
  timer=null;if(stopped)return;
  try{
   const stamp=now();calendarDay(stamp.date);clock(stamp.time);
   const key=stamp.date+'T'+stamp.time;if(last&&key<last)throw new Error('NOTICE_CLOCK_REWIND');last=key;
   const result=await read(stamp);if(stopped)return;
   // Consumer receives current projection only, never an external delivery.
   onUpdate(result);if(!stopped)timer=schedule(tick,interval);
  }catch(error){if(!stopped){stop();onError(error);}}
 };
 void tick();
 return freeze({stop,get stopped(){return stopped;}});
}
