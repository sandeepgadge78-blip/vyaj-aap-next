import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ledgerHashProof,matchesLedgerProof} from '../../packages/data/src/ledger-hash-chain.mjs';
import {createReadWorker} from '../../apps/web/business-demo/read-worker.mjs';
const owner='demo',stream='business-integrated-v1',wires=['event one','event two'];
const row=(amount=12345678901234567n)=>({id:'e1',date:'2026-12-05',postings:[{account:'cash',debit:amount,credit:0n},{account:'capital',debit:0n,credit:amount}]});
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const chain=(kind,items)=>items.reduce((head,item,i)=>hash(['vyaj-ledger-link-v1',owner,stream,kind,i+1,head,item]),hash(['vyaj-ledger-chain-v1',owner,stream,kind]));
test('canonical double-entry chain matches independent SHA-256 golden, mutation/reorder/truncate/ownership differs',async()=>{
 const proof=await ledgerHashProof(owner,stream,wires,[row()]);
 const eventHead=chain('events',wires),journalHead=chain('postings',[['e1','2026-12-05',[['cash','12345678901234567','0'],['capital','0','12345678901234567']]]]);
 assert.equal(proof.eventHead,eventHead);assert.equal(proof.journalHead,journalHead);assert.equal(proof.head,hash(['vyaj-ledger-proof-v1',owner,stream,2,1,eventHead,journalHead]));
 assert(matchesLedgerProof(proof,proof.head));
 for(const candidate of [await ledgerHashProof(owner,stream,[...wires].reverse(),[row()]),await ledgerHashProof(owner,stream,wires.slice(0,1),[row()]),await ledgerHashProof(owner,stream,wires,[row(12345678901234568n)]),await ledgerHashProof(owner,stream,wires,[]),await ledgerHashProof('other',stream,wires,[row()])])assert(!matchesLedgerProof(candidate,proof.head));
 assert.throws(()=>matchesLedgerProof(proof,'bad'),/CHAIN_TRUSTED_HEAD/);
});
test('invalid or unbalanced journal is rejected before generating an integrity head',async()=>{
 const invalid=row();invalid.postings[1].credit--;
 await assert.rejects(ledgerHashProof(owner,stream,wires,[invalid]),/CHAIN_UNBALANCED/);
 await assert.rejects(ledgerHashProof(owner,stream,wires,[row(),row()]),/CHAIN_ENTRY/);
 await assert.rejects(ledgerHashProof(owner,stream,wires,[row(0n)]),/CHAIN_POSTING/);
});
test('worker client terminates on cancel, refuses overlap and ignores late results; timeout and success cleanup',async()=>{
 const workers=[];const client=createReadWorker({timeout:20,create:()=>{const w={terminated:0,postMessage(){},terminate(){this.terminated++;}};workers.push(w);return w;}});
 const first=client.run('integrity',{});await assert.rejects(client.run('xlsx',{}),/WORKER_BUSY/);client.cancel();await assert.rejects(first,/WORKER_CANCELLED/);assert.equal(workers[0].terminated,1);
 const next=client.run('xlsx',{});workers[0].onmessage({data:{ok:true,result:'stale'}});workers[1].onmessage({data:{ok:true,result:'new'}});assert.equal(await next,'new');assert.equal(workers[1].terminated,1);
 await assert.rejects(client.run('xlsx',{}),/WORKER_TIMEOUT/);assert.equal(workers[2].terminated,1);
});
