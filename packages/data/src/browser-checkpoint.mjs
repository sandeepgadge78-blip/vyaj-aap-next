const LIMIT=8*1024*1024, MAX_EVENTS=2000;
const enc=new TextEncoder();
function identifier(v){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new RangeError('ID');return v;}
function revision(v){if(!Number.isSafeInteger(v)||v<0||v>MAX_EVENTS)throw new RangeError('REVISION');return v;}
function bytes(v,min,max){if(!(v instanceof Uint8Array)||v.length<min||v.length>max)throw new RangeError('BYTES');return Uint8Array.from(v);}
function exact(v,keys){if(!v||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw new RangeError('FIELDS');}
function aad(owner,stream,rev){return enc.encode(JSON.stringify(['vyaj-web-checkpoint',1,identifier(owner),identifier(stream),revision(rev)]));}
function keyCheck(key){if(!key||key.type!=='secret'||key.algorithm?.name!=='AES-GCM'||key.algorithm.length!==256||key.extractable||!key.usages.includes('encrypt')||!key.usages.includes('decrypt'))throw new Error('KEY_POLICY');}
// हे storage format आहे, financial command validation नाही.
export function copyLog(log){
  if(!Array.isArray(log)||log.length>MAX_EVENTS)throw new RangeError('LOG');
  const result=Array.from(log,w=>{if(typeof w!=='string'||w.length<1||w.length>32768)throw new RangeError('WIRE');return w;});
  if(enc.encode(JSON.stringify(result)).length>LIMIT)throw new RangeError('LOG_LIMIT');return Object.freeze(result);
}
export function copyCheckpoint(row){
  exact(row,['version','owner','stream','revision','nonce','ciphertext']);
  if(row.version!==1)throw new Error('VERSION');
  return Object.freeze({version:1,owner:identifier(row.owner),stream:identifier(row.stream),revision:revision(row.revision),nonce:bytes(row.nonce,12,12),ciphertext:bytes(row.ciphertext,18,LIMIT+16)});
}
function equalBytes(a,b){return a.length===b.length&&a.every((n,i)=>n===b[i]);}
export function sameCheckpoint(a,b){const x=copyCheckpoint(a),y=copyCheckpoint(b);return x.owner===y.owner&&x.stream===y.stream&&x.revision===y.revision&&equalBytes(x.nonce,y.nonce)&&equalBytes(x.ciphertext,y.ciphertext);}
export function checkReplacement(previous,next){
  const a=copyCheckpoint(previous),b=copyCheckpoint(next);
  if(a.owner!==b.owner||a.stream!==b.stream||b.revision<=a.revision)throw new Error('CHECKPOINT_ORDER');return b;
}
export async function checkpointAnchor(row){
  const r=copyCheckpoint(row),header=aad(r.owner,r.stream,r.revision),all=new Uint8Array(header.length+r.nonce.length+r.ciphertext.length);
  all.set(header);all.set(r.nonce,header.length);all.set(r.ciphertext,header.length+r.nonce.length);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',all)),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function sealCheckpoint(owner,stream,log,key){
  keyCheck(key);const snapshot=copyLog(log),header=aad(owner,stream,snapshot.length),nonce=crypto.getRandomValues(new Uint8Array(12)),plain=enc.encode(JSON.stringify(snapshot));
  try{const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:header,tagLength:128},key,plain));return copyCheckpoint({version:1,owner,stream,revision:snapshot.length,nonce,ciphertext});}finally{plain.fill(0);}
}
export async function openCheckpoint(row,owner,stream,key,expectedAnchor){
  keyCheck(key);const r=copyCheckpoint(row);if(r.owner!==identifier(owner)||r.stream!==identifier(stream))throw new Error('BINDING');
  const anchor=await checkpointAnchor(r);
  if(expectedAnchor!==undefined&&expectedAnchor!==anchor)throw new Error('ANCHOR_CONFLICT');
  const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:r.nonce,additionalData:aad(owner,stream,r.revision),tagLength:128},key,r.ciphertext));
  try{const log=copyLog(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain)));if(log.length!==r.revision)throw new Error('REVISION_MISMATCH');return Object.freeze({log,anchor});}finally{plain.fill(0);}
}
