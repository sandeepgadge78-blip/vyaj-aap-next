import {randomBytes,scryptSync,createCipheriv,createDecipheriv} from 'node:crypto';

const KDF=Object.freeze({N:131072,r:8,p:1,maxmem:256*1024*1024});
function token(v,n){if(typeof v!=='string'||v.length!==n*2||!/^[0-9a-f]+$/.test(v))throw new RangeError('HEX');return Buffer.from(v,'hex');}
function ownerId(v){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new RangeError('OWNER');return v;}
function exact(v,keys){if(!v||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw new RangeError('ENVELOPE');}
function secret(v){if(!(v instanceof Uint8Array)||v.byteLength!==32)throw new RangeError('KEY');return Buffer.from(v);}
function passwordKey(password,salt){
  if(typeof password!=='string'||Array.from(password).length<16||Buffer.byteLength(password,'utf8')>1024)throw new RangeError('PASSPHRASE');
  const bytes=Buffer.from(password,'utf8');
  try{return scryptSync(bytes,salt,32,KDF);}finally{bytes.fill(0);}
}
function aad(owner,keyId,mode,salt){return Buffer.from(JSON.stringify(['vyaj-key-envelope',1,owner,keyId,mode,salt]),'utf8');}
function seal(data,key,owner,keyId,mode,salt){
  const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
  cipher.setAAD(aad(owner,keyId,mode,salt));
  const ciphertext=Buffer.concat([cipher.update(data),cipher.final()]);
  return Object.freeze({nonce:nonce.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:ciphertext.toString('hex')});
}
function checked(e,owner){
  exact(e,['version','owner','keyId','salt','password','recovery']);
  if(e.version!==1||e.owner!==ownerId(owner))throw new Error('OWNER_OR_VERSION');
  token(e.keyId,16);token(e.salt,16);
  for(const slot of [e.password,e.recovery]){exact(slot,['nonce','tag','ciphertext']);token(slot.nonce,12);token(slot.tag,16);token(slot.ciphertext,32);}
  return e;
}
function unseal(e,key,mode){
  const slot=e[mode],decipher=createDecipheriv('aes-256-gcm',key,token(slot.nonce,12),{authTagLength:16});
  decipher.setAAD(aad(e.owner,e.keyId,mode,mode==='password'?e.salt:null));decipher.setAuthTag(token(slot.tag,16));
  let chunk,tail;try{chunk=decipher.update(token(slot.ciphertext,32));tail=decipher.final();return Buffer.concat([chunk,tail]);}finally{chunk?.fill(0);tail?.fill(0);}
}
// Password आणि स्वतंत्र random recovery key; PIN हा encryption password नाही.
function wrap(owner,keyId,data,password){
  const salt=randomBytes(16),saltHex=salt.toString('hex'),recoveryKey=randomBytes(32);let pk;
  try{pk=passwordKey(password,salt);const envelope=Object.freeze({version:1,owner,keyId,salt:saltHex,password:seal(data,pk,owner,keyId,'password',saltHex),recovery:seal(data,recoveryKey,owner,keyId,'recovery',null)});return Object.freeze({envelope,recoveryKey});}
  catch(error){recoveryKey.fill(0);throw error;}finally{pk?.fill(0);}
}
export function createKeyEnvelope(owner,password){
  ownerId(owner);const dataKey=randomBytes(32);
  try{return Object.freeze({...wrap(owner,randomBytes(16).toString('hex'),dataKey,password),dataKey});}catch(error){dataKey.fill(0);throw error;}
}
export function unlockPassword(owner,envelope,password){
  const e=checked(envelope,owner),pk=passwordKey(password,token(e.salt,16));try{return unseal(e,pk,'password');}finally{pk.fill(0);}
}
export function unlockRecovery(owner,envelope,recoveryKey){
  const e=checked(envelope,owner),rk=secret(recoveryKey);try{return unseal(e,rk,'recovery');}finally{rk.fill(0);}
}
// Credential rotation: त्याच data key चे नवीन wrapping. जुन्या envelope copies आपोआप रद्द होत नाहीत.
export function rewrapCredentials(owner,envelope,credential,newPassword){
  exact(credential,['mode','value']);
  let key;if(credential.mode==='password')key=unlockPassword(owner,envelope,credential.value);else if(credential.mode==='recovery')key=unlockRecovery(owner,envelope,credential.value);else throw new RangeError('CREDENTIAL');
  try{return wrap(owner,envelope.keyId,key,newPassword);}finally{key.fill(0);}
}
