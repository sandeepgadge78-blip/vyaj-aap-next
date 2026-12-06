import {copyLog} from '../../data/src/browser-checkpoint.mjs';
// Remote log हा untrusted observation आहे; ही योजना ACK किंवा financial validation नाही.
export function planPrefixSync(localLog,remoteLog,confirmedCount=0){
  const local=copyLog(localLog),remote=copyLog(remoteLog);
  if(!Number.isSafeInteger(confirmedCount)||confirmedCount<0||confirmedCount>local.length)throw new RangeError('CONFIRMED_COUNT');
  let shared=0;while(shared<Math.min(local.length,remote.length)&&local[shared]===remote[shared])shared++;
  let status;
  if(shared<Math.min(local.length,remote.length))status='conflict';
  else if(remote.length<confirmedCount)status='remote-rewind';
  else if(local.length===remote.length)status='matching';
  else if(remote.length<local.length)status='local-ahead';
  else status='remote-ahead';
  return Object.freeze({status,shared,confirmedCount,pending:Object.freeze(local.slice(confirmedCount)),localSuffix:Object.freeze(local.slice(shared)),remoteSuffix:Object.freeze(remote.slice(shared)),mayAcknowledge:false,mayOverwrite:false});
}
