import {notificationCentre,messageQueue,dailyClosingSummary,privateTestNotice} from './packages/accounts/src/notifications.mjs';
import {dashboardView,widgetLayout} from './packages/accounts/src/dashboard.mjs';
import {BusinessLedger} from './packages/accounts/src/business-ledger.mjs';
import {dayView,monthNotes,passbook,receiptPreview,receiptCorrectionPreview,reminderPreview,rescheduleDate,formatPaise} from './packages/accounts/src/business-views.mjs';
import {parseRate} from './dist/finance/core.js';
const owner='demo',date='2026-12-05',b=new BusinessLedger(owner);
const base=(id,kind)=>({owner,id,date,kind});
const profile=(id,target,name,role='customer')=>({...base(id,'profile'),event:{owner,id,date,kind:'create',profile:{id:target,role,name,mobile:target==='C1'?'0000000001':target==='C2'?'0000000002':'',jobType:'govt',companyDept:'नमुना विभाग',retirementDate:'',note:'प्रात्यक्षिक',guarantorText:'',extraGuarantorsText:''}}});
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
let tab='ledger',selected='C1',sequence=0,privateMode=false,dashboardOpen=true,noticeOpen=false,widgets=widgetLayout();
const filterIds=['query','job','status','type','payment','alert','sort'];
const labels={balances:'व्यवसाय शिल्लक',progress:'व्याज वसुली',alerts:'सूचना',customers:'ग्राहक सूची',cash:'Cash / Bank'};
const signalLabels={'overdue':'वायदा मुदत उलटली','today':'आज वायदा','tomorrow':'उद्या वायदा','past-dues':'मागील व्याज बाकी','unassessed':'व्याज नोंद नाही'};
const showPct=n=>n===null?'लागू नाही':Math.floor(n/100)+'.'+String(n%100).padStart(2,'0')+'%';
const button=(caption,fn)=>{const n=el('button',caption);n.type='button';n.addEventListener('click',()=>{try{fn();$('message').textContent='';}catch(e){$('message').textContent='कृती सुरक्षितपणे थांबली: '+e.message;}});return n;};
function customerList(){
 if(privateMode){render();return;}
 const list=b.profiles({query:$('query').value,role:'customer'});$('customer').replaceChildren();
 for(const p of list){const option=el('option',p.name);option.value=p.id;$('customer').append(option);}
 if(!list.some(p=>p.id===selected))selected=list[0]?.id??'';
 $('customer').value=selected;render();
}
function metric(name,value){const n=el('div',undefined,'metric');n.append(el('span',name,'muted'),el('strong',value));return n;}
function card(title,lines){const n=el('article',undefined,'card');n.append(el('h3',title));for(const line of lines)n.append(el('p',line));return n;}
function showRows(title,rows){const n=card(title,rows.length?rows.map(r=>r.date+' · '+r.category+' · '+rupees(r.incoming)+' जमा / '+rupees(r.outgoing)+(r.correction?' दुरुस्ती (प्रत्यक्ष परतावा नाही)':' खर्च')):['नोंद नाही']);$('panel').append(n);}
function renderDashboard(){
 $('dashboard-content').replaceChildren();$('widget-options').replaceChildren();$('dashboard-date').textContent='';
 $('dashboard').hidden=privateMode||!dashboardOpen;
 if(privateMode||!dashboardOpen)return;
 const ym=$('month').value;
 if(!ym||ym>date.slice(0,7)){$('dashboard-content').append(card('Dashboard',['भविष्यातील महिन्याची प्रत्यक्ष नोंद उपलब्ध नाही.']));return;}
 const filters=Object.fromEntries(filterIds.map(k=>[k,$('dash-'+k).value]));
 const d=dashboardView(b,{month:ym,asOf:date,...filters});
 $('dashboard-date').textContent='नोंदी '+d.asOf+' पर्यंत · वायदा सूचना याच तारखेसाठी · Filters फक्त ग्राहक सूचीवर';
 for(let i=0;i<widgets.length;i++){
  const w=widgets[i],row=el('div',undefined,'row widget-option'),label=el('label'),check=el('input');check.type='checkbox';check.checked=w.visible;
  check.addEventListener('change',()=>{widgets=widgetLayout(widgets.map(x=>({id:x.id,visible:x.id===w.id?check.checked:x.visible})));renderDashboard();});
  label.append(check,document.createTextNode(' '+labels[w.id]));
  const move=delta=>{const copy=[...widgets],j=i+delta;if(j<0||j>=copy.length)return;[copy[i],copy[j]]=[copy[j],copy[i]];widgets=widgetLayout(copy);renderDashboard();};
  const up=button(labels[w.id]+' वर',()=>move(-1)),down=button(labels[w.id]+' खाली',()=>move(1));up.disabled=i===0;down.disabled=i===widgets.length-1;
  row.append(label,up,down);$('widget-options').append(row);
 }
 const values={
  balances:()=>card(labels.balances,['ग्राहक '+d.balances.customers+' · सक्रिय '+d.balances.activeCustomers+' · सक्रिय खाती '+d.balances.activeAccounts,
   'कर्ज मुद्दल '+rupees(d.balances.loanPrincipal),'उधारी शिल्लक '+rupees(d.balances.udhaari),'एकूण बाकी व्याज '+rupees(d.balances.due),'मागील व्याज '+rupees(d.balances.pastDue),'Wallet '+rupees(d.balances.wallet)]),
  progress:()=>{
   const p=d.progress,n=card(labels.progress,['नोंदवलेले व्याज '+rupees(p.assessed),'प्रत्यक्ष Payment मधील व्याज '+rupees(p.cashAllocated),'Wallet मधून व्याज '+rupees(p.walletAllocated),'Settlement मधील व्याज '+rupees(p.settled),'मुद्दलात रूपांतर '+rupees(p.capitalized),'बाकी '+rupees(p.outstanding),'व्याज नोंद नसलेली सक्रिय खाती '+p.unassessedAccounts]);
   for(const [title,bps] of [['वसुली / assessed',p.collectionBps],['वसुली + compound / assessed',p.resolvedBps]]){
    const line=el('label',title+' · '+showPct(bps),'progress-label');
    if(bps!==null){const bar=el('progress');bar.max=10000;bar.value=bps;line.append(bar);}n.append(line);
   }return n;
  },
  alerts:()=>{
   const n=card(labels.alerts,['मुदत उलटली '+d.alerts.overdue,'आज '+d.alerts.today,'उद्या '+d.alerts.tomorrow,'मागील व्याज बाकी ग्राहक '+d.alerts.pastDueCustomers,'व्याज नोंद नसलेले ग्राहक '+d.alerts.unassessedCustomers,'फक्त ledger संकेत; credit score नाही.']);
   const a=el('div',undefined,'actions');
   for(const k of ['overdue','today','tomorrow','past-dues','unassessed'])a.append(button(signalLabels[k],()=>{$('dash-alert').value=k;renderDashboard();}));n.append(a);return n;
  },
  customers:()=>{
   const n=card(labels.customers,[d.matchedCustomers+' / '+d.balances.customers+' ग्राहक']);if(!d.customers.length)n.append(el('p','जुळणारा ग्राहक नाही.'));
   for(const c of d.customers){
    const row=el('div',undefined,'customer-row');row.append(el('strong',c.name),el('p','कर्ज '+rupees(c.loanPrincipal)+' · उधारी '+rupees(c.udhaari)+' · बाकी '+rupees(c.due)),
     el('p',c.accounts.map(a=>a.label+' · '+a.status+(a.payment?' / '+a.payment:'')).join(' | ')||'खाते नाही'),el('p',c.signals.map(k=>signalLabels[k]).join(' · ')||'वायदा / बाकी संकेत नाही'));
    row.append(button('खाते तपशील '+c.name,()=>{$('query').value='';selected=c.id;tab='ledger';customerList();$('customer').focus();}));n.append(row);
   }return n;
  },
  cash:()=>card(labels.cash,['Journal जमा '+rupees(d.cash.incoming),'Journal खर्च '+rupees(d.cash.outgoing),'Net '+rupees(d.cash.net),'दुरुस्ती Net '+rupees(d.cash.correctionNet),'Receipt आधारित जमा '+rupees(d.cash.actualIncoming),'Receipt आधारित खर्च '+rupees(d.cash.actualOutgoing),'Bank statement द्वारे पडताळलेले नाही.'])
 };
 for(const w of widgets)if(w.visible){const n=values[w.id]();n.dataset.widget=w.id;$('dashboard-content').append(n);}
}
function renderNotice(){
 $('notice-content').replaceChildren();$('notice-centre').hidden=privateMode||!noticeOpen;
 if(privateMode||!noticeOpen)return;
 const time=$('notice-time').value;
 if(!time){$('notice-content').append(card('Reminder',['वेळ निवडा.']));return;}
 const n=notificationCentre(b,{date,time,status:$('notice-filter').value});
 const q=messageQueue(b,{type:$('message-type').value,status:$('message-filter').value});
 const reminders=card('स्वयंचलित वेळापत्रक — पूर्वदर्शन',['वेळ झालेली '+n.dueCount+' · आगामी '+n.upcomingCount+' · मुदत उलटली '+n.overdue.length,'Lock-screen मजकूर: '+n.privateTitle]);
 for(const r of n.slots){
  const row=el('div',undefined,'customer-row');row.append(el('p',r.date+' '+r.time+' IST · '+r.status+' · '+r.promise));
  if(r.status==='due')for(const [status,label] of [['acknowledged','पाहिले'],['dismissed','Dismiss']]){
   row.append(button(label+' '+r.time,()=>{const id='demo-'+(++sequence);b.commit([{...base(id,'notice-mark'),promise:r.promise,generation:r.generation,slotDate:r.date,slotTime:r.time,time,status}],b.revision);render();}));
  }reminders.append(row);
 }
 const history=card('Notification History',n.history.length?n.history.map(h=>h.date+' '+h.time+' · '+h.status):['नोंद नाही']);
 const drafts=card('WhatsApp Draft Queue — पाठवलेले नाही',['Pending '+q.pending,'Manual confirmation म्हणजे delivery चा पुरावा नाही.']);
 if(!q.drafts.length)drafts.append(el('p','Draft नाही. नंबर नसेल तर संपर्क तपशीलात जोडा.'));
 const preview=d=>{
  const box=card(d.type==='promise'?'वायदा मसुदा':'Receipt मसुदा',[d.name,'नमुना नंबर +91 '+d.recipient,d.body,d.status,'प्रत्यक्ष पाठवलेले नाही']);
  const status=d.status==='pending'?'confirmed':'pending';
  box.append(button(status==='confirmed'?'Manual confirmation नोंदवा':'Reset confirmation',()=>{const id='demo-'+(++sequence);b.commit([{...base(id,'message-mark'),messageType:d.type,target:d.target,generation:d.generation,contactGeneration:d.contactGeneration,status}],b.revision);render();}));
  drafts.append(box);
 };
 if(q.next)drafts.append(button('Next pending draft',()=>preview(q.next)));
 for(const d of q.drafts){const row=el('div',undefined,'customer-row');row.append(el('p',d.name+' · '+d.type+' · '+d.status),button('मसुदा पाहा '+d.target,()=>preview(d)));drafts.append(row);}
 const messageHistory=card('Manual Message History',q.history.length?q.history.map(h=>h.date+' · '+h.type+' · '+h.target+' · '+h.status):['नोंद नाही']);
 const close=dailyClosingSummary(b,date);
 const closing=card('Daily Closing Summary',['Receipt आधारित जमा '+rupees(close.actualIncoming),'Receipt आधारित खर्च '+rupees(close.actualOutgoing),'Journal शुद्ध '+rupees(close.net),'दुरुस्ती '+rupees(close.correctionNet),'आर्थिक नोंदी '+close.financialEntries,'स्वयंचलित पाठवण्याची वेळ मंजूर नाही.']);
 const test=card('Notification Test',[]);test.append(button('Private test preview',()=>{const x=privateTestNotice();test.append(el('p',x.title+' · '+x.body));}));
 $('notice-content').append(reminders,history,drafts,messageHistory,closing,test);
}
function render(){
 const ym=$('month').value;$('summary').replaceChildren();$('panel').replaceChildren();$('tabs').replaceChildren();
 renderDashboard();renderNotice();$('customer-toolbar').hidden=privateMode;
 if(privateMode){$('panel').append(el('p','गोपनीयता मोड सुरू — स्क्रीनवरील ग्राहक व आर्थिक तपशील लपवले आहेत.'));return;}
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
  const contact=card(v.profile.name,['विभाग: '+v.profile.companyDept,'टीप: '+v.profile.note,'नमुना संपर्क: '+(v.profile.mobile||'नाही')]);
  const label=el('label','नमुना मोबाइल क्रमांक'),input=el('input');input.type='tel';input.maxLength=32;input.value=v.profile.mobile;label.append(input);
  const rev=b.revision,fields=Object.fromEntries(Object.entries(v.profile).filter(([k])=>!['id','role'].includes(k)));
  contact.append(label,button('नमुना संपर्क जतन करा',()=>{const id='demo-'+(++sequence);b.commit([{...base(id,'profile'),event:{owner,id,date,kind:'edit',target:v.profile.id,fields:{...fields,mobile:input.value}}}],rev);render();}));
  $('panel').append(contact);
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
for(const k of filterIds)$('dash-'+k).addEventListener(k==='query'?'input':'change',()=>{try{renderDashboard();}catch(e){$('message').textContent=e.message;}});
$('dash-reset-filter').addEventListener('click',()=>{for(const k of filterIds)$('dash-'+k).value=k==='query'?'':k==='sort'?'name':'all';renderDashboard();});
$('widget-reset').addEventListener('click',()=>{widgets=widgetLayout();renderDashboard();});
$('dashboard-toggle').addEventListener('click',()=>{dashboardOpen=!dashboardOpen;$('dashboard-toggle').setAttribute('aria-expanded',String(dashboardOpen));$('dashboard-toggle').textContent=dashboardOpen?'Dashboard लपवा':'Dashboard दाखवा';renderDashboard();});
for(const id of ['notice-time','notice-filter','message-type','message-filter'])$(id).addEventListener('change',()=>{try{renderNotice();}catch(e){$('message').textContent=e.message;}});
$('notice-toggle').addEventListener('click',()=>{noticeOpen=!noticeOpen;$('notice-toggle').setAttribute('aria-expanded',String(noticeOpen));$('notice-toggle').textContent=noticeOpen?'Reminder Centre लपवा':'Reminder Centre दाखवा';renderNotice();});
$('privacy').addEventListener('click',()=>{
 privateMode=!privateMode;$('privacy').setAttribute('aria-pressed',String(privateMode));
 $('privacy').textContent=privateMode?'गोपनीयता मोड बंद करा':'गोपनीयता मोड';
 if(privateMode){$('query').value='';$('dash-query').value='';$('customer').replaceChildren();$('message').textContent='';render();}
 else customerList();
});
customerList();
