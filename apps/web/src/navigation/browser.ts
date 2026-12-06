import {initialState, afterVerifiedUnlock, transition, mustLock, type State, type Action, type Result} from './core.js';

// Browser इतिहासात फक्त एक संरक्षक entry. कोणताही ग्राहक ID किंवा जुना screen साठवत नाही.
const marker = 'vyaj-navigation-demo-v1';
type Entry = {marker:typeof marker; kind:'base'|'guard'};
function kind(value:unknown):Entry['kind']|null {
  if(typeof value!=='object'||value===null) return null;
  const v=value as Partial<Entry>;
  return v.marker===marker&&(v.kind==='base'||v.kind==='guard')?v.kind:null;
}
export function createDemoNavigation(render:(state:State,effect:Result['effect'])=>void) {
  let state=initialState();
  let activity=Date.now();
  let disposed=false;
  const abort=new AbortController();
  const options={signal:abort.signal};
  // Reload/forward वर जुने routes पुनर्संचयित करू नका.
  if(!kind(history.state)) history.replaceState({marker,kind:'base'},'');
  function guard() {
    if(kind(history.state)!=='guard') history.pushState({marker,kind:'guard'},'');
  }
  function publish(effect:Result['effect']='none') {render(state,effect);}
  function dispatch(action:Action) {
    if(disposed) return;
    if(!state.locked&&mustLock(activity,Date.now(),!document.hidden)) state=transition(state,{type:'lock'}).state;
    const result=transition(state,action);
    state=result.state;
    if(!state.locked&&action.type!=='back'&&action.type!=='lock') guard();
    publish(result.effect);
  }
  function onPop(event:PopStateEvent) {
    if(disposed) return;
    // Forward entry मध्ये route नसल्याने कोणताही जुन्या screen चा replay नाही.
    if(mustLock(activity,Date.now(),!document.hidden)) state=transition(state,{type:'lock'}).state;
    if(kind(event.state)==='guard') {publish();return;}
    if(kind(event.state)!=='base') {state=transition(state,{type:'lock'}).state;publish();return;}
    const result=transition(state,{type:'back'});
    state=result.state;
    // उरलेला अंतर्गत screen असल्यासच पुन्हा एक guard entry तयार करा.
    if(!state.locked&&(state.overlay!==null||state.screen.kind!=='root'||state.screen.id!=='home')) guard();
    publish(result.effect);
  }
  function checkLock() {
    if(!state.locked&&mustLock(activity,Date.now(),!document.hidden)) dispatch({type:'lock'});
  }
  function onActivity() {
    checkLock();
    if(!state.locked) activity=Date.now();
  }
  window.addEventListener('popstate',onPop,options);
  document.addEventListener('visibilitychange',checkLock,options);
  window.addEventListener('pagehide',()=>dispatch({type:'lock'}),options);
  window.addEventListener('pageshow',checkLock,options);
  document.addEventListener('pointerdown',onActivity,options);
  document.addEventListener('keydown',onActivity,options);
  const timer=window.setInterval(checkLock,250);
  publish();
  return {
    dispatch,
    // फक्त काल्पनिक demo. वास्तविक Login किंवा PIN verification नाही.
    openDemo() {
      if(disposed||document.hidden||!state.locked) return;
      activity=Date.now();state=afterVerifiedUnlock(state);guard();publish();
    },
    dispose() {disposed=true;abort.abort();window.clearInterval(timer);state=initialState();publish();}
  };
}
