import {initialState,afterVerifiedUnlock,transition,bars} from './dist/navigation/core.js';
import {BusinessSession} from './packages/accounts/src/business-session.mjs';
import {AppLockController} from './packages/security/src/app-lock.mjs';
import {createDemoPinVerifier} from './packages/security/src/demo-pin-verifier.mjs';
import {createBackupRecoveryKey} from './packages/backup/src/browser-archive.mjs';
import {loadDemoPreferences,saveDemoPreferences,presentationPreferences} from './packages/accounts/src/preferences.mjs';
import {portfolioReview,reviewDraftBatch,draftCandidates,universalSearch,startLocalSpeech} from './packages/intelligence/src/readonly-tools.mjs';
import {guardianAudit,guardianCompare,guardianQuality} from './packages/guardian/src/diagnostics.mjs';
import {masterMonthlyReport,masterMonthlyCsv,masterColumns,masterCells,masterPages,scopedMonthlyReport,annualJournalReport} from './packages/accounts/src/master-report.mjs';
import {createReadWorker} from './read-worker.mjs';
import {parseStatement,reconcileBank} from './packages/accounts/src/bank-reconciliation.mjs';
import {notificationCentre,messageQueue,dailyClosingSummary,privateTestNotice} from './packages/accounts/src/notifications.mjs';
import {dashboardView,dashboardPage,widgetLayout,clearDashboardReadModel} from './packages/accounts/src/dashboard.mjs';
import {BusinessLedger} from './packages/accounts/src/business-ledger.mjs';
import {activityExplorer,activityView,activityCsv,shiftActivityDate,passbook,receiptPreview,receiptCorrectionPreview,reminderPreview,rescheduleDate,formatPaise} from './packages/accounts/src/business-views.mjs';
import {receiptDocument,paymentRequest,noteDraft,passbookDraft,interestEstimate,emiEstimate,MAX_DOCUMENT_BYTES} from './packages/accounts/src/document-workflows.mjs';
import {parseRupees,parseRate} from './dist/finance/core.js';
const owner='demo',date='2026-12-05',secureMode=new URLSearchParams(location.search).get('secure')==='1';
let b=new BusinessLedger(owner),shell=null,gate=null,verifier=null,secureActive=false,secureGeneration=0;
const readWorker=createReadWorker();let viewGeneration=0;
const downloadUrls=new Set();
function revokeDownload(url){if(downloadUrls.delete(url))URL.revokeObjectURL(url);}
function downloadFile(file,name){
 const url=URL.createObjectURL(file);downloadUrls.add(url);
 const link=el('a');link.href=url;link.download=name;
 try{document.body.append(link);link.click();}finally{link.remove();setTimeout(()=>revokeDownload(url),1000);}
}
function invalidateReadWork(){viewGeneration++;readWorker.cancel();clearDashboardReadModel(b);for(const url of downloadUrls)revokeDownload(url);}
async function backgroundRead(kind,payload){
 const generation=viewGeneration,ledger=b,revision=b.revision;
 if(privateMode||secureMode&&(!secureActive||!shell.tick()))throw Error('WORKER_LOCKED');
 const result=await readWorker.run(kind,payload);
 if(generation!==viewGeneration||ledger!==b||revision!==b.revision||privateMode||secureMode&&(!secureActive||!shell.tick()))throw Error('WORKER_STALE');
 return result;
}
const base=(id,kind)=>({owner,id,date,kind});
const profile=(id,target,name,role='customer')=>({...base(id,'profile'),event:{owner,id,date,kind:'create',profile:{id:target,role,name,mobile:target==='C1'?'0000000001':target==='C2'?'0000000002':'',jobType:'govt',companyDept:'नमुना विभाग',retirementDate:'',note:'प्रात्यक्षिक',guarantorText:'',extraGuarantorsText:''}}});
const open=(id,customer,loan,principal)=>({...base(id,'open-account'),customer,label:'नमुना कर्ज '+loan,event:{id,date,kind:'open-loan',loan,principal,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:false}});
const assess=(id,loan)=>({...base(id,'finance'),event:{id,date,kind:'assess',loan}});
const payment={...base('pay1','finance'),event:{id:'pay1',date,kind:'collect',loan:'L1',effectiveMonth:null,command:{id:'pay1',date,kind:'payment',amount:150000n,medium:'upi',split:{principal:0n,dues:[{month:'2026-12',amount:150000n}]},advance:0n}}};
const seedCommands=[profile('c1','C1','नमुना किरण'),profile('c2','C2','नमुना मीरा'),profile('g1','G1','नमुना जामीनदार','guarantor'),
  open('o1','C1','L1',4500000n),open('o2','C2','L2',2000000n),
  {...base('u1','open-account'),customer:'C2',label:'नमुना उधारी',event:{id:'u1',date,kind:'udhaari',command:{id:'u1',date,kind:'open',account:'U1',amount:100000n,medium:'cash'}}},assess('a1','L1'),assess('a2','L2'),payment,
  {...base('gl','link-guarantor'),account:'L1',guarantor:'G1'},{...base('p1','promise-create'),promise:'P1',account:'L1',dueDate:'2026-12-08',note:'नमुना वायदा'}];
