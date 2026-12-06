// एकच append-only stream: ग्राहक व आर्थिक खाते जोडणे अर्धवट होऊ शकत नाही.
import {validateDocument} from './document-workflows.mjs';
import {clock,scheduleSlots,noticeKey,messageKey} from './notification-policy.mjs';
import {CustomerDirectory} from '../../../dist/customers/directory.js';
import {UnifiedLedger} from '../../../dist/finance/unified.js';
import {calendarDay,money} from '../../../dist/finance/core.js';
import {copyFinancialCommands} from '../../data/src/command-copy.mjs';

const MAX_EVENTS=2000,MAX_WIRE=32768;
const id=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new Error('BUSINESS_ID');return v;};
const text=(v,max)=>{if(typeof v!=='string'||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(v))throw new Error('BUSINESS_TEXT');return v;};
const exact=(o,keys)=>{if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))throw new Error('BUSINESS_FIELDS');};
const day=v=>{calendarDay(v);return v;};
const month=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}$/.test(v))throw new Error('BUSINESS_MONTH');day(v+'-01');return v;};
function canonical(v){
  if(typeof v==='bigint')return '{"$bigint":'+JSON.stringify(money(v).toString())+'}';
  if(v===null||typeof v==='string'||typeof v==='boolean')return JSON.stringify(v);
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(!v||typeof v!=='object')throw new Error('BUSINESS_WIRE');
  return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
}
function encode(c){const w=canonical(c);if(w.length>MAX_WIRE)throw new Error('BUSINESS_WIRE');return w;}
function decode(w){
  if(typeof w!=='string'||w.length>MAX_WIRE)throw new Error('BUSINESS_WIRE');
  const v=JSON.parse(w,(_k,x)=>{
    if(x&&typeof x==='object'&&Object.hasOwn(x,'$bigint')){
      if(Object.keys(x).length!==1||typeof x.$bigint!=='string'||! /^(0|-?[1-9]\d{0,23})$/.test(x.$bigint))throw new Error('BUSINESS_BIGINT');
      return money(BigInt(x.$bigint));
    }return x;
  });
  const [c]=copyFinancialCommands([v]);if(encode(c)!==w)throw new Error('BUSINESS_CANONICAL');return c;
}
const common=['owner','id','date','kind'];
const emptyProfile=Object.freeze({name:'',address:'',selfWaNumber:'',upiId:'',logo:null});
function businessProfile(p){
  exact(p,Object.keys(emptyProfile));
  for(const [k,max] of [['name',40],['address',500],['selfWaNumber',15],['upiId',97]])text(p[k],max);
  if(p.name&&(!p.name.trim()||/[\p{Cc}\p{Cf}]/u.test(p.name)))throw new Error('BUSINESS_PROFILE_NAME');
  if(p.selfWaNumber&&!/^[1-9][0-9]{7,14}$/.test(p.selfWaNumber))throw new Error('BUSINESS_PROFILE_PHONE');
  if(p.upiId&&(!p.name||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}@[A-Za-z0-9][A-Za-z0-9.-]{0,31}$/.test(p.upiId)))throw new Error('BUSINESS_PROFILE_UPI');
  if(p.logo!==null){exact(p.logo,['name','mime','content']);validateDocument(p.logo.name,p.logo.mime,p.logo.content);}
  return Object.freeze({...p,logo:p.logo===null?null:Object.freeze({...p.logo})});
}
function cashbookPostings(c){
  if(!['expense','transfer'].includes(c.classification)||!['cash','bank'].includes(c.medium)||money(c.amount)<=0n)throw new Error('CASHBOOK_FIELDS');
  if(!text(c.note,500).trim())throw new Error('CASHBOOK_NOTE');
  const destination=c.classification==='expense'?'expense':c.medium==='cash'?'bank':'cash';
  return [{account:destination,debit:c.amount,credit:0n},{account:c.medium,debit:0n,credit:c.amount}];
}
function checked(c,owner){
  if(c.owner!==owner)throw new Error('BUSINESS_OWNER');id(c.id);day(c.date);
  switch(c.kind){
    case 'business-profile':exact(c,[...common,'profile']);businessProfile(c.profile);break;
    case 'cashbook-entry':exact(c,[...common,'classification','medium','amount','note']);cashbookPostings(c);break;
    case 'cashbook-correction':exact(c,[...common,'target','reason']);id(c.target);if(c.reason!=='entry-error-no-funds-moved')throw new Error('CASHBOOK_CORRECTION_REASON');break;
    case 'settle-account':case 'profile':case 'finance':exact(c,[...common,'event']);break;
    case 'open-account':exact(c,[...common,'customer','label','event']);id(c.customer);text(c.label,200);break;
    case 'convert-account':exact(c,[...common,'label','event']);text(c.label,200);break;
    case 'rename-account':exact(c,[...common,'account','label']);id(c.account);text(c.label,200);break;
    case 'close-account':case 'reopen-account':case 'recycle-account':case 'restore-account':exact(c,[...common,'account']);id(c.account);break;
    case 'link-guarantor':case 'unlink-guarantor':exact(c,[...common,'account','guarantor']);id(c.account);id(c.guarantor);break;
    case 'document-add':exact(c,[...common,'customer','document','name','mime','content']);id(c.customer);id(c.document);validateDocument(c.name,c.mime,c.content);break;
    case 'document-remove':case 'document-restore':exact(c,[...common,'customer','document']);id(c.customer);id(c.document);break;
    case 'promise-create':case 'promise-edit':exact(c,[...common,'promise','account','dueDate','note']);id(c.promise);id(c.account);day(c.dueDate);text(c.note,4000);break;
    case 'notice-mark':exact(c,[...common,'promise','generation','slotDate','slotTime','time','status']);id(c.promise);id(c.generation);day(c.slotDate);clock(c.slotTime);clock(c.time);
      if(!['acknowledged','dismissed'].includes(c.status))throw new Error('NOTICE_STATUS');break;
    case 'message-mark':exact(c,[...common,'messageType','target','generation','contactGeneration','status']);id(c.target);id(c.generation);id(c.contactGeneration);
      if(!['promise','receipt'].includes(c.messageType)||!['confirmed','pending'].includes(c.status))throw new Error('MESSAGE_STATUS');break;
    case 'promise-complete':case 'promise-reopen':case 'promise-cancel':exact(c,[...common,'promise']);id(c.promise);break;
    default:throw new Error('BUSINESS_KIND');
  }
  if(c.event&&(c.event.id!==c.id||c.event.date!==c.date))throw new Error('BUSINESS_BINDING');
  return c;
}
class Projection{
  constructor(owner,finance=new UnifiedLedger(true)){this.owner=owner;this.businessProfile=emptyProfile;this.directory=new CustomerDirectory(owner);this.finance=finance;this.accounts=new Map();this.guarantees=new Map();this.promises=new Map();this.contactGenerations=new Map();this.notices=new Map();this.messageMarks=new Map();this.receipts=new Map();this.documents=new Map();this.events=new Map();this.last='';this.locked='';}
  account(key){const a=this.accounts.get(id(key));if(!a)throw new Error('BUSINESS_ACCOUNT_UNKNOWN');return a;}
  active(key){const a=this.account(key);if(a.status!=='active')throw new Error('BUSINESS_ACCOUNT_INACTIVE');return a;}
  balance(a,ym){
    if(a.type==='loan'){const v=this.finance.loan(a.id,ym);return {principal:v.actualPrincipal,due:v.due,wallet:v.wallet,month:v.month};}
    const v=this.finance.udhaari(a.id);if(!v)throw new Error('BUSINESS_RECONCILIATION');
    return {principal:v.outstanding,due:0n,wallet:0n,udhaari:v};
  }
  draft(type,target){
    let account,generation,event;
    if(type==='promise'){
      const p=this.promises.get(target);if(!p||p.status!=='pending')return null;
      account=this.active(p.account);generation=p.generation;event=p;
    }else if(type==='receipt'){
      const r=this.receipts.get(target);if(!r||r.voided)return null;
      account=this.account(r.account);if(account.status==='recycled')return null;
      generation=target;event=r;
    }else throw new Error('MESSAGE_TYPE');
    const profile=this.directory.get(account.customer),contactGeneration=this.contactGenerations.get(account.customer);
    if(!profile||!profile.mobile||!contactGeneration)return null;
    const key=messageKey(type,target,generation,contactGeneration);
    return Object.freeze({key,type,target,generation,contactGeneration,customer:account.customer,account:account.id,recipient:profile.mobile,
      name:profile.name,event,status:this.messageMarks.get(key)?.status??'pending'});
  }
  apply(c,w){
    if(this.events.has(c.id))throw new Error('BUSINESS_DUPLICATE_LOG');
    if(c.date<this.last)throw new Error('BUSINESS_DATE_ORDER');
    switch(c.kind){
      case 'business-profile':this.businessProfile=businessProfile(c.profile);break;
      case 'cashbook-entry':{
        this.finance.commit([{id:c.id,date:c.date,kind:'manual',entry:{id:c.id,date:c.date,postings:cashbookPostings(c)}}],this.finance.revision);break;
      }
      case 'cashbook-correction':{
        const target=this.events.get(c.target),previous=target&&decode(target);
        if(previous?.kind!=='cashbook-entry'||previous.date!==c.date||[...this.events.keys()].at(-1)!==c.target)throw new Error('CASHBOOK_CORRECTION_DEPENDENCY');
        this.finance.commit([{id:c.id,date:c.date,kind:'reverse-manual',target:c.target}],this.finance.revision);break;
      }
      case 'profile':
        if(c.event.owner!==this.owner)throw new Error('BUSINESS_OWNER');
        this.directory.commit([c.event],this.directory.revision);
        if(c.event.kind==='create')this.contactGenerations.set(c.event.profile.id,c.id);
        if(c.event.kind==='edit')this.contactGenerations.set(c.event.target,c.id);
        break;
      case 'open-account':{
        if(this.directory.get(c.customer)?.role!=='customer')throw new Error('BUSINESS_CUSTOMER_REQUIRED');
        const e=c.event;
        const type=e.kind==='open-loan'?'loan':e.kind==='udhaari'&&e.command?.kind==='open'?'udhaari':null;
        if(type===null)throw new Error('BUSINESS_OPEN_KIND');
        const key=id(type==='loan'?e.loan:e.command.account);
        if(this.accounts.has(key))throw new Error('BUSINESS_ACCOUNT_EXISTS');
        this.finance.commit([e],this.finance.revision);
        this.accounts.set(key,Object.freeze({id:key,customer:c.customer,label:c.label,type,status:'active',opened:c.date,original:type==='loan'?e.principal:e.command.amount}));
        break;
      }
      case 'convert-account':{
        const e=c.event;if(e.kind!=='convert-udhaari')throw new Error('BUSINESS_CONVERSION_KIND');
        const a=this.active(e.source),key=id(e.loan);
        if(a.type!=='udhaari')throw new Error('BUSINESS_ACCOUNT_TYPE');
        if(this.accounts.has(key))throw new Error('BUSINESS_ACCOUNT_EXISTS');
        if([...this.promises.values()].some(p=>p.account===a.id&&p.status==='pending'))throw new Error('BUSINESS_PENDING_PROMISE');
        this.finance.commit([e],this.finance.revision);
        // मूळ खाते व जामीनदारांचा इतिहास कायम; नवीन जामीनदारी आपोआप गृहीत धरू नका.
        this.accounts.set(a.id,Object.freeze({...a,status:'converted',convertedTo:key,convertedOn:c.date}));
        this.accounts.set(key,Object.freeze({id:key,customer:a.customer,label:c.label,type:'loan',status:'active',opened:c.date,original:e.amount,convertedFrom:a.id}));
        break;
      }
      case 'settle-account':{
        const e=c.event;if(e.kind!=='settle-posted')throw new Error('BUSINESS_SETTLEMENT_KIND');
        const a=this.active(e.loan);if(a.type!=='loan')throw new Error('BUSINESS_ACCOUNT_TYPE');
        if([...this.promises.values()].some(p=>p.account===a.id&&p.status==='pending'))throw new Error('BUSINESS_PENDING_PROMISE');
        this.finance.commit([e],this.finance.revision);
        const b=this.balance(a,c.date.slice(0,7));if(b.principal!==0n||b.due!==0n||b.wallet!==0n)throw new Error('BUSINESS_NONZERO');
        this.accounts.set(a.id,Object.freeze({...a,status:'closed',settlementId:c.id,settledOn:c.date}));
        if(e.received>0n)this.receipts.set(c.id,Object.freeze({account:e.loan,date:c.date,received:e.received,medium:e.medium,voided:false}));
        break;
      }
      case 'finance':{
        const e=c.event;
        if(e.kind==='open-loan'||e.kind==='convert-udhaari'||e.kind==='settle-posted'||(e.kind==='udhaari'&&e.command?.kind==='open'))throw new Error('BUSINESS_ACCOUNT_LINK_REQUIRED');
        if(e.kind==='reverse-manual'&&this.events.has(e.target)&&decode(this.events.get(e.target)).kind==='cashbook-entry')throw new Error('CASHBOOK_CORRECTION_REQUIRED');
        if(e.kind==='void-payment'&&[...this.events.keys()].at(-1)!==e.target)throw new Error('BUSINESS_VOID_DEPENDENCY');
        if(['terms','assess','collect','void-payment'].includes(e.kind)){if(this.active(e.loan).type!=='loan')throw new Error('BUSINESS_ACCOUNT_TYPE');}
        if(e.kind==='udhaari'){if(this.active(e.command.account).type!=='udhaari')throw new Error('BUSINESS_ACCOUNT_TYPE');}
        this.finance.commit([e],this.finance.revision);
        if(e.kind==='lock')this.locked=e.through;
        if(e.kind==='collect'&&e.command.kind==='payment'||e.kind==='udhaari'&&e.command.kind==='repay'){
          const cmd=e.command;this.receipts.set(c.id,Object.freeze({account:e.loan??cmd.account,date:c.date,received:cmd.amount,medium:cmd.medium,voided:false}));
        }
        if(e.kind==='void-payment'){
          const original=this.receipts.get(e.target);if(!original)throw new Error('NOTICE_RECEIPT');
          this.receipts.set(e.target,Object.freeze({...original,voided:true}));
        }
        break;
      }
      case 'rename-account':{
        const a=this.account(c.account);if(a.status==='recycled')throw new Error('BUSINESS_ACCOUNT_INACTIVE');
        this.accounts.set(a.id,Object.freeze({...a,label:c.label}));break;
      }
      case 'close-account':case 'reopen-account':case 'recycle-account':case 'restore-account':{
        const a=this.account(c.account);if(c.date.slice(0,7)<=this.locked)throw new Error('MONTH_LOCKED');
        const transitions={'close-account':['active','closed'],'reopen-account':['closed','active'],'recycle-account':['closed','recycled'],'restore-account':['recycled','closed']};
        const [from,to]=transitions[c.kind];if(c.kind==='reopen-account'&&a.settlementId)throw new Error('SETTLED_REOPEN_POLICY');if(a.status!==from)throw new Error('BUSINESS_STATUS');
        if(c.kind==='close-account'||c.kind==='recycle-account'){
          const b=this.balance(a,c.date.slice(0,7));
          if(b.principal!==0n||b.due!==0n||b.wallet!==0n)throw new Error('BUSINESS_NONZERO');
          if([...this.promises.values()].some(p=>p.account===a.id&&p.status==='pending'))throw new Error('BUSINESS_PENDING_PROMISE');
        }
        this.accounts.set(a.id,Object.freeze({...a,status:to}));break;
      }
      case 'link-guarantor':case 'unlink-guarantor':{
        this.active(c.account);if(this.directory.get(c.guarantor)?.role!=='guarantor')throw new Error('BUSINESS_GUARANTOR');
        const set=this.guarantees.get(c.account)??new Set();
        if(c.kind==='link-guarantor'){if(set.has(c.guarantor))throw new Error('BUSINESS_GUARANTOR_EXISTS');set.add(c.guarantor);}
        else if(!set.delete(c.guarantor))throw new Error('BUSINESS_GUARANTOR_UNKNOWN');
        this.guarantees.set(c.account,set);break;
      }
      case 'document-add':{
        if(this.directory.get(c.customer)?.role!=='customer'||this.documents.has(c.document))throw new Error('DOCUMENT_OWNER_OR_ID');
        this.documents.set(c.document,Object.freeze({id:c.document,customer:c.customer,name:c.name,mime:c.mime,content:c.content,date:c.date,removed:false}));break;
      }
      case 'document-remove':case 'document-restore':{
        const d=this.documents.get(c.document);const remove=c.kind==='document-remove';
        if(!d||d.customer!==c.customer||d.removed===remove)throw new Error('DOCUMENT_STATE');
        this.documents.set(d.id,Object.freeze({...d,removed:remove}));break;
      }
      case 'promise-create':case 'promise-edit':{
        this.active(c.account);const previous=this.promises.get(c.promise);
        if(c.kind==='promise-create'?previous!==undefined:(!previous||previous.account!==c.account||previous.status!=='pending'))throw new Error('BUSINESS_PROMISE_STATE');
        this.promises.set(c.promise,Object.freeze({id:c.promise,account:c.account,dueDate:c.dueDate,note:c.note,status:'pending',generation:c.id,scheduledFrom:c.date}));break;
      }
      case 'notice-mark':{
        const p=this.promises.get(c.promise),key=noticeKey(c.promise,c.generation,c.slotDate,c.slotTime);
        if(!p||!scheduleSlots(p).some(s=>s.key===key)||c.slotDate+'T'+c.slotTime>c.date+'T'+c.time)throw new Error('NOTICE_STALE_OR_FUTURE');
        if(this.notices.has(key))throw new Error('NOTICE_ALREADY_MARKED');
        const last=[...this.notices.values()].at(-1);
        if(last&&c.date+'T'+c.time<last.markedDate+'T'+last.markedTime)throw new Error('NOTICE_CLOCK_REWIND');
        this.notices.set(key,Object.freeze({key,promise:c.promise,generation:c.generation,date:c.slotDate,time:c.slotTime,status:c.status,markedDate:c.date,markedTime:c.time,id:c.id}));break;
      }
      case 'message-mark':{
        const draft=this.draft(c.messageType,c.target);
        if(!draft||draft.generation!==c.generation||draft.contactGeneration!==c.contactGeneration)throw new Error('MESSAGE_STALE');
        if(draft.status===c.status)throw new Error('MESSAGE_ALREADY_MARKED');
        this.messageMarks.set(draft.key,Object.freeze({key:draft.key,type:c.messageType,target:c.target,generation:c.generation,contactGeneration:c.contactGeneration,status:c.status,date:c.date,id:c.id}));break;
      }
      case 'promise-complete':case 'promise-reopen':case 'promise-cancel':{
        const p=this.promises.get(c.promise);if(!p)throw new Error('BUSINESS_PROMISE_UNKNOWN');
        const reopen=c.kind==='promise-reopen';this.active(p.account);
        if(reopen?p.status==='pending':p.status!=='pending')throw new Error('BUSINESS_PROMISE_STATE');
        this.promises.set(p.id,Object.freeze({...p,status:reopen?'pending':c.kind==='promise-complete'?'completed':'cancelled',...(reopen?{generation:c.id,scheduledFrom:c.date}:{})}));break;
      }
    }
    this.events.set(c.id,w);this.last=c.date;
  }
  reconcile(){
    const financial=this.finance.reconcile(),directory=this.directory.reconcile();
    if(!financial.ok||!directory.ok)throw new Error('BUSINESS_RECONCILIATION');
    for(const a of this.accounts.values()){
      if(this.directory.get(a.customer)?.role!=='customer')throw new Error('BUSINESS_RECONCILIATION');
      if(a.status==='converted'){
        const target=this.accounts.get(a.convertedTo),v=this.finance.udhaari(a.id);
        if(a.type!=='udhaari'||target?.type!=='loan'||target.customer!==a.customer||target.convertedFrom!==a.id||v?.destination!==target.id||v.converted!==target.original)throw new Error('BUSINESS_RECONCILIATION');
      }
      const b=this.balance(a,this.last.slice(0,7));if(a.status!=='active'&&(b.principal!==0n||b.due!==0n||b.wallet!==0n))throw new Error('BUSINESS_RECONCILIATION');
    }
    for(const [key,ids] of this.guarantees){if(!this.accounts.has(key)||[...ids].some(g=>this.directory.get(g)?.role!=='guarantor'))throw new Error('BUSINESS_RECONCILIATION');}
    for(const p of this.promises.values())if(!this.accounts.has(p.account))throw new Error('BUSINESS_RECONCILIATION');
    return Object.freeze({ok:true,events:this.events.size,accounts:this.accounts.size,financial,directory});
  }
}
function replay(owner,log){
  if(!Array.isArray(log)||log.length>MAX_EVENTS||Object.keys(log).length!==log.length)throw new Error('BUSINESS_LIMIT');
  const finance=UnifiedLedger.replayBuilder(true),p=new Projection(owner,finance);
  for(const w of log){const c=checked(decode(w),owner);p.apply(c,w);}
  p.finance=finance.finish();p.reconcile();return p;
}
export class BusinessLedger{
  #owner;#p;
  constructor(owner){this.#owner=id(owner);this.#p=new Projection(owner);}
  static restore(owner,log){const b=new BusinessLedger(owner);b.#p=replay(owner,log);return b;}
  get revision(){return BigInt(this.#p.events.size);}
  snapshot(){return Object.freeze([...this.#p.events.values()]);}
  reconcile(){return this.#p.reconcile();}
  commit(commands,expected){
    if(typeof expected!=='bigint'||expected<0n||expected>this.revision)throw new Error('BUSINESS_VERSION');
    const pending=new Map();let duplicates=0;
    for(const raw of copyFinancialCommands(commands)){
      const c=checked(raw,this.#owner),w=encode(c);
      const prior=this.#p.events.get(c.id)??pending.get(c.id);
      if(prior!==undefined){if(prior!==w)throw new Error('BUSINESS_ID_CONFLICT');duplicates++;}
      else pending.set(c.id,w);
    }
    if(pending.size===0)return Object.freeze({posted:0,duplicates,revision:this.revision});
    if(expected!==this.revision)throw new Error('BUSINESS_VERSION');
    if(this.#p.events.size+pending.size>MAX_EVENTS)throw new Error('BUSINESS_LIMIT');
    const next=replay(this.#owner,[...this.snapshot(),...pending.values()]);
    this.#p=next;return Object.freeze({posted:pending.size,duplicates,revision:this.revision});
  }
  profiles(filters){return this.#p.directory.search(filters);}
  account(key,ym){
    month(ym);const a=this.#p.account(key);
    return Object.freeze({...a,...(ym>=a.opened.slice(0,7)?this.#p.balance(a,ym):{principal:null,due:null,wallet:null}),
      guarantors:Object.freeze([...(this.#p.guarantees.get(key)??[])].sort().map(g=>this.#p.directory.get(g)))});
  }
  accounts(ym,{customer,status='all',type='all',query=''}={}){
    month(ym);if(customer!==undefined&&this.#p.directory.get(customer)?.role!=='customer')throw new Error('BUSINESS_CUSTOMER_REQUIRED');
    if(!['all','active','closed','recycled','converted'].includes(status)||!['all','loan','udhaari'].includes(type))throw new Error('BUSINESS_FILTER');
    const q=text(query,200).trim().toLowerCase(),matches=new Set(this.#p.directory.search({query}).map(p=>p.id));
    return Object.freeze([...this.#p.accounts.values()].filter(a=>(customer===undefined||a.customer===customer)&&(status==='all'||a.status===status)&&
      (type==='all'||type===a.type)&&(!q||matches.has(a.customer)||a.label.toLowerCase().includes(q))).sort((a,b)=>a.id.localeCompare(b.id,'en')).map(a=>this.account(a.id,ym)));
  }
  customer360(customer,ym){
    const p=this.#p.directory.get(customer);if(p?.role!=='customer')throw new Error('BUSINESS_CUSTOMER_REQUIRED');
    return Object.freeze({profile:p,guarantors:this.#p.directory.linked(customer),accounts:this.accounts(ym,{customer}),
      promises:Object.freeze([...this.#p.promises.values()].filter(x=>this.#p.account(x.account).customer===customer))});
  }
  promises({status='all',asOf}={}){
    if(!['all','pending','completed','cancelled','overdue','today','upcoming'].includes(status))throw new Error('BUSINESS_FILTER');
    if(asOf!==undefined)day(asOf);if(['overdue','today','upcoming'].includes(status)&&asOf===undefined)throw new Error('BUSINESS_DATE');
    return Object.freeze([...this.#p.promises.values()].filter(p=>status==='all'||p.status===status||
      (p.status==='pending'&&((status==='overdue'&&p.dueDate<asOf)||(status==='today'&&p.dueDate===asOf)||(status==='upcoming'&&p.dueDate>asOf)))).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.id.localeCompare(b.id)));
  }
  settlement(key,date){
    const a=this.#p.active(key);if(a.type!=='loan')throw new Error('BUSINESS_ACCOUNT_TYPE');
    day(date);if(date<this.#p.last)throw new Error('QUOTE_DATE_ORDER');
    const q=this.#p.finance.settlement(key,date),pending=[...this.#p.promises.values()].some(p=>p.account===key&&p.status==='pending');
    return Object.freeze({...q,canSettle:q.canSettle&&!pending,reason:pending?'BUSINESS_PENDING_PROMISE':q.reason});
  }
  // Canonical prefix वरून ऐतिहासिक स्थिती; भविष्यातील नाव/Receipt/Promise यात येत नाही.
  viewAt(date){
    day(date);if(this.#p.last<=date)return this;
    const log=this.snapshot(),index=log.findIndex(w=>decode(w).date>date);
    return BusinessLedger.restore(this.#owner,log.slice(0,index<0?log.length:index));
  }
  collection(key,ym){
    month(ym);const a=this.#p.account(key);if(a.type!=='loan')throw new Error('BUSINESS_ACCOUNT_TYPE');
    return this.#p.finance.collection(key,ym);
  }
  documents(customer,{removed=false}={}){
    if(this.#p.directory.get(customer)?.role!=='customer'||typeof removed!=='boolean')throw new Error('DOCUMENT_CUSTOMER');
    return Object.freeze([...this.#p.documents.values()].filter(d=>d.customer===customer&&d.removed===removed).map(({content,...d})=>Object.freeze({...d,bytes:validateDocument(d.name,d.mime,content)})));
  }
  document(customer,key){
    const d=this.#p.documents.get(id(key));if(!d||d.customer!==customer||d.removed)throw new Error('DOCUMENT_STATE');return d;
  }
  noticeHistory(){return Object.freeze([...this.#p.notices.values()]);}
  messageHistory(){return Object.freeze(this.history().filter(c=>c.kind==='message-mark').map(c=>Object.freeze({id:c.id,date:c.date,type:c.messageType,target:c.target,generation:c.generation,contactGeneration:c.contactGeneration,status:c.status})));}
  messageDrafts(){
    return Object.freeze([...this.#p.promises.keys()].map(k=>this.#p.draft('promise',k)).concat([...this.#p.receipts.keys()].map(k=>this.#p.draft('receipt',k))).filter(Boolean));
  }
  businessProfile(){return this.#p.businessProfile;}
  cashbookEntries(){
    const history=this.history(),corrected=new Map(history.filter(c=>c.kind==='cashbook-correction').map(c=>[c.target,c.id]));
    return Object.freeze(history.filter(c=>c.kind==='cashbook-entry').map(c=>Object.freeze({...c,correctedBy:corrected.get(c.id)??null,canCorrect:history.at(-1)?.id===c.id&&c.date.slice(0,7)>this.#p.locked})));
  }
  entries(){return this.#p.finance.entries();}
  report(from,to){return this.#p.finance.report(from,to);}
  history(){return Object.freeze(this.snapshot().map(decode));}
}
