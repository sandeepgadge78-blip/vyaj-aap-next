import {prepareDemoDriveUpload} from './drive-demo-upload.mjs';
const interval=5*60*60*1000;
const encoder=new TextEncoder();
const businessDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const isDriveId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(s);
const isHash=s=>typeof s==='string'&&s.length===64&&/^[0-9a-f]+$/.test(s);
const isMonth=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const isDate=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s);
const VALID_TIERS=new Set(['latest','half-monthly','monthly-permanent','emergency','manual']);
const PROTECTED_TIERS=new Set(['monthly-permanent','emergency','manual']);

function istParts(ms){
  const date=businessDay.format(new Date(ms));
  return {date,month:date.slice(0,7),day:Number(date.slice(8,10))};
}
// फक्त खऱ्या calendar month-end दिवशी बनवलेली authenticated प्रत अंतिम मानावी.
function monthEnd(month){
  const [year,m]=month.split('-').map(Number);
  const next=new Date(0);next.setUTCFullYear(year,m,0);
  return month+'-'+String(next.getUTCDate()).padStart(2,'0');
}
function requireMonthEnd(verified,month){
  if(verified.summary.createdBusinessDate!==monthEnd(month))throw new Error('VAULT_MONTH_END_REQUIRED');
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
// Drive intent हा त्याच database मधील स्वतंत्र key namespace आहे; जुना schema बदलत नाही.
function driveKey(partition,transport,fingerprint){
  const {accountId,rootId,folderId}=transport?.destination??{};
  if(![accountId,rootId,folderId].every(isDriveId)||rootId===folderId||!isHash(fingerprint))
    throw new Error('DRIVE_DESTINATION');
  return [...partition,'drive-upload',accountId,rootId,folderId,fingerprint];
}
function checkedDriveIntent(raw,key,expectedBytes){
  if(raw===undefined)return null;
  if(!raw||Object.getPrototypeOf(raw)!==Object.prototype||
     Object.keys(raw).length!==6||raw.version!==1||raw.fingerprint!==key[6]||
     !isDriveId(raw.fileId)||raw.fileId===key[4]||raw.fileId===key[5]||
     !Number.isSafeInteger(raw.bytes)||raw.bytes<54||raw.bytes>8*1024*1024+2100||
     (expectedBytes!==undefined&&raw.bytes!==expectedBytes)||
     !['pending','verified'].includes(raw.status)||
     (raw.status==='pending'?raw.verifiedAt!==null:
       !Number.isSafeInteger(raw.verifiedAt)||raw.verifiedAt<0))throw new Error('DRIVE_JOURNAL_INTEGRITY');
  return Object.freeze({...raw});
}
function pruneMonthInTx(copiesStore,clocksStore,partition,targetMonth,clock,retention,verifiedCandidates,fail,onDone){
  const range=IDBKeyRange.bound([...partition,0],[...partition,Number.MAX_SAFE_INTEGER]);
  const pendingFingerprints=new Set(),deletedTimes=[];
  const prefix=[...partition,'drive-upload'];
  // Pending backup चे मूळ encrypted bytes remote verification पूर्ण होईपर्यंत जपले जातात.
  const intents=clocksStore.openCursor(IDBKeyRange.bound(prefix,[...prefix,[]],false,true));
  intents.onsuccess=()=>{
    try{
      const entry=intents.result;
      if(entry){
        const key=entry.key;
        if(key.length!==7||!key.slice(3,6).every(isDriveId)||key[4]===key[5]||!isHash(key[6]))throw new Error('DRIVE_JOURNAL_INTEGRITY');
        const intent=checkedDriveIntent(entry.value,key);
        if(!intent)throw new Error('DRIVE_JOURNAL_INTEGRITY');
        if(intent.status==='pending')pendingFingerprints.add(intent.fingerprint);
        entry.continue();return;
      }
      const req=copiesStore.openCursor(range);
      req.onsuccess=()=>{
        try{
          const cursor=req.result;
          if(!cursor){onDone(deletedTimes);return;}
          const time=cursor.key[2],copy=cursor.value;
          const meta=copyMeta(time,copy);
          if(meta.month===targetMonth&&!isProtected(time,copy,clock,retention)&&!pendingFingerprints.has(copy.fingerprint)&&
             verifiedCandidates.get(time)===copy.fingerprint){
            cursor.delete();
            deletedTimes.push(time);
          }
          cursor.continue();
        }catch(error){fail(error);}
      };
    }catch(error){fail(error);}
  };
}

export function createLocalBackupVault({name,owner,stream,gate,session,snapshot,seal,verify,autoPromoteMonthly=true,captureMonthEnd=false}){
  const partition=[owner,stream];
  const retentionKey=[...partition,'retention'];
  const weeklyKey=[...partition,'weekly-readback'];
  const week=7*24*60*60*1000;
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
  function weeklyRecord(raw,now){
    if(raw===undefined)return {verifiedAt:null,snoozedUntil:null};
    if(!raw||Object.keys(raw).length!==2||!(raw.verifiedAt===null||Number.isSafeInteger(raw.verifiedAt)&&raw.verifiedAt>=0&&raw.verifiedAt<=now)||
       !(raw.snoozedUntil===null||Number.isSafeInteger(raw.snoozedUntil)&&raw.snoozedUntil>=0&&raw.snoozedUntil<=now+week))throw Error('VAULT_WEEKLY_CLOCK');
    return raw;
  }
  function weeklyView(raw,now){
    const state=weeklyRecord(raw,now),dueAt=state.verifiedAt===null?null:state.verifiedAt+week;
    return Object.freeze({...state,dueAt,due:(dueAt===null||now>=dueAt)&&(state.snoozedUntil===null||now>=state.snoozedUntil)});
  }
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
  // फक्त अंतिम log मधील exact prefix असलेली verified जुनी प्रत cleanup साठी पात्र.
  // नवीन किंवा बदललेल्या प्रतांना transaction मध्ये पुन्हा ओळखून वगळले जाते.
  async function verifiedPruneCandidates(handle,month,secret,final){
    if(!Array.isArray(final.log))throw new Error('VAULT_PRUNE_PROOF_REQUIRED');
    const prefix=final.log.map(event=>JSON.stringify(event));
    const candidates=await transaction(handle,['copies'],'readonly',(tx,read)=>{
      const times=[];
      read(tx.objectStore('copies').openCursor(IDBKeyRange.bound([...partition,0],[...partition,Number.MAX_SAFE_INTEGER])),cursor=>{
        if(!cursor)return times;
        const meta=copyMeta(cursor.key[2],cursor.value);
        if(meta.month===month&&!PROTECTED_TIERS.has(meta.tier)&&!meta.tags.some(t=>PROTECTED_TIERS.has(t))){
          times.push(cursor.key[2]);
          if(times.length>1000)throw new Error('VAULT_PRUNE_LIMIT');
        }
        cursor.continue();
      });
    });
    const eligible=new Map();
    for(const time of candidates){
      guard();
      const copy=await copyAt(handle,time);
      const prior=await verifyCopyWithSecret(copy,secret);
      if(prior.summary.pendingEvents===0&&Array.isArray(prior.log)&&prior.log.length<=prefix.length&&
         prior.log.every((event,i)=>JSON.stringify(event)===prefix[i]))eligible.set(time,copy.fingerprint);
    }
    return eligible;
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
    if(autoPromoteMonthly&&previous&&prevCopy&&typeof verify==='function'){
      const prevParts=istParts(previous.saved);
      if(prevParts.month<today.month&&!prevRetention.permanent[prevParts.month]){
        const verified=await verifyCopyWithSecret(prevCopy,secret);
        if(verified.summary.pendingEvents===0&&verified.summary.createdBusinessDate===monthEnd(prevParts.month)){
          promotedMonth=prevParts.month;
          promotedEntry={time:previous.saved,fingerprint:prevCopy.fingerprint,businessDate:prevParts.date,verifiedAt:now,pendingEvents:0};
        }
      }
    }
    const payload=await snapshot();
    const content=await contentId(secret,payload);
    // The final calendar-day envelope is the one justified exception to changed-only
    // scheduling; an earlier identical encrypted copy is not an authenticated month-end copy.
    const finalDay=captureMonthEnd&&today.date===monthEnd(today.month);
    const needsDatedCopy=finalDay&&prevCopy&&previous.content===content&&(await verifyCopyWithSecret(prevCopy,secret)).summary.createdBusinessDate!==today.date;
    const archive=previous?.content===content&&!needsDatedCopy?null:await seal(payload,secret);
    if(archive&&typeof verify==='function')await verifyCopyWithSecret(archive,secret);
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
        if(pendingEvents>0)throw new Error('VAULT_PENDING_UNSAFE');
        requireMonthEnd(verified,month);
        const candidates=pruneRedundant?await verifiedPruneCandidates(h,month,secret,verified):new Map();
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
                pruneMonthInTx(copies,clocks,partition,month,clock,next,candidates,fail,deletedTimes=>{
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
      requireMonthEnd(verified,month);
      const approval=await digest(encoder.encode(JSON.stringify(['vyaj-vault-prune-month',name,owner,stream,keyId,month,perm.fingerprint])));
      guard();
      return Object.freeze({digest:approval,async prune(permit){
        guard();gate.consumeCritical(session,permit,'delete',approval);
        const h=await db();
        const checkCopy=await copyAt(h,perm.time);
        if(checkCopy.fingerprint!==perm.fingerprint)throw new Error('VAULT_INTEGRITY');
        const reverified=await verifyCopyWithSecret(checkCopy,secret);
        if(reverified.summary.pendingEvents>0)throw new Error('VAULT_PENDING_UNSAFE');
        requireMonthEnd(reverified,month);
        const candidates=await verifiedPruneCandidates(h,month,secret,reverified);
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
            pruneMonthInTx(copies,clocks,partition,month,clock,current,candidates,fail,deletedTimes=>{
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
    async driveUploadStatus(time,transport){
      guard();
      if(!Number.isSafeInteger(time)||time<0)throw new RangeError('VAULT_TIME');
      const handle=await db(),copy=await copyAt(handle,time);
      const key=driveKey(partition,transport,copy.fingerprint);
      const status=await transaction(handle,['clocks'],'readonly',(tx,read)=>{
        read(tx.objectStore('clocks').get(key),raw=>checkedDriveIntent(raw,key,copy.file.size));
      });
      guard();return status;
    },
    async prepareDriveUpload(time,secret,transport,fileId){
      guard();
      if(!Number.isSafeInteger(time)||time<0)throw new RangeError('VAULT_TIME');
      if(typeof transport?.reserveId!=='function'||typeof transport?.publish!=='function')throw new Error('DRIVE_ADAPTER');
      const handle=await db(),copy=await copyAt(handle,time);
      await verifyCopyWithSecret(copy,secret);
      const key=driveKey(partition,transport,copy.fingerprint);
      const [accountId,rootId,folderId]=key.slice(3,6);
      // Mutable caller configuration बदलली तरी आधी मंजूर केलेले destination वापरले जाते.
      const destination=Object.freeze({accountId,rootId,folderId});
      const assertDestination=()=>{
        guard();
        const current=transport.destination;
        if(current?.accountId!==accountId||current.rootId!==rootId||current.folderId!==folderId)
          throw new Error('DRIVE_DESTINATION_CHANGED');
      };
      function checkId(id){
        if(!isDriveId(id)||id===rootId||id===folderId)throw new Error('DRIVE_ID');
        return id;
      }
      if(fileId!==undefined)checkId(fileId);
      async function readIntent(){
        return transaction(handle,['clocks'],'readonly',(tx,read)=>{
          read(tx.objectStore('clocks').get(key),raw=>checkedDriveIntent(raw,key,copy.file.size));
        });
      }
      const before=await readIntent();
      assertDestination();
      if(before&&fileId!==undefined&&before.fileId!==fileId)throw new Error('DRIVE_INTENT_CONFLICT');
      const candidate=before?.fileId??fileId??await transport.reserveId(assertDestination,copy.fingerprint);
      checkId(candidate);assertDestination();
      // दोन tabs ने स्वतंत्र IDs reserve केले तरी transaction मध्ये एकच ID कायमचा निवडला जातो.
      const intent=await transaction(handle,['clocks','copies'],'readwrite',(tx,read)=>{
        const clocks=tx.objectStore('clocks'),copies=tx.objectStore('copies');
        read(copies.get([...partition,time]),currentCopy=>{
          assertDestination();
          if(!currentCopy||currentCopy.fingerprint!==copy.fingerprint||
             !(currentCopy.file instanceof Blob)||currentCopy.file.size!==copy.file.size)
            throw new Error('DRIVE_SOURCE_CHANGED');
          read(clocks.get(key),raw=>{
            assertDestination();
            const existing=checkedDriveIntent(raw,key,copy.file.size);
            if(existing){
              if(fileId!==undefined&&existing.fileId!==fileId)throw new Error('DRIVE_INTENT_CONFLICT');
              return existing;
            }
            const next={version:1,fileId:candidate,fingerprint:copy.fingerprint,bytes:copy.file.size,
              status:'pending',verifiedAt:null};
            clocks.add(next,key);return Object.freeze(next);
          });
        });
      });
      assertDestination();
      const boundTransport=Object.freeze({destination,reserveId:()=>transport.reserveId(assertDestination),
        async publish(args,check){
          // PIN permit आधीच वापरली आहे. पुनर्पडताळणी सुरू होताना जुन्या success receipt वर विसंबू नये.
          await transaction(handle,['clocks','copies'],'readwrite',(tx,read)=>{
            const clocks=tx.objectStore('clocks'),copies=tx.objectStore('copies');
            read(copies.get([...partition,time]),source=>{
              check();
              if(!source||source.fingerprint!==copy.fingerprint||!(source.file instanceof Blob)||source.file.size!==copy.file.size)
                throw new Error('DRIVE_SOURCE_CHANGED');
              read(clocks.get(key),raw=>{
                check();
                const existing=checkedDriveIntent(raw,key,copy.file.size);
                if(!existing||existing.fileId!==intent.fileId)throw new Error('DRIVE_INTENT_CONFLICT');
                clocks.put({...existing,status:'pending',verifiedAt:null},key);
              });
            });
          });
          check();
          return transport.publish(args,check);
        }});
      const plan=await prepareDemoDriveUpload({transport:boundTransport,gate,session,owner,stream,file:copy.file,
        fingerprint:copy.fingerprint,fileId:intent.fileId,assertCurrent:assertDestination});
      return Object.freeze({...plan,receipt:intent,async upload(permit){
        assertDestination();
        // Intent हरवली किंवा बदलली तर cloud write करण्याऐवजी सुरक्षितपणे थांबा.
        const current=await readIntent();
        assertDestination();
        if(!current||current.fileId!==intent.fileId)throw new Error('DRIVE_INTENT_CONFLICT');
        const receipt=await plan.upload(permit);
        assertDestination();
        if(receipt?.status!=='verified'||receipt.fileId!==intent.fileId||
           receipt.fingerprint!==copy.fingerprint||receipt.bytes!==copy.file.size)
          throw new Error('DRIVE_RECEIPT_INVALID');
        // Remote readback नंतरच verified. Local commit अयशस्वी झाल्यास त्याच ID ने retry.
        const stored=await transaction(handle,['clocks'],'readwrite',(tx,read)=>{
          const clocks=tx.objectStore('clocks');
          read(clocks.get(key),raw=>{
            assertDestination();
            const existing=checkedDriveIntent(raw,key,copy.file.size);
            if(!existing||existing.fileId!==intent.fileId)throw new Error('DRIVE_INTENT_CONFLICT');
            const now=Date.now();
            if(!Number.isSafeInteger(now)||now<0)throw new Error('VAULT_CLOCK');
            const next={...existing,status:'verified',verifiedAt:Math.max(now,existing.verifiedAt??0)};
            clocks.put(next,key);return Object.freeze(next);
          });
        });
        assertDestination();
        return Object.freeze({...receipt,receipt:stored});
      }});
    },
    async weeklyReadbackStatus(){
      const h=await db(),now=Date.now();
      const result=await transaction(h,['clocks'],'readonly',(tx,read)=>read(tx.objectStore('clocks').get(weeklyKey),raw=>weeklyView(raw,now)));guard();return result;
    },
    async snoozeWeeklyReadback(days){
      if(![1,3,7].includes(days))throw Error('VAULT_SNOOZE');
      const h=await db(),now=Date.now();
      return transaction(h,['clocks'],'readwrite',(tx,read)=>{const store=tx.objectStore('clocks');
        read(store.get(weeklyKey),raw=>{guard();const state=weeklyRecord(raw,now),next={...state,snoozedUntil:now+days*86400000};store.put(next,weeklyKey);return weeklyView(next,now);});
      });
    },
    // Read-back from caller-selected files is evidence of bytes, not proof of physical storage location.
    async reviewReadback(time,secret,deviceFile,driveFile=null){
      guard();if(!Number.isSafeInteger(time)||time<0)throw Error('VAULT_TIME');
      const keyId=await keyDigest(secret),h=await db();await verifyKeyMatch(h,keyId);
      const copy=await copyAt(h,time),verified=await verifyCopyWithSecret(copy,secret);
      async function match(file){
        if(!(file instanceof Blob)||file.size!==copy.file.size||await digest(await file.arrayBuffer())!==copy.fingerprint)throw Error('VAULT_READBACK_MISMATCH');
        await verifyCopyWithSecret({file,fingerprint:copy.fingerprint},secret);guard();
      }
      await match(deviceFile);if(driveFile!==null)await match(driveFile);
      const payload=await snapshot();guard();
      const current=Array.isArray(payload.log)&&Array.isArray(verified.log)&&verified.log.length<=payload.log.length&&verified.log.every((x,i)=>JSON.stringify(x)===JSON.stringify(payload.log[i]));
      if(!current)throw Error('VAULT_READBACK_DIVERGED');
      if(verified.log.length===payload.log.length&&verified.summary.pendingEvents===0&&payload.log.length===payload.headRevision){
        const now=Date.now();
        await transaction(h,['clocks'],'readwrite',(tx,read)=>{const store=tx.objectStore('clocks');
          read(store.get(weeklyKey),raw=>{guard();weeklyRecord(raw,now);store.put({verifiedAt:now,snoozedUntil:null},weeklyKey);});
        });guard();
      }
      return {summary:verified.summary,log:verified.log,currentLog:payload.log,currentPending:payload.log.length-payload.headRevision,
        fingerprint:copy.fingerprint,deviceBytesMatched:true,driveBytesMatched:driveFile!==null,
        exactHead:verified.log.length===payload.log.length,sourceProvenanceVerified:false};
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
