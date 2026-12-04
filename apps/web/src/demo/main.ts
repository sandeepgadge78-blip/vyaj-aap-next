import {bars,customerTabs,type Root,type State,type Layout,type CustomerTab,type Result} from '../navigation/core.js';
import {createDemoNavigation} from '../navigation/browser.js';
const labels:Record<Root,string>={home:'मुख्यपृष्ठ',months:'महिने',customers:'ग्राहक',collection:'वसुली',reports:'अहवाल',more:'अधिक',day:'दिवस',udhaari:'उधारी',cashbook:'कॅशबुक',new:'नवीन'};
const tabs:Record<CustomerTab,string>={accounts:'हिशोब',principal:'मुद्दल/दर',promises:'वायदे/संपर्क',tools:'साधने'};
const app=document.querySelector<HTMLElement>('#app');if(!app)throw Error('Missing app root');
const root=app;
let masked=false;
const menuGroups:readonly {title:string;routes:readonly Root[];planned:string}[]=[
  {title:'व्यवसाय नियंत्रण',routes:['home','day','months'],planned:'Health Score, Custom Widgets, नोंदी'},
  {title:'ग्राहक व जामीनदार',routes:['customers','new'],planned:'Customer 360, Guarantor 360, Import'},
  {title:'कर्ज व व्याज',routes:['udhaari'],planned:'मुद्दल, दर, Wallet, चक्रवाढ, Settlement'},
  {title:'जमा व वसुली',routes:['collection'],planned:'पूर्ण/अर्धवट जमा, वायदे, Voice, OCR'},
  {title:'खाती व वित्त',routes:['cashbook'],planned:'Ledger, ताळमेळ, Month Closing'},
  {title:'AI Intelligence',routes:[],planned:'Offline AI, Simulation, Risk Analysis'},
  {title:'अहवाल व विश्लेषण',routes:['reports'],planned:'PDF, Excel, Passbook, Analytics'},
  {title:'सुरक्षा व Recovery',routes:[],planned:'App Lock, Backup, Sync, System Guardian'},
  {title:'Settings व Customization',routes:['more'],planned:'Theme, Feature Manager, Automation'}
];
const amount=(value:string)=>masked?'₹ •••••':value;
let overlayTrigger:string|undefined;
function el<K extends keyof HTMLElementTagNameMap>(tag:K,content='',cls=''):HTMLElementTagNameMap[K]{const n=document.createElement(tag);n.textContent=content;n.className=cls;return n;}
function btn(label:string,action:()=>void,id:string,cls=''):HTMLButtonElement{const b=el('button',label,cls);b.type='button';b.dataset.testid=id;b.addEventListener('click',action);return b;}
function addRoutes(parent:HTMLElement,ids:readonly Root[]){for(const id of ids)parent.append(btn(labels[id],()=>nav.dispatch({type:'root',id}),`route-${id}`));}
function render(s:State,effect:Result['effect']){
  const focus=(document.activeElement as HTMLElement|null)?.dataset.testid;
  const hadOverlay=root.querySelector('dialog')!==null;
  if(s.overlay&&!hadOverlay) overlayTrigger=focus;
  root.replaceChildren();
  const header=el('header');header.append(el('strong','VYAJ INFINITY X'),el('span','DEMO • फक्त काल्पनिक डेटा','tag'));root.append(header);
  if(s.locked){overlayTrigger=undefined;masked=false;const panel=el('section','','panel');panel.append(el('h1','Demo बंद आहे'),el('p','ही खरी सुरक्षा किंवा Login प्रणाली नाही. कोणताही वास्तविक डेटा वापरू नका.'),btn('काल्पनिक Demo उघडा',()=>nav.openDemo(),'open-demo'));root.append(panel);root.querySelector<HTMLButtonElement>('[data-testid="open-demo"]')?.focus();return;}
  const actions=el('div','','actions');actions.append(btn('☰ मेनू',()=>nav.dispatch({type:'overlay',id:'menu'}),'menu'),btn('सूचना',()=>nav.dispatch({type:'overlay',id:'notifications'}),'notifications'),btn('मागे',()=>nav.dispatch({type:'back'}),'back'),btn('लॉक',()=>nav.dispatch({type:'lock'}),'lock'),btn(masked?'रक्कम दाखवा':'रक्कम लपवा',()=>{masked=!masked;render(s,'none');},'privacy'));root.append(actions);
  const main=el('main','','panel');main.dataset.testid='screen';main.dataset.screen=s.screen.kind==='root'?s.screen.id:'customer';main.append(el('h1',s.screen.kind==='root'?labels[s.screen.id]:'नमुना ग्राहक 01'));
  if(s.screen.kind==='root'){
    switch(s.screen.id){
      case 'home':{const grid=el('div','','metrics');for(const [title,value] of [['एकूण नमुना मुद्दल','₹65,000'],['नमुना मासिक व्याज','₹6,500'],['नमुना खाती','1']] as const){const card=el('div','','metric');card.append(el('small',title),el('strong',value.startsWith('₹')?amount(value):value));grid.append(card);}main.append(grid,el('p','हे स्थिर उदाहरण आहे; आर्थिक Engine किंवा Live Sync नाही.'));const shortcuts=el('div','','actions');addRoutes(shortcuts,['customers','day','months','udhaari','reports']);main.append(shortcuts);break;}
      case 'customers':main.append(btn('नमुना ग्राहक 01 — '+amount('₹65,000'),()=>nav.dispatch({type:'customer',id:'demo-1'}),'customer-demo'));break;
      case 'more':{main.append(el('p','Bottom Bar चे तात्पुरते Layout निवडा.'));for(const layout of ['classic','advanced','business'] as const satisfies readonly Layout[])main.append(btn(layout,()=>nav.dispatch({type:'layout',layout}),`layout-${layout}`));break;}
      default:main.append(el('p','या विभागाचा मार्ग तयार आहे; प्रत्यक्ष व्यवहार आणि सुविधा पुढील टप्प्यात विकसित होतील.'));
    }
  }else{
    const tabRow=el('div','','actions');for(const tab of customerTabs){const b=btn(tabs[tab],()=>nav.dispatch({type:'tab',tab}),`tab-${tab}`);b.setAttribute('aria-pressed',String(s.screen.tab===tab));tabRow.append(b);}main.append(tabRow,el('h2',tabs[s.screen.tab]));
    if(s.screen.tab==='accounts')main.append(el('p','नमुना मुद्दल '+amount('₹65,000')+' • मासिक व्याज '+amount('₹6,500')));
    if(s.screen.tab==='principal')main.append(el('p','नमुना मूळ आणि सध्याचे मुद्दल '+amount('₹65,000')+' • दर 10% मासिक'));
    if(s.screen.tab==='promises')main.append(el('p','नमुना वायदा नाही. संपर्क माहिती साठवलेली नाही.'));
    if(s.screen.tab==='tools')main.append(btn('खाते साधने — Demo',()=>nav.dispatch({type:'overlay',id:'customer-tools'}),'customer-tools'));
  }
  root.append(main);
  if(effect==='exit-request'){const status=el('p','मुख्यपृष्ठावर आहात. Browser Back ने पेजमधून बाहेर पडू शकता.','notice');status.setAttribute('role','status');root.append(status);}
  const bottom=el('nav','','bottom');bottom.setAttribute('aria-label','मुख्य नेव्हिगेशन');for(const id of bars[s.layout]){const b=btn(labels[id],()=>nav.dispatch({type:'root',id}),`bottom-${id}`);if(s.screen.kind==='root'&&s.screen.id===id)b.setAttribute('aria-current','page');bottom.append(b);}root.append(bottom);
  if(s.overlay){
    const dialog=el('dialog');dialog.setAttribute('aria-label',s.overlay==='menu'?'मुख्य मेनू':s.overlay==='notifications'?'सूचना':'खाते साधने');dialog.append(btn('बंद करा',()=>nav.dispatch({type:'close'}),'close-overlay'),el('h2',dialog.getAttribute('aria-label')??''));
    if(s.overlay==='menu'){const menu=el('div','','menu-groups');for(const group of menuGroups){const section=el('details');section.open=true;section.append(el('summary',group.title));const links=el('div','','actions');addRoutes(links,group.routes);section.append(links,el('p','नियोजित: '+group.planned,'planned'));menu.append(section);}dialog.append(menu);}
    else dialog.append(el('p',s.overlay==='notifications'?'या Demo मध्ये कोणतीही वास्तविक सूचना नाही.':'Passbook, QR पावती, Documents आणि Settlement नियोजित आहेत.'));
    dialog.addEventListener('cancel',e=>{e.preventDefault();nav.dispatch({type:'close'});});root.append(dialog);dialog.showModal();
  }else {const target=hadOverlay?overlayTrigger:focus;if(target)root.querySelector<HTMLElement>(`[data-testid="${target}"]`)?.focus();overlayTrigger=undefined;}
}
// पहिल्या render मध्ये handlers नंतरच चालतात; initialization सुरक्षित आहे.
const nav=createDemoNavigation(render);