if(!secureMode)b.commit(seedCommands,0n);
const $=id=>document.getElementById(id);
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n;};
const rupees=v=>v===null?'—':'₹'+formatPaise(v);
const tabs=[['ledger','हिशोब'],['terms','मुद्दल / दर'],['promises','वायदे / संपर्क'],['tools','साधने']];
const navMarker='vyaj-business-demo-v1';
let navState=secureMode?initialState():afterVerifiedUnlock(initialState()),dirty=false;
function ensureGuard(){
 if(privateMode||secureMode&&!secureActive)return;
 if(history.state?.marker!==navMarker)history.replaceState({marker:navMarker,kind:'base'},'');
 if(history.state?.kind!=='guard')history.pushState({marker:navMarker,kind:'guard'},'');
}
function canDiscard(){return !dirty||window.confirm('Discard unsaved changes in the open form?');}
function returnHome(){
 if(privateMode||secureMode&&!secureActive)return true;
 if(!canDiscard())return false;
 navState=transition(navState,{type:'root',id:'home'}).state;tab='ledger';settingsOpen=false;guardianOpen=false;noticeOpen=false;dashboardOpen=true;
 $('dashboard-toggle').setAttribute('aria-expanded','true');$('dashboard-toggle').textContent='Dashboard लपवा';
 $('settings-toggle').setAttribute('aria-expanded','false');$('guardian-toggle').setAttribute('aria-expanded','false');$('notice-toggle').setAttribute('aria-expanded','false');
 $('notice-toggle').textContent='Reminder Centre दाखवा';render();return true;
}
function goRoot(root){
 if(privateMode||secureMode&&(!secureActive||!shell.tick())||!canDiscard())return;
 navState=transition(navState,{type:'root',id:root}).state;
 tab='ledger';render();if(secureMode&&!secureActive)return;
 if(root==='months')openActivity('month',$('month').value||date.slice(0,7));
 else if(root==='day')openActivity('day',date);
 else if(root==='new')profileEditor();
 else if(root==='cashbook')cashbookPreview();
 else if(root==='reports')reportPreview();
 else if(root==='more'){settingsOpen=true;renderSettings();}
 else if(root==='collection'||root==='udhaari'||root==='customers'){
  dashboardOpen=true;if(root==='udhaari')$('dash-type').value='udhaari';
  else if(root==='collection'){$('dash-type').value='loan';$('dash-payment').value='pending';}
  else for(const k of filterIds)$('dash-'+k).value=k==='query'?'':k==='sort'?'name':'all';
  renderDashboard();$('dashboard').scrollIntoView({block:'start'});
 }
 else if(root==='home'){returnHome();return;}
 ensureGuard();
}
function renderNavigation(){
 $('navigation-controls').hidden=privateMode;$('nav-bar').replaceChildren();if(privateMode)return;
 $('nav-mode').value=navState.layout;
 for(const root of bars[navState.layout]){const label=root[0].toUpperCase()+root.slice(1),n=el('button',label);n.type='button';n.setAttribute('aria-pressed',String(navState.screen.kind==='root'&&navState.screen.id===root));n.addEventListener('click',()=>goRoot(root));$('nav-bar').append(n);}
}
let tab='ledger',selected='C1',sequence=0,privateMode=secureMode,dashboardOpen=true,noticeOpen=false,widgets=widgetLayout();
const demoStorage={getItem:key=>window.localStorage.getItem(key),setItem:(key,value)=>window.localStorage.setItem(key,value)};
const faults={script:0,promise:0};
window.addEventListener('error',()=>{faults.script=Math.min(9999,faults.script+1);});
window.addEventListener('pagehide',invalidateReadWork);
window.addEventListener('unhandledrejection',()=>{faults.promise=Math.min(9999,faults.promise+1);});
let prefs=loadDemoPreferences(demoStorage),settingsOpen=false,guardianOpen=false,guardianTab='Audit',baseline='2026-12-04',cutoff=date;
widgets=prefs.widgets;
function applyPrefs(){
 document.documentElement.dataset.theme=prefs.theme==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):prefs.theme;
 document.documentElement.dataset.density=prefs.density;
 // Modes prioritize shortcuts only. All financial, audit and security controls remain accessible.
 const order={simple:['day','month','calculator'],pro:['cashbook','master','annual'],enterprise360:[]}[prefs.mode];
 const shortcuts=$('activity-shortcuts');
 if(shortcuts)for(const node of shortcuts.children)node.style.order=String(order.includes(node.id.replace('-shortcut',''))?order.indexOf(node.id.replace('-shortcut','')):order.length);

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
const button=(caption,fn)=>{const n=el('button',caption);n.type='button';n.addEventListener('click',async()=>{if(secureMode&&(!secureActive||!shell.tick()))return;try{await fn();if(!secureMode||secureActive){ensureGuard();}if(!secureMode||secureActive)$('message').textContent='';}catch(e){if(!secureMode||secureActive)$('message').textContent='कृती सुरक्षितपणे थांबली: '+e.message;else $('secure-status').textContent='Session locked. Recheck the trusted head before continuing.';}});return n;};
const newId=()=>secureMode?'demo-'+crypto.randomUUID():'demo-'+(++sequence);
const criticalPin=()=>window.prompt('Enter 6-digit PIN for this critical action');
function acceptState(state){
 if(!secureActive)throw Error('SHELL_LOCKED');
 invalidateReadWork();b=BusinessLedger.restore(owner,state.log);$('secure-head').value=state.anchor;$('secure-anchor').value=state.anchor;
}
async function commit(events,revision){
 invalidateReadWork();if(!secureMode){b.commit(events,revision);return;}
 if(!secureActive)throw Error('SHELL_LOCKED');
 const result=await shell.commit(events,revision,criticalPin);acceptState(result);
}
async function approveExport(text){
 if(secureMode){await shell.authorizePresentationExport(text,criticalPin);if(!secureActive)throw Error('SHELL_LOCKED');}
}
async function downloadXlsx(type,args,name){
 const generation=viewGeneration,revision=b.revision,file=await backgroundRead('xlsx',{type,args});
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
 await approveExport('XLSX:'+hash);
 if(generation!==viewGeneration||revision!==b.revision||privateMode||secureMode&&!secureActive)return;
 downloadFile(file,name+'.xlsx');
}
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
let dashPage=1,dashPageKey=null;
function renderDashboard(){
 $('dashboard-content').replaceChildren();$('widget-options').replaceChildren();$('dashboard-date').textContent='';
 $('dashboard').hidden=privateMode||!dashboardOpen;
 if(privateMode){dashPage=1;dashPageKey=null;return;}
 if(!dashboardOpen)return;
 const ym=$('month').value;
 if(!ym||ym>date.slice(0,7)){$('dashboard-content').append(card('Dashboard',['भविष्यातील महिन्याची प्रत्यक्ष नोंद उपलब्ध नाही.']));return;}
 const filters=Object.fromEntries(filterIds.map(k=>[k,$('dash-'+k).value]));
 const d=dashboardView(b,{month:ym,asOf:date,...filters});
 const pageKey=JSON.stringify([ym,date,d.revision.toString(),filters]);
 if(pageKey!==dashPageKey){dashPage=1;dashPageKey=pageKey;}
 const page=dashboardPage(d,dashPage);dashPage=page.page;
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
   for(const c of page.customers){
    const row=el('div',undefined,'customer-row');row.append(el('strong',c.name),el('p','कर्ज '+rupees(c.loanPrincipal)+' · उधारी '+rupees(c.udhaari)+' · बाकी '+rupees(c.due)),
     el('p',c.accounts.map(a=>a.label+' · '+a.status+(a.payment?' / '+a.payment:'')).join(' | ')||'खाते नाही'),el('p',c.signals.map(k=>signalLabels[k]).join(' · ')||'वायदा / बाकी संकेत नाही'));
    row.append(button('खाते तपशील '+c.name,()=>{$('query').value='';selected=c.id;tab='ledger';customerList();$('customer').focus();}));n.append(row);
   }
   if(page.pages>1){
    const controls=el('div',undefined,'actions'),prev=button('मागील ग्राहक',()=>{dashPage--;renderDashboard();}),next=button('पुढील ग्राहक',()=>{dashPage++;renderDashboard();});
    prev.disabled=page.page===1;next.disabled=page.page===page.pages;
    controls.append(prev,el('span',page.from+'–'+page.to+' / '+page.total),next);n.append(controls);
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
   row.append(button(label+' '+r.time,async ()=>{const id=newId();await commit([{...base(id,'notice-mark'),promise:r.promise,generation:r.generation,slotDate:r.date,slotTime:r.time,time,status}],b.revision);render();}));
  }reminders.append(row);
 }
 const history=card('Notification History',n.history.length?n.history.map(h=>h.date+' '+h.time+' · '+h.status):['नोंद नाही']);
 const drafts=card('WhatsApp Draft Queue — पाठवलेले नाही',['Pending '+q.pending,'Manual confirmation म्हणजे delivery चा पुरावा नाही.']);
 if(!q.drafts.length)drafts.append(el('p','Draft नाही. नंबर नसेल तर संपर्क तपशीलात जोडा.'));
 const preview=d=>{
  const box=card(d.type==='promise'?'वायदा मसुदा':'Receipt मसुदा',[d.name,'नमुना नंबर +91 '+d.recipient,d.body,d.status,'प्रत्यक्ष पाठवलेले नाही']);
  const status=d.status==='pending'?'confirmed':'pending';
  box.append(button(status==='confirmed'?'Manual confirmation नोंदवा':'Reset confirmation',async ()=>{const id=newId();await commit([{...base(id,'message-mark'),messageType:d.type,target:d.target,generation:d.generation,contactGeneration:d.contactGeneration,status}],b.revision);render();}));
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
 n.append(button('Manual share text',async()=>{await approveExport(body);const t=el('textarea');t.readOnly=true;t.value=body;t.setAttribute('aria-label','Manual share text');n.append(t);t.select();}),
 button('Print preview',async()=>{await approveExport(body);document.body.classList.add('print-draft');n.classList.add('print-target');try{window.print();}finally{n.classList.remove('print-target');document.body.classList.remove('print-draft');}}),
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
   const id=newId(),content=btoa(String.fromCharCode(...bytes));
   await commit([{...base(id,'document-add'),customer,document:id,name:docName,mime:selectedFile.type,content}],rev);render();
  }catch(e){if(n.isConnected&&!privateMode)$('message').textContent='Document rejected: '+e.message;}finally{upload.disabled=false;}
 });n.append(upload);
 for(const d of b.documents(customer)){
  const item=card(d.name,[d.mime+' · '+d.bytes+' bytes']);
  item.append(button('View '+d.name,()=>{const doc=b.document(customer,d.id),img=el('img');img.className='doc-image';img.alt=doc.name;img.src='data:'+doc.mime+';base64,'+doc.content;item.append(img);}),
   button('Remove '+d.name,()=>{const rev=b.revision;item.append(button('Confirm remove '+d.name,async ()=>{await commit([{...base(newId(),'document-remove'),customer,document:d.id}],rev);render();}));}));n.append(item);
 }
 for(const d of b.documents(customer,{removed:true}))n.append(button('Restore '+d.name,async ()=>{await commit([{...base(newId(),'document-restore'),customer,document:d.id}],b.revision);render();}));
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
 button('Activity XLSX',()=>current&&downloadXlsx('activity',[current.filtered],'activity-'+current.from)),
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
 n.append(button('Save sample profile',async ()=>{const id=newId(),fields=Object.fromEntries(Object.entries(inputs).map(([k,x])=>[k,x.value])),target=profile?.id??'profile-'+id;
  const event=profile?{owner,id,date,kind:'edit',target,fields}:{owner,id,date,kind:'create',profile:{id:target,role,...fields}};
  await commit([{...base(id,'profile'),event}],rev);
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
  const id=newId(),account='account-'+id,cmd={...base(id,'open-account'),customer,label:label.value};
  if(type.value==='loan'){
   const r=parseRate(rate.value);if(r===0n)throw new Error('ZERO_INTEREST_POLICY_PENDING');
   cmd.event={id,date,kind:'open-loan',loan:account,principal:p,terms:{rate:r,period:period.value,method:method.value,flatBase:method.value==='flat'?p:null,fixedMonthly:fixed.value?parseRupees(fixed.value):null},medium:medium.value,compoundEnabled:compound.checked};
  }else cmd.event={id,date,kind:'udhaari',command:{id,date,kind:'open',account,amount:p,medium:medium.value}};
  const trial=BusinessLedger.restore(owner,b.snapshot());trial.commit([cmd],rev);
  preview.append(card('Confirm sample opening',[cmd.label,type.value,rupees(p),'Cash / Bank out '+rupees(p),type.value==='loan'?rate.value+'% '+period.value+' · '+method.value:'Udhaari']),
   button('Confirm sample opening',async ()=>{await commit([cmd],rev);render();}));
 }),preview,button('Cancel opening',()=>n.remove()));for(const x of [label,type,principal,rate,period,method,fixed,medium,compound])x.addEventListener('input',()=>preview.replaceChildren());
 $('panel').append(n);
}
function lifecycleControls(a){
 const n=el('div',undefined,'actions');
 if(a.status!=='recycled')n.append(button('Rename '+a.id,()=>{
  const box=card('Rename account',[]),rev=b.revision,label=field(box,'New account label','text',a.label);label.maxLength=200;
  box.append(button('Save account label',async ()=>{const id=newId();await commit([{...base(id,'rename-account'),account:a.id,label:label.value}],rev);render();}));n.append(box);
 }));
 const choices=a.status==='active'?[['close-account','Close']]:a.status==='closed'?[...(a.settlementId?[]:[['reopen-account','Reopen']]),['recycle-account','Recycle']]:a.status==='recycled'?[['restore-account','Restore']]:[];
 for(const [kind,title] of choices)n.append(button(title+' account '+a.id,()=>{
  const rev=b.revision,id=newId(),cmd={...base(id,kind),account:a.id},trial=BusinessLedger.restore(owner,b.snapshot());trial.commit([cmd],rev);
  const box=card(title+' account — review',['Sample only; no records permanently deleted. Encrypted service requires PIN.']);
  box.append(button('Confirm '+title+' '+a.id,async ()=>{await commit([cmd],rev);render();}));n.append(box);
 }));
 if(a.status==='active')n.append(button('Guarantors '+a.id,()=>{
  const box=card('Account guarantors',[]),rev=b.revision,linked=new Set(a.guarantors.map(g=>g.id));
  for(const g of a.guarantors)box.append(el('p',g.name),button('Unlink '+g.name,async ()=>{await commit([{...base(newId(),'unlink-guarantor'),account:a.id,guarantor:g.id}],rev);render();}));
  const options=b.profiles({role:'guarantor'}).filter(g=>!linked.has(g.id)).map(g=>[g.id,g.name]);
  if(options.length){const select=field(box,'Guarantor profile','',''+options[0][0],options);box.append(button('Link guarantor',async ()=>{await commit([{...base(newId(),'link-guarantor'),account:a.id,guarantor:select.value}],rev);render();}));}
  box.append(button('New guarantor',()=>profileEditor(null,'guarantor')));n.append(box);
 }));
 return n;
}
function promiseEditor(v,p=null){
 $('panel').querySelector('[data-promise-editor]')?.remove();const options=v.accounts.filter(a=>a.status==='active'&&(!p||p.account===a.id)).map(a=>[a.id,a.label]);if(!options.length)throw new Error('NO_ACTIVE_ACCOUNT');
 const rev=b.revision,n=card('Sample promise',[]);n.dataset.promiseEditor='true';
 const acct=field(n,'Promise account','',options[0][0],options),due=field(n,'Promise due date','date',p?.dueDate??date),note=field(n,'Promise note','textarea',p?.note??'');note.maxLength=4000;
 n.append(button('Save sample promise',async ()=>{const id=newId();await commit([{...base(id,p?'promise-edit':'promise-create'),promise:p?.id??'promise-'+id,account:acct.value,dueDate:due.value,note:note.value}],rev);render();}),button('Cancel promise edit',()=>n.remove()));$('panel').append(n);
}
function financeEditor(account,draft=null){
 $('panel').querySelector('[data-finance-editor]')?.remove();
 const a=b.account(account.id,date.slice(0,7));if(a.status!=='active')throw new Error('BUSINESS_ACCOUNT_INACTIVE');
 const rev=b.revision,n=card('Sample financial entry '+a.id,['Preview validates a detached ledger; nothing posts before confirmation. Actual cash movement must be explicitly selected.']);n.dataset.financeEditor=a.id;
 const opts=a.type==='loan'?[['payment','Payment / principal return'],['deposit','Wallet deposit'],['apply','Apply wallet — noncash'],['disburse','Principal add'],['assess','Assess current month'],['compound','Capitalise eligible prior dues — noncash']]:[['topup','Udhaari topup'],['repay','Udhaari repayment']];
 const kind=field(n,'Financial action','',draft&&a.type==='udhaari'?'repay':opts[0][0],opts),amount=field(n,'Entry amount INR','text',draft?formatPaise(draft.amount):''),medium=field(n,'Entry medium','',draft?.medium??(draft?'':'cash'),[...(draft?[['','Select verified medium']]:[]),['cash','Cash'],['upi','UPI'],['bank','Bank']]),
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
  preview.replaceChildren();const id=newId(),k=kind.value,p=['assess','compound'].includes(k)?0n:parseRupees(amount.value);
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
   button('Confirm financial entry',async ()=>{await commit([cmd],rev);render();}));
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
  preview.replaceChildren();const id=newId(),r=parseRate(rate.value);if(r===0n)throw new Error('ZERO_INTEREST_POLICY_PENDING');
  const terms={rate:r,period:period.value,method:method.value,flatBase:method.value==='flat'?parseRupees(flat.value):null,fixedMonthly:t.fixedMonthly};
  const cmd={...base(id,'finance'),event:{id,date,kind:'terms',loan:a.id,effectiveMonth:effective.value,terms}};
  const trial=BusinessLedger.restore(owner,b.snapshot());trial.commit([cmd],rev);
  const after=trial.account(a.id,effective.value).month;
  preview.append(card('Term review',['Effective '+effective.value,'Original principal unchanged '+rupees(v.original),'Estimated full-month interest '+rupees(after.interest),'No cash movement']),button('Confirm term change',async ()=>{await commit([cmd],rev);render();}));
 }),preview,button('Cancel term change',()=>n.remove()));
 for(const x of [rate,period,method,flat,effective])x.addEventListener('input',()=>preview.replaceChildren());
 $('panel').append(n);
}
function reportPreview(){
 $('panel').querySelector('[data-master-report]')?.remove();
 const n=card('Master monthly report — 13 columns',['Synthetic only. A4 portrait print preview; detailed landscape optional.']);
 n.dataset.masterReport='true';const ym=field(n,'Report month','month',$('month').value||date.slice(0,7)),out=el('div');let current=null;
 const scope=field(n,'Report scope','','all',[['all','Whole business'],...b.profiles({}).map(p=>[p.role+':'+p.id,p.role+' · '+p.name])]);
 function refresh(){
  out.replaceChildren();current=null;const [role,id]=scope.value.split(':');const r=role==='all'?masterMonthlyReport(b,ym.value,date):scopedMonthlyReport(b,ym.value,date,{role,id});current=r;
  const paper=card('Master report '+r.month+(r.scope?' · '+r.scope.name:''),[r.from+' — '+r.to,r.notes]),wrap=el('div',undefined,'report-scroll'),table=el('table',undefined,'master-table');
  const header=el('thead'),hr=el('tr');for(const [i,c] of masterColumns.entries()){const label=['ग्राहक नाव','मोबाईल','जामीनदार','मूळ मुद्दल','सध्याचे मुद्दल','दर','व्याज जमा','मागील बाकी','एकूण बाकी','वायदा','अ‍ॅडव्हान्स','उधारी','कॅशबुक'][i];const th=el('th',label);th.title=c;hr.append(th);}header.append(hr);table.append(header);
  const body=el('tbody');for(const row of r.rows){const tr=el('tr');for(const x of masterCells(row))tr.append(el('td',x));body.append(tr);}table.append(body);
  const totals=el('tfoot'),tr=el('tr');for(const x of masterCells({...r.totals,name:'Grand total',mobile:'',guarantor:'',rate:'',promise:''}))tr.append(el('td',x));totals.append(tr);table.append(totals);
  wrap.append(table);paper.append(wrap,el('p','Unlinked cashbook '+rupees(r.unallocatedCashbook)+' · Journal net '+rupees(r.journalNet)));
  const controls=el('div',undefined,'actions');controls.append(button('Master CSV preview',()=>{if(current)out.append(draftBox('Master CSV',masterMonthlyCsv(current)));}),
   button('Master XLSX',()=>downloadXlsx('master',[r],'master-'+r.month)),
   button('A4 portrait print',()=>printReport(paper,false,r)),button('A4 landscape print',()=>printReport(paper,true,r)),
   button('Month closing review',()=>{const locked=b.history().filter(c=>c.kind==='finance'&&c.event.kind==='lock').at(-1)?.event.through??'None';
    out.append(card('Month closing readiness',['Report month '+r.month,'Locked through '+locked,'Journal net '+rupees(r.journalNet),'Verified permanent month-end backup and statement archive not available in this demo. No lock or archive created.']));}));
  out.append(paper,controls);
 }
 async function printReport(paper,landscape,r){
  const groups=masterPages(r);let target=paper;
  if(groups.length>1){
   target=el('div',undefined,'master-groups');
   for(const [i,g] of groups.entries()){
    const section=card('Master report '+r.month+' · Group '+(i+1)+' / '+groups.length,[r.from+' — '+r.to,r.scope?.name??'Whole business']);
    section.classList.add('master-group');
    const table=paper.querySelector('table').cloneNode(true),body=table.querySelector('tbody'),foot=table.querySelector('tfoot tr');
    body.replaceChildren();for(const row of g.rows){const tr=el('tr');for(const x of masterCells(row))tr.append(el('td',x));body.append(tr);}
    foot.replaceChildren();for(const x of masterCells({...g.totals,name:'Group subtotal',mobile:'',guarantor:'',rate:'',promise:''}))foot.append(el('td',x));
    section.append(table);target.append(section);
   }
   const total=paper.querySelector('table').cloneNode(true);total.querySelector('tbody').remove();
   target.append(card('Grand totals',[r.notes,'Unlinked cashbook '+rupees(r.unallocatedCashbook)+' · Journal net '+rupees(r.journalNet)]),total);
  }
  await approveExport(target.textContent);if(privateMode||!paper.isConnected)return;
  if(target!==paper)paper.after(target);
  const cls=landscape?'master-landscape':'master-portrait';document.body.classList.add('print-draft',cls);target.classList.add('print-target','master-paper');
  try{window.print();}finally{document.body.classList.remove('print-draft',cls);target.classList.remove('print-target','master-paper');if(target!==paper)target.remove();}
 }
 const custom=card('Custom journal range',['Date range of recorded entries only.']);
 const from=field(custom,'Custom from','date',date.slice(0,7)+'-01'),to=field(custom,'Custom to','date',date),result=el('div');
 custom.append(button('Review custom range',()=>{result.replaceChildren();const v=activityView(b.viewAt(to.value),from.value,to.value);result.append(card('Custom journal totals',['Rows '+v.rows.length,'Actual incoming '+rupees(v.actualIncoming),'Actual outgoing '+rupees(v.actualOutgoing),'Journal net '+rupees(v.net)]),button('Custom XLSX',()=>downloadXlsx('activity',[v],'journal-'+v.from)),draftBox('Custom CSV',activityCsv(v)));}),result);
 for(const input of [from,to])input.addEventListener('input',()=>result.replaceChildren());
 n.append(button('Refresh master report',refresh),out,custom,button('Close master report',()=>n.remove()));
 for(const input of [ym,scope])input.addEventListener('change',()=>{try{refresh();}catch(e){out.replaceChildren();$('message').textContent=e.message;}});$('panel').append(n);refresh();
}
function annualPreview(){
 $('panel').querySelector('[data-annual-report]')?.remove();
 const n=card('Annual journal analytics',['Actual posted accounting entries, not forecast or tax profit.']),year=field(n,'Year','text',date.slice(0,4)),out=el('div');n.dataset.annualReport='true';
 year.maxLength=4;
 const refresh=()=>{out.replaceChildren();const r=annualJournalReport(b,year.value,date);
  const rows=r.rows.map(x=>x.month+' · Income '+rupees(x.income)+' · Expense '+rupees(x.expense)+' · Cash net '+rupees(x.netLiquid));
  out.append(card('Posted yearly totals',['Income '+rupees(r.totals.income),'Expense '+rupees(r.totals.expense),'Accrual result '+rupees(r.totals.accrualResult),'Cash net '+rupees(r.totals.netLiquid),r.notes,...rows]),button('Annual XLSX',()=>downloadXlsx('annual',[r],'annual-'+r.year)));
 };
 n.append(button('Review annual ledger',refresh),out,button('Close annual analytics',()=>n.remove()));$('panel').append(n);refresh();
}
function cashbookPreview(){
 $('panel').querySelector('[data-cashbook-review]')?.remove();
 const n=card('Cashbook journal review',['Recorded journal movements, including internal transfers and corrections. Bank statement and opening balances are not verified.']);n.dataset.cashbookReview='true';
 const from=field(n,'Cashbook from','date',date.slice(0,7)+'-01'),to=field(n,'Cashbook to','date',date),out=el('div');
 function refresh(){out.replaceChildren();const start=from.value,end=to.value,s=b.viewAt(end),r=s.report(start,end);
  out.append(card('Cashbook totals',['Incoming '+rupees(r.liquidIn),'Outgoing '+rupees(r.liquidOut),'Net '+rupees(r.netLiquid),'Income '+rupees(r.income),'Expense '+rupees(r.expense),'Accrual result '+rupees(r.accrualResult),'Trial debit '+rupees(r.trialDebit),'Trial credit '+rupees(r.trialCredit)]));
  out.append(button('Cashbook XLSX',()=>downloadXlsx('cashbook',[r,start,end],'cashbook-'+start)));
  for(const entry of s.cashbookEntries().filter(x=>x.date>=start&&x.date<=end)){
   const item=card(entry.classification+' · '+entry.date,[rupees(entry.amount),entry.medium+(entry.classification==='transfer'?' → '+(entry.medium==='cash'?'bank':'cash'):''),entry.note,entry.correctedBy?'Corrected: '+entry.correctedBy:'Recorded']);
   if(entry.canCorrect&&entry.date===date&&s.revision===b.revision){const rev=b.revision;item.append(button('Correct erroneous entry',async()=>{
    if(!window.confirm('Confirm entry error only: no funds moved. This creates an audit reversal.'))return;
    await commit([{...base(newId(),'cashbook-correction'),target:entry.id,reason:'entry-error-no-funds-moved'}],rev);render();cashbookPreview();
   }));}out.append(item);
  }
  for(const row of r.rows.filter(x=>x.liquid||x.kind==='income'||x.kind==='expense'||x.kind==='equity'))out.append(card(row.id,['Opening '+rupees(row.opening),'Debit '+rupees(row.debit),'Credit '+rupees(row.credit),'Closing '+rupees(row.closing)]));
 }
 const edit=card('Record cashbook entry',['Synthetic demo only · expense or internal transfer; no auto-posting or duplicate loan receipt.']);
 const classification=field(edit,'Classification','','expense',[['expense','Business expense'],['transfer','Internal cash/bank transfer']]);
 const medium=field(edit,'From account','','cash',[['cash','Cash'],['bank','Bank']]);
 const amount=field(edit,'Cashbook amount INR','text',''),note=field(edit,'Cashbook note','textarea',''),preview=el('div');
 note.maxLength=500;
 edit.append(button('Preview cashbook entry',()=>{
  preview.replaceChildren();const rev=b.revision,c={...base(newId(),'cashbook-entry'),classification:classification.value,medium:medium.value,amount:parseRupees(amount.value),note:note.value.trim()};
  const trial=BusinessLedger.restore(owner,b.snapshot());trial.commit([c],rev);
  const destination=c.classification==='expense'?'expense':c.medium==='cash'?'bank':'cash';
  const confirm=card('Confirm cashbook entry',[rupees(c.amount),c.medium+' → '+destination,c.note,'Posting date: '+date]);
  confirm.append(button('Confirm cashbook entry',async()=>{await commit([c],rev);render();cashbookPreview();}));preview.append(confirm);
 }),preview);
 const bank=card('Bank statement reconciliation',['Synthetic statement only. Paste Date,Reference,Direction,Amount (in/out; INR). Exact candidates require independent review; no automatic posting.']);
 const opening=field(bank,'Statement opening INR','text',''),closing=field(bank,'Statement closing INR','text',''),statement=field(bank,'Statement CSV','textarea','Date,Reference,Direction,Amount'),review=el('div');statement.maxLength=200000;
 bank.append(button('Review bank statement',()=>{
  review.replaceChildren();const result=reconcileBank(b,{from:from.value,to:to.value,opening:parseRupees(opening.value),closing:parseRupees(closing.value),rows:parseStatement(statement.value)});
  review.append(card('Reconciliation review',[result.exactCandidateSet?'Exact candidate set — NOT independently verified':'Unresolved discrepancies','Ledger opening '+rupees(result.ledgerOpening)+' · closing '+rupees(result.ledgerClosing),'Statement calculated closing '+rupees(result.computedClosing),'Statement balance '+(result.statementBalanced?'matches':'mismatch'),'Opening '+(result.openingMatches?'matches':'mismatch')+' · Closing '+(result.closingMatches?'matches':'mismatch'),'Candidate matches '+result.candidates.length+' · Ambiguous '+result.ambiguous.length+' · Statement only '+result.statementOnly.length+' · Ledger only '+result.ledgerOnly.length]));
  for(const x of result.candidates)review.append(card('Candidate match',[x.statement.reference+' ↔ '+x.ledger.id,x.statement.date+' · '+x.statement.direction+' · '+rupees(x.statement.amount)]));
  for(const x of result.ambiguous)review.append(card('Ambiguous — manual review',[...x.statement.map(y=>y.reference+' · '+rupees(y.amount)),...x.ledger.map(y=>y.id+' · '+rupees(y.amount))]));
  for(const [label,rows] of [['Statement only',result.statementOnly],['Ledger only',result.ledgerOnly]])for(const x of rows)review.append(card(label,[x.reference??x.id,x.date+' · '+x.direction+' · '+rupees(x.amount)]));
 }),review);
 for(const input of [from,to,opening,closing,statement])input.addEventListener('input',()=>{review.replaceChildren();if(input===from||input===to)out.replaceChildren();});
 n.append(edit,button('Refresh cashbook',refresh),out,bank,button('Close cashbook',()=>n.remove()));$('panel').append(n);refresh();
}
function renderSettings(){
 const n=$('settings');n.replaceChildren();n.hidden=privateMode||!settingsOpen;if(n.hidden)return;
 const box=card('Presentation settings',['Only synthetic demo layout is saved on this device. Financial and security policy is unchanged.']);
 const theme=field(box,'Theme','',prefs.theme,[['dark','Dark'],['light','Light'],['system','System']]);
 const density=field(box,'Density','',prefs.density,[['compact','Compact'],['standard','Standard'],['ultra','Ultra']]);
 const mode=field(box,'Operating mode','',''+prefs.mode,[['simple','Simple'],['pro','Pro'],['enterprise360','Enterprise 360']]);
 const status=el('p','');box.append(button('Save presentation',()=>{status.textContent=storePrefs({...prefs,theme:theme.value,density:density.value,mode:mode.value})?'Saved on this device.':'Applied for this session; storage unavailable.';}),button('Reset presentation',()=>{storePrefs(presentationPreferences());renderSettings();renderDashboard();}),status);
 box.append(card('Approved security policy',['6-digit PIN · 60-second inactivity · background / screen-off lock · critical action verification · offline unlock','Fingerprint / face, recents privacy, screenshot protection: platform support required.',secureMode?'Encrypted synthetic workspace: tab-local PIN, explicit trusted head and lock / logout. Native identity and key custody remain pending.':'This memory demo is not authenticated. Privacy is concealment, not an actual app lock. PIN setup, logout and native controls require the signed-in shell.']));
 const current=b.businessProfile(),profileBox=card('Business profile',['Synthetic workspace only. Changes are audit-recorded; secure mode requires critical PIN.']);
 const name=field(profileBox,'Business name','text',current.name),address=field(profileBox,'Business address','textarea',current.address),phone=field(profileBox,'Own WhatsApp number (country code, digits only)','text',current.selfWaNumber),upi=field(profileBox,'Own UPI ID','text',current.upiId);
 const logo=field(profileBox,'Business logo (max 12 KB)','file','');logo.accept='image/png,image/jpeg,image/webp';
 const remove=field(profileBox,'Remove current logo','checkbox','');remove.checked=false;
 if(current.logo){const img=el('img');img.alt='Business logo';img.width=96;img.src='data:'+current.logo.mime+';base64,'+current.logo.content;profileBox.append(img);}
 const rev=b.revision;profileBox.append(button('Save business profile',async()=>{
  const file=logo.files[0];let image=remove.checked?null:current.logo;
  if(file){if(file.size>MAX_DOCUMENT_BYTES||remove.checked)throw Error('BUSINESS_LOGO');const bytes=new Uint8Array(await file.arrayBuffer());image={name:file.name,mime:file.type,content:btoa(String.fromCharCode(...bytes))};}
  if(secureMode&&(!secureActive||!shell.tick()))throw Error('SHELL_LOCKED');
  if(!window.confirm('Save business profile and the specified payment recipient? No payment is initiated.'))return;
  await commit([{...base(newId(),'business-profile'),profile:{name:name.value.trim(),address:address.value.trim(),selfWaNumber:phone.value.trim(),upiId:upi.value.trim(),logo:image}}],rev);render();
 }));
 box.append(profileBox,card('Feature manager',['Mode prioritizes shortcuts; all options remain available. Dashboard widgets can be managed individually. Security and accounting controls cannot be disabled.']),card('Pending configuration',['Default start route, business rate, opening balances, external bank reconciliation and automatic cashbook policy remain pending.']));
 n.append(box);
}
function smartTools(customer){
 const n=card('Smart draft review',['Paste synthetic Marathi/English device dictation, OCR transcription, bank SMS or a UPI request URI. Nothing is sent, stored or posted. On-device speech only where a local model already exists; OCR transcription requires device OCR. No payment verification.']);
 n.dataset.smartTools='true';
 const source=field(n,'Draft source','','voice',[['voice','Voice transcription'],['ocr','OCR transcription'],['sms','Bank SMS'],['upi','UPI request URI']]),input=field(n,'Draft text','textarea',''),out=el('div');input.maxLength=4000;
 const clear=()=>out.replaceChildren();source.addEventListener('change',clear);input.addEventListener('input',clear);
 const lang=field(n,'Local voice language','','mr-IN',[['mr-IN','Marathi'],['en-IN','English']]),micStatus=el('p','Local voice is optional; paste or device keyboard dictation always works.');
 let cancel=null,cleanup=null,generation=0;
 const stop=()=>{generation++;const end=cancel;cancel=null;end?.();cleanup?.();cleanup=null;};
 source.addEventListener('change',stop);lang.addEventListener('change',stop);input.addEventListener('input',stop);
 const mic=button('Start local voice only',async()=>{
  stop();const session=++generation,active=()=>session===generation&&n.isConnected&&!privateMode&&document.visibilityState==='visible'&&source.value==='voice'&&(!secureMode||secureActive);
  if(!active())throw Error('SMART_SELECT_VOICE');
  const observer=new MutationObserver(()=>{if(!active())stop();});
  const onHidden=()=>{if(!active())stop();};
  observer.observe($('panel'),{childList:true,subtree:true});document.addEventListener('visibilitychange',onHidden);
  cleanup=()=>{observer.disconnect();document.removeEventListener('visibilitychange',onHidden);};
  micStatus.textContent='Checking installed local language model…';
  try{
   const abort=await startLocalSpeech(window.SpeechRecognition??window.webkitSpeechRecognition,lang.value,{active,onText:value=>{if(active()){input.value=value;clear();dirty=true;}},onEnd:reason=>{if(session!==generation)return;if(active())micStatus.textContent='Local voice '+reason;cleanup?.();cleanup=null;}});
   if(active())cancel=abort;else abort();
  }catch{if(session===generation){if(active())micStatus.textContent='Local recognition unavailable. Use Marathi/English paste or device keyboard dictation.';stop();}}
 });
 n.append(mic,button('Stop local voice',()=>{stop();micStatus.textContent='Local voice stopped.';}),micStatus);

 n.append(button('Review smart draft',()=>{
  clear();const rev=b.revision;
  for(const {raw,draft:d} of reviewDraftBatch(source.value,input.value)){
  const item=card('Unverified draft',[d.request?'Payment request only — NOT received':'Unverified text — not proof of payment','Amount '+rupees(d.amount),'Direction '+d.direction,'Medium '+(d.medium??'Unknown'),'Date '+(d.date??'Unknown'),'Reference '+(d.reference??'Unknown'),'Verify independently, then use the normal financial entry form and explicit allocation.']);
  if(!d.request&&d.direction!=='outgoing'&&d.amount!==null&&(!d.date||d.date===date)){
   const accts=draftCandidates(b,date,raw,customer),choices=accts.map(a=>[a.id,(a.matched?'Candidate · ':'')+a.label]);
   const pick=field(item,'Select verified account','','',[['','Choose account manually'],...choices]);
   const verified=field(item,'I verified receipt, date, account and checked for duplicate','checkbox','');verified.checked=false;
   item.append(button('Open verified entry form',()=>{
    if(!verified.checked||!pick.value||!choices.some(([id])=>id===pick.value)||b.revision!==rev)throw Error('SMART_REVIEW_REQUIRED');
    const account=b.account(pick.value,date.slice(0,7));
    // Do not post and do not infer allocation; user must review and confirm in the existing financial form.
    financeEditor(account,{amount:d.amount,medium:d.medium});item.remove();
   }));
  }
  out.append(item);
  }
 }),out,button('Clear smart draft',()=>{stop();input.value='';clear();}),button('Close smart review',()=>{stop();n.remove();}));return n;
}
function universalSearchTools(){
 const n=card('Universal search',['Read-only profiles, loan / udhaari accounts, cashbook and audit metadata. No raw documents.']),query=field(n,'Search all records','search',''),out=el('div');n.dataset.universalSearch='true';query.maxLength=200;
 query.addEventListener('input',()=>out.replaceChildren());
 n.append(button('Search records',()=>{
  out.replaceChildren();if(!query.value.trim())return;const v=universalSearch(b,date,query.value);
  for(const [kind,res] of Object.entries(v)){
   const group=card(kind+' · '+res.total,res.total>res.rows.length?['Showing first '+res.rows.length+' matches']:[]);
   for(const r of res.rows){
    const item=card(r.name??r.note??r.id,[r.label??r.kind??r.classification??r.role??'',r.date??r.status??'',...(r.principal!==undefined?['Principal '+rupees(r.principal),'Due '+rupees(r.due)]:r.amount!==undefined?[rupees(r.amount),r.corrected?'Corrected':'Recorded']:[])]);
    if(r.customer||r.role==='customer')item.append(button('Open customer record',()=>{$('query').value='';selected=r.customer??r.id;tab='ledger';customerList();$('customer').focus();}));
    group.append(item);
   }out.append(group);
  }
 }),out,button('Close universal search',()=>n.remove()));return n;
}
function intelligenceTools(customer){
 const n=card('Portfolio intelligence',['Posted assessed-month ageing, explainable signals and a hypothetical recovery scenario. No credit score, due date assumption or guaranteed prediction.']);
 n.dataset.intelligence='true';const asOf=field(n,'Review as of','date',date),horizon=field(n,'Promise horizon days','number','30'),pct=field(n,'Scenario recovery percent','number',''),out=el('div');
 pct.min='0';pct.max='100';pct.step='1';horizon.min='1';horizon.max='90';horizon.step='1';
 for(const x of [asOf,horizon,pct])x.addEventListener('input',()=>out.replaceChildren());
 const refresh=()=>{
  out.replaceChildren();if(asOf.value>date)throw Error('SMART_FUTURE');
  const percent=pct.value===''?null:Number(pct.value),v=portfolioReview(b,asOf.value,{customer,scenarioPercent:percent,horizon:Number(horizon.value)});
  out.append(card('Ageing and scenario',['Current month '+rupees(v.buckets.current),'Previous month '+rupees(v.buckets.one),'2–3 months '+rupees(v.buckets.twoToThree),'4+ months '+rupees(v.buckets.fourPlus),'Total assessed interest due '+rupees(v.due),'Udhaari outstanding '+rupees(v.udhaari),'Loan principal (not included in scenario) '+rupees(v.loanPrincipal),'Wallet (not netted) '+rupees(v.wallet),'Overdue promises '+v.overdue,'Promises within horizon '+v.upcoming,'Scenario base '+rupees(v.eligible),'Hypothetical amount '+rupees(v.scenarioAmount)]));
  const health=v.health,pts=x=>x===null?'Unknown':String(x);
  out.append(card('Business health — evidence only',['Collection '+pts(health.collection)+'/30','Past dues '+pts(health.pastDue)+'/25','Repayment risk '+pts(health.risk)+'/20','Promise discipline '+pts(health.promise)+'/15','Backup and cloud safety: not independently verified /10','Overall score not rated until all pillars are verified.']));
  for(const r of v.rows)out.append(card(r.label,[r.type+' · '+rupees(r.principal),'Assessed due '+rupees(r.due),'Repayment risk indicator: '+r.risk+' ('+r.score+'/100)','Past assessed months '+r.pastMonths+' · full '+r.fullyPaid+' · partial '+r.partialPaid,'Observed repayment '+(r.repaymentPct===null?'Unknown':r.repaymentPct+'%'),...r.signals]));
 };
 n.append(button('Review portfolio',refresh),out,button('Close intelligence',()=>n.remove()));refresh();return n;
}
function renderGuardian(){
 const n=$('guardian');n.replaceChildren();n.hidden=privateMode||!guardianOpen;if(n.hidden)return;
 const box=card('Guardian — read-only demo',['No repair, rollback, retry or external actions.']);const nav=el('nav');
 for(const label of ['Audit','Time machine','Comparison','Tests & queue','Crash monitor','System info']){const btn=button(label,()=>{guardianTab=label;renderGuardian();});btn.setAttribute('aria-pressed',String(label===guardianTab));nav.append(btn);}
 box.append(nav);n.append(box);
 if(guardianTab==='Audit'){
  let a;try{a=guardianAudit(b,owner);}catch{box.append(card('Ledger integrity',['FAIL: reconciliation or replay rejected. No repair was attempted.']));return;}
  box.append(card('Ledger integrity',[a.ok?'PASS: current reconciliation, balanced journal and replay':'FAIL: integrity checks', 'Revision '+a.revision+' · accounts '+a.accounts+' · journal entries '+a.journal.entries,'Debit '+rupees(a.journal.debit)+' / Credit '+rupees(a.journal.credit),...a.eventCounts.map(x=>x.kind+': '+x.count)]));
  const q=guardianQuality(b,date),lines=['Independent posting balance check: '+(q.ok?'PASS':'FAIL'),'Checked balances '+q.checkedBalances,'Invalid entries '+q.invalidEntries,'Mismatches '+q.mismatches,'Unmapped balances '+q.unmapped,'Shared phone groups '+q.sharedPhoneGroups+' (review only, never auto-merge)','Missing phones '+q.missingPhones];
  box.append(card('Data quality',lines),button('Redacted diagnostics preview',()=>box.append(draftBox('Redacted diagnostics',['Revision '+q.revision,...lines].join('\n')))));
  const proofBox=card('Double-entry / hash-chain proof',['Derived from canonical event order and exact balanced postings. Independently retained head is required to prove tampering. No financial writes.']);
  const expected=field(proofBox,'Optional independently retained proof head','text','');expected.maxLength=64;expected.autocomplete='off';
  const retainedRevision=field(proofBox,'Retained proof revision (optional)','number','');retainedRevision.min='0';retainedRevision.max=String(b.revision);retainedRevision.step='1';
  const proofResult=el('p');proofResult.setAttribute('role','status');
  proofBox.append(button('Verify hash chain in background',async()=>{
   proofResult.textContent='Checking…';
   try{const v=await backgroundRead('integrity',{owner,log:b.snapshot(),asOf:date,expected:expected.value.trim(),expectedRevision:retainedRevision.value===''?null:Number(retainedRevision.value)});if(!proofBox.isConnected)return;
    proofResult.textContent='Balanced ledger · '+v.proof.revision+' events · '+v.proof.journalEntries+' entries · SHA-256 head '+v.proof.head+' · '+(v.comparison===null?'Independent head not supplied':v.comparison?'Matches retained head at revision '+v.comparedRevision:'MISMATCH: independent head differs at revision '+v.comparedRevision);
   }catch(e){if(proofBox.isConnected)proofResult.textContent='Verification stopped: '+e.message;throw e;}
  }),proofResult);box.append(proofBox);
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
  if(secureMode){
   const result=el('p');box.append(button('Inspect local recovery queue',async()=>{
    result.textContent='Checking encrypted local recovery…';
    try{const r=await shell.recoveryDiagnostics();if(!box.isConnected||privateMode)return;result.textContent='Local recovery: '+r.status+' · confirmed revision '+r.confirmedRevision+' · pending events '+r.pendingEvents+'. Cloud sync not verified.';}
    catch{if(box.isConnected&&!privateMode)result.textContent='Local recovery check blocked; trusted-head verification required. No retry attempted.';}
   }),result);
  }
 }else if(guardianTab==='Crash monitor'){
  box.append(card('Crash monitoring',['Current page uncaught errors: '+faults.script,'Unhandled promises: '+faults.promise,'Counts only; no error text, customer details, stack or persistent collector. Native crashes are not monitored.']),button('Refresh crash counts',renderGuardian));
 }else {box.append(card('System information',['Synthetic ledger · revision '+b.revision,secureMode?'Storage: encrypted IndexedDB, explicit external head.':'Storage: presentation only; encrypted business service separate.','Network: no external connections from this demo. Native security and sync diagnostics not connected.']));
  const result=el('p');box.append(button('Check browser storage quota',async()=>{result.textContent='Unavailable';if(typeof navigator.storage?.estimate!=='function')return;const v=await navigator.storage.estimate();if(!box.isConnected||privateMode)return;result.textContent='Origin estimate: '+(Number.isFinite(v.usage)?v.usage:'Unknown')+' bytes used / '+(Number.isFinite(v.quota)?v.quota:'Unknown')+' bytes quota (not a cloud quota).';}),result);
 }

}
function render(){
 dirty=false;
 if(secureMode&&secureActive&&!shell.tick())return;
 const ym=$('month').value;$('summary').replaceChildren();$('panel').replaceChildren();$('tabs').replaceChildren();
 renderNavigation();renderDashboard();renderNotice();renderSettings();renderGuardian();$('settings-toggle').hidden=privateMode;$('guardian-toggle').hidden=privateMode;$('customer-toolbar').hidden=privateMode;$('activity-shortcuts').hidden=privateMode;
 if(privateMode){$('panel').append(el('p','गोपनीयता मोड सुरू — स्क्रीनवरील ग्राहक व आर्थिक तपशील लपवले आहेत.'));return;}
 for(const [key,label] of tabs){const n=button(label,()=>{if(!canDiscard())return;tab=key;render();});n.setAttribute('aria-pressed',String(tab===key));$('tabs').append(n);}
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
    if(q.canSettle)preview.append(button('नमुना Settlement निश्चित करा',async ()=>{
     const id=newId();await commit([{...base(id,'settle-account'),event:{id,date,kind:'settle-posted',loan:a.id,received:q.received,walletApplied:q.walletApplied,medium:q.received===0n?'none':'cash'}}],rev);render();
    }));else preview.append(el('p','Settlement बंद: '+q.reason));
    n.append(preview);
   }));
  }
  if(a.type==='udhaari'&&a.status==='active'&&a.principal>0n&&ym===date.slice(0,7)){
   n.append(button('Conversion preview',()=>{
    const id=newId(),amount=a.principal;
    const preview=card('उधारी ते कर्ज — फक्त नमुना',[rupees(amount),'Cash / Bank बदल: ₹0.00','प्रात्यक्षिक दर: 10% मासिक, reducing; व्याज आपोआप जमा नाही.']);
    preview.append(button('नमुना Conversion निश्चित करा',async ()=>{
     await commit([{...base(id,'convert-account'),label:'Converted loan '+a.id,event:{id,date,kind:'convert-udhaari',source:a.id,loan:'converted-'+a.id,amount,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},compoundEnabled:false}}],b.revision);render();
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
  contact.append(label,button('नमुना संपर्क जतन करा',async ()=>{const id=newId();await commit([{...base(id,'profile'),event:{owner,id,date,kind:'edit',target:v.profile.id,fields:{...fields,mobile:input.value}}}],rev);render();}));
  contact.append(button('Edit customer profile',()=>profileEditor(v.profile,'customer')),button('New promise',()=>promiseEditor(v)));
  $('panel').append(contact);
  for(const p of v.promises){const n=card('वायदा '+p.dueDate,[p.status,p.note]);const a=el('div',undefined,'actions');
   if(p.status==='pending'){a.append(button('+3 दिवस',async ()=>{await commit([{...base(newId(),'promise-edit'),promise:p.id,account:p.account,dueDate:rescheduleDate(p.dueDate,3),note:p.note}],b.revision);render();}),button('पूर्ण',async ()=>{await commit([{...base(newId(),'promise-complete'),promise:p.id}],b.revision);render();}));}
   if(p.status==='pending')a.append(button('+7 दिवस',async ()=>{await commit([{...base(newId(),'promise-edit'),promise:p.id,account:p.account,dueDate:rescheduleDate(p.dueDate,7),note:p.note}],b.revision);render();}),button('Edit promise '+p.id,()=>promiseEditor(v,p)),button('Cancel promise '+p.id,async ()=>{await commit([{...base(newId(),'promise-cancel'),promise:p.id}],b.revision);render();}));
   else a.append(button('पुन्हा सुरू',async ()=>{await commit([{...base(newId(),'promise-reopen'),promise:p.id}],b.revision);render();}));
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
     button('Passbook XLSX',()=>downloadXlsx('activity',[passbook(b.viewAt(to.value),account.id,from.value,to.value,{part:part.value})],'passbook-'+account.id)),
     button('Promissory note draft',()=>box.append(draftBox('Promissory note draft',noteDraft(b,selected,account.id,date).body))));
    if(account.status==='active'){const amount=field(box,'Request amount INR','text',formatPaise(account.due??0n));box.append(button('Payment request QR',()=>{const p=paymentRequest(b,selected,account.id,date,parseRupees(amount.value));box.append(draftBox('Payment request — not received',p.body,p.qr));}));
      const own=b.businessProfile();if(own.upiId)box.append(button('Configured UPI request preview',()=>{if(!window.confirm('Use configured payee '+own.name+' ('+own.upiId+')? No payment will be initiated.'))return;const p=paymentRequest(b,selected,account.id,date,parseRupees(amount.value),{name:own.name,vpa:own.upiId});box.append(draftBox('UPI request — not received',p.body,p.qr));}));}
    $('panel').append(box);
   }));
  }
  const ids=new Set(v.accounts.map(x=>x.id));
  const receiptIds=b.history().filter(c=>c.kind==='settle-account'&&c.event.received>0n||c.kind==='finance'&&(c.event.kind==='collect'&&c.event.command.kind==='payment'||c.event.kind==='udhaari'&&c.event.command.kind==='repay')).filter(c=>ids.has(c.event.loan??c.event.command?.account));
  receiptIds.forEach((c,i)=>a.append(button(i?'Receipt preview '+c.id:'Receipt preview',()=>{const r=receiptDocument(b,selected,c.id);$('panel').append(draftBox('Receipt '+r.transactionId,r.body,r.qr));})));
  receiptIds.forEach((tx,i)=>a.append(button(i?'Correction review '+tx.id:'Correction review',()=>{const r=receiptCorrectionPreview(b,tx.id),rev=b.revision,n=card('Correction review',[rupees(r.receipt.received),'नंतरच्या खाते नोंदी: '+r.laterAccountEvents.length,r.canCommit?'फक्त पैसे आले नसल्यास दुरुस्ती':'दुरुस्ती बंद: '+r.reason]);
   if(r.canCommit)n.append(button('नमुना चुकीची Receipt उलट करा',async ()=>{const id=newId();await commit([{...base(id,'finance'),event:{id,date,kind:'void-payment',loan:r.receipt.account,target:r.receipt.transactionId,reason:r.allowedReason}}],rev);render();}));
   $('panel').append(n);})));
  n.append(a,button('Edit customer profile',()=>profileEditor(v.profile,'customer')),button('New guarantor profile',()=>profileEditor(null,'guarantor')));
  const g=card('Independent guarantor profiles',[]);for(const profile of b.profiles({role:'guarantor'}))g.append(button('Edit guarantor '+profile.name,()=>profileEditor(profile,'guarantor')));
  $('panel').append(n,g,documentTools(v),calculatorTools(),smartTools(v.profile.id),intelligenceTools(v.profile.id));
 }
}
$('panel').addEventListener('input',event=>{if(event.target.matches('input,textarea,select'))dirty=true;});
$('nav-mode').addEventListener('change',()=>{if(!canDiscard()){$('nav-mode').value=navState.layout;return;}navState=transition(navState,{type:'layout',layout:$('nav-mode').value}).state;tab='ledger';render();ensureGuard();});
$('nav-back').addEventListener('click',()=>{if(history.state?.marker===navMarker&&history.state?.kind==='guard')history.back();else returnHome();});
window.addEventListener('popstate',event=>{
 if(event.state?.marker!==navMarker){if(secureMode&&secureActive)shell.lock();return;}
 if(event.state.kind==='base'&&!returnHome())ensureGuard();
 // Guard entries carry no route/customer data. Forward never resurrects a tool.
});
$('settings-toggle').addEventListener('click',()=>{settingsOpen=!settingsOpen;$('settings-toggle').setAttribute('aria-expanded',String(settingsOpen));renderSettings();if(settingsOpen)ensureGuard();});
$('guardian-toggle').addEventListener('click',()=>{guardianOpen=!guardianOpen;$('guardian-toggle').setAttribute('aria-expanded',String(guardianOpen));renderGuardian();});
$('master-shortcut').addEventListener('click',()=>{if(!privateMode){try{reportPreview();ensureGuard();}catch(e){$('message').textContent=e.message;}}});
$('annual-shortcut').addEventListener('click',()=>{if(!privateMode){try{annualPreview();ensureGuard();}catch(e){$('message').textContent=e.message;}}});
$('smart-shortcut').addEventListener('click',()=>{if(!privateMode&&(!secureMode||shell.tick())){$('panel').querySelector('[data-smart-tools]')?.remove();$('panel').append(smartTools());ensureGuard();}});
$('universal-search-shortcut').addEventListener('click',()=>{if(!privateMode&&(!secureMode||shell.tick())){$('panel').querySelector('[data-universal-search]')?.remove();$('panel').append(universalSearchTools());ensureGuard();}});
$('intelligence-shortcut').addEventListener('click',()=>{if(!privateMode&&(!secureMode||shell.tick())){$('panel').querySelector('[data-intelligence]')?.remove();$('panel').append(intelligenceTools());ensureGuard();}});
$('calculator-shortcut').addEventListener('click',()=>{if(!privateMode){$('panel').append(calculatorTools());ensureGuard();}});
$('cashbook-shortcut').addEventListener('click',()=>{if(!privateMode){try{cashbookPreview();ensureGuard();}catch(e){$('message').textContent=e.message;}}});
$('new-profile-shortcut').addEventListener('click',()=>{if(!privateMode){profileEditor();ensureGuard();}});
$('day-shortcut').addEventListener('click',()=>{if(!privateMode){openActivity('day',date);ensureGuard();}});
$('month-shortcut').addEventListener('click',()=>{if(!privateMode){openActivity('month',$('month').value||date.slice(0,7));ensureGuard();}});
$('query').addEventListener('input',customerList);
$('customer').addEventListener('change',()=>{selected=$('customer').value;render();});
$('month').addEventListener('change',()=>{try{render();}catch(e){$('message').textContent=e.message;}});
for(const k of filterIds)$('dash-'+k).addEventListener(k==='query'?'input':'change',()=>{try{renderDashboard();}catch(e){$('message').textContent=e.message;}});
$('dash-reset-filter').addEventListener('click',()=>{for(const k of filterIds)$('dash-'+k).value=k==='query'?'':k==='sort'?'name':'all';renderDashboard();});
$('widget-reset').addEventListener('click',()=>{storePrefs({...prefs,widgets:widgetLayout()});renderDashboard();});
$('dashboard-toggle').addEventListener('click',()=>{dashboardOpen=!dashboardOpen;$('dashboard-toggle').setAttribute('aria-expanded',String(dashboardOpen));$('dashboard-toggle').textContent=dashboardOpen?'Dashboard लपवा':'Dashboard दाखवा';renderDashboard();});
for(const id of ['notice-time','notice-filter','message-type','message-filter'])$(id).addEventListener('change',()=>{try{renderNotice();}catch(e){$('message').textContent=e.message;}});
$('notice-toggle').addEventListener('click',()=>{noticeOpen=!noticeOpen;$('notice-toggle').setAttribute('aria-expanded',String(noticeOpen));$('notice-toggle').textContent=noticeOpen?'Reminder Centre लपवा':'Reminder Centre दाखवा';renderNotice();if(noticeOpen)ensureGuard();});
$('privacy').addEventListener('click',()=>{
 invalidateReadWork();privateMode=!privateMode;$('privacy').setAttribute('aria-pressed',String(privateMode));
 $('privacy').textContent=privateMode?'गोपनीयता मोड बंद करा':'गोपनीयता मोड';
 if(privateMode){$('query').value='';$('dash-query').value='';$('customer').replaceChildren();$('message').textContent='';render();}
 else customerList();
});
if(secureMode){
 $('secure-shell').hidden=false;$('memory-warning').hidden=true;$('business-content').hidden=true;
 $('business-content').querySelector('.badge').textContent='Encrypted synthetic demo';
 const status=message=>{$('secure-status').textContent=message;};
 function clearWorkspace(){
  invalidateReadWork();secureActive=false;privateMode=true;navState=transition(navState,{type:'lock'}).state;b=new BusinessLedger(owner);selected='';tab='ledger';
  $('query').value='';$('dash-query').value='';$('customer').replaceChildren();$('message').textContent='';
  $('secure-head').value='';$('secure-key').value='';$('secure-pin').value='';$('secure-restore-key').value='';$('secure-file').value='';
  $('secure-key').type='password';$('secure-vault').replaceChildren();$('secure-vault').hidden=true;
  $('secure-controls').hidden=true;$('business-content').hidden=true;$('secure-login').hidden=false;
  render();
 }
 const action=fn=>async()=>{try{await fn();}catch(e){status('Stopped: '+e.message);}};
 $('secure-generate').addEventListener('click',()=>{$('secure-key').value=createBackupRecoveryKey();$('secure-key').type='text';status('Retain this random key outside the app. It will not be stored by this screen.');});
 $('secure-reveal').addEventListener('click',()=>{$('secure-key').type=$('secure-key').type==='password'?'text':'password';});
 $('secure-open').addEventListener('click',action(async()=>{
  if($('secure-open').disabled)return;$('secure-open').disabled=true;
  const generation=++secureGeneration;
  const pin=$('secure-pin').value,raw=$('secure-key').value,name=$('secure-name').value,mode=$('secure-mode').value,
   anchor=$('secure-anchor').value,restoreFile=$('secure-file').files[0],backupSecret=$('secure-restore-key').value;
  try{
   if(!/^[a-zA-Z0-9_-]{1,40}$/.test(name)||!(/^[a-f0-9]{64}$/.test(raw))||!/^\d{6}$/.test(pin))throw Error('DEMO_KEY_PIN_NAME');
   $('secure-key').value='';$('secure-pin').value='';$('secure-restore-key').value='';$('secure-file').value='';
   if(!verifier){const candidate=await createDemoPinVerifier(pin);if(generation!==secureGeneration||document.visibilityState!=='visible'){candidate.dispose();throw Error('SESSION_CHANGED');}verifier=candidate;gate=new AppLockController({owner,verifyOwner:async()=>owner,verifyPin:v=>verifier.verify(v)});}
   const bytes=Uint8Array.from(raw.match(/../g),v=>parseInt(v,16));let key;
   try{key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);}finally{bytes.fill(0);}
   if(generation!==secureGeneration||document.visibilityState!=='visible')throw Error('SESSION_CHANGED');
   shell?.lock();shell=new BusinessSession({gate,owner,name:'vyaj-demo-business-secure-'+name,onClear:clearWorkspace});
   const state=await shell.activate({pin,key,mode,anchor,restoreFile,backupSecret,confirmRestore:summary=>window.confirm('Restore '+summary.revision+' events; pending '+summary.pending+' into EMPTY workspace?')});
   if(generation!==secureGeneration){shell.lock();throw Error('SESSION_CHANGED');}
   $('secure-mode').value='resume';
   if(state.recoveryRequired){$('secure-anchor').value=state.pendingAnchor;$('secure-mode').value='recover';status('Restore installed pending state. Retain and verify this pending anchor externally before recovery.');return;}
   secureActive=true;privateMode=false;navState=afterVerifiedUnlock(navState);acceptState(state);$('secure-login').hidden=true;$('secure-controls').hidden=false;$('business-content').hidden=false;
   $('privacy').setAttribute('aria-pressed','false');$('privacy').textContent='गोपनीयता मोड';
   $('secure-seed').hidden=b.revision!==0n;status('Encrypted workspace opened. Retain confirmed head externally.');customerList();
  }finally{$('secure-open').disabled=false;}
 }));
 $('secure-lock').addEventListener('click',()=>{secureGeneration++;shell?.lock();status('Locked. Enter data key and tab PIN to resume.');});
 $('secure-logout').addEventListener('click',action(async()=>{secureGeneration++;await shell?.signOut();verifier?.dispose();verifier=null;gate=null;shell=null;status('Demo signed out. No data deleted.');}));
 $('secure-seed').addEventListener('click',action(async()=>{if(!secureActive||b.revision!==0n)throw Error('SEED_EMPTY_ONLY');await commit(seedCommands,0n);$('secure-seed').hidden=true;selected='C1';customerList();status('Synthetic fixtures committed. Retain new head.');}));
 function background(){secureGeneration++;gate?.suspend();shell?.lock();status('Locked on background.');}
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')background();else gate?.resume();});
 window.addEventListener('pagehide',background);window.addEventListener('pageshow',()=>{if(document.visibilityState==='visible')gate?.resume();});
 document.addEventListener('freeze',background);document.addEventListener('resume',()=>{if(document.visibilityState==='visible')gate?.resume();});
 for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,()=>{if(secureActive)shell.activity();},{capture:true});
 setInterval(()=>{if(secureActive&&!shell.tick())status('Auto-locked. Reopen verified head.');},250);
 async function showVault(){
  if(!secureActive)return;
  const view=await shell.backupStatus();if(!secureActive)return;
  const n=$('secure-vault');n.replaceChildren();n.hidden=false;
  const box=card('Encrypted local backup vault',['Five hours, changed content only, while unlocked. Re-enable after unlock for catch-up.','No automatic cloud upload, deletion, or permanent month-end label without closure proof.',view.weekly.due?'Weekly backup readback is due. Verify the latest downloaded archive.':'Weekly readback reminder not due or snoozed.','Last matching current-head readback: '+(view.weekly.verifiedAt?new Date(view.weekly.verifiedAt).toISOString():'Never'),'Copies: '+view.status.counts.total,'Last checked: '+(view.status.lastChecked?new Date(view.status.lastChecked).toISOString():'Never')]);
  const secret=field(box,'Separate backup recovery key','password','');secret.maxLength=64;secret.autocomplete='off';
  const getSecret=()=>{const key=secret.value;secret.value='';return key;};
  const run=fn=>action(async()=>{await fn();if(secureActive)await showVault();});
  const vbutton=(label,fn)=>{const x=el('button',label);x.type='button';x.addEventListener('click',run(fn));return x;};
  const candidate=field(box,'Compare encrypted archive (read-only)','file',''),comparison=el('div');
  candidate.accept='.vyaj,.vyajbkp,application/octet-stream';
  candidate.addEventListener('change',()=>comparison.replaceChildren());
  const compare=el('button','Review archive / sync conflict');compare.type='button';
  compare.addEventListener('click',action(async()=>{
   comparison.replaceChildren();if(!candidate.files[0])throw Error('ARCHIVE_REQUIRED');
   const file=candidate.files[0],result=await shell.reviewArchive(file,getSecret());
   if(!secureActive||!box.isConnected)return;
   const lines=['Relationship: '+result.relationship,'Matching prefix events '+result.shared,'Archive confirmed/pending '+result.archiveConfirmed+' / '+result.archivePending,'Source provenance not verified. Neither ledger nor queue is changed. No automatic merge or overwrite.'];
   for(const [label,v] of [['Current',result.current],['Archive',result.archive]])lines.push(label+' revision '+v.revision+' · accounts '+v.accounts+' · customers '+v.customers+' · principal '+rupees(v.principal)+' · due '+rupees(v.due)+' · wallet '+rupees(v.wallet)+' · udhaari '+rupees(v.udhaari)+' · cash net '+rupees(v.cashNet)+' · balanced journal '+(v.balanced?'yes':'no'));
   lines.push('Record reconciliation ('+result.records.month+'): '+(result.records.exact?'identical records':'differences found'));
   for(const [group,v] of Object.entries(result.records.groups))lines.push(group+': missing '+v.missing+' / added '+v.added+' / changed '+v.changed);
   comparison.append(card('Archive reconciliation',lines));candidate.value='';status('Read-only archive review completed.');
  }));box.append(compare,comparison);
  const days=field(box,'Snooze weekly reminder','','1',[['1','1 day'],['3','3 days'],['7','7 days']]);
  box.append(vbutton('Snooze weekly reminder',async()=>{await shell.snoozeBackupReminder(Number(days.value));status('Reminder snoozed; no backup data changed.');}));
  box.append(vbutton('Start 5-hour backup',async()=>{const result=await shell.scheduleBackup(getSecret(),criticalPin,()=>status('Backup stopped; verify head and recovery key.'));status('Backup '+result.status+'; next check '+new Date(result.next).toISOString());}),
   vbutton('Stop backup schedule',async()=>{shell.stopBackup();status('Backup schedule stopped.');}),
   vbutton('Save Manual backup',async()=>{await shell.saveBackup(getSecret(),'manual',criticalPin);status('Manual archive verified and saved locally.');}),
   vbutton('Save Emergency backup',async()=>{await shell.saveBackup(getSecret(),'emergency',criticalPin);status('Emergency archive verified and saved locally.');}),
   vbutton(view.status.halfMonthlyEnabled?'Disable optional half-monthly':'Enable optional half-monthly',async()=>{await shell.configureRetention(getSecret(),!view.status.halfMonthlyEnabled,criticalPin);status('Retention preference saved. No deletion.');}));
  for(const entry of view.entries){
   const item=card(entry.tier+' · '+entry.businessDate,[entry.tags.join(', '),new Date(entry.time).toISOString()]);
   item.append(vbutton('Download encrypted archive',async()=>{const generation=viewGeneration,file=await shell.downloadBackup(entry.time,criticalPin);if(!secureActive||generation!==viewGeneration||!item.isConnected)return;
    downloadFile(file,'vyaj-demo-'+entry.time+'.vyaj');status('Encrypted download requested. Verify the independent destination.');}));
   const review=el('div'),device=field(item,'Device readback archive','file',''),drive=field(item,'Drive readback archive (optional)','file',''),month=field(item,'Month to verify','month',entry.businessDate.slice(0,7));
   device.accept=drive.accept='.vyaj,.vyajbkp,application/octet-stream';
   const check=el('button','Review backup proof');check.type='button';check.addEventListener('click',action(async()=>{
    review.replaceChildren();if(!device.files[0])throw Error('DEVICE_READBACK_REQUIRED');
    const result=await shell.reviewBackupReadback(entry.time,getSecret(),device.files[0],drive.files[0]??null,month.value);
    if(!secureActive||!item.isConnected)return;
    review.append(card('Backup proof review',['Device selected bytes: match','Drive selected bytes: '+(result.driveBytesMatched?'match':'not supplied'),'Archive date '+(result.archiveDate??'Unknown'),'Exact month-end prefix '+(result.monthEnd?'yes':'no'),'Month lock '+(result.monthLocked?'confirmed':'missing'),'Pending archive/current events '+result.pending+' / '+result.currentPending,'Archive fingerprint '+result.fingerprint,'Physical destination provenance not verified. Permanent promotion and cleanup remain blocked.']));
    device.value=drive.value='';
    status('Readback review completed. Refresh vault to see updated weekly reminder.');
   }));item.append(check,review);box.append(item);
  }
  n.append(box);
 }
 $('secure-backups').addEventListener('click',action(showVault));
 clearWorkspace();
}else customerList();


