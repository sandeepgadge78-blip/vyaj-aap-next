// स्वतंत्र नेव्हिगेशन नियम; UI, Browser आणि Firebase पासून वेगळे.
export const roots = ['home','months','customers','collection','reports','more','day','udhaari','cashbook','new'] as const;
export type Root = typeof roots[number];
export const customerTabs = ['accounts','principal','promises','tools'] as const;
export type CustomerTab = typeof customerTabs[number];
export type Screen = Readonly<{kind:'root'; id:Root} | {kind:'customer'; id:string; tab:CustomerTab}>;
export type Overlay = 'menu'|'notifications'|'customer-tools';
export type Layout = 'classic'|'advanced'|'business';
export const bars: Readonly<Record<Layout,readonly Root[]>> = Object.freeze({
  classic:Object.freeze(['home','months','new','cashbook','collection'] as const),
  advanced:Object.freeze(['home','customers','collection','reports','more'] as const),
  business:Object.freeze(['home','day','new','udhaari','cashbook'] as const),
});
export type State = Readonly<{screen:Screen; overlay:Overlay|null; locked:boolean; layout:Layout}>;
export type Action = Readonly<{type:'root'; id:Root} | {type:'customer'; id:string} | {type:'tab'; tab:CustomerTab} | {type:'overlay'; id:Overlay} | {type:'close'} | {type:'back'} | {type:'layout'; layout:Layout} | {type:'lock'}>;
export type Result = Readonly<{state:State; effect:'none'|'exit-request'|'unlock-required'}>;
const home = ():Screen => ({kind:'root',id:'home'});
export function initialState():State { return {screen:home(),overlay:null,locked:true,layout:'classic'}; }
// हा सुरक्षा पडताळणीचा पर्याय नाही. खऱ्या Auth adapter नेच वापरायचा.
export function afterVerifiedUnlock(s:State):State { return {...s,screen:home(),overlay:null,locked:false}; }
export function transition(s:State,a:Action):Result {
  const done=(state:State=s,effect:Result['effect']='none'):Result=>({state,effect});
  if(a.type==='lock') return done({...s,screen:home(),overlay:null,locked:true});
  if(s.locked) return done(s,'unlock-required');
  switch(a.type){
    case 'root': return roots.includes(a.id)?done({...s,screen:{kind:'root',id:a.id},overlay:null}):done();
    case 'customer': return /^[A-Za-z0-9_-]{1,128}$/.test(a.id)?done({...s,screen:{kind:'customer',id:a.id,tab:'accounts'},overlay:null}):done();
    case 'tab': return s.screen.kind==='customer'&&customerTabs.includes(a.tab)?done({...s,screen:{...s.screen,tab:a.tab},overlay:null}):done();
    case 'overlay': return (a.id==='menu'||a.id==='notifications'||(a.id==='customer-tools'&&s.screen.kind==='customer'))?done({...s,overlay:a.id}):done();
    case 'close': return done({...s,overlay:null});
    case 'layout': return Object.hasOwn(bars,a.layout)?done({...s,layout:a.layout,screen:home(),overlay:null}):done();
    case 'back':
      if(s.overlay!==null) return done({...s,overlay:null});
      if(s.screen.kind==='customer') return done({...s,screen:{kind:'root',id:'customers'}});
      if(s.screen.id!=='home') return done({...s,screen:home()});
      return done(s,'exit-request');
    default: return done();
  }
}
// Background किंवा वेळेत विसंगती आल्यास सुरक्षित बाजूने लॉक करा.
export function mustLock(lastActivity:number,now:number,visible:boolean):boolean {
  return !visible||!Number.isFinite(lastActivity)||!Number.isFinite(now)||lastActivity<0||now<lastActivity||now-lastActivity>=60000;
}
