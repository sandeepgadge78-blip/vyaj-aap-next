// Read-only receipt protocol. The host must pin the signing key independently.
// No server, queued write, acknowledgement persistence or automatic sync.
import {BusinessLedger} from '../../accounts/src/business-ledger.mjs';
import {copyLog} from '../../data/src/browser-checkpoint.mjs';
import {ledgerHashProof} from '../../data/src/ledger-hash-chain.mjs';
const stream='business-integrated-v1',enc=new TextEncoder();
const hex=(v,length)=>typeof v==='string'&&v.length===length&&/^[a-f0-9]+$/.test(v);
export function businessReceiptPayload(owner,sequence,head){
 if(typeof owner!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(owner)||!Number.isSafeInteger(sequence)||sequence<0||sequence>2000||!hex(head,64))throw Error('RECEIPT_FIELDS');
 return enc.encode(JSON.stringify(['vyaj-business-receipt-v1',owner,stream,sequence,head]));
}
function copyReceipt(r,owner){
 const fields=['owner','stream','sequence','head','signature'];
 if(!r||Object.getPrototypeOf(r)!==Object.prototype||Reflect.ownKeys(r).length!==fields.length||!fields.every(k=>Object.hasOwn(r,k)))throw Error('RECEIPT_FIELDS');
 const value=Object.freeze(Object.fromEntries(fields.map(k=>[k,r[k]])));
 if(value.owner!==owner||value.stream!==stream)throw Error('RECEIPT_BINDING');
 businessReceiptPayload(owner,value.sequence,value.head);
 if(!hex(value.signature,128))throw Error('RECEIPT_SIGNATURE');
 return value;
}
export async function verifyBusinessReceipt({owner,log,receipt,publicKey,previous=null}){
 if(!publicKey||publicKey.type!=='public'||publicKey.algorithm?.name!=='Ed25519'||!publicKey.usages?.includes('verify'))throw Error('TRUSTED_KEY');
 const wires=copyLog(log),next=copyReceipt(receipt,owner),prior=previous===null?null:copyReceipt(previous,owner);
 if(prior&&next.sequence<prior.sequence)throw Error('RECEIPT_REWIND');
 BusinessLedger.restore(owner,wires);
 for(const r of prior?[prior,next]:[next]){
  if(r.sequence>wires.length)throw Error('RECEIPT_SEQUENCE');
  const signature=Uint8Array.from(r.signature.match(/../g),x=>parseInt(x,16));
  if(!await crypto.subtle.verify('Ed25519',publicKey,signature,businessReceiptPayload(owner,r.sequence,r.head)))throw Error('RECEIPT_SIGNATURE');
  const prefix=BusinessLedger.restore(owner,wires.slice(0,r.sequence));
  if((await ledgerHashProof(owner,stream,prefix.snapshot(),prefix.entries())).head!==r.head)throw Error('RECEIPT_PREFIX');
 }
 return Object.freeze({verifiedReceipt:next,pending:Object.freeze(wires.slice(next.sequence)),mayAcknowledge:false,mayApply:false});
}
