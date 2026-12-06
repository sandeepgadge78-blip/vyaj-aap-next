// One read-only job at a time; terminate on lock, privacy, commit or timeout.
export function createReadWorker({create=()=>new Worker(new URL('./ledger-worker.mjs',import.meta.url),{type:'module'}),timeout=30000}={}){
 let current=null;
 function cancel(){current?.finish(new Error('WORKER_CANCELLED'));}
 function run(kind,payload){
  if(current)return Promise.reject(Error('WORKER_BUSY'));
  return new Promise((resolve,reject)=>{
   let worker;try{worker=create();}catch{reject(Error('WORKER_UNAVAILABLE'));return;}
   let timer;const task={finish(error,value){if(current!==task)return;current=null;clearTimeout(timer);worker.terminate();if(error)reject(error);else resolve(value);}};current=task;
   worker.onmessage=e=>e.data?.ok===true?task.finish(null,e.data.result):task.finish(Error('WORKER_FAILED'));
   worker.onerror=()=>task.finish(Error('WORKER_FAILED'));worker.onmessageerror=()=>task.finish(Error('WORKER_MESSAGE'));
   timer=setTimeout(()=>task.finish(Error('WORKER_TIMEOUT')),timeout);
   try{worker.postMessage({kind,payload});}catch{task.finish(Error('WORKER_MESSAGE'));}
  });
 }
 return Object.freeze({run,cancel});
}
