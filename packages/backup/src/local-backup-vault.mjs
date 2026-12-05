import {prepareDemoDriveUpload} from './drive-demo-upload.mjs';
const interval=5*60*60*1000;
const encoder=new TextEncoder();
const businessDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const isHash=s=>typeof s==='string'&&s.length===64&&/^[0-9a-f]+$/.test(s);
const isMonth=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const isDate=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s);
const VALID_TIERS=new Set(['latest','half-monthly','monthly-permanent','emergency','manual']);
const PROTECTED_TIERS=new Set(['monthly-permanent','emergency','manual']);

function istParts(ms){
  const date=businessDay.format(new Date(ms));
  return {date,month:date.slice(0,7),day:Number(date.slice(8,10))};
}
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
    const setResult=value=>{result=value;};
    const fail=error=>{failure=error;try{tx.abort();}catch{}};
    const receive=(request,fn)=>{
      request.onsuccess=()=>{
        try{
          const out=fn(request.result);
          if(out!==undefined)result=out;
        }catch(error){fail(error);}
      };
    };
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(failure??tx.error??new Error('VAULT_ABORT'));
    try{work(tx,receive,setResult,fail);}catch(error){fail(error);}
  });
}
function checkedClock(clock){
  if(clock===undefined)return null;
  if(!Number.isSafeInteger(clock.checked)||!Number.isSafeInteger(clock.saved)||clock.saved<0||
     clock.checked<clock.saved||!isHash(clock.content)||!isHash(clock.keyId))throw new Error('VAULT_CLOCK');
  return clock;
}
function checkedMonthMap(map,requireVerified){
  if(!map||Object.getPrototypeOf(map)!==Object.prototype)throw new Error('VAULT_RETENTION');
  const out={};
  for(const [month,entry] of Object.entries(map)){
    if(!isMonth(month)||!entry||Object.getPrototypeOf(entry)!==Object.prototype)throw new Error('VAULT_RETENTION');
    if(!Number.isSafeInteger(entry.time)||entry.time<0||!isHash(entry.fingerprint)||!isDate(entry.businessDate))
      throw new Error('VAULT_RETENTION');
    if(requireVerified&&(!Number.isSafeInteger(entry.verifiedAt)||entry.verifiedAt<0||
       !Number.isSafeInteger(entry.pendingEvents)||entry.pendingEvents<0))throw new Error('VAULT_RETENTION');
    out[month]={...entry};
  }
  return out;
}
function checkedRetention(raw,keyId){
  if(raw===undefined)return {version:1,keyId,halfMonthlyEnabled:true,halfMonthly:{},permanent:{}};
  if(!raw||Object.getPrototypeOf(raw)!==Object.prototype||raw.version!==1||!isHash(raw.keyId)||
     typeof raw.halfMonthlyEnabled!=='boolean')throw new Error('VAULT_RETENTION');
  if(keyId&&raw.keyId!==keyId)throw new Error('VAULT_KEY_CHANGED');
  return {
    version:1,keyId:raw.keyId,halfMonthlyEnabled:raw.halfMonthlyEnabled,
    halfMonthly:checkedMonthMap(raw.halfMonthly,false),
    permanent:checkedMonthMap(raw.permanent,true)
  };
}
function copyMeta(time,copy){
  const parts=istParts(time);
  const tier=VALID_TIERS.has(copy.tier)?copy.tier:'latest';
  const tags=Array.isArray(copy.tags)&&copy.tags.every(t=>VALID_TIERS.has(t))?Array.from(new Set(copy.tags)):[tier];
  const month=isMonth(copy.month)?copy.month:parts.month;
  const businessDate=isDate(copy.businessDate)?copy.businessDate:parts.date;
  return {time,tier,tags,month,businessDate,fingerprint:copy.fingerprint};
}
function isProtected(time,copy,clock,retention){
  const meta=copyMeta(time,copy);
  if(clock?.saved===time)return true;
  if(PROTECTED_TIERS.has(meta.tier)||meta.tags.some(t=>PROTECTED_TIERS.has(t)))return true;
  for(const entry of Object.values(retention.permanent)){
    if(entry.time===time)return true;
  }
  return false;
}
function reserveSlot(store,partition,now,fail,onSlot){
  const upper=[...partition,Number.MAX_SAFE_INTEGER];
  const cursorReq=store.openKeyCursor(IDBKeyRange.bound([...partition,now],upper),'prev');
  cursorReq.onsuccess=()=>{
    try{
      const cursor=cursorReq.result;
      if(!cursor){onSlot(now);return;}
      const maxTime=cursor.key[2];
      onSlot(maxTime>=now?maxTime+1:now);
    }catch(error){fail(error);}
  };
}
function pruneMonthInTx(copiesStore,partition,targetMonth,clock,retention,fail,onDone){
  const range=IDBKeyRange.bound([...partition,0],[...partition,Number.MAX_SAFE_INTEGER]);
  const deletedTimes=[];
  const req=copiesStore.openCursor(range);
  req.onsuccess=()=>{
    try{
      const cursor=req.result;
      if(!cursor){onDone(deletedTimes);return;}
      const time=cursor.key[2],copy=cursor.value;
      const meta=copyMeta(time,copy);
      if(meta.month===targetMonth&&!isProtected(time,copy,clock,retention)){
        cursor.delete();
        deletedTimes.push(time);
      }
      cursor.continue();
    }catch(error){fail(error);}
  };
}

