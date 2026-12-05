import {BusinessLedger} from './packages/accounts/src/business-ledger.mjs';
import {dayView,monthNotes,passbook,receiptPreview,receiptCorrectionPreview,reminderPreview,rescheduleDate,formatPaise} from './packages/accounts/src/business-views.mjs';
import {parseRate} from './dist/finance/core.js';
const owner='demo',date='2026-12-05',b=new BusinessLedger(owner);
const base=(id,kind)=>({owner,id,date,kind});
const profile=(id,target,name,role='customer')=>({...base(id,'profile'),event:{owner,id,date,kind:'create',profile:{id:target,role,name,mobile:'',jobType:'govt',companyDept:'नमुना विभाग',retirementDate:'',note:'प्रात्यक्षिक',guarantorText:'',extraGuarantorsText:''}}});
const open=(id,customer,loan,principal)=>({...base(id,'open-account'),customer,label:'नमुना कर्ज '+loan,event:{id,date,kind:'open-loan',loan,principal,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:false}});
const assess=(id,loan)=>({...base(id,'finance'),event:{id,date,kind:'assess',loan}});
const payment={...base('pay1','finance'),event:{id:'pay1',date,kind:'collect',loan:'L1',effectiveMonth:null,command:{id:'pay1',date,kind:'payment',amount:150000n,medium:'upi',split:{principal:0n,dues:[{month:'2026-12',amount:150000n}]},advance:0n}}};
b.commit([profile('c1','C1','नमुना किरण'),profile('c2','C2','नमुना मीरा'),profile('g1','G1','नमुना जामीनदार','guarantor'),
  open('o1','C1','L1',4500000n),open('o2','C2','L2',2000000n),
  {...base('u1','open-account'),customer:'C2',label:'नमुना उधारी',event:{id:'u1',date,kind:'udhaari',command:{id:'u1',date,kind:'open',account:'U1',amount:100000n,medium:'cash'}}},assess('a1','L1'),assess('a2','L2'),payment,
  {...base('gl','link-guarantor'),account:'L1',guarantor:'G1'},{...base('p1','promise-create'),promise:'P1',account:'L1',dueDate:'2026-12-08',note:'नमुना वायदा'}],0n);
