import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewLegacyArchive} from '../../packages/migration/src/legacy-review.mjs';
import {owner,secret,payload,blob,legacyEnvelope} from './legacy-fixture.mjs';
test('legacy format 3 independently encrypted fixture: exact paise, IDs, missing original values and no import',async()=>{
 const file=blob(payload(),{imageDigest:true}),r=await reviewLegacyArchive(file,secret,owner);
 assert.deepEqual(r.counts,{borrowers:2,udhaari:1,cashbook:2,documents:1,statements:1,payments:1,promises:1,udPayments:1,closed:1,deleted:1,missingOriginal:1,missingOpening:1,unsupportedSchema:1});
 assert.equal(r.recordedSums.currentPrincipal,'4510026');assert.equal(r.recordedSums.knownOriginalPrincipal,'5000000');
 assert.equal(r.recordedSums.udhaariPaid,'10010');assert.equal(r.recordedSums.cashIn,'12025');assert.equal(r.imageDigestVerified,true);
 assert.equal(r.mayImport,false);assert.equal(r.auditLogCoverageVerified,false);assert.equal(r.offlineQueueCoverageVerified,false);assert.equal(r.sourceProvenanceVerified,false);
 assert.match(r.fileFingerprint,/^[a-f0-9]{64}$/);assert(!JSON.stringify(r).includes('Synthetic test name'));
});
test('partial local image remains explicitly partial; no guaranteed audit/outbox',async()=>{
 const d=payload();delete d.format;delete d.documents;delete d.statements;d.partial=true;
 const r=await reviewLegacyArchive(blob(d),secret,owner);
 assert.equal(r.partial,true);assert.equal(r.format,null);assert.equal(r.mayImport,false);assert.equal(r.imageDigestVerified,false);
});
test('wrong password, owner, envelope version, tampered authenticated bytes and mismatched SHA fail closed',async()=>{
 const d=payload(),file=blob(d);
 await assert.rejects(reviewLegacyArchive(file,'incorrect',owner),/LEGACY_DECRYPT/);
 await assert.rejects(reviewLegacyArchive(file,secret,'other-owner'),/LEGACY_OWNER/);
 await assert.rejects(reviewLegacyArchive(blob(d,{badHash:true}),secret,owner),/LEGACY_SHA/);
 const e=legacyEnvelope(d);await assert.rejects(reviewLegacyArchive(new Blob([JSON.stringify({...e,v:12})]),secret,owner),/LEGACY_ENVELOPE/);
 const c=Buffer.from(e.data,'base64');c[0]^=1;await assert.rejects(reviewLegacyArchive(new Blob([JSON.stringify({...e,data:c.toString('base64')})]),secret,owner),/LEGACY_DECRYPT/);
});
test('rejects duplicate records/history, missing monetary fields, unsafe precision, orphan docs and malformed metadata',async()=>{
 for(const [mutation,error] of [
  [d=>d.borrowers.push(d.borrowers[0]),/BORROWER_ID/],
  [d=>d.borrowers[0].paymentHistory.push({id:'p1'}),/PAYMENT_HISTORY_ID/],
  [d=>delete d.borrowers[0].principal,/LEGACY_MONEY/],
  [d=>{d.borrowers[0].principal=1.001;},/MONEY_FORMAT/],
  [d=>{d.borrowers[0].principal=Number.MAX_SAFE_INTEGER;},/LEGACY_MONEY/],
  [d=>{d.documents[0].borrowerId='missing';},/DOCUMENT_REFERENCE/],
  [d=>{d.settings=[];},/LEGACY_METADATA/],
  [d=>{d.format=4;},/LEGACY_FORMAT/]
 ]){const d=payload();mutation(d);await assert.rejects(reviewLegacyArchive(blob(d),secret,owner),error);}
});
