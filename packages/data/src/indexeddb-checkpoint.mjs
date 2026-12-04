import {copyCheckpoint,sameCheckpoint,checkReplacement} from './browser-checkpoint.mjs';
// Opaque encrypted checkpoint port; आर्थिक validation, key custody आणि login caller कडे आहेत.
const STORE='checkpoints';
export class IndexedDbCheckpointPort{
  #db;
  constructor(db){this.#db=db;db.onversionchange=()=>this.close();}
  static open(name){
    if(typeof name!=='string'||!/^vyaj-demo-[A-Za-z0-9_-]{1,80}$/.test(name))return Promise.reject(new RangeError('DEMO_DB_NAME'));
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open(name,1);let blocked=false;
      req.onupgradeneeded=()=>{if(req.transaction&&req.result.objectStoreNames.length===0)req.result.createObjectStore(STORE);else req.transaction?.abort();};
      req.onblocked=()=>{blocked=true;reject(new Error('DB_BLOCKED'));};
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{const db=req.result;if(blocked||db.objectStoreNames.length!==1||!db.objectStoreNames.contains(STORE)){db.close();reject(new Error('DB_SCHEMA'));return;}resolve(new IndexedDbCheckpointPort(db));};
    });
  }
  #run(mode,owner,stream,work){
    if(typeof owner!=='string'||typeof stream!=='string'||!(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/).test(owner)||!(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/).test(stream))return Promise.reject(new RangeError('ID'));
    return new Promise((resolve,reject)=>{
      const tx=mode==='readwrite'?this.#db.transaction(STORE,mode,{durability:'strict'}):this.#db.transaction(STORE,mode),s=tx.objectStore(STORE),id=[owner,stream];let result,failure;
      tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(failure??tx.error??new Error('DB_ABORT'));tx.onerror=()=>{};
      const req=s.get(id);
      req.onsuccess=()=>{try{const current=req.result===undefined?null:copyCheckpoint(req.result);if(current&&(current.owner!==owner||current.stream!==stream))throw new Error('DB_BINDING');result=work(s,id,current);}catch(e){failure=e;tx.abort();}};
    });
  }
  load(owner,stream){return this.#run('readonly',owner,stream,(_s,_id,current)=>{if(!current)throw new Error('CHECKPOINT_MISSING');return current;});}
  initialize(row){const r=copyCheckpoint(row);if(r.revision!==0)throw new Error('INITIAL_REVISION');return this.#run('readwrite',r.owner,r.stream,(s,id,current)=>{if(current)throw new Error('OWNER_EXISTS');s.add(r,id);return r.revision;});}
  // Crypto/validation transaction सुरू होण्याआधी; compare आणि put एकाच transaction मध्ये.
  replace(previous,next){const a=copyCheckpoint(previous),b=checkReplacement(a,next);return this.#run('readwrite',a.owner,a.stream,(s,id,current)=>{if(!current||!sameCheckpoint(current,a))throw new Error('CHECKPOINT_CONFLICT');s.put(b,id);return b.revision;});}
  close(){this.#db.close();}
}
