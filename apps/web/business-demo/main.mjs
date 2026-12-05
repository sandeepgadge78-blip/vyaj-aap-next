import {loadDemoPreferences,saveDemoPreferences,presentationPreferences} from './packages/accounts/src/preferences.mjs';
import {guardianAudit,guardianCompare} from './packages/guardian/src/diagnostics.mjs';
import {masterMonthlyReport,masterMonthlyCsv,masterColumns,masterCells} from './packages/accounts/src/master-report.mjs';
import {notificationCentre,messageQueue,dailyClosingSummary,privateTestNotice} from './packages/accounts/src/notifications.mjs';
import {dashboardView,widgetLayout} from './packages/accounts/src/dashboard.mjs';
import {BusinessLedger} from './packages/accounts/src/business-ledger.mjs';
import {activityExplorer,activityCsv,shiftActivityDate,passbook,receiptPreview,receiptCorrectionPreview,reminderPreview,rescheduleDate,formatPaise} from './packages/accounts/src/business-views.mjs';
import {receiptDocument,paymentRequest,noteDraft,passbookDraft,interestEstimate,emiEstimate,MAX_DOCUMENT_BYTES} from './packages/accounts/src/document-workflows.mjs';
import {parseRupees,parseRate} from './dist/finance/core.js';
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
const demoStorage={getItem:key=>window.localStorage.getItem(key),setItem:(key,value)=>window.localStorage.setItem(key,value)};
const faults={script:0,promise:0};
window.addEventListener('error',()=>{faults.script=Math.min(9999,faults.script+1);});
window.addEventListener('unhandledrejection',()=>{faults.promise=Math.min(9999,faults.promise+1);});
let prefs=loadDemoPreferences(demoStorage),settingsOpen=false,guardianOpen=false,guardianTab='Audit',baseline='2026-12-04',cutoff=date;
widgets=prefs.widgets;
function applyPrefs(){
 document.documentElement.dataset.theme=prefs.theme==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):prefs.theme;
 document.documentElement.dataset.density=prefs.density;
}
function storePrefs(next){
 prefs=presentationPreferences(next);widgets=prefs.widgets;applyPrefs();
 return saveDemoPreferences(demoStorage,prefs);
}
applyPrefs();
matchMedia('(prefers-color-scheme: light)').addEventListener('change',applyPrefs);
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
  check.addEventListener('change',()=>{storePrefs({...prefs,widgets:widgets.map(x=>({id:x.id,visible:x.id===w.id?check.checked:x.visible}))});renderDashboard();});
  label.append(check,document.createTextNode(' '+labels[w.id]));
  const move=delta=>{const copy=[...widgets],j=i+delta;if(j<0||j>=copy.length)return;[copy[i],copy[j]]=[copy[j],copy[i]];storePrefs({...prefs,widgets:copy});renderDashboard();};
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
function field(parent,caption,type,value,options){
 const label=el('label',caption),n=el(options?'select':type==='textarea'?'textarea':'input');if(options){for(const [key,title] of options){const o=el('option',title);o.value=key;n.append(o);}}else if(type!=='textarea')n.type=type;
 n.value=value;label.append(n);parent.append(label);return n;
}
function qrGraphic(q){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),full=q.size+8;
 svg.setAttribute('viewBox','0 0 '+full+' '+full);svg.setAttribute('class','qr');svg.setAttribute('role','img');svg.setAttribute('aria-label',q.value);
 const bg=document.createElementNS(ns,'rect');bg.setAttribute('width',full);bg.setAttribute('height',full);bg.setAttribute('fill','white');svg.append(bg);
 const path=document.createElementNS(ns,'path');let d='';for(let y=0;y<q.size;y++)for(let x=0;x<q.size;x++)if(q.grid[y][x])d+='M'+(x+4)+' '+(y+4)+'h1v1h-1z';
 path.setAttribute('d',d);path.setAttribute('fill','black');svg.append(path);return svg;
}
function draftBox(title,body,qr){
 const n=card(title,[]),pre=el('pre',body);n.append(pre);if(qr)n.append(qrGraphic(qr));
 n.append(button('Manual share text',()=>{const t=el('textarea');t.readOnly=true;t.value=body;t.setAttribute('aria-label','Manual share text');n.append(t);t.select();}),
 button('Print preview',()=>{document.body.classList.add('print-draft');n.classList.add('print-target');try{window.print();}finally{n.classList.remove('print-target');document.body.classList.remove('print-draft');}}),
 button('Close preview',()=>n.remove()));return n;
}
function documentTools(v){
 const customer=v.profile.id,n=card('Documents — synthetic only',['फक्त नमुना फोटो: JPEG / PNG / WebP, कमाल 12 KB. प्रत्यक्ष ग्राहक कागदपत्रे वापरू नका.']);
 const name=field(n,'Document name','text','');name.maxLength=120;
 const file=field(n,'Sample image','file','');file.accept='image/jpeg,image/png,image/webp';
 const upload=button('Upload sample document',()=>{});upload.addEventListener('click',async()=>{
  const selectedFile=file.files?.[0],docName=name.value,rev=b.revision;
  if(!selectedFile||selectedFile.size>MAX_DOCUMENT_BYTES){$('message').textContent='Sample image required, max 12 KB';return;}
  upload.disabled=true;
  try{
   const bytes=new Uint8Array(await selectedFile.arrayBuffer());
   if(privateMode||selected!==customer||!n.isConnected||b.revision!==rev)return;
   const id='demo-'+(++sequence),content=btoa(String.fromCharCode(...bytes));
   b.commit([{...base(id,'document-add'),customer,document:id,name:docName,mime:selectedFile.type,content}],rev);render();
  }catch(e){if(n.isConnected&&!privateMode)$('message').textContent='Document rejected: '+e.message;}finally{upload.disabled=false;}
 });n.append(upload);
 for(const d of b.documents(customer)){
  const item=card(d.name,[d.mime+' · '+d.bytes+' bytes']);
  item.append(button('View '+d.name,()=>{const doc=b.document(customer,d.id),img=el('img');img.className='doc-image';img.alt=doc.name;img.src='data:'+doc.mime+';base64,'+doc.content;item.append(img);}),
   button('Remove '+d.name,()=>{const rev=b.revision;item.append(button('Confirm remove '+d.name,()=>{b.commit([{...base('demo-'+(++sequence),'document-remove'),customer,document:d.id}],rev);render();}));}));n.append(item);
 }
 for(const d of b.documents(customer,{removed:true}))n.append(button('Restore '+d.name,()=>{b.commit([{...base('demo-'+(++sequence),'document-restore'),customer,document:d.id}],b.revision);render();}));
 return n;
}
function calculatorTools(){
 const n=card('Calculator — फक्त अंदाज',['व्यवहार नोंदवला जात नाही. मासिक partial-day नियम 30-day estimate; annual Actual/365.']);
 const p=field(n,'Principal INR','text','50000'),r=field(n,'Rate %','text','2'),period=field(n,'Rate period','', 'monthly',[['monthly','Monthly'],['daily','Daily'],['yearly','Yearly']]),
 method=field(n,'Interest method','','simple',[['simple','Simple'],['compound','Monthly compound']]),mode=field(n,'Duration mode','','duration',[['duration','Months / days'],['dates','Dates']]),
 count=field(n,'Duration count','number','1'),unit=field(n,'Duration unit','','months',[['months','Months'],['days','Days']]),
 start=field(n,'Start date','date',date),end=field(n,'End date','date','2027-01-05'),months=field(n,'EMI months','number','12'),
 emiMethod=field(n,'EMI method','','reducing',[['reducing','Reducing'],['flat','Flat']]),out=el('div');
 function result(title,body){out.replaceChildren(draftBox(title,body));}
 n.append(button('Calculate interest estimate',()=>{out.replaceChildren();const v=interestEstimate({principal:p.value,rate:r.value,period:period.value,method:method.value,mode:mode.value,count:count.value,unit:unit.value,start:start.value,end:end.value});
  result('Interest estimate',['Estimate only — no posting','Days '+v.days,'Policy '+v.policy,'Interest '+rupees(v.interest),'Total '+rupees(v.total),'Daily average '+rupees(v.perDay)].join('\n'));}),
 button('Compare EMI methods',()=>{out.replaceChildren();if(period.value!=='monthly')throw new Error('EMI requires monthly rate');const a=emiEstimate({principal:p.value,rate:r.value,months:months.value,method:emiMethod.value}),other=emiMethod.value==='flat'?'reducing':'flat',z=emiEstimate({principal:p.value,rate:r.value,months:months.value,method:other});
  result('EMI estimate — comparison',[emiMethod.value+' EMI '+rupees(a.nominal),'Interest '+rupees(a.totalInterest),'Total '+rupees(a.totalPayable),other+' EMI '+rupees(z.nominal),'Interest '+rupees(z.totalInterest),'Total '+rupees(z.totalPayable),'Month | Payment | Principal | Interest | Balance',...a.schedule.map(x=>[x.month,rupees(x.payment),rupees(x.principal),rupees(x.interest),rupees(x.balance)].join(' | '))].join('\n'));}),out);
 for(const input of [p,r,period,method,mode,count,unit,start,end,months,emiMethod])input.addEventListener('change',()=>out.replaceChildren());
 return n;
}
function openActivity(kind,initial){
 $('panel').querySelector('[data-activity-explorer]')?.remove();
 const n=card(kind==='day'?'Day activity':'Monthly notes',['Read-only journal; filters apply only to detail totals. Bank statement not independently verified.']);
 n.dataset.activityExplorer=kind;
 const range=field(n,kind==='day'?'Activity date':'Activity month',kind==='day'?'date':'month',initial),q=field(n,'Activity search','search','');q.maxLength=200;
 const group=field(n,'Activity group','','all',[['all','All'],['newAccounts','New accounts'],['principalAndCompound','Principal / compound'],['interestAndOther','Interest / other'],['udhaari','Udhaari'],['metadata','History / notes']]);
 const flow=field(n,'Activity flow','','all',[['all','All'],['in','Actual incoming'],['out','Actual outgoing'],['noncash','Noncash'],['correction','Corrections'],['metadata','Metadata']]),category=field(n,'Activity category','','all',[['all','All']]);
 const tools=el('div',undefined,'actions'),out=el('div'),summary=el('div'),detail=el('div');let current=null;
 const labels={newAccounts:'New accounts',principalAndCompound:'Principal / compound',interestAndOther:'Interest / other',udhaari:'Udhaari',metadata:'History / notes'};
 function refresh(){
  out.replaceChildren();summary.replaceChildren();detail.replaceChildren();current=null;
  if(!range.value)return;
  const args=kind==='day'?{date:range.value}:{month:range.value};
  const v=activityExplorer(b,{...args,query:q.value,bucket:group.value,flow:flow.value,category:category.value});
  const chosen=category.value;category.replaceChildren();for(const x of ['all',...v.categories]){const o=el('option',x==='all'?'All':x);o.value=x;category.append(o);}category.value=v.categories.includes(chosen)?chosen:'all';
  if(chosen!==category.value){refresh();return;}current=v;
  summary.append(card('Global totals',['Actual in '+rupees(v.all.actualIncoming),'Actual out '+rupees(v.all.actualOutgoing),'Journal net '+rupees(v.all.net),'Correction net '+rupees(v.all.correctionNet),
   ...v.liquid.map(x=>x.id+' opening '+rupees(x.opening)+' · closing '+rupees(x.closing)),v.trialBalanced?'Journal balanced':'Journal mismatch']));
  if(kind==='month'){const bar=el('div',undefined,'actions');for(const [key,label] of Object.entries(labels)){const btn=button(label+' ('+v.counts[key]+')',()=>{group.value=key;refresh();});btn.setAttribute('aria-pressed',String(group.value===key));bar.append(btn);}summary.append(bar);}
  const f=v.filtered;out.append(card('Filtered totals',['Rows '+f.rows.length,'Actual incoming '+rupees(f.actualIncoming),'Actual outgoing '+rupees(f.actualOutgoing),'Journal net '+rupees(f.net)]));
  for(const r of f.rows){const row=card(r.category+' · '+r.id,[r.date+' · '+(r.name||'—')+' · '+(r.account||'—'),rupees(r.incoming)+' जमा / '+rupees(r.outgoing)+' खर्च',r.correction?'Correction — not actual refund':r.voided?'Voided — not received':r.financial&&r.incoming===0n&&r.outgoing===0n?'Noncash':r.origin]);
   if(r.postings.length)row.append(button('Journal '+r.id,()=>{detail.replaceChildren(card('Journal '+r.id,r.postings.map(p=>p.account+' · Debit '+rupees(p.debit)+' · Credit '+rupees(p.credit))));}));
   out.append(row);
  }
  if(!f.rows.length)out.append(el('p','नोंद नाही'));
 }
 function move(delta){if(kind==='day')range.value=shiftActivityDate(range.value,delta);else{const [y,m]=range.value.split('-').map(Number),d=new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,7);if(d<'1900-01'||d>'2199-12')throw new Error('VIEW_MONTH');range.value=d;}refresh();}
 tools.append(button('Previous '+kind,()=>move(-1)),button('Next '+kind,()=>move(1)),button('Today',()=>{range.value=kind==='day'?date:date.slice(0,7);refresh();}),
 button('Reset activity filters',()=>{q.value='';group.value=flow.value=category.value='all';refresh();}),
 button('CSV preview',()=>{if(current)detail.replaceChildren(draftBox('CSV — filtered rows',activityCsv(current.filtered)));}),
 button('Activity print preview',()=>{if(current){const f=current.filtered;detail.replaceChildren(draftBox('Activity print preview',[current.from+' — '+current.to,'Filtered rows: '+f.rows.length,'Actual incoming '+rupees(f.actualIncoming),'Actual outgoing '+rupees(f.actualOutgoing),'Journal net '+rupees(f.net),...f.rows.map(r=>r.date+' | '+r.category+' | '+(r.name||'—')+' | '+rupees(r.incoming)+' / '+rupees(r.outgoing))].join('\n')));}}),
 button('Close activity',()=>n.remove()));
 n.append(tools,summary,out,detail);for(const input of [range,q,group,flow,category])input.addEventListener(input===q?'input':'change',()=>{try{refresh();}catch(e){$('message').textContent=e.message;}});
 $('panel').append(n);refresh();
}
function profileEditor(profile=null,role='customer'){
 $('panel').querySelector('[data-profile-editor]')?.remove();
 const n=card(profile?'Edit '+role+' profile':'New '+role+' profile',['Sample only. Profile fields never change a financial balance. Unsaved inputs clear when leaving this view.']);n.dataset.profileEditor=role;
 const rev=b.revision,inputs={};
 for(const [key,label,type,max] of [['name','Profile name','text',200],['mobile','Profile mobile','tel',32],['companyDept','Company / Department','text',300],['retirementDate','Retirement date','date',10],['note','Profile note','textarea',4000],['guarantorText','Guarantor reference','text',500],['extraGuarantorsText','Additional guarantor references','text',1500]]){
  inputs[key]=field(n,label,type,profile?.[key]??'');if(type!=='date')inputs[key].maxLength=max;
 }
 inputs.jobType=field(n,'Job type','',''+(profile?.jobType??''),[['','Not specified'],['govt','Govt'],['private','Private'],['business','Business']]);
 n.append(button('Save sample profile',()=>{const id='demo-'+(++sequence),fields=Object.fromEntries(Object.entries(inputs).map(([k,x])=>[k,x.value])),target=profile?.id??'profile-'+id;
  const event=profile?{owner,id,date,kind:'edit',target,fields}:{owner,id,date,kind:'create',profile:{id:target,role,...fields}};
  b.commit([{...base(id,'profile'),event}],rev);
  if(role==='customer'){selected=target;$('query').value='';}customerList();
 }),button('Cancel profile',()=>n.remove()));$('panel').append(n);
}
function openAccountEditor(v){
 $('panel').querySelector('[data-account-editor]')?.remove();const n=card('New sample account',['Explicit principal, rate, method and medium. Preview before recording. No past-due import or automatic interest posting.']);n.dataset.accountEditor='new';
 const rev=b.revision,customer=v.profile.id,label=field(n,'Account label','text',''),type=field(n,'Account type','','loan',[['loan','Interest loan'],['udhaari','Udhaari']]),
 principal=field(n,'Opening principal INR','text',''),rate=field(n,'Opening rate %','text',''),period=field(n,'Opening rate period','','monthly',[['monthly','Monthly'],['daily','Daily'],['yearly','Yearly']]),
 method=field(n,'Opening method','','reducing',[['reducing','Reducing'],['flat','Flat']]),fixed=field(n,'Fixed monthly INR (optional)','text',''),medium=field(n,'Opening medium','','cash',[['cash','Cash'],['upi','UPI'],['bank','Bank']]);
 label.maxLength=200;const compound=field(n,'Monthly compound opt-in','checkbox','');compound.checked=false;
 const preview=el('div');n.append(button('Preview new account',()=>{
  preview.replaceChildren();const p=parseRupees(principal.value);if(p<=0n||!label.value.trim())throw new Error('ACCOUNT_INPUT');
  const id='demo-'+(++sequence),account='account-'+id,cmd={...base(id,'open-account'),customer,label:label.value};
  if(type.value==='loan'){
   const r=parseRate(rate.value);if(r===0n)throw new Error('ZERO_INTEREST_POLICY_PENDING');
   cmd.event={id,date,kind:'open-loan',loan:account,principal:p,terms:{rate:r,period:period.value,method:method.value,flatBase:method.value==='flat'?p:null,fixedMonthly:fixed.value?parseRupees(fixed.value):null},medium:medium.value,compoundEnabled:compound.checked};
  }else cmd.event={id,date,kind:'udhaari',command:{id,date,kind:'open',account,amount:p,medium:medium.value}};
  const trial=BusinessLedger.restore(owner,b.snapshot());trial.commit([cmd],rev);
  preview.append(card('Confirm sample opening',[cmd.label,type.value,rupees(p),'Cash / Bank out '+rupees(p),type.value==='loan'?rate.value+'% '+period.value+' · '+method.value:'Udhaari']),
   button('Confirm sample opening',()=>{b.commit([cmd],rev);render();}));
 }),preview,button('Cancel opening',()=>n.remove()));for(const x of [label,type,principal,rate,period,method,fixed,medium,compound])x.addEventListener('input',()=>preview.replaceChildren());
 $('panel').append(n);
}
function lifecycleControls(a){
 const n=el('div',undefined,'actions');
 if(a.status!=='recycled')n.append(button('Rename '+a.id,()=>{
  const box=card('Rename account',[]),rev=b.revision,label=field(box,'New account label','text',a.label);label.maxLength=200;
  box.append(button('Save account label',()=>{const id='demo-'+(++sequence);b.commit([{...base(id,'rename-account'),account:a.id,label:label.value}],rev);render();}));n.append(box);
 }));
 const choices=a.status==='active'?[['close-account','Close']]:a.status==='closed'?[...(a.settlementId?[]:[['reopen-account','Reopen']]),['recycle-account','Recycle']]:a.status==='recycled'?[['restore-account','Restore']]:[];
 for(const [kind,title] of choices)n.append(button(title+' account '+a.id,()=>{
  const rev=b.revision,id='demo-'+(++sequence),cmd={...base(id,kind),account:a.id},trial=BusinessLedger.restore(owner,b.snapshot());trial.commit([cmd],rev);
  const box=card(title+' account — review',['Sample only; no records permanently deleted. Encrypted service requires PIN.']);
  box.append(button('Confirm '+title+' '+a.id,()=>{b.commit([cmd],rev);render();}));n.append(box);
 }));
 if(a.status==='active')n.append(button('Guarantors '+a.id,()=>{
  const box=card('Account guarantors',[]),rev=b.revision,linked=new Set(a.guarantors.map(g=>g.id));
  for(const g of a.guarantors)box.append(el('p',g.name),button('Unlink '+g.name,()=>{b.commit([{...base('demo-'+(++sequence),'unlink-guarantor'),account:a.id,guarantor:g.id}],rev);render();}));
  const options=b.profiles({role:'guarantor'}).filter(g=>!linked.has(g.id)).map(g=>[g.id,g.name]);
  if(options.length){const select=field(box,'Guarantor profile','',''+options[0][0],options);box.append(button('Link guarantor',()=>{b.commit([{...base('demo-'+(++sequence),'link-guarantor'),account:a.id,guarantor:select.value}],rev);render();}));}
  box.append(button('New guarantor',()=>profileEditor(null,'guarantor')));n.append(box);
 }));
 return n;
}
function promiseEditor(v,p=null){
 $('panel').querySelector('[data-promise-editor]')?.remove();const options=v.accounts.filter(a=>a.status==='active'&&(!p||p.account===a.id)).map(a=>[a.id,a.label]);if(!options.length)throw new Error('NO_ACTIVE_ACCOUNT');
 const rev=b.revision,n=card('Sample promise',[]);n.dataset.promiseEditor='true';
 const acct=field(n,'Promise account','',options[0][0],options),due=field(n,'Promise due date','date',p?.dueDate??date),note=field(n,'Promise note','textarea',p?.note??'');note.maxLength=4000;
 n.append(button('Save sample promise',()=>{const id='demo-'+(++sequence);b.commit([{...base(id,p?'promise-edit':'promise-create'),promise:p?.id??'promise-'+id,account:acct.value,dueDate:due.value,note:note.value}],rev);render();}),button('Cancel promise edit',()=>n.remove()));$('panel').append(n);
}
function financeEditor(account){
 $('panel').querySelector('[data-finance-editor]')?.remove();
 const a=b.account(account.id,date.slice(0,7));if(a.status!=='active')throw new Error('BUSINESS_ACCOUNT_INACTIVE');
 const rev=b.revision,n=card('Sample financial entry '+a.id,['Preview validates a detached ledger; nothing posts before confirmation. Actual cash movement must be explicitly selected.']);n.dataset.financeEditor=a.id;
 const opts=a.type==='loan'?[['payment','Payment / principal return'],['deposit','Wallet deposit'],['apply','Apply wallet — noncash'],['disburse','Principal add'],['assess','Assess current month'],['compound','Capitalise eligible prior dues — noncash']]:[['topup','Udhaari topup'],['repay','Udhaari repayment']];
 const kind=field(n,'Financial action','',opts[0][0],opts),amount=field(n,'Entry amount INR','text',''),medium=field(n,'Entry medium','','cash',[['cash','Cash'],['upi','UPI'],['bank','Bank']]),
 principal=field(n,'Principal allocation INR','text','0'),advance=field(n,'Advance allocation INR','text','0'),effective=field(n,'Effective month for principal movement','month','2027-01');
 const allocation=el('div'),dues=[];
 if(a.type==='loan'){
  const months=[...new Set(b.history().filter(c=>c.kind==='finance'&&c.event.kind==='assess'&&c.event.loan===a.id).map(c=>c.date.slice(0,7)))].sort();
  for(const ym of months){const due=b.collection(a.id,ym).outstanding;if(due<=0n)continue;
   const line=card(ym+' due '+rupees(due),[]),input=field(line,'Interest allocation '+ym,'text','0');dues.push({month:ym,input,due});
   for(const [label,value] of [['Full due',due],['Half due',(due+1n)/2n]])line.append(button(label+' '+ym,()=>{kind.value='payment';principal.value=advance.value='0';for(const x of dues)x.input.value='0';input.value=formatPaise(value);amount.value=formatPaise(value);refresh();}));
   allocation.append(line);
  }
  if(!dues.length)allocation.append(el('p','No assessed dues available.'));
 }else allocation.append(button('Full outstanding',()=>{kind.value='repay';amount.value=formatPaise(a.principal);refresh();}));
 n.append(allocation);const preview=el('div');
 function refresh(){
  preview.replaceChildren();const k=kind.value,loan=a.type==='loan';
  amount.parentElement.hidden=['assess','compound'].includes(k);medium.parentElement.hidden=['apply','assess','compound'].includes(k);
  principal.parentElement.hidden=!loan||!['payment','apply'].includes(k);advance.parentElement.hidden=!loan||k!=='payment';
  effective.parentElement.hidden=!loan||!['payment','apply','disburse','compound'].includes(k);
  allocation.hidden=loan&&!['payment','apply'].includes(k);
 }
 n.append(button('Preview financial entry',()=>{
  preview.replaceChildren();const id='demo-'+(++sequence),k=kind.value,p=['assess','compound'].includes(k)?0n:parseRupees(amount.value);
  if(!['assess','compound'].includes(k)&&p<=0n)throw new Error('ENTRY_AMOUNT');
  let event;
  if(a.type==='udhaari')event={id,date,kind:'udhaari',command:{id,date,kind:k,account:a.id,amount:p,medium:medium.value}};
  else if(k==='assess')event={id,date,kind:'assess',loan:a.id};
  else{
   let command,when=null;
   if(k==='compound'){command={id,date,kind:k};when=effective.value;}
   else if(k==='disburse'){command={id,date,kind:k,amount:p,medium:medium.value};when=effective.value;}
   else if(k==='deposit')command={id,date,kind:'payment',amount:p,medium:medium.value,split:{principal:0n,dues:[]},advance:p};
   else{
    const allocations=dues.map(d=>({month:d.month,amount:parseRupees(d.input.value)})).filter(d=>d.amount!==0n);
    const principalAllocated=parseRupees(principal.value),split={principal:principalAllocated,dues:allocations};
    when=principalAllocated===0n?null:effective.value;
    command=k==='payment'?{id,date,kind:k,amount:p,medium:medium.value,split,advance:parseRupees(advance.value)}:{id,date,kind:k,amount:p,split};
   }
   event={id,date,kind:'collect',loan:a.id,effectiveMonth:when,command};
  }
  const cmd={...base(id,'finance'),event},trial=BusinessLedger.restore(owner,b.snapshot());trial.commit([cmd],rev);const after=trial.account(a.id,date.slice(0,7)),entry=trial.entries().find(e=>e.id===id);
  preview.append(card('Entry review',['Principal '+rupees(a.principal)+' → '+rupees(after.principal),'Due '+rupees(a.due)+' → '+rupees(after.due),'Wallet '+rupees(a.wallet)+' → '+rupees(after.wallet),
   ...(entry?.postings??[]).map(x=>x.account+' Debit '+rupees(x.debit)+' Credit '+rupees(x.credit)),...(!entry?['No cash posting']:[])]),
   button('Confirm financial entry',()=>{b.commit([cmd],rev);render();}));
 }),preview,button('Cancel financial entry',()=>n.remove()));
 for(const x of [kind,amount,medium,principal,advance,effective,...dues.map(d=>d.input)])x.addEventListener('input',refresh);
 $('panel').append(n);refresh();
}
function termsEditor(a){
 $('panel').querySelector('[data-terms-editor]')?.remove();
 const v=b.account(a.id,date.slice(0,7)),t=v.month?.terms;if(!t)throw new Error('TERMS_UNAVAILABLE');
 const n=card('Future term preview '+a.id,['Only explicit effective month. No historical rewrite or unapproved fixed-interest transition.']);n.dataset.termsEditor=a.id;const rev=b.revision;
 const rate=field(n,'New rate %','text',(t.rate/10000n).toString()+'.'+(t.rate%10000n).toString().padStart(4,'0')),
 period=field(n,'New rate period','',t.period,[['monthly','Monthly'],['daily','Daily'],['yearly','Yearly']]),
 method=field(n,'New method','',t.method,[['reducing','Reducing'],['flat','Flat']]),
 flat=field(n,'Explicit flat base INR','text',t.flatBase===null?'':formatPaise(t.flatBase)),
 effective=field(n,'Terms effective month','month','2027-01'),preview=el('div');
 n.append(el('p','Existing fixed monthly amount: '+rupees(t.fixedMonthly)),button('Preview term change',()=>{
  preview.replaceChildren();const id='demo-'+(++sequence),r=parseRate(rate.value);if(r===0n)throw new Error('ZERO_INTEREST_POLICY_PENDING');
  const terms={rate:r,period:period.value,method:method.value,flatBase:method.value==='flat'?parseRupees(flat.value):null,fixedMonthly:t.fixedMonthly};
  const cmd={...base(id,'finance'),event:{id,date,kind:'terms',loan:a.id,effectiveMonth:effective.value,terms}};
  const trial=BusinessLedger.restore(owner,b.snapshot());trial.commit([cmd],rev);
  const after=trial.account(a.id,effective.value).month;
  preview.append(card('Term review',['Effective '+effective.value,'Original principal unchanged '+rupees(v.original),'Estimated full-month interest '+rupees(after.interest),'No cash movement']),button('Confirm term change',()=>{b.commit([cmd],rev);render();}));
 }),preview,button('Cancel term change',()=>n.remove()));
 for(const x of [rate,period,method,flat,effective])x.addEventListener('input',()=>preview.replaceChildren());
 $('panel').append(n);
}
function reportPreview(){
 $('panel').querySelector('[data-master-report]')?.remove();
 const n=card('Master monthly report — 13 columns',['Synthetic only. A4 portrait print preview; detailed landscape optional.']);
 n.dataset.masterReport='true';const ym=field(n,'Report month','month',$('month').value||date.slice(0,7)),out=el('div');let current=null;
 function refresh(){
  out.replaceChildren();current=null;const r=masterMonthlyReport(b,ym.value,date);current=r;
  const paper=card('Master report '+r.month,[r.from+' — '+r.to,r.notes]),wrap=el('div',undefined,'report-scroll'),table=el('table',undefined,'master-table');
  const header=el('thead'),hr=el('tr');for(const [i,c] of masterColumns.entries()){const label=['ग्राहक नाव','मोबाईल','जामीनदार','मूळ मुद्दल','सध्याचे मुद्दल','दर','व्याज जमा','मागील बाकी','एकूण बाकी','वायदा','अ‍ॅडव्हान्स','उधारी','कॅशबुक'][i];const th=el('th',label);th.title=c;hr.append(th);}header.append(hr);table.append(header);
  const body=el('tbody');for(const row of r.rows){const tr=el('tr');for(const x of masterCells(row))tr.append(el('td',x));body.append(tr);}table.append(body);
  const totals=el('tfoot'),tr=el('tr');for(const x of masterCells({...r.totals,name:'Grand total',mobile:'',guarantor:'',rate:'',promise:''}))tr.append(el('td',x));totals.append(tr);table.append(totals);
  wrap.append(table);paper.append(wrap,el('p','Unlinked cashbook '+rupees(r.unallocatedCashbook)+' · Journal net '+rupees(r.journalNet)));
  const controls=el('div',undefined,'actions');controls.append(button('Master CSV preview',()=>{if(current)out.append(draftBox('Master CSV',masterMonthlyCsv(current)));}),
   button('A4 portrait print',()=>printReport(paper,false)),button('A4 landscape print',()=>printReport(paper,true)),
   button('Month closing review',()=>{const locked=b.history().filter(c=>c.kind==='finance'&&c.event.kind==='lock').at(-1)?.event.through??'None';
    out.append(card('Month closing readiness',['Report month '+r.month,'Locked through '+locked,'Journal net '+rupees(r.journalNet),'Verified permanent month-end backup and statement archive not available in this demo. No lock or archive created.']));}));
  out.append(paper,controls);
 }
 function printReport(paper,landscape){const cls=landscape?'master-landscape':'master-portrait';document.body.classList.add('print-draft',cls);paper.classList.add('print-target','master-paper');try{window.print();}finally{document.body.classList.remove('print-draft',cls);paper.classList.remove('print-target','master-paper');}}
 n.append(button('Refresh master report',refresh),out,button('Close master report',()=>n.remove()));
 ym.addEventListener('change',()=>{try{refresh();}catch(e){out.replaceChildren();$('message').textContent=e.message;}});$('panel').append(n);refresh();
}
function cashbookPreview(){
 $('panel').querySelector('[data-cashbook-review]')?.remove();
 const n=card('Cashbook journal review',['Ledger reconciliation only — actual bank statement and approved opening balances are pending.']);n.dataset.cashbookReview='true';
 const from=field(n,'Cashbook from','date',date.slice(0,7)+'-01'),to=field(n,'Cashbook to','date',date),out=el('div');
 function refresh(){out.replaceChildren();const s=b.viewAt(to.value),r=s.report(from.value,to.value);
  out.append(card('Cashbook totals',['Incoming '+rupees(r.liquidIn),'Outgoing '+rupees(r.liquidOut),'Net '+rupees(r.netLiquid),'Income '+rupees(r.income),'Expense '+rupees(r.expense),'Accrual result '+rupees(r.accrualResult),'Trial debit '+rupees(r.trialDebit),'Trial credit '+rupees(r.trialCredit)]));
  for(const row of r.rows.filter(x=>x.liquid||x.kind==='income'||x.kind==='expense'||x.kind==='equity'))out.append(card(row.id,['Opening '+rupees(row.opening),'Debit '+rupees(row.debit),'Credit '+rupees(row.credit),'Closing '+rupees(row.closing)]));
 }
 n.append(button('Refresh cashbook',refresh),out,button('Close cashbook',()=>n.remove()));$('panel').append(n);refresh();
}
function renderSettings(){
 const n=$('settings');n.replaceChildren();n.hidden=privateMode||!settingsOpen;if(n.hidden)return;
 const box=card('Presentation settings',['Only synthetic demo layout is saved on this device. Financial and security policy is unchanged.']);
 const theme=field(box,'Theme','',prefs.theme,[['dark','Dark'],['light','Light'],['system','System']]);
 const density=field(box,'Density','',prefs.density,[['compact','Compact'],['standard','Standard'],['ultra','Ultra']]);
 const status=el('p','');box.append(button('Save presentation',()=>{status.textContent=storePrefs({...prefs,theme:theme.value,density:density.value})?'Saved on this device.':'Applied for this session; storage unavailable.';}),button('Reset presentation',()=>{storePrefs(presentationPreferences());renderSettings();renderDashboard();}),status);
 box.append(card('Approved security policy',['6-digit PIN · 60-second inactivity · background / screen-off lock · critical action verification · offline unlock','Fingerprint / face, recents privacy, screenshot protection: platform support required.','This memory demo is not authenticated. Privacy is concealment, not an actual app lock. PIN setup, logout and native controls require the signed-in shell.']));
 box.append(card('Pending configuration',['Default navigation, business rate, automatic cashbook, business profile/logo, own WhatsApp/UPI and feature manager are not configured here. Existing money rules remain unchanged.']));
 n.append(box);
}
function renderGuardian(){
 const n=$('guardian');n.replaceChildren();n.hidden=privateMode||!guardianOpen;if(n.hidden)return;
 const box=card('Guardian — read-only demo',['No repair, rollback, retry or external actions.']);const nav=el('nav');
 for(const label of ['Audit','Time machine','Comparison','Tests & queue','Crash monitor','System info']){const btn=button(label,()=>{guardianTab=label;renderGuardian();});btn.setAttribute('aria-pressed',String(label===guardianTab));nav.append(btn);}
 box.append(nav);n.append(box);
 if(guardianTab==='Audit'){
  let a;try{a=guardianAudit(b,owner);}catch{box.append(card('Ledger integrity',['FAIL: reconciliation or replay rejected. No repair was attempted.']));return;}
  box.append(card('Ledger integrity',[a.ok?'PASS: current reconciliation, balanced journal and replay':'FAIL: integrity checks', 'Revision '+a.revision+' · accounts '+a.accounts+' · journal entries '+a.journal.entries,'Debit '+rupees(a.journal.debit)+' / Credit '+rupees(a.journal.credit),...a.eventCounts.map(x=>x.kind+': '+x.count)]));
 }else if(guardianTab==='Time machine'||guardianTab==='Comparison'){
  const compare=guardianTab==='Comparison';
  const from=field(box,'Baseline','date',baseline),to=field(box,'As of','date',cutoff);
  if(!compare)from.parentElement.hidden=true;
  const result=el('div');box.append(button('Review snapshot',()=>{
   if(to.value>date)throw new Error('GUARDIAN_FUTURE');
   baseline=from.value;cutoff=to.value;const v=guardianCompare(b,compare?baseline:cutoff,cutoff);
   result.replaceChildren(card('Historical snapshot '+v.after.date,['Revision '+v.after.revision,'Principal '+rupees(v.after.principal),'Due '+rupees(v.after.due),'Wallet '+rupees(v.after.wallet),'Udhaari '+rupees(v.after.udhaari),'Cash net '+rupees(v.after.cashNet)]));
   if(compare)result.append(card('Change from '+v.before.date,['Events '+v.delta.revision,...['principal','due','wallet','udhaari','cashNet'].map(k=>k+' '+rupees(v.delta[k]))]));
  }),result);
 }else if(guardianTab==='Tests & queue'){
  let a;try{a=guardianAudit(b,owner);}catch{box.append(card('Ledger integrity',['FAIL: reconciliation or replay rejected. No repair was attempted.']));return;}
  box.append(card('Live integrity checks',[a.ok?'PASS: actual local ledger checks':'FAIL: actual local ledger checks','Pending promises: '+b.promises({status:'pending'}).length,'Message drafts: '+b.messageDrafts().length,'External delivery and sync queue not connected. Build/CI tests are not run by this screen.']));
 }else if(guardianTab==='Crash monitor'){
  box.append(card('Crash monitoring',['Current page uncaught errors: '+faults.script,'Unhandled promises: '+faults.promise,'Counts only; no error text, customer details, stack or persistent collector. Native crashes are not monitored.']),button('Refresh crash counts',renderGuardian));
 }else box.append(card('System information',['Synthetic in-memory ledger · revision '+b.revision,'Storage: presentation only; encrypted business service separate.','Network: no external connections from this demo. Native security, quota and sync diagnostics not connected.']));
}
function render(){
 const ym=$('month').value;$('summary').replaceChildren();$('panel').replaceChildren();$('tabs').replaceChildren();
 renderDashboard();renderNotice();renderSettings();renderGuardian();$('settings-toggle').hidden=privateMode;$('guardian-toggle').hidden=privateMode;$('customer-toolbar').hidden=privateMode;$('activity-shortcuts').hidden=privateMode;
 if(privateMode){$('panel').append(el('p','गोपनीयता मोड सुरू — स्क्रीनवरील ग्राहक व आर्थिक तपशील लपवले आहेत.'));return;}
 for(const [key,label] of tabs){const n=button(label,()=>{tab=key;render();});n.setAttribute('aria-pressed',String(tab===key));$('tabs').append(n);}
 if(!selected||!ym){$('panel').append(el('p','ग्राहक किंवा महिना निवडा.'));return;}
 const v=b.customer360(selected,ym),amount=k=>v.accounts.reduce((s,a)=>s+(k==='original'&&a.convertedFrom?0n:(a[k]??0n)),0n);
 $('summary').append(metric('मूळ मुद्दल',rupees(amount('original'))),metric('सध्याची शिल्लक',rupees(amount('principal'))),metric('बाकी व्याज',rupees(amount('due'))),metric('Advance wallet',rupees(amount('wallet'))));
 if(tab==='ledger')$('panel').append(button('New sample account',()=>openAccountEditor(v)));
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
  if(a.status==='active'&&ym===date.slice(0,7))n.append(button('Financial entry '+a.id,()=>financeEditor(a)));
  n.append(lifecycleControls(a));$('panel').append(n);
 }
 if(tab==='terms')for(const a of v.accounts){const n=card(a.label,['मूळ मुद्दल '+rupees(a.original),'निवडलेल्या महिन्याचे मुद्दल '+rupees(a.month?.principal??null),'निवडलेल्या महिन्याचे व्याज '+rupees(a.month?.interest??null),'महिन्याची स्थिती: '+(a.month?.locked?'Locked':'Open / उपलब्ध असल्यास')]);if(a.type==='loan'&&a.status==='active'&&ym===date.slice(0,7))n.append(button('Change future terms '+a.id,()=>termsEditor(a)));$('panel').append(n);}
 if(tab==='promises'){
  const contact=card(v.profile.name,['विभाग: '+v.profile.companyDept,'टीप: '+v.profile.note,'नमुना संपर्क: '+(v.profile.mobile||'नाही')]);
  const label=el('label','नमुना मोबाइल क्रमांक'),input=el('input');input.type='tel';input.maxLength=32;input.value=v.profile.mobile;label.append(input);
  const rev=b.revision,fields=Object.fromEntries(Object.entries(v.profile).filter(([k])=>!['id','role'].includes(k)));
  contact.append(button('Call preview',()=>contact.append(card('Call — manual only',[v.profile.mobile||'No phone', 'Demo: no call placed']))));
  contact.append(label,button('नमुना संपर्क जतन करा',()=>{const id='demo-'+(++sequence);b.commit([{...base(id,'profile'),event:{owner,id,date,kind:'edit',target:v.profile.id,fields:{...fields,mobile:input.value}}}],rev);render();}));
  contact.append(button('Edit customer profile',()=>profileEditor(v.profile,'customer')),button('New promise',()=>promiseEditor(v)));
  $('panel').append(contact);
  for(const p of v.promises){const n=card('वायदा '+p.dueDate,[p.status,p.note]);const a=el('div',undefined,'actions');
   if(p.status==='pending'){a.append(button('+3 दिवस',()=>{b.commit([{...base('demo-'+(++sequence),'promise-edit'),promise:p.id,account:p.account,dueDate:rescheduleDate(p.dueDate,3),note:p.note}],b.revision);render();}),button('पूर्ण',()=>{b.commit([{...base('demo-'+(++sequence),'promise-complete'),promise:p.id}],b.revision);render();}));}
   if(p.status==='pending')a.append(button('+7 दिवस',()=>{b.commit([{...base('demo-'+(++sequence),'promise-edit'),promise:p.id,account:p.account,dueDate:rescheduleDate(p.dueDate,7),note:p.note}],b.revision);render();}),button('Edit promise '+p.id,()=>promiseEditor(v,p)),button('Cancel promise '+p.id,()=>{b.commit([{...base('demo-'+(++sequence),'promise-cancel'),promise:p.id}],b.revision);render();}));
   else a.append(button('पुन्हा सुरू',()=>{b.commit([{...base('demo-'+(++sequence),'promise-reopen'),promise:p.id}],b.revision);render();}));
   n.append(a);$('panel').append(n);
  }
  $('panel').append(card('आजच्या reminder वेळा',reminderPreview(b,date).map(r=>r.time+' · '+r.privateTitle)));
 }
 if(tab==='tools'){
  const n=card('Read-only हिशोबाचे साधने',[]),a=el('div',undefined,'actions');a.append(button('दिवसाच्या नोंदी',()=>openActivity('day',date)),button('महिना नोंदी',()=>openActivity('month',ym)));
  for(const account of v.accounts){
   a.append(button('Passbook '+account.id,()=>showRows(account.label,passbook(b,account.id,'1900-01-01','2199-12-31').rows)));
   if(account.status!=='recycled')a.append(button('Documents / QR '+account.id,()=>{
    const box=card('Account documents '+account.id,[]);
    const part=field(box,'Passbook part','','all',[['all','All'],['principal','Principal'],['interest','Interest'],['wallet','Wallet']]);
    const from=field(box,'Passbook from','date',account.opened),to=field(box,'Passbook to','date',date);
    box.append(button('Passbook share preview',()=>{const p=passbookDraft(b,selected,account.id,from.value,to.value,part.value);box.append(draftBox('Passbook preview',p.body));}),
     button('Promissory note draft',()=>box.append(draftBox('Promissory note draft',noteDraft(b,selected,account.id,date).body))));
    if(account.status==='active'){const amount=field(box,'Request amount INR','text',formatPaise(account.due??0n));box.append(button('Payment request QR',()=>{const p=paymentRequest(b,selected,account.id,date,parseRupees(amount.value));box.append(draftBox('Payment request — not received',p.body,p.qr));}));}
    $('panel').append(box);
   }));
  }
  const ids=new Set(v.accounts.map(x=>x.id));
  const receiptIds=b.history().filter(c=>c.kind==='settle-account'&&c.event.received>0n||c.kind==='finance'&&(c.event.kind==='collect'&&c.event.command.kind==='payment'||c.event.kind==='udhaari'&&c.event.command.kind==='repay')).filter(c=>ids.has(c.event.loan??c.event.command?.account));
  receiptIds.forEach((c,i)=>a.append(button(i?'Receipt preview '+c.id:'Receipt preview',()=>{const r=receiptDocument(b,selected,c.id);$('panel').append(draftBox('Receipt '+r.transactionId,r.body,r.qr));})));
  receiptIds.forEach((tx,i)=>a.append(button(i?'Correction review '+tx.id:'Correction review',()=>{const r=receiptCorrectionPreview(b,tx.id),rev=b.revision,n=card('Correction review',[rupees(r.receipt.received),'नंतरच्या खाते नोंदी: '+r.laterAccountEvents.length,r.canCommit?'फक्त पैसे आले नसल्यास दुरुस्ती':'दुरुस्ती बंद: '+r.reason]);
   if(r.canCommit)n.append(button('नमुना चुकीची Receipt उलट करा',()=>{const id='demo-'+(++sequence);b.commit([{...base(id,'finance'),event:{id,date,kind:'void-payment',loan:r.receipt.account,target:r.receipt.transactionId,reason:r.allowedReason}}],rev);render();}));
   $('panel').append(n);})));
  n.append(a,button('Edit customer profile',()=>profileEditor(v.profile,'customer')),button('New guarantor profile',()=>profileEditor(null,'guarantor')));
  const g=card('Independent guarantor profiles',[]);for(const profile of b.profiles({role:'guarantor'}))g.append(button('Edit guarantor '+profile.name,()=>profileEditor(profile,'guarantor')));
  $('panel').append(n,g,documentTools(v),calculatorTools());
 }
}
$('settings-toggle').addEventListener('click',()=>{settingsOpen=!settingsOpen;$('settings-toggle').setAttribute('aria-expanded',String(settingsOpen));renderSettings();});
$('guardian-toggle').addEventListener('click',()=>{guardianOpen=!guardianOpen;$('guardian-toggle').setAttribute('aria-expanded',String(guardianOpen));renderGuardian();});
$('master-shortcut').addEventListener('click',()=>{if(!privateMode){try{reportPreview();}catch(e){$('message').textContent=e.message;}}});
$('cashbook-shortcut').addEventListener('click',()=>{if(!privateMode){try{cashbookPreview();}catch(e){$('message').textContent=e.message;}}});
$('new-profile-shortcut').addEventListener('click',()=>{if(!privateMode)profileEditor();});
$('day-shortcut').addEventListener('click',()=>{if(!privateMode)openActivity('day',date);});
$('month-shortcut').addEventListener('click',()=>{if(!privateMode)openActivity('month',$('month').value||date.slice(0,7));});
$('query').addEventListener('input',customerList);
$('customer').addEventListener('change',()=>{selected=$('customer').value;render();});
$('month').addEventListener('change',()=>{try{render();}catch(e){$('message').textContent=e.message;}});
for(const k of filterIds)$('dash-'+k).addEventListener(k==='query'?'input':'change',()=>{try{renderDashboard();}catch(e){$('message').textContent=e.message;}});
$('dash-reset-filter').addEventListener('click',()=>{for(const k of filterIds)$('dash-'+k).value=k==='query'?'':k==='sort'?'name':'all';renderDashboard();});
$('widget-reset').addEventListener('click',()=>{storePrefs({...prefs,widgets:widgetLayout()});renderDashboard();});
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
