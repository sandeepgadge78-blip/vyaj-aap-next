const interval=5*60*60*1000;
const encoder=new TextEncoder();
const isHash=s=>typeof s==='string'&&s.length===64&&/^[0-9a-f]+$/.test(s);
function hex(buffer){return Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');}
async function digest(data){return hex(await crypto.subtle.digest('SHA-256',data));}
async function contentId(secret,payload){
  const raw=Uint8Array.from(secret.match(/../g),s=>parseInt(s,16));
  try{
    const key=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const data=encoder.encode(JSON.stringify(['vault-content-v1',payload.owner,payload.stream,
      payload.status,payload.headRevision,payload.log]));
    try{return hex(await crypto.subtle.sign('HMAC',key,data));}finally{data.fill(0);}
  }finally{raw.fill(0);}
}
function openVault(name){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('vyaj-backups:'+name,1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('clocks');
      request.result.createObjectStore('copies');
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}
function transaction(db,stores,mode,work){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(stores,mode,mode==='readwrite'?{durability:'strict'}:undefined);
    let result,failure;
    const receive=(request,fn)=>{
      request.onsuccess=()=>{
        try{result=fn(request.result);}catch(error){failure=error;tx.abort();}
      };
    };
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(failure??tx.error??new Error('VAULT_ABORT'));
    try{work(tx,receive);}catch(error){failure=error;tx.abort();}
  });
}
function checkedClock(clock){
  if(clock===undefined)return null;
  if(!Number.isSafeInteger(clock.checked)||!Number.isSafeInteger(clock.saved)||clock.saved<0||
     clock.checked<clock.saved||!isHash(clock.content)||!isHash(clock.keyId))throw new Error('VAULT_CLOCK');
  return clock;
}
export function createLocalBackupVault({name,owner,stream,gate,session,snapshot,seal}){
  const partition=[owner,stream];
  let connection,closed=false,generation=0,timer;
  const guard=()=>{if(closed)throw new Error('VAULT_CLOSED');gate.assert(session,owner);};
  async function db(){
    guard();
    if(!connection)connection=openVault(name).catch(error=>{connection=undefined;throw error;});
    const result=await connection;
    guard();
    return result;
  }
  function stop(){generation++;clearTimeout(timer);}
  async function copyAt(handle,time){
    const copy=await transaction(handle,['copies'],'readonly',(tx,read)=>
      read(tx.objectStore('copies').get([...partition,time]),value=>value));
    if(!(copy?.file instanceof Blob)||!isHash(copy.fingerprint)||
       await digest(await copy.file.arrayBuffer())!==copy.fingerprint)throw new Error('VAULT_INTEGRITY');
    guard();
    return copy;
  }
  async function check(secret,keyId,epoch){
    const active=()=>{guard();if(epoch!==generation)throw new Error('SCHEDULE_STOPPED');};
    const handle=await db();
    const previous=await transaction(handle,['clocks'],'readonly',(tx,read)=>
      read(tx.objectStore('clocks').get(partition),checkedClock));
    active();
    const now=Date.now();
    if(!Number.isSafeInteger(now)||now<0||(previous&&now<previous.checked))throw new Error('VAULT_CLOCK');
    if(previous&&previous.keyId!==keyId)throw new Error('VAULT_KEY_CHANGED');
    if(previous&&now<previous.checked+interval)return {status:'not-due',next:previous.checked+interval};
    if(previous)await copyAt(handle,previous.saved);
    const payload=await snapshot();
    const content=await contentId(secret,payload);
    const archive=previous?.content===content?null:await seal(payload,secret);
    active();
    return transaction(handle,['clocks','copies'],'readwrite',(tx,read)=>{
      const clocks=tx.objectStore('clocks');
      read(clocks.get(partition),raw=>{
        active();
        const current=checkedClock(raw);
        if(current?.checked!==previous?.checked){
          if(!current||current.keyId!==keyId)throw new Error('VAULT_CONFLICT');
          return {status:'already-checked',next:current.checked+interval};
        }
        if(archive)tx.objectStore('copies').add(archive,[...partition,now]);
        clocks.put({checked:now,saved:archive?now:previous.saved,keyId,content},partition);
        return {status:archive?'saved':'unchanged',next:now+interval};
      });
    });
  }
  return Object.freeze({
    async prepareSchedule(secret,onError){
      guard();
      if(!isHash(secret)||typeof onError!=='function')throw new TypeError('SCHEDULE_CONFIG');
      const keyId=await digest(encoder.encode(JSON.stringify(['vyaj-vault-key',owner,stream,secret])));
      const approval=await digest(encoder.encode(JSON.stringify(['vyaj-local-five-hour',name,owner,stream,keyId])));
      guard();
      return Object.freeze({digest:approval,async start(permit){
        guard();gate.consumeCritical(session,permit,'export',approval);
        // नवीन key किंवा वेळ चुकीची असल्यास आधीचा timer चालू राहतो.
        const generationBeforeStart=generation;
        const first=await check(secret,keyId,generationBeforeStart);
        if(generation!==generationBeforeStart)throw new Error('SCHEDULE_STOPPED');
        stop();
        const epoch=generation;
        function arm(next){
          timer=setTimeout(async()=>{
            try{
              const result=await check(secret,keyId,epoch);
              if(epoch===generation)arm(result.next);
            }catch(error){
              if(epoch===generation){stop();onError(error);}
            }
          },Math.max(0,Math.min(interval,next-Date.now())));
        }
        arm(first.next);
        return first;
      }});
    },
    stop,
    async list(before=Infinity){
      if(before!==Infinity&&(!Number.isSafeInteger(before)||before<0))throw new RangeError('VAULT_CURSOR');
      const handle=await db();
      if(before===0)return [];
      const range=IDBKeyRange.bound([...partition,0],[...partition,before],false,true);
      const result=await transaction(handle,['copies'],'readonly',(tx,read)=>{
        const cursor=tx.objectStore('copies').openKeyCursor(range,'prev'),times=[];
        read(cursor,item=>{
          if(item){times.push(item.key[2]);if(times.length<50)item.continue();}
          return times;
        });
      });
      guard();return result;
    },
    async prepareDownload(time){
      if(!Number.isSafeInteger(time)||time<0)throw new RangeError('VAULT_TIME');
      const copy=await copyAt(await db(),time);
      const approval=await digest(encoder.encode(JSON.stringify(['vyaj-vault-download',name,owner,stream,time,copy.fingerprint])));
      guard();
      return Object.freeze({digest:approval,download(permit){
        guard();gate.consumeCritical(session,permit,'export',approval);return copy.file;
      }});
    },
    close(){closed=true;stop();connection?.then(handle=>handle.close(),()=>{});}
  });
}
