// Dedicated, short-lived read-only worker. No key, credential, database or write adapter.
import {BusinessLedger} from './packages/accounts/src/business-ledger.mjs';
import {guardianAudit,guardianQuality} from './packages/guardian/src/diagnostics.mjs';
import {ledgerHashProof,matchesLedgerProof} from './packages/data/src/ledger-hash-chain.mjs';
import {masterXlsx,activityXlsx,annualXlsx,cashbookXlsx} from './packages/accounts/src/report-xlsx.mjs';
self.onmessage=async ({data})=>{
 try{
  let result;
  if(data.kind==='integrity'){
   const {owner,log,asOf,expected,expectedRevision}=data.payload,b=BusinessLedger.restore(owner,log);
   const audit=guardianAudit(b,owner),quality=guardianQuality(b,asOf);
   if(!audit.ok||!quality.ok)throw Error('LEDGER_INTEGRITY');
   const proof=await ledgerHashProof(owner,'business-integrated-v1',b.snapshot(),b.entries());
   let comparison=null,comparedRevision=null;
   if(expected){
    comparedRevision=expectedRevision??proof.revision;
    if(!Number.isSafeInteger(comparedRevision)||comparedRevision<0||comparedRevision>proof.revision)throw Error('CHAIN_REVISION');
    const prefix=comparedRevision===proof.revision?b:BusinessLedger.restore(owner,log.slice(0,comparedRevision));
    const prior=prefix===b?proof:await ledgerHashProof(owner,'business-integrated-v1',prefix.snapshot(),prefix.entries());
    comparison=matchesLedgerProof(prior,expected);
   }else if(expectedRevision!==null&&expectedRevision!==undefined)throw Error('CHAIN_TRUSTED_HEAD');
   result={proof,comparison,comparedRevision};
  }else if(data.kind==='xlsx'){
   const {type,args}=data.payload;const fn={master:masterXlsx,activity:activityXlsx,annual:annualXlsx,cashbook:cashbookXlsx}[type];
   if(!Object.hasOwn({master:1,activity:1,annual:1,cashbook:1},type))throw Error('WORKER_KIND');
   result=fn(...args);
  }else throw Error('WORKER_KIND');
  self.postMessage({ok:true,result});
 }catch{self.postMessage({ok:false});}
};
