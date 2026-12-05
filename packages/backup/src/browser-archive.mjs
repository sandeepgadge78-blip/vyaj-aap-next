const utf8=new TextEncoder();
const magic=utf8.encode('VYAJBKP1');
const saltEnd=magic.length+16,headerSize=saltEnd+12;
const maxPlain=8*1024*1024+2048;
const asHex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');

export function createBackupRecoveryKey(){
  const bytes=crypto.getRandomValues(new Uint8Array(32));
  try{return asHex(bytes);}finally{bytes.fill(0);}
}

async function derive(header,secret,owner,stream,purpose){
  if(typeof secret!=='string'||secret.length!==64||!/^[0-9a-f]+$/.test(secret))throw new RangeError('BACKUP_KEY_FORMAT');
  if(typeof owner!=='string'||typeof stream!=='string')throw new TypeError('BACKUP_BINDING');
  const info=utf8.encode(JSON.stringify(['vyaj-backup',1,purpose,owner,stream]));
  const bytes=Uint8Array.from(secret.match(/../g),s=>parseInt(s,16));
  try{
    const root=await crypto.subtle.importKey('raw',bytes,'HKDF',false,['deriveKey']);
    return await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',
      salt:header.subarray(magic.length,saltEnd),info},root,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }finally{bytes.fill(0);}
}

function checkSize(file){
  if(!(file instanceof Blob)||file.size<headerSize+18||file.size>headerSize+maxPlain+16)throw new RangeError('BACKUP_SIZE');
}
function checkedHeader(header){
  if(!magic.every((b,i)=>header[i]===b))throw new Error('BACKUP_VERSION');
  return header;
}
async function readHeader(file){
  checkSize(file);
  return checkedHeader(new Uint8Array(await file.slice(0,headerSize).arrayBuffer()));
}
async function hash(bytes){return asHex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));}
function algorithm(header){
  return {name:'AES-GCM',iv:header.subarray(saltEnd),additionalData:header,tagLength:128};
}

// Browser पुसल्यानंतर हीच फाइल व recovery key वापरून स्थानिक ledger पुन्हा उघडता येतो.
export async function deriveRestoreLedgerKey(file,secret,owner,stream){
  return derive(await readHeader(file),secret,owner,stream,'restored-ledger');
}

export async function sealArchive(payload,secret){
  const header=crypto.getRandomValues(new Uint8Array(headerSize));
  header.set(magic);
  const key=await derive(header,secret,payload.owner,payload.stream,'archive');
  const plain=utf8.encode(JSON.stringify(payload));
  let verified;
  try{
    if(plain.length>maxPlain)throw new RangeError('BACKUP_SIZE');
    const cipher=await crypto.subtle.encrypt(algorithm(header),key,plain);
    const file=new Blob([header,cipher],{type:'application/octet-stream'});
    // परत देण्यापूर्वी तयार झालेल्या Blob मधील bytes वाचून पडताळा.
    const savedHeader=await readHeader(file);
    verified=new Uint8Array(await crypto.subtle.decrypt(algorithm(savedHeader),key,await file.slice(headerSize).arrayBuffer()));
    if(verified.length!==plain.length||!plain.every((b,i)=>b===verified[i]))throw new Error('BACKUP_READBACK');
    return {file,fingerprint:await hash(await file.arrayBuffer())};
  }finally{plain.fill(0);verified?.fill(0);}
}

export async function openArchive(file,secret,owner,stream){
  checkSize(file);
  const bytes=new Uint8Array(await file.arrayBuffer());
  const header=checkedHeader(bytes.subarray(0,headerSize));
  const key=await derive(header,secret,owner,stream,'archive');
  let plain;
  try{
    plain=new Uint8Array(await crypto.subtle.decrypt(algorithm(header),key,bytes.subarray(headerSize)));
    return {payload:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain)),fingerprint:await hash(bytes)};
  }finally{plain?.fill(0);}
}

export function archiveApproval(action,name,owner,stream,fingerprint,target=null){
  const request=utf8.encode(JSON.stringify(['vyaj-backup-approval',1,action,name,owner,stream,fingerprint,target]));
  return hash(request);
}
