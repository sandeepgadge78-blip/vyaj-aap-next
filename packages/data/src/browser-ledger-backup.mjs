import {createLocalBackupVault} from '../../backup/src/local-backup-vault.mjs';
import {UnifiedLedger} from '../../../dist/finance/unified.js';
import {calendarDay} from '../../../dist/finance/core.js';
import {copyLog,checkpointAnchor,sealCheckpoint} from './browser-checkpoint.mjs';
import {recoveryRecord} from './indexeddb-recovery-journal.mjs';
import {inspectRecoveryCheckpoint} from './recovery-validation.mjs';
import {archiveApproval,openArchive,sealArchive} from '../../backup/src/browser-archive.mjs';

const businessDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const validAnchor=value=>typeof value==='string'&&value.length===64&&/^[0-9a-f]+$/.test(value);
const fields=['version','owner','stream','createdBusinessDate','status','headRevision','headAnchor','pendingAnchor','log'];

function validate(payload,owner,stream){
  if(!payload||Object.getPrototypeOf(payload)!==Object.prototype||
     Object.keys(payload).length!==fields.length||!fields.every(f=>Object.hasOwn(payload,f))||
     payload.version!==1||payload.owner!==owner||payload.stream!==stream)throw new Error('BACKUP_MANIFEST');
  const {status,headRevision,headAnchor,pendingAnchor,createdBusinessDate}=payload;
  calendarDay(createdBusinessDate);
  const log=copyLog(payload.log);
  if(!validAnchor(headAnchor)||!Number.isSafeInteger(headRevision)||headRevision<0||headRevision>log.length)
    throw new Error('BACKUP_WATERMARK');
  const count=log.length-headRevision;
  if(count===0){
    if(status!=='confirmed'||pendingAnchor!==null)throw new Error('BACKUP_WATERMARK');
  }else if(count>64||!['awaiting-write','candidate-observed'].includes(status)||
           !validAnchor(pendingAnchor)||pendingAnchor===headAnchor)throw new Error('BACKUP_WATERMARK');
  const headLog=count?log.slice(0,headRevision):log;
  const balance=wires=>UnifiedLedger.restore(wires).report('1900-01-01','2199-12-31').netLiquid;
  const confirmedLiquidPaise=balance(headLog);
  const summary=Object.freeze({owner,stream,createdBusinessDate,status,confirmedEvents:headRevision,pendingEvents:count,
    confirmedLiquidPaise,afterPendingLiquidPaise:count?balance(log):confirmedLiquidPaise});
  return {log,headLog,summary};
}

async function storedState(port,owner,stream,key){
  const {row,entry}=await port.snapshot(owner,stream);
  if(!row)throw new Error('CHECKPOINT_MISSING');
  const journal=recoveryRecord(entry);
  const {status,log}=await inspectRecoveryCheckpoint(journal,row,owner,stream,key);
  return {status,log,headRevision:journal.head.revision,headAnchor:journal.head.anchor,
    pendingAnchor:journal.pending?.anchor??null};
}

async function restoreRows(owner,stream,key,{log,headLog,summary}){
  const base=await sealCheckpoint(owner,stream,headLog,key);
  const head={revision:base.revision,anchor:await checkpointAnchor(base)};
  let pending=null;
  if(summary.pendingEvents){
    const row=await sealCheckpoint(owner,stream,log,key);
    pending={row,anchor:await checkpointAnchor(row)};
  }
  return {row:summary.status==='candidate-observed'?pending.row:base,journal:{version:1,head,pending}};
}

// प्रत्येक export एका owner आणि stream चा आहे. Recovery key आणि login माहिती फाइलमध्ये जात नाही.
export function createBrowserLedgerBackup({name,port,owner,stream,key,gate,session}){
  const guard=()=>gate.assert(session,owner);
  async function snapshot(){
    guard();
    const state=await storedState(port,owner,stream,key);
    guard();
    return {version:1,owner,stream,createdBusinessDate:businessDay.format(new Date()),...state};
  }
  const vault=createLocalBackupVault({name,owner,stream,gate,session,snapshot,seal:async(payload,secret)=>{
    validate(payload,owner,stream);
    return sealArchive(payload,secret);
  },verify:async(file,secret)=>{
    const {payload,fingerprint}=await openArchive(file,secret,owner,stream);
    const {summary,log}=validate(payload,owner,stream);
    return {summary,fingerprint,log};
  }});
  return Object.freeze({
    vault,
    async prepareExport(secret){
      const payload=await snapshot();
      const {summary}=validate(payload,owner,stream);
      const {file,fingerprint}=await sealArchive(payload,secret);
      const digest=await archiveApproval('export',name,owner,stream,fingerprint);
      guard();
      return Object.freeze({summary,digest,download(permit){
        gate.consumeCritical(session,permit,'export',digest);
        return file;
      }});
    },
    async previewRestore(file,secret){
      guard();
      const {payload,fingerprint}=await openArchive(file,secret,owner,stream);
      guard();
      const validated=validate(payload,owner,stream);
      const target=await restoreRows(owner,stream,key,validated);
      const digest=await archiveApproval('restore',name,owner,stream,fingerprint,
        [target.journal.head.anchor,target.journal.pending?.anchor??null]);
      const {summary}=validated;
      guard();
      return Object.freeze({summary,digest,async apply(permit){
        // निर्णय घेण्याआधी destination आणि session पुन्हा तपासले जातात.
        guard();
        await port.installSnapshot(target.row,target.journal,()=>gate.consumeCritical(session,permit,'restore',digest));
        // transaction पूर्ण झाल्यावर उत्तर हरवू शकते. अशावेळी ledger ची सद्यस्थिती तपासा.
        try{
          guard();
          const saved=await storedState(port,owner,stream,key);
          if(saved.status!==summary.status||saved.headAnchor!==target.journal.head.anchor||
             saved.pendingAnchor!==(target.journal.pending?.anchor??null))throw new Error('RESTORE_READBACK');
          guard();
          return Object.freeze({status:saved.status,headAnchor:saved.headAnchor,pendingAnchor:saved.pendingAnchor});
        }catch(cause){throw new Error('RESTORE_COMMITTED_RECHECK',{cause});}
      }});
    }
  });
}
