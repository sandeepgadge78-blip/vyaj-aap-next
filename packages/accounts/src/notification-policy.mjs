// मंजूर IST schedule; कोणताही network, push किंवा बाह्य संदेश पाठवत नाही.
import {calendarDay} from '../../../dist/finance/core.js';
export const SLOTS=Object.freeze(['10:00','16:00','18:00']);
const OFFSETS=Object.freeze([3,1,0]);
const shift=(date,days)=>new Date((calendarDay(date)+days)*86400000).toISOString().slice(0,10);
export function clock(time){
 if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw new Error('NOTICE_TIME');
 return time;
}
export function noticeKey(promise,generation,date,time){return JSON.stringify([promise,generation,date,time]);}
export function scheduleSlots(p){
 if(p.status!=='pending')return [];
 const out=[];
 for(const offset of OFFSETS){
  const date=shift(p.dueDate,-offset);
  // जुन्या generation च्या, किंवा तयार करण्यापूर्वीच्या नोंदी बनवू नका.
  if(date<p.scheduledFrom)continue;
  calendarDay(date);
  for(const time of SLOTS)out.push(Object.freeze({key:noticeKey(p.id,p.generation,date,time),promise:p.id,generation:p.generation,date,time,offset,zone:'Asia/Kolkata',privateTitle:'व्याज — स्मरणपत्र'}));
 }
 return Object.freeze(out);
}
export function messageKey(type,target,generation,contactGeneration){return JSON.stringify([type,target,generation,contactGeneration]);}
