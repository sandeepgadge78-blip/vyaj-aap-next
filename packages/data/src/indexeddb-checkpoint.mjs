import {copyCheckpoint,sameCheckpoint,checkReplacement} from './browser-checkpoint.mjs';

const CHECKPOINTS='checkpoints',HEADS='recoveryHeads';
export const LEGACY_CHECKPOINT='v1-needs-anchor';
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);

function boundCheckpoint(raw,owner,stream){
  if(raw===undefined)return null;
  const row=copyCheckpoint(raw);
  if(row.owner!==owner||row.stream!==stream)throw new Error('DB_BINDING');
  return row;
}

function plainStore(store){
  return store.keyPath===null&&!store.autoIncrement&&store.indexNames.length===0;
}

function upgrade(db,tx,oldVersion){
  if(oldVersion===0)db.createObjectStore(CHECKPOINTS);
  if(db.objectStoreNames.length!==1||!db.objectStoreNames.contains(CHECKPOINTS)||
     !plainStore(tx.objectStore(CHECKPOINTS)))throw new Error('DB_SCHEMA');
  const heads=db.createObjectStore(HEADS);
  if(oldVersion!==1)return;
  // जुन्या नोंदींच्या फक्त keys वाचा. व्यवहार आणि ciphertext जसे आहेत तसे ठेवा.
  const request=tx.objectStore(CHECKPOINTS).openKeyCursor();
  request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor)return;
    heads.add(LEGACY_CHECKPOINT,cursor.primaryKey);
    cursor.continue();
  };
}

export class IndexedDbCheckpointPort {
  #db;
  constructor(db){this.#db=db;db.onversionchange=()=>this.close();}

  static open(name){
    if(typeof name!=='string'||!/^vyaj-demo-[A-Za-z0-9_-]{1,80}$/.test(name))return Promise.reject(new RangeError('DEMO_DB_NAME'));
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open(name,2);
      let failure;
      request.onblocked=()=>{failure=new Error('DB_BLOCKED');reject(failure);};
      request.onupgradeneeded=event=>{
        try{
          if(failure)throw failure;
          upgrade(request.result,request.transaction,event.oldVersion);
        }catch(error){failure=error;request.transaction.abort();}
      };
      request.onerror=()=>reject(failure??request.error);
      request.onsuccess=()=>{
        const db=request.result;
        try{
          if(failure)throw failure;
          if(db.objectStoreNames.length!==2||!db.objectStoreNames.contains(CHECKPOINTS)||
             !db.objectStoreNames.contains(HEADS))throw new Error('DB_SCHEMA');
          const tx=db.transaction([CHECKPOINTS,HEADS]);
          if(!plainStore(tx.objectStore(CHECKPOINTS))||!plainStore(tx.objectStore(HEADS)))throw new Error('DB_SCHEMA');
          resolve(new IndexedDbCheckpointPort(db));
        }catch(error){db.close();reject(error);}
      };
    });
  }

  #read(store,owner,stream){
    if(!validId(owner)||!validId(stream))return Promise.reject(new RangeError('ID'));
    return new Promise((resolve,reject)=>{
      const tx=this.#db.transaction(store,'readonly');
      const request=tx.objectStore(store).get([owner,stream]);
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error??new Error('DB_ABORT'));
    });
  }

  #pair(mode,owner,stream,work){
    if(!validId(owner)||!validId(stream))return Promise.reject(new RangeError('ID'));
    return new Promise((resolve,reject)=>{
      const options=mode==='readwrite'?{durability:'strict'}:undefined;
      const tx=this.#db.transaction([CHECKPOINTS,HEADS],mode,options);
      const checkpoints=tx.objectStore(CHECKPOINTS),heads=tx.objectStore(HEADS),id=[owner,stream];
      let result,failure;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(failure??tx.error??new Error('DB_ABORT'));
      // IndexedDB दोन्ही requests क्रमाने चालवतो. तुलना व लेखन याच transaction मध्ये होतात.
      const checkpoint=checkpoints.get(id),head=heads.get(id);
      head.onsuccess=()=>{
        try{
          const row=boundCheckpoint(checkpoint.result,owner,stream);
          result=work({checkpoints,heads,id,row,entry:head.result});
        }catch(error){failure=error;tx.abort();}
      };
    });
  }

  async load(owner,stream){
    const row=boundCheckpoint(await this.#read(CHECKPOINTS,owner,stream),owner,stream);
    if(!row)throw new Error('CHECKPOINT_MISSING');
    return row;
  }

  initialize(row,beforeWrite){
    const empty=copyCheckpoint(row);
    if(empty.revision!==0)throw new Error('INITIAL_REVISION');
    return this.#pair('readwrite',empty.owner,empty.stream,({checkpoints,id,row,entry})=>{
      if(row)throw new Error('OWNER_EXISTS');
      if(entry!==undefined)throw new Error('JOURNAL_EXISTS');
      beforeWrite?.();
      checkpoints.add(empty,id);
      return 0;
    });
  }

  replace(previous,next,beforeWrite){
    const old=copyCheckpoint(previous),candidate=checkReplacement(old,next);
    return this.#pair('readwrite',old.owner,old.stream,({checkpoints,id,row,entry})=>{
      if(!row||!sameCheckpoint(row,old))throw new Error('CHECKPOINT_CONFLICT');
      if(entry!==undefined&&entry!==LEGACY_CHECKPOINT&&
         (!entry?.pending?.row||!sameCheckpoint(entry.pending.row,candidate)))throw new Error('RECOVERY_INTENT_MISMATCH');
      beforeWrite?.();
      checkpoints.put(candidate,id);
      return candidate.revision;
    });
  }

  readJournal(owner,stream){return this.#read(HEADS,owner,stream);}

  updateJournal(observed,update,beforeWrite){
    const expected=copyCheckpoint(observed);
    return this.#pair('readwrite',expected.owner,expected.stream,({heads,id,row,entry})=>{
      if(!row||!sameCheckpoint(row,expected))throw new Error('CHECKPOINT_READBACK_CONFLICT');
      const next=update(entry);
      beforeWrite?.();
      heads.put(next,id);
    });
  }

  snapshot(owner,stream){
    return this.#pair('readonly',owner,stream,({row,entry})=>({row,entry}));
  }

  installSnapshot(observed,journal,beforeWrite){
    const restored=copyCheckpoint(observed);
    return this.#pair('readwrite',restored.owner,restored.stream,({checkpoints,heads,id,row,entry})=>{
      if(row!==null||entry!==undefined)throw new Error('RESTORE_TARGET_OCCUPIED');
      beforeWrite();
      // दोन्ही नोंदी मिळूनच restore पूर्ण होतो. इथे जुना डेटा बदलता येत नाही.
      checkpoints.add(restored,id);
      heads.add(journal,id);
    });
  }

  close(){this.#db.close();}
}
