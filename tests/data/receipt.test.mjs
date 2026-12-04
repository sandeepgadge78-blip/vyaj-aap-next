import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {UnifiedLedger} from '../../dist/finance/unified.js';
import {prefixDigest,receiptPayload,acceptReceipt} from '../../packages/sync/src/receipt.mjs';
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const l=new UnifiedLedger();const event=(id,n)=>({id,date:'2026-12-05',kind:'manual',entry:{id,date:'2026-12-05',postings:[{account:'cash',debit:n,credit:0n},{account:'capital',debit:0n,credit:n}]}});l.commit([event('a',1n),event('b',2n),event('c',3n)],0n);const log=l.snapshot();
function receipt(seq,owner='demo',stream='s1',hash=prefixDigest(owner,stream,log,seq),key=privateKey){return {owner,stream,seq,hash,signature:sign(null,receiptPayload(owner,stream,seq,hash),key).toString('hex')};}
const accept=(r,prior=null)=>acceptReceipt('demo','s1',log,r,publicKey,prior);
test('signed prefix ack leaves immutable full financial history',()=>{const r=accept(receipt(2));assert.equal(r.acknowledged,2);assert.deepEqual(r.pending,[log[2]]);assert.equal(l.snapshot().length,3);assert.throws(()=>r.pending.pop());});
test('ack retry and monotonic advancement',()=>{const a=receipt(1),b=receipt(3);assert.equal(accept(a,a).acknowledged,1);assert.equal(accept(b,a).pending.length,0);assert.throws(()=>accept(a,b),/ACK_REWIND/);});
test('forged signature and untrusted signer fail',()=>{assert.throws(()=>accept({...receipt(1),signature:'00'.repeat(64)}),/RECEIPT_SIGNATURE/);assert.throws(()=>accept(receipt(1,'demo','s1',undefined,generateKeyPairSync('ed25519').privateKey)),/RECEIPT_SIGNATURE/);assert.throws(()=>acceptReceipt('demo','s1',log,receipt(1),privateKey),/TRUSTED_KEY/);});
test('different owner or stream and signed conflicting prefix fail',()=>{assert.throws(()=>accept(receipt(1,'other')),/RECEIPT_BINDING/);assert.throws(()=>accept(receipt(1,'demo','s2')),/RECEIPT_BINDING/);assert.throws(()=>accept(receipt(1,'demo','s1','00'.repeat(32))),/PREFIX_CONFLICT/);});
test('missing log events and invalid sequence reject',()=>{assert.throws(()=>acceptReceipt('demo','s1',log.slice(0,1),receipt(2),publicKey));assert.throws(()=>receipt(-1));assert.throws(()=>receipt(1.1));assert.throws(()=>receipt(2001));});
test('bad suffix or previous receipt rejects even when new prefix valid',()=>{assert.throws(()=>acceptReceipt('demo','s1',[log[0],'{}'],receipt(1),publicKey));assert.throws(()=>accept(receipt(2),{...receipt(1),signature:'00'.repeat(64)}));assert.throws(()=>accept({...receipt(1),extra:1}));});
