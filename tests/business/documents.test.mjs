import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BusinessLedger} from '../../packages/accounts/src/business-ledger.mjs';
import {receiptDocument,paymentRequest,noteDraft,passbookDraft,interestEstimate,emiEstimate,validateDocument} from '../../packages/accounts/src/document-workflows.mjs';
import {parseRate} from '../../dist/finance/core.js';
import {buildQrMatrix} from '../../packages/accounts/src/qr-matrix.mjs';
import {createHash} from 'node:crypto';
const owner='demo',date='2026-12-05';
const base=(id,kind)=>({owner,id,kind,date});
const profile=(key)=>({...base('p'+key,'profile'),event:{owner,id:'p'+key,date,kind:'create',profile:{id:key,role:'customer',name:'Synthetic '+key,mobile:'',jobType:'',companyDept:'',retirementDate:'',note:'private',guarantorText:'',extraGuarantorsText:''}}});
const loan={...base('open','open-account'),customer:'c',label:'Loan',event:{id:'open',date,kind:'open-loan',loan:'l',principal:4500000n,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:false}};
const payment={...base('pay','finance'),event:{id:'pay',date,kind:'collect',loan:'l',effectiveMonth:null,command:{id:'pay',date,kind:'payment',amount:1000n,medium:'cash',split:{principal:0n,dues:[]},advance:1000n}}};
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP3sAAAAASUVORK5CYII=';
const doc={...base('doc','document-add'),document:'doc',customer:'c',name:'Sample image',mime:'image/png',content:png};
function seed(){const b=new BusinessLedger(owner);b.commit([profile('c'),profile('d'),loan,payment],0n);return b;}
const commit=(b,...e)=>b.commit(e,b.revision);
test('bounded document upload, customer scope, append-only remove/restore and exact financial invariance',()=>{
 const b=seed(),before=b.entries();commit(b,doc);
 assert.equal(b.documents('c')[0].name,doc.name);assert.equal(b.documents('c')[0].content,undefined);assert.equal(b.document('c','doc').content,png);
 assert.throws(()=>b.document('d','doc'),/DOCUMENT_STATE/);assert.equal(b.documents('d').length,0);
 assert.throws(()=>commit(b,{...base('bad','document-remove'),document:'doc',customer:'d'}),/DOCUMENT_STATE/);
 commit(b,{...base('remove','document-remove'),document:'doc',customer:'c'});assert.throws(()=>b.document('c','doc'),/DOCUMENT_STATE/);
 assert.equal(b.documents('c',{removed:true}).length,1);
 const replay=BusinessLedger.restore(owner,b.snapshot());assert.deepEqual(replay.documents('c',{removed:true}),b.documents('c',{removed:true}));
 commit(replay,{...base('restore','document-restore'),document:'doc',customer:'c'});assert.equal(replay.document('c','doc').content,png);
 assert.deepEqual(replay.entries(),before);assert.throws(()=>BusinessLedger.restore('wrong',b.snapshot()),/BUSINESS_OWNER/);
});
test('malformed attachment, executable payload, duplicate identity and atomic rejection',()=>{
 const b=seed(),rev=b.revision;
 for(const patch of [{mime:'image/svg+xml'},{mime:'image/jpeg'},{content:'a'.repeat(16004)},{content:'not encoded!'},{name:'a\u202Eb'}]){
  assert.throws(()=>commit(b,{...doc,...patch}),/DOCUMENT_/);assert.equal(b.revision,rev);
 }
 assert.throws(()=>commit(b,doc,{...doc,id:'duplicate'}),/DOCUMENT_OWNER_OR_ID/);assert.equal(b.revision,rev);
 assert.equal(validateDocument(doc.name,doc.mime,png),68);
});
test('receipt and payment request distinct; no false receipt for disbursement or void; no customer leak',()=>{
 const b=seed(),rev=b.revision,r=receiptDocument(b,'c','pay');
 assert.equal(r.received,1000n);assert.match(r.qr.value,/RECEIPT REFERENCE.*10\.00/);
 assert.throws(()=>receiptDocument(b,'d','pay'),/DOCUMENT_ACCOUNT/);assert.throws(()=>receiptDocument(b,'c','open'),/RECEIPT_NOT_PAYMENT/);
 const p=paymentRequest(b,'c','l',date,1000n);assert.equal(p.received,false);assert.equal(p.payable,false);assert.match(p.qr.value,/DEMO REQUEST/);
 const upi=paymentRequest(b,'c','l',date,123456n,{vpa:'demo@invalid',name:'Synthetic'});
 assert.equal(upi.received,false);assert.match(upi.qr.value,/am=1234\.56/);assert.throws(()=>paymentRequest(b,'c','l',date,0n),/REQUEST_AMOUNT/);
 assert.throws(()=>paymentRequest(b,'c','l',date,1n,{vpa:'bad&am=0',name:'x'}),/REQUEST_PAYEE/);
 assert.equal(b.revision,rev);
 commit(b,{...base('void','finance'),event:{id:'void',date,kind:'void-payment',loan:'l',target:'pay',reason:'entry-error-no-funds-received'}});
 const voided=receiptDocument(b,'c','pay');assert.equal(voided.qr,null);assert.match(voided.body,/NOT A VALID RECEIPT/);
});
test('passbook part and unsigned note preserve ledger and exclude private notes',()=>{
 const b=seed(),rev=b.revision;
 assert.equal(passbookDraft(b,'c','l',date,date,'wallet').view.rows.length,1);
 assert.throws(()=>passbookDraft(b,'d','l',date,date),/DOCUMENT_ACCOUNT/);
 const n=noteDraft(b,'c','l',date);assert.equal(n.binding,false);assert.match(n.body,/45000\.00/);assert(!n.body.includes('private'));assert.equal(b.revision,rev);
});
test('date/duration estimates, exact legacy 30-day reference, leap day, compound and EMI comparison',()=>{
 const base={principal:'50000',rate:'2',period:'monthly'};
 assert.equal(interestEstimate({...base,count:'2'}).interest,200000n);
 assert.equal(interestEstimate({...base,method:'compound',count:'2'}).interest,202000n);
 assert.equal(interestEstimate({...base,mode:'dates',start:'2024-02-28',end:'2024-03-01'}).interest,6667n);
 assert.equal(interestEstimate({...base,period:'yearly',mode:'dates',start:'2024-02-28',end:'2024-03-01'}).days,2);
 assert.throws(()=>interestEstimate({...base,mode:'dates',start:'2026-02-29',end:date}),/DATE_RANGE/);
 assert.throws(()=>interestEstimate({...base,count:'1.5'}),/ESTIMATE_DURATION/);
 const flat=emiEstimate({...base,months:'12',method:'flat'}),reducing=emiEstimate({...base,months:'12',method:'reducing'});
 assert.equal(flat.totalInterest,1200000n);assert(reducing.totalInterest<flat.totalInterest);assert.equal(reducing.schedule.at(-1).balance,0n);
});
test('QR regression matches independently checked reference matrices',()=>{
 const samples=[["HELLO WORLD","da0177cc1883baf3f4c01e035287c3f40a1ff9fd4de39c844dfbbe39d0955455"],["VYAJ RECEIPT REFERENCE pay1 2026-12-05 INR 1500.00","543ad96a91c695cc90dd21b17393c409908cb796bbea73b63dae899674fd82ba"],["VYAJ DEMO REQUEST L1 INR 3000.00","e149b712915fec37d8f5b51a74cd533e94dcb4b0c2976eaecd2f47550902265c"],["xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx","3195394950de60b7d76cf8362bfa07ff3a1c03964036b75eb8b9ccd7ff93449f"]];assert.equal(samples.length,4);
 for(const [text,hash] of samples){const q=buildQrMatrix(text);assert.equal(createHash('sha256').update(JSON.stringify(q.grid.map(r=>Array.from(r)))).digest('hex'),hash);}
});
