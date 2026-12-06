import {copyCheckpoint,sameCheckpoint} from './browser-checkpoint.mjs';
import {LEGACY_CHECKPOINT} from './indexeddb-checkpoint.mjs';
import {checkedAppend,checkedCheckpoint,classifyRecovery,recoveryId} from './recovery-validation.mjs';

function validAnchor(value){return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);}
function hasFields(value,names){
  return value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype&&
    Object.keys(value).length===names.length&&names.every(name=>Object.hasOwn(value,name));
}
export function recoveryRecord(entry){
  if(entry===undefined)throw new Error('JOURNAL_MISSING');
  const head=entry?.head;
  if(!hasFields(entry,['version','head','pending'])||entry.version!==1||!hasFields(head,['revision','anchor'])||
     !Number.isSafeInteger(head.revision)||head.revision<0||head.revision>2000||
     !validAnchor(head.anchor))throw new Error('JOURNAL_FORMAT');
  if(entry.pending!==null){
    const pending=entry.pending;
    if(!hasFields(pending,['row','anchor'])||!validAnchor(pending.anchor))throw new Error('JOURNAL_FORMAT');
    const row=copyCheckpoint(pending.row);
    if(row.revision<=head.revision||row.revision-head.revision>64)throw new Error('JOURNAL_FORMAT');
  }
  return entry;
}
function sameHead(a,b){return a.revision===b.revision&&a.anchor===b.anchor;}
function checkpointHead(checked){return {revision:checked.row.revision,anchor:checked.anchor};}

export class IndexedDbRecoveryJournal {
  #port;#owner;#stream;#restore;
  constructor(port,owner,stream,restore){
    this.#port=port;this.#owner=recoveryId(owner);this.#stream=recoveryId(stream);
    if(restore!==undefined&&typeof restore!=='function')throw new Error('RECOVERY_RESTORE');
    this.#restore=restore;
  }
  #read(){return this.#port.readJournal(this.#owner,this.#stream);}
  async isEnrolled(){return (await this.#read())!==undefined;}

  async enroll(empty,key,beforeWrite){
    const checked=await checkedCheckpoint(empty,this.#owner,this.#stream,key,undefined,this.#restore);
    if(checked.row.revision!==0)throw new Error('INITIAL_REVISION');
    const head=checkpointHead(checked);
    await this.#port.updateJournal(checked.row,entry=>{
      if(entry!==undefined)throw new Error('JOURNAL_EXISTS');
      return {version:1,head,pending:null};
    },beforeWrite);
    return head;
  }

  async enrollLegacy(row,key,trustedAnchor,beforeWrite){
    if(!validAnchor(trustedAnchor))throw new Error('ANCHOR_REQUIRED');
    const checked=await checkedCheckpoint(row,this.#owner,this.#stream,key,trustedAnchor,this.#restore);
    const head=checkpointHead(checked);
    await this.#port.updateJournal(checked.row,entry=>{
      if(entry===LEGACY_CHECKPOINT)return {version:1,head,pending:null};
      const current=recoveryRecord(entry);
      if(current.pending||!sameHead(current.head,head))throw new Error('JOURNAL_CONFLICT');
      return current;
    },beforeWrite);
    return head;
  }

  async stage(previous,next,key,beforeWrite){
    const old=copyCheckpoint(previous),nextRow=copyCheckpoint(next);
    const initial=recoveryRecord(await this.#read());
    if(initial.pending)throw new Error('RECOVERY_PENDING');
    const candidate=await checkedAppend(initial.head,old,nextRow,this.#owner,this.#stream,key,this.#restore);
    await this.#port.updateJournal(old,entry=>{
      const current=recoveryRecord(entry);
      if(current.pending||!sameHead(current.head,initial.head))throw new Error('JOURNAL_CONFLICT');
      return {...current,pending:{row:candidate.row,anchor:candidate.anchor}};
    },beforeWrite);
    return checkpointHead(candidate);
  }

  async inspect(observed,key){
    const entry=await this.#read();
    if(entry===LEGACY_CHECKPOINT){
      await checkedCheckpoint(observed,this.#owner,this.#stream,key,undefined,this.#restore);
      return {status:'legacy',head:null,pending:null,candidate:null};
    }
    const current=recoveryRecord(entry);
    const status=await classifyRecovery(current,observed,this.#owner,this.#stream,key,this.#restore);
    const {head,pending}=current;
    return {status,head,pending:pending&&checkpointHead(pending),
      candidate:status==='awaiting-write'?copyCheckpoint(pending.row):null};
  }

  async confirm(observed,key,beforeWrite){
    const row=copyCheckpoint(observed);
    const current=recoveryRecord(await this.#read());
    const status=await classifyRecovery(current,row,this.#owner,this.#stream,key,this.#restore);
    if(status!=='candidate-observed')throw new Error('CANDIDATE_NOT_OBSERVED');
    const head=checkpointHead(current.pending);
    await this.#port.updateJournal(row,entry=>{
      const latest=recoveryRecord(entry);
      if(!sameHead(latest.head,current.head)||latest.pending?.anchor!==head.anchor||
         !sameCheckpoint(latest.pending.row,row))throw new Error('JOURNAL_CONFLICT');
      return {version:1,head,pending:null};
    },beforeWrite);
    return head;
  }
}