// Only an explicit user action installs the static shell. Financial records never enter CacheStorage.
$('offline-shell-install').addEventListener('click',async()=>{
 const btn=$('offline-shell-install'),status=$('offline-shell-status');btn.disabled=true;
 try{
  if(!('serviceWorker' in navigator)||!window.isSecureContext)throw Error('OFFLINE_SHELL_UNAVAILABLE');
  const reg=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
  const active=()=>{status.textContent=reg.waiting?'Verified update waiting. Lock and close every app window before reopening. No automatic update.':reg.active?'Offline static shell prepared. Next navigation uses verified build; data still requires verified unlock.':'Checking static shell assets…';};
  const observe=w=>w?.addEventListener('statechange',()=>{if(w.state==='redundant'&&!reg.active)status.textContent='Offline shell installation failed; keep existing data and retry when connected.';else active();});
  observe(reg.installing);reg.addEventListener('updatefound',()=>observe(reg.installing));active();
 }catch{status.textContent='Offline shell unavailable. No data changed.';}finally{btn.disabled=false;}
});
if('serviceWorker' in navigator)navigator.serviceWorker.getRegistration('./').then(reg=>{if(reg?.active)$('offline-shell-status').textContent=reg.waiting?'Verified update waiting. Lock and close every app window before reopening.':'Offline static shell prepared. Encrypted data still requires verified unlock.';}).catch(()=>{});
