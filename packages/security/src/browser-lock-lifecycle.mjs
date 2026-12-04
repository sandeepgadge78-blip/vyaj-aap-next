// Browser visibility हे screen-off किंवा native biometric ची हमी नाही.
export function bindBrowserLock(controller,doc=globalThis.document,win=globalThis.window){
  if(!controller||!['suspend','resume','lock'].every(k=>typeof controller[k]==='function')||!doc||!win)throw new TypeError('LIFECYCLE_ADAPTER');
  const sync=()=>{if(doc.visibilityState==='visible')controller.resume();else controller.suspend();};
  const suspend=()=>controller.suspend();
  doc.addEventListener('visibilitychange',sync);doc.addEventListener('freeze',suspend);doc.addEventListener('resume',sync);
  win.addEventListener('pagehide',suspend);win.addEventListener('pageshow',sync);
  sync();let closed=false;
  return ()=>{if(closed)return;closed=true;doc.removeEventListener('visibilitychange',sync);doc.removeEventListener('freeze',suspend);doc.removeEventListener('resume',sync);win.removeEventListener('pagehide',suspend);win.removeEventListener('pageshow',sync);controller.lock();};
}
