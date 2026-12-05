import {copyCheckpoint,openCheckpoint,checkReplacement} from './browser-checkpoint.mjs';
import {UnifiedLedger} from '../../../dist/finance/unified.js';

export function recoveryId(value){
  if(typeof value!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value))throw new RangeError('ID');
  return value;
}

export async function checkedCheckpoint(row,owner,stream,key,expected){
  const copy=copyCheckpoint(row);
  const {log,anchor}=await openCheckpoint(copy,owner,stream,key,expected);
  const ledger=UnifiedLedger.restore(log);
  if(ledger.revision!==BigInt(copy.revision)||ledger.reconcile().ok!==true)throw new Error('FINANCIAL_REPLAY');
  return {row:copy,log,anchor};
}

export async function checkedAppend(head,previous,next,owner,stream,key){
  const old=await checkedCheckpoint(previous,owner,stream,key,head.anchor);
  const candidate=await checkedCheckpoint(checkReplacement(old.row,next),owner,stream,key);
  if(old.row.revision!==head.revision||candidate.row.revision-old.row.revision>64||
     !old.log.every((wire,i)=>wire===candidate.log[i]))throw new Error('NON_APPEND');
  return candidate;
}

export async function inspectRecoveryCheckpoint({head,pending},observed,owner,stream,key){
  if(observed===null)throw new Error('CHECKPOINT_MISSING');
  const current=await checkedCheckpoint(observed,owner,stream,key);
  if(pending){
    const candidate=await checkedCheckpoint(pending.row,owner,stream,key,pending.anchor);
    if(current.anchor===pending.anchor&&current.row.revision===candidate.row.revision)return {status:'candidate-observed',log:candidate.log};
    if(current.anchor===head.anchor&&current.row.revision===head.revision&&
       current.log.every((wire,i)=>wire===candidate.log[i]))return {status:'awaiting-write',log:candidate.log};
  }else if(current.anchor===head.anchor&&current.row.revision===head.revision)return {status:'confirmed',log:current.log};
  throw new Error('RECOVERY_CONFLICT');
}

export async function classifyRecovery(record,observed,owner,stream,key){
  return (await inspectRecoveryCheckpoint(record,observed,owner,stream,key)).status;
}