const $=id=>document.getElementById(id);
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n;};
const rupees=v=>v===null?'—':'₹'+formatPaise(v);
const tabs=[['ledger','हिशोब'],['terms','मुद्दल / दर'],['promises','वायदे / संपर्क'],['tools','साधने']];
let tab='ledger',selected='C1',sequence=0;
const button=(caption,fn)=>{const n=el('button',caption);n.type='button';n.addEventListener('click',()=>{try{fn();$('message').textContent='';}catch(e){$('message').textContent='कृती सुरक्षितपणे थांबली: '+e.message;}});return n;};
function customerList(){
 const list=b.profiles({query:$('query').value,role:'customer'});$('customer').replaceChildren();
 for(const p of list){const option=el('option',p.name);option.value=p.id;$('customer').append(option);}
 if(!list.some(p=>p.id===selected))selected=list[0]?.id??'';
 $('customer').value=selected;render();
}
function metric(name,value){const n=el('div',undefined,'metric');n.append(el('span',name,'muted'),el('strong',value));return n;}
function card(title,lines){const n=el('article',undefined,'card');n.append(el('h3',title));for(const line of lines)n.append(el('p',line));return n;}
function showRows(title,rows){const n=card(title,rows.length?rows.map(r=>r.date+' · '+r.category+' · '+rupees(r.incoming)+' जमा / '+rupees(r.outgoing)+(r.correction?' दुरुस्ती (प्रत्यक्ष परतावा नाही)':' खर्च')):['नोंद नाही']);$('panel').append(n);}
function render(){
 const ym=$('month').value;$('summary').replaceChildren();$('panel').replaceChildren();$('tabs').replaceChildren();
 for(const [key,label] of tabs){const n=button(label,()=>{tab=key;render();});n.setAttribute('aria-pressed',String(tab===key));$('tabs').append(n);}
 if(!selected||!ym){$('panel').append(el('p','ग्राहक किंवा महिना निवडा.'));return;}
 const v=b.customer360(selected,ym),amount=k=>v.accounts.reduce((s,a)=>s+(k==='original'&&a.convertedFrom?0n:(a[k]??0n)),0n);
 $('summary').append(metric('मूळ मुद्दल',rupees(amount('original'))),metric('सध्याची शिल्लक',rupees(amount('principal'))),metric('बाकी व्याज',rupees(amount('due'))),metric('Advance wallet',rupees(amount('wallet'))));
 if(tab==='ledger')for(const a of v.accounts){
  const n=card(a.label,[a.type+' · '+a.status,'सध्याची शिल्लक '+rupees(a.principal),'बाकी व्याज '+rupees(a.due),'जामीनदार: '+(a.guarantors.map(g=>g.name).join(', ')||'नाही')]);
  if(a.convertedTo)n.append(el('p','नवीन कर्ज: '+a.convertedTo));
  if(a.convertedFrom)n.append(el('p','मूळ उधारी: '+a.convertedFrom));
  if(a.type==='loan'&&a.status==='active'&&ym===date.slice(0,7)){
   n.append(button('Settlement preview '+a.id,()=>{
    const q=b.settlement(a.id,date),rev=b.revision;
    const preview=card('Settlement — फक्त नमुना',['नोंदवलेली बाकी '+rupees(q.gross),'Wallet '+rupees(q.walletApplied),'जमा आवश्यक '+rupees(q.received),'पूर्ण महिना अंदाज '+rupees(q.quote.full.payable),'Pro-rata अंदाज '+rupees(q.quote.proRata.payable),'अंदाजातून व्याजमाफी केली जात नाही.']);
    if(q.canSettle)preview.append(button('नमुना Settlement निश्चित करा',()=>{
     const id='demo-'+(++sequence);b.commit([{...base(id,'settle-account'),event:{id,date,kind:'settle-posted',loan:a.id,received:q.received,walletApplied:q.walletApplied,medium:q.received===0n?'none':'cash'}}],rev);render();
    }));else preview.append(el('p','Settlement बंद: '+q.reason));
    n.append(preview);
   }));
  }
  if(a.type==='udhaari'&&a.status==='active'&&a.principal>0n&&ym===date.slice(0,7)){
   n.append(button('Conversion preview',()=>{
    const id='demo-'+(++sequence),amount=a.principal;
    const preview=card('उधारी ते कर्ज — फक्त नमुना',[rupees(amount),'Cash / Bank बदल: ₹0.00','प्रात्यक्षिक दर: 10% मासिक, reducing; व्याज आपोआप जमा नाही.']);
    preview.append(button('नमुना Conversion निश्चित करा',()=>{
     b.commit([{...base(id,'convert-account'),label:'Converted loan '+a.id,event:{id,date,kind:'convert-udhaari',source:a.id,loan:'converted-'+a.id,amount,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},compoundEnabled:false}}],b.revision);render();
    }));n.append(preview);
   }));
  }
  $('panel').append(n);
 }
 if(tab==='terms')for(const a of v.accounts)$('panel').append(card(a.label,['मूळ मुद्दल '+rupees(a.original),'निवडलेल्या महिन्याचे मुद्दल '+rupees(a.month?.principal??null),'निवडलेल्या महिन्याचे व्याज '+rupees(a.month?.interest??null),'महिन्याची स्थिती: '+(a.month?.locked?'Locked':'Open / उपलब्ध असल्यास')]));
 if(tab==='promises'){
  $('panel').append(card(v.profile.name,['विभाग: '+v.profile.companyDept,'टीप: '+v.profile.note]));
  for(const p of v.promises){const n=card('वायदा '+p.dueDate,[p.status,p.note]);const a=el('div',undefined,'actions');
   if(p.status==='pending'){a.append(button('+3 दिवस',()=>{b.commit([{...base('demo-'+(++sequence),'promise-edit'),promise:p.id,account:p.account,dueDate:rescheduleDate(p.dueDate,3),note:p.note}],b.revision);render();}),button('पूर्ण',()=>{b.commit([{...base('demo-'+(++sequence),'promise-complete'),promise:p.id}],b.revision);render();}));}
   else a.append(button('पुन्हा सुरू',()=>{b.commit([{...base('demo-'+(++sequence),'promise-reopen'),promise:p.id}],b.revision);render();}));
   n.append(a);$('panel').append(n);
  }
  $('panel').append(card('आजच्या reminder वेळा',reminderPreview(b,date).map(r=>r.time+' · '+r.privateTitle)));
 }
 if(tab==='tools'){
  const n=card('Read-only हिशोबाचे साधने',[]),a=el('div',undefined,'actions');a.append(button('दिवसाच्या नोंदी',()=>showRows('दिवस — '+date,dayView(b,date).rows)),button('महिना नोंदी',()=>showRows('महिना — '+ym,monthNotes(b,ym).rows)));
  for(const account of v.accounts)a.append(button('Passbook '+account.id,()=>showRows(account.label,passbook(b,account.id,'2026-12-01','2199-12-31').rows)));
  if(selected==='C1')a.append(button('Receipt preview',()=>{const r=receiptPreview(b,'pay1');$('panel').append(card('Receipt '+r.transactionId,[r.date,rupees(r.received),r.medium,r.status]));}));
  if(selected==='C1')a.append(button('Correction review',()=>{const r=receiptCorrectionPreview(b,'pay1'),rev=b.revision,n=card('Correction review',[rupees(r.receipt.received),'नंतरच्या खाते नोंदी: '+r.laterAccountEvents.length,r.canCommit?'फक्त पैसे आले नसल्यास दुरुस्ती':'दुरुस्ती बंद: '+r.reason]);
   if(r.canCommit)n.append(button('नमुना चुकीची Receipt उलट करा',()=>{const id='demo-'+(++sequence);b.commit([{...base(id,'finance'),event:{id,date,kind:'void-payment',loan:r.receipt.account,target:r.receipt.transactionId,reason:r.allowedReason}}],rev);render();}));
   $('panel').append(n);}));
  n.append(a);$('panel').append(n);
 }
}
$('query').addEventListener('input',customerList);
$('customer').addEventListener('change',()=>{selected=$('customer').value;render();});
$('month').addEventListener('change',()=>{try{render();}catch(e){$('message').textContent=e.message;}});
customerList();
