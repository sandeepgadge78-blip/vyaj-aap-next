import {createHash,verify,KeyObject} from 'node:crypto';
import {UnifiedLedger} from '../../../dist/finance/unified.js';
function identifier(v){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new RangeError('ID');return v;}
function sequence(v){if(!Number.isSafeInteger(v)||v<0||v>2000)throw new RangeError('SEQ');return v;}
function digest(v){if(typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))throw new RangeError('DIGEST');return v;}
// Remote receipt फक्त verified immutable prefix साठी. वास्तविक server किंवा ACK persistence नाही.
export function prefixDigest(owner,stream,log,seq){
  identifier(owner);identifier(stream);sequence(seq);
  if(!Array.isArray(log)||log.length>2000||seq>log.length)throw new RangeError('LOG');
  const prefix=log.slice(0,seq);UnifiedLedger.restore(prefix);
  return createHash('sha256').update(JSON.stringify(['vyaj-prefix-v1',owner,stream,prefix]),'utf8').digest('hex');
}
export function receiptPayload(owner,stream,seq,hash){return Buffer.from(JSON.stringify(['vyaj-ack-v1',identifier(owner),identifier(stream),sequence(seq),digest(hash)]),'utf8');}
function verifyOne(owner,stream,log,receipt,key){
  if(!receipt||Object.getPrototypeOf(receipt)!==Object.prototype||Object.keys(receipt).length!==5||!['owner','stream','seq','hash','signature'].every(k=>Object.hasOwn(receipt,k)))throw new RangeError('RECEIPT');
  if(receipt.owner!==owner||receipt.stream!==stream)throw new Error('RECEIPT_BINDING');
  if(typeof receipt.signature!=='string'||!/^[a-f0-9]{128}$/.test(receipt.signature))throw new RangeError('SIGNATURE');
  const payload=receiptPayload(owner,stream,receipt.seq,receipt.hash);
  if(!verify(null,payload,key,Buffer.from(receipt.signature,'hex')))throw new Error('RECEIPT_SIGNATURE');
  if(prefixDigest(owner,stream,log,receipt.seq)!==receipt.hash)throw new Error('PREFIX_CONFLICT');
  return Object.freeze({owner,stream,seq:receipt.seq,hash:receipt.hash,signature:receipt.signature});
}
export function acceptReceipt(owner,stream,log,receipt,publicKey,previous=null){
  if(!(publicKey instanceof KeyObject)||publicKey.type!=='public'||publicKey.asymmetricKeyType!=='ed25519')throw new RangeError('TRUSTED_KEY');
  const prior=previous===null?null:verifyOne(owner,stream,log,previous,publicKey);
  const next=verifyOne(owner,stream,log,receipt,publicKey);
  if(prior&&next.seq<prior.seq)throw new Error('ACK_REWIND');
  // Financial log आणि queue नष्ट करू नका; pending suffix हा स्वतंत्र read-only view आहे.
  UnifiedLedger.restore(log);
  return Object.freeze({receipt:next,pending:Object.freeze(log.slice(next.seq)),acknowledged:next.seq});
}
