// Read-only format-3 legacy account-image review. No import, migration writes or invented opening values.
// Source: vyaj-aap@2fe95f785e24430f7543bfc1c666e7b6fc933389 src/data/{backup-vault,account-image}.js.
import {parseRupees,money} from '../../../dist/finance/core.js';
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const maxBytes=32*1024*1024,maxRows=100000;
const object=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const isHash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const uid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const present=x=>x!==null&&x!==undefined;
const id=x=>typeof x==='string'&&x.length>0&&x.length<=256&&!/[\u0000-\u001f/]/.test(x);
function base64(text,length=null){
 if(typeof text!=='string'||text.length>Math.ceil(maxBytes/3)*4||text.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(text))throw Error('LEGACY_BASE64');
 const value=Uint8Array.from(globalThis.atob(text),c=>c.charCodeAt(0));
 if(length!==null&&value.length!==length||length===null&&(value.length<16||value.length>maxBytes))throw Error('LEGACY_BYTES');
 return value;
}
// Never derive "missing" values from current balances. Numeric inputs must represent safe paise.
function paise(v){
 if(typeof v==='number'&&(!Number.isFinite(v)||v<0||v>Number.MAX_SAFE_INTEGER/100))throw Error('LEGACY_MONEY');
 if(typeof v!=='number'&&typeof v!=='string')throw Error('LEGACY_MONEY');
 const amount=parseRupees(String(v));if(amount<0n)throw Error('LEGACY_MONEY');
 if(typeof v==='number'&&amount>BigInt(Number.MAX_SAFE_INTEGER))throw Error('LEGACY_MONEY');
 return amount;
}
function rows(value){if(!Array.isArray(value)||value.length>maxRows)throw Error('LEGACY_ROWS');return value;}
function stableJson(value){return JSON.stringify(value,(_key,item)=>object(item)?Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])):item);}
function safeTree(value,depth=0){
 if(depth>48)throw Error('LEGACY_DEPTH');
 if(typeof value==='number'&&!Number.isFinite(value))throw Error('LEGACY_NUMBER');
 if(Array.isArray(value)){rows(value);for(const x of value)safeTree(x,depth+1);}
 else if(object(value)){
  if(Object.hasOwn(value,'__vyajTimestamp')){
   const t=value.__vyajTimestamp;if(Object.keys(value).length!==1||!Array.isArray(t)||t.length!==2||!Number.isInteger(t[0])||!Number.isInteger(t[1])||t[0]<-62135596800||t[0]>253402300799||t[1]<0||t[1]>=1000000000)throw Error('LEGACY_TIMESTAMP');
  }
  for(const k of Object.keys(value)){if(['__proto__','constructor','prototype'].includes(k))throw Error('LEGACY_KEY');safeTree(value[k],depth+1);}
 }
}
function unique(items,group){
 const seen=new Set();
 for(const row of rows(items)){
  if(!object(row)||!id(row.id)||seen.has(row.id))throw Error('LEGACY_'+group+'_ID');
  seen.add(row.id);
 }
 return seen;
}
function historyIds(items,group,alternate=false){
 const ids=new Set();
 for(const item of rows(items)){
  if(!object(item))throw Error('LEGACY_'+group+'_HISTORY');
  const key=item.id??(alternate?item.txId:undefined);
  if(!id(key)||ids.has(key))throw Error('LEGACY_'+group+'_HISTORY_ID');
  ids.add(key);
 }
 return ids.size;
}
function add(a,b){return money(a+b);}
function inspect(payload,expectedOwner){
 if(!object(payload)||!uid(expectedOwner)||payload.ownerUid!==expectedOwner)throw Error('LEGACY_OWNER');
 safeTree(payload);
 const partial=payload.partial===true;
 if(partial?payload.format!==undefined&&payload.format!==3:payload.format!==3)throw Error('LEGACY_FORMAT');
 for(const key of ['borrowers','udhaari','cashbook'])rows(payload[key]);
 if(!partial){rows(payload.documents);rows(payload.statements);if(!object(payload.profile)||!(payload.settings===null||object(payload.settings)))throw Error('LEGACY_METADATA');}
 const borrowerIds=unique(payload.borrowers,'BORROWER');unique(payload.udhaari,'UDHAARI');unique(payload.cashbook,'CASHBOOK');
 let current=0n,original=0n,opening=0n,udhaari=0n,udhaariPaid=0n,cashIn=0n,cashOut=0n,missingOriginal=0,missingOpening=0,payments=0,promises=0,udPayments=0,unsupportedSchema=0,closed=0,deleted=0;
 for(const b of payload.borrowers){
  current=add(current,paise(b.principal));
  if(!present(b.originalPrincipal)||b.originalPrincipal==='')missingOriginal++;else original=add(original,paise(b.originalPrincipal));
  if(!present(b.v17OpeningPrincipal)||b.v17OpeningPrincipal==='')missingOpening++;else opening=add(opening,paise(b.v17OpeningPrincipal));
  if(b.schemaVersion!==2)unsupportedSchema++;
  if(b.accountStatus==='closed')closed++;if(b.isDeleted===true)deleted++;
  if(present(b.paymentHistory))payments+=historyIds(b.paymentHistory,'PAYMENT',true);
  if(present(b.promiseList))promises+=historyIds(b.promiseList,'PROMISE');
  for(const k of ['extraPrincipals','principalReductions','versionHistory','followUps','processedTxIds'])if(present(b[k]))rows(b[k]);
  for(const k of ['paidMonths','partialPayments','customPastDues','customCashPaid','paymentIds'])if(present(b[k])&&!object(b[k]))throw Error('LEGACY_HISTORY_MAP');
 }
 for(const u of payload.udhaari){
  udhaari=add(udhaari,paise(u.amount));udhaariPaid=add(udhaariPaid,paise(u.paidAmount));
  if(present(u.payments))udPayments+=historyIds(u.payments,'UDHAARI_PAYMENT');
 }
 for(const c of payload.cashbook){const amount=paise(c.amount);if(c.type==='in')cashIn=add(cashIn,amount);else if(c.type==='out')cashOut=add(cashOut,amount);else throw Error('LEGACY_CASH_DIRECTION');}
 const documents=payload.documents??[],statements=payload.statements??[];rows(documents);unique(statements,'STATEMENT');
 const docIds=new Set();for(const row of rows(documents)){
  if(!object(row)||!borrowerIds.has(row.borrowerId)||!object(row.doc)||!id(row.doc.id))throw Error('LEGACY_DOCUMENT_REFERENCE');
  const key=JSON.stringify([row.borrowerId,row.doc.id]);if(docIds.has(key))throw Error('LEGACY_DOCUMENT_ID');docIds.add(key);
 }
 return Object.freeze({partial,format:payload.format??null,counts:Object.freeze({borrowers:borrowerIds.size,udhaari:payload.udhaari.length,cashbook:payload.cashbook.length,documents:documents.length,statements:statements.length,payments,promises,udPayments,closed,deleted,missingOriginal,missingOpening,unsupportedSchema}),
  recordedSums:Object.freeze({currentPrincipal:current.toString(),knownOriginalPrincipal:original.toString(),knownOpeningPrincipal:opening.toString(),udhaariAmount:udhaari.toString(),udhaariPaid:udhaariPaid.toString(),cashIn:cashIn.toString(),cashOut:cashOut.toString()}),
  // Account-image export omits audit logs and outbox; absence never implies zero pending.
  auditLogCoverageVerified:false,offlineQueueCoverageVerified:false,sourceProvenanceVerified:false,mayImport:false});
}
export async function reviewLegacyArchive(file,passkey,expectedOwner){
 if(!(file instanceof Blob)||file.size<1||file.size>maxBytes||typeof passkey!=='string'||passkey.trim().length<6||passkey.length>1024||!uid(expectedOwner))throw Error('LEGACY_INPUT');
 const bytes=new Uint8Array(await file.arrayBuffer());
 try{
  const envelope=JSON.parse(decoder.decode(bytes));
  if(!object(envelope)||envelope.v!==16||envelope.app!=='VyajInfinityX'||!isHash(envelope.sha256)||Object.keys(envelope).sort().join(',')!=='app,data,iv,salt,sha256,v')throw Error('LEGACY_ENVELOPE');
  const salt=base64(envelope.salt,16),iv=base64(envelope.iv,12),cipher=base64(envelope.data);
  const material=encoder.encode(passkey);let key;
  try{
   const km=await crypto.subtle.importKey('raw',material,'PBKDF2',false,['deriveKey']);
   key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:150000,hash:'SHA-256'},km,{name:'AES-GCM',length:256},false,['decrypt']);
  }finally{material.fill(0);}
  let plaintext;
  try{plaintext=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,cipher));}
  catch{throw Error('LEGACY_DECRYPT');}
  try{
   if(await hash(plaintext)!==envelope.sha256)throw Error('LEGACY_SHA');
   const data=JSON.parse(decoder.decode(plaintext));
   const report=inspect(data,expectedOwner);
   let imageDigestVerified=false;
   if(Object.hasOwn(data,'imageDigest')){
    const {imageDigest,...fields}=data;
    if(!isHash(imageDigest)||await hash(encoder.encode(stableJson(fields)))!==imageDigest)throw Error('LEGACY_IMAGE_SHA');
    imageDigestVerified=true;
   }
   return Object.freeze({...report,imageDigestVerified,fileFingerprint:await hash(bytes)});
  }finally{plaintext.fill(0);}
 }finally{bytes.fill(0);}
}