export function createLocalBackupVault({name,owner,stream,gate,session,snapshot,seal,verify}){
  const partition=[owner,stream];
  const retentionKey=[...partition,'retention'];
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
  async function keyDigest(secret){
    if(!isHash(secret))throw new TypeError('SCHEDULE_CONFIG');
    return digest(encoder.encode(JSON.stringify(['vyaj-vault-key',owner,stream,secret])));
  }
  async function copyAt(handle,time){
    const copy=await transaction(handle,['copies'],'readonly',(tx,read)=>
      read(tx.objectStore('copies').get([...partition,time]),value=>value));
    if(!(copy?.file instanceof Blob)||!isHash(copy.fingerprint)||
       await digest(await copy.file.arrayBuffer())!==copy.fingerprint)throw new Error('VAULT_INTEGRITY');
    guard();
    return copy;
  }
  async function readClockAndRetention(handle,keyId){
    return transaction(handle,['clocks'],'readonly',(tx,read)=>{
      const clocks=tx.objectStore('clocks');
      let clock,retention;
      read(clocks.get(partition),raw=>{clock=checkedClock(raw);});
      read(clocks.get(retentionKey),raw=>{retention=checkedRetention(raw,keyId);return {clock,retention};});
    });
  }
  async function verifyKeyMatch(handle,keyId){
    const {clock,retention}=await readClockAndRetention(handle,keyId);
    if(clock&&clock.keyId!==keyId)throw new Error('VAULT_KEY_CHANGED');
    return {clock,retention};
  }
  async function verifyCopyWithSecret(copy,secret){
    if(typeof verify!=='function')throw new Error('VAULT_VERIFY_REQUIRED');
    const verified=await verify(copy.file,secret);
    guard();
    if(verified.fingerprint!==copy.fingerprint)throw new Error('VAULT_INTEGRITY');
    return verified;
  }
  async function check(secret,keyId,epoch){
    const active=()=>{guard();if(epoch!==generation)throw new Error('SCHEDULE_STOPPED');};
    const handle=await db();
    const {clock:previous,retention:prevRetention}=await readClockAndRetention(handle,keyId);
    active();
    const now=Date.now();
    if(!Number.isSafeInteger(now)||now<0||(previous&&now<previous.checked))throw new Error('VAULT_CLOCK');
    if(previous&&previous.keyId!==keyId)throw new Error('VAULT_KEY_CHANGED');
    if(previous&&now<previous.checked+interval)return {status:'not-due',next:previous.checked+interval};
    let prevCopy=null;
    if(previous)prevCopy=await copyAt(handle,previous.saved);
    const today=istParts(now);
    let promotedMonth=null,promotedEntry=null;
    if(previous&&prevCopy&&typeof verify==='function'){
      const prevParts=istParts(previous.saved);
      if(prevParts.month<today.month&&!prevRetention.permanent[prevParts.month]){
        const verified=await verifyCopyWithSecret(prevCopy,secret);
        if(verified.summary.pendingEvents===0){
          promotedMonth=prevParts.month;
          promotedEntry={time:previous.saved,fingerprint:prevCopy.fingerprint,businessDate:prevParts.date,verifiedAt:now,pendingEvents:0};
        }
      }
    }
    const payload=await snapshot();
    const content=await contentId(secret,payload);
    const archive=previous?.content===content?null:await seal(payload,secret);
    active();
    return transaction(handle,['clocks','copies'],'readwrite',(tx,read)=>{
      const clocks=tx.objectStore('clocks'),copies=tx.objectStore('copies');
      let current,currentRetention;
      read(clocks.get(partition),raw=>{current=checkedClock(raw);});
      read(clocks.get(retentionKey),raw=>{
        active();
        currentRetention=checkedRetention(raw,keyId);
        if(current?.checked!==previous?.checked){
          if(!current||current.keyId!==keyId)throw new Error('VAULT_CONFLICT');
          return {status:'already-checked',next:current.checked+interval};
        }
        const nextRetention={
          ...currentRetention,
          halfMonthly:{...currentRetention.halfMonthly},
          permanent:{...currentRetention.permanent}
        };
        if(promotedMonth&&!nextRetention.permanent[promotedMonth]){
          nextRetention.permanent[promotedMonth]=promotedEntry;
          const prevMeta=copyMeta(previous.saved,prevCopy);
          const tags=Array.from(new Set([...prevMeta.tags,'monthly-permanent']));
          copies.put({...prevCopy,tier:prevMeta.tier,month:prevMeta.month,businessDate:prevMeta.businessDate,tags},[...partition,previous.saved]);
        }
        const needHalf=nextRetention.halfMonthlyEnabled&&today.day>=15&&!nextRetention.halfMonthly[today.month];
        if(archive){
          const tags=needHalf?['latest','half-monthly']:['latest'];
          copies.add({...archive,tier:'latest',month:today.month,businessDate:today.date,tags},[...partition,now]);
          if(needHalf)nextRetention.halfMonthly[today.month]={time:now,fingerprint:archive.fingerprint,businessDate:today.date};
        }else if(needHalf&&previous&&prevCopy){
          const prevMeta=copyMeta(previous.saved,prevCopy);
          const baseTags=promotedMonth&&prevMeta.time===previous.saved?Array.from(new Set([...prevMeta.tags,'monthly-permanent'])):prevMeta.tags;
          const tags=Array.from(new Set([...baseTags,'half-monthly']));
          copies.put({...prevCopy,tier:prevMeta.tier,month:prevMeta.month,businessDate:prevMeta.businessDate,tags},[...partition,previous.saved]);
          nextRetention.halfMonthly[today.month]={time:previous.saved,fingerprint:prevCopy.fingerprint,businessDate:today.date};
        }
        clocks.put({checked:now,saved:archive?now:previous.saved,keyId,content},partition);
        clocks.put(nextRetention,retentionKey);
        return {status:archive?'saved':'unchanged',next:now+interval};
      });
    });
  }
  return Object.freeze({
    async prepareSchedule(secret,onError){
      guard();
      if(!isHash(secret)||typeof onError!=='function')throw new TypeError('SCHEDULE_CONFIG');
      const keyId=await keyDigest(secret);
      await verifyKeyMatch(await db(),keyId);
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
    async prepareConfigureRetention(secret,{halfMonthlyEnabled}){
      guard();
      if(typeof halfMonthlyEnabled!=='boolean')throw new TypeError('RETENTION_CONFIG');
      const keyId=await keyDigest(secret);
      await verifyKeyMatch(await db(),keyId);
      const approval=await digest(encoder.encode(JSON.stringify(['vyaj-vault-retention-config',name,owner,stream,keyId,halfMonthlyEnabled])));
      guard();
      return Object.freeze({digest:approval,async apply(permit){
        guard();gate.consumeCritical(session,permit,'export',approval);
        const h=await db();
        return transaction(h,['clocks'],'readwrite',(tx,read)=>{
          const clocks=tx.objectStore('clocks');
          let clock;
          read(clocks.get(partition),raw=>{clock=checkedClock(raw);});
          read(clocks.get(retentionKey),raw=>{
            guard();
            if(clock&&clock.keyId!==keyId)throw new Error('VAULT_KEY_CHANGED');
            const current=checkedRetention(raw,keyId);
            const next={...current,halfMonthlyEnabled};
            clocks.put(next,retentionKey);
            return Object.freeze({halfMonthlyEnabled:next.halfMonthlyEnabled});
          });
        });
      }});
    },
    async prepareSaveCopy(secret,tier){
      guard();
      if(tier!=='manual'&&tier!=='emergency')throw new RangeError('BACKUP_TIER');
      const keyId=await keyDigest(secret);
      await verifyKeyMatch(await db(),keyId);
      const approval=await digest(encoder.encode(JSON.stringify(['vyaj-vault-save-copy',name,owner,stream,keyId,tier])));
      guard();
      return Object.freeze({digest:approval,async save(permit){
        guard();gate.consumeCritical(session,permit,'export',approval);
        const h=await db();
        const now=Date.now();
        if(!Number.isSafeInteger(now)||now<0)throw new Error('VAULT_CLOCK');
        const payload=await snapshot();
        const archive=await seal(payload,secret);
        if(typeof verify==='function')await verifyCopyWithSecret(archive,secret);
        guard();
        const today=istParts(now);
        return transaction(h,['clocks','copies'],'readwrite',(tx,read,setResult,fail)=>{
          const clocks=tx.objectStore('clocks'),copies=tx.objectStore('copies');
          let clock;
          read(clocks.get(partition),raw=>{clock=checkedClock(raw);});
          read(clocks.get(retentionKey),raw=>{
            guard();
            if(clock&&clock.keyId!==keyId)throw new Error('VAULT_KEY_CHANGED');
            const retention=checkedRetention(raw,keyId);
            reserveSlot(copies,partition,now,fail,slot=>{
              copies.add({...archive,tier,month:today.month,businessDate:today.date,tags:[tier]},[...partition,slot]);
              clocks.put(retention,retentionKey);
              setResult(Object.freeze({time:slot,tier,month:today.month,businessDate:today.date,fingerprint:archive.fingerprint}));
            });
          });
        });
      }});
    },
    async prepareMonthlyFinal(secret,month,{pruneRedundant=false}={}){
      guard();
      if(!isMonth(month)||typeof pruneRedundant!=='boolean')throw new RangeError('VAULT_MONTH');
      const keyId=await keyDigest(secret);
      await verifyKeyMatch(await db(),keyId);
      const approval=await digest(encoder.encode(JSON.stringify(['vyaj-vault-month-final',name,owner,stream,keyId,month,pruneRedundant])));
      guard();
      return Object.freeze({digest:approval,async finalize(permit){
        guard();gate.consumeCritical(session,permit,'month-close',approval);
        const h=await db();
        const now=Date.now();
        if(!Number.isSafeInteger(now)||now<0)throw new Error('VAULT_CLOCK');
        const payload=await snapshot();
        const archive=await seal(payload,secret);
        const verified=await verifyCopyWithSecret(archive,secret);
        const pendingEvents=verified.summary.pendingEvents;
        if(pruneRedundant&&pendingEvents>0)throw new Error('VAULT_PENDING_UNSAFE');
        const today=istParts(now);
        return transaction(h,['clocks','copies'],'readwrite',(tx,read,setResult,fail)=>{
          const clocks=tx.objectStore('clocks'),copies=tx.objectStore('copies');
          let clock;
          read(clocks.get(partition),raw=>{clock=checkedClock(raw);});
          read(clocks.get(retentionKey),raw=>{
            guard();
            if(clock&&clock.keyId!==keyId)throw new Error('VAULT_KEY_CHANGED');
            const current=checkedRetention(raw,keyId);
            reserveSlot(copies,partition,now,fail,slot=>{
              copies.add({...archive,tier:'monthly-permanent',month,businessDate:today.date,tags:['monthly-permanent']},[...partition,slot]);
              const next={
                ...current,
                halfMonthly:{...current.halfMonthly},
                permanent:{...current.permanent,[month]:{time:slot,fingerprint:archive.fingerprint,businessDate:today.date,verifiedAt:now,pendingEvents}}
              };
              clocks.put(next,retentionKey);
              if(pruneRedundant){
                pruneMonthInTx(copies,partition,month,clock,next,fail,deletedTimes=>{
                  setResult(Object.freeze({month,time:slot,fingerprint:archive.fingerprint,pendingEvents,deletedTimes}));
                });
              }else{
                setResult(Object.freeze({month,time:slot,fingerprint:archive.fingerprint,pendingEvents,deletedTimes:[]}));
              }
            });
          });
        });
      }});
    },
    async preparePruneMonth(secret,month){
      guard();
      if(!isMonth(month))throw new RangeError('VAULT_MONTH');
      const keyId=await keyDigest(secret);
      const handle=await db();
      const {retention}=await verifyKeyMatch(handle,keyId);
      const perm=retention.permanent[month];
      if(!perm)throw new Error('VAULT_PERMANENT_REQUIRED');
      const permCopy=await copyAt(handle,perm.time);
      if(permCopy.fingerprint!==perm.fingerprint)throw new Error('VAULT_INTEGRITY');
      const verified=await verifyCopyWithSecret(permCopy,secret);
      if(verified.summary.pendingEvents>0)throw new Error('VAULT_PENDING_UNSAFE');
      const approval=await digest(encoder.encode(JSON.stringify(['vyaj-vault-prune-month',name,owner,stream,keyId,month,perm.fingerprint])));
      guard();
      return Object.freeze({digest:approval,async prune(permit){
        guard();gate.consumeCritical(session,permit,'delete',approval);
        const h=await db();
        const checkCopy=await copyAt(h,perm.time);
        if(checkCopy.fingerprint!==perm.fingerprint)throw new Error('VAULT_INTEGRITY');
        const reverified=await verifyCopyWithSecret(checkCopy,secret);
        if(reverified.summary.pendingEvents>0)throw new Error('VAULT_PENDING_UNSAFE');
        return transaction(h,['clocks','copies'],'readwrite',(tx,read,setResult,fail)=>{
          const clocks=tx.objectStore('clocks'),copies=tx.objectStore('copies');
          let clock;
          read(clocks.get(partition),raw=>{clock=checkedClock(raw);});
          read(clocks.get(retentionKey),raw=>{
            guard();
            if(clock&&clock.keyId!==keyId)throw new Error('VAULT_KEY_CHANGED');
            const current=checkedRetention(raw,keyId);
            if(current.permanent[month]?.time!==perm.time||current.permanent[month]?.fingerprint!==perm.fingerprint)
              throw new Error('VAULT_CONFLICT');
            pruneMonthInTx(copies,partition,month,clock,current,fail,deletedTimes=>{
              setResult(Object.freeze({month,keptPermanentTime:perm.time,deletedTimes}));
            });
          });
        });
      }});
    },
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
    async listEntries({tier,month,before=Infinity}={}){
      if(before!==Infinity&&(!Number.isSafeInteger(before)||before<0))throw new RangeError('VAULT_CURSOR');
      if(tier!==undefined&&!VALID_TIERS.has(tier))throw new RangeError('BACKUP_TIER');
      if(month!==undefined&&!isMonth(month))throw new RangeError('VAULT_MONTH');
      const handle=await db();
      if(before===0)return [];
      const range=IDBKeyRange.bound([...partition,0],[...partition,before],false,true);
      const result=await transaction(handle,['copies'],'readonly',(tx,read)=>{
        const cursor=tx.objectStore('copies').openCursor(range,'prev'),entries=[];
        read(cursor,item=>{
          if(item){
            const meta=copyMeta(item.key[2],item.value);
            const matchTier=!tier||meta.tier===tier||meta.tags.includes(tier);
            const matchMonth=!month||meta.month===month;
            if(matchTier&&matchMonth)entries.push(Object.freeze(meta));
            if(entries.length<50)item.continue();
          }
          return entries;
        });
      });
      guard();return result;
    },
    async status(){
      const handle=await db();
      const result=await transaction(handle,['clocks','copies'],'readonly',(tx,read)=>{
        const clocks=tx.objectStore('clocks'),copies=tx.objectStore('copies');
        let clock,retention;
        read(clocks.get(partition),raw=>{clock=checkedClock(raw);});
        read(clocks.get(retentionKey),raw=>{retention=checkedRetention(raw);});
        const counts={latest:0,'half-monthly':0,'monthly-permanent':0,emergency:0,manual:0,total:0};
        const range=IDBKeyRange.bound([...partition,0],[...partition,Number.MAX_SAFE_INTEGER]);
        read(copies.openCursor(range),cursor=>{
          if(cursor){
            const meta=copyMeta(cursor.key[2],cursor.value);
            counts.total++;
            counts[meta.tier]++;
            cursor.continue();
            return undefined;
          }
          return Object.freeze({
            halfMonthlyEnabled:retention.halfMonthlyEnabled,
            lastChecked:clock?.checked??null,
            lastSaved:clock?.saved??null,
            halfMonthlyMonths:Object.freeze({...retention.halfMonthly}),
            permanentMonths:Object.freeze({...retention.permanent}),
            counts:Object.freeze(counts)
          });
        });
      });
      guard();return result;
    },
    async prepareDriveUpload(time,secret,transport,fileId){
      guard();
      if(!Number.isSafeInteger(time)||time<0)throw new RangeError('VAULT_TIME');
      const copy=await copyAt(await db(),time);
      await verifyCopyWithSecret(copy,secret);
      return prepareDemoDriveUpload({transport,gate,session,owner,stream,file:copy.file,
        fingerprint:copy.fingerprint,fileId,assertCurrent:guard});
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
