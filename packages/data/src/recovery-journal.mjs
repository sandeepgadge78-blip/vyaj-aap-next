import {DatabaseSync} from 'node:sqlite';
import {copyCheckpoint,openCheckpoint,checkReplacement} from './browser-checkpoint.mjs';
import {UnifiedLedger} from '../../../dist/finance/unified.js';
function id(v){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new RangeError('ID');return v;}
function anchor(v){if(typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))throw new Error('JOURNAL_FORMAT');return v;}
function revision(v){if(!Number.isSafeInteger(v)||v<0||v>2000)throw new Error('JOURNAL_FORMAT');return v;}
async function checked(row,owner,stream,key,expected){
  const r=copyCheckpoint(row),state=await openCheckpoint(r,owner,stream,key,expected);
  const ledger=UnifiedLedger.restore(state.log);
  if(ledger.revision!==BigInt(r.revision)||ledger.reconcile().ok!==true)throw new Error('FINANCIAL_REPLAY');
  return {row:r,log:state.log,anchor:state.anchor};
}
// स्वतंत्र synthetic recovery journal. ही file स्वतंत्रपणे विश्वासार्ह ठेवणे caller ची जबाबदारी आहे.
export class CheckpointRecoveryJournal{
  #db;#owner;#stream;#closed=false;
  constructor(path,owner,stream){
    this.#owner=id(owner);this.#stream=id(stream);
    if(typeof path!=='string'||!path||path===':memory:')throw new RangeError('DURABLE_PATH');
    this.#db=new DatabaseSync(path);
    try{
      this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
      this.#db.exec('BEGIN IMMEDIATE');
      const v=this.#db.prepare('PRAGMA user_version').get().user_version;
      if(v===0){
        if(this.#db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").get().n!==0)throw new Error('UNKNOWN_SCHEMA');
        this.#db.exec(`CREATE TABLE recovery_heads(owner TEXT NOT NULL,stream TEXT NOT NULL,rev INTEGER NOT NULL CHECK(rev BETWEEN 0 AND 2000),anchor TEXT NOT NULL CHECK(length(anchor)=64),next_rev INTEGER,next_anchor TEXT,next_nonce BLOB,next_cipher BLOB,PRIMARY KEY(owner,stream),CHECK((next_rev IS NULL AND next_anchor IS NULL AND next_nonce IS NULL AND next_cipher IS NULL) OR (next_rev IS NOT NULL AND next_anchor IS NOT NULL AND next_nonce IS NOT NULL AND next_cipher IS NOT NULL AND next_rev BETWEEN rev+1 AND min(rev+64,2000) AND length(next_anchor)=64 AND length(next_nonce)=12 AND length(next_cipher) BETWEEN 18 AND 8388624))) STRICT; PRAGMA user_version=1;`);
      }else if(v!==1)throw new Error('SCHEMA_VERSION');
      this.#db.prepare('SELECT owner,stream,rev,anchor,next_rev,next_anchor,next_nonce,next_cipher FROM recovery_heads LIMIT 0').all();this.#db.exec('COMMIT');
    }catch(e){try{this.#db.exec('ROLLBACK');}finally{this.#db.close();this.#closed=true;}throw e;}
  }
  #open(){if(this.#closed)throw new Error('JOURNAL_CLOSED');}
  #read(){
    this.#open();const r=this.#db.prepare('SELECT rev,anchor,next_rev,next_anchor,next_nonce,next_cipher FROM recovery_heads WHERE owner=? AND stream=? AND (next_cipher IS NULL OR length(next_cipher)<=8388624)').get(this.#owner,this.#stream);
    if(!r)throw new Error('JOURNAL_MISSING');
    const head=Object.freeze({revision:revision(r.rev),anchor:anchor(r.anchor)});
    if(r.next_rev===null){if([r.next_anchor,r.next_nonce,r.next_cipher].some(v=>v!==null))throw new Error('JOURNAL_FORMAT');return {head,pending:null};}
    const next=revision(r.next_rev);if(next<=head.revision||next-head.revision>64)throw new Error('JOURNAL_FORMAT');
    return {head,pending:{anchor:anchor(r.next_anchor),row:copyCheckpoint({version:1,owner:this.#owner,stream:this.#stream,revision:next,nonce:r.next_nonce,ciphertext:r.next_cipher})}};
  }
  isEnrolled(){
    this.#open();
    return Boolean(this.#db.prepare('SELECT 1 FROM recovery_heads WHERE owner=? AND stream=?').get(this.#owner,this.#stream));
  }
  async enroll(empty,key,beforeWrite){
    this.#open();const a=await checked(empty,this.#owner,this.#stream,key);if(a.row.revision!==0)throw new Error('INITIAL_REVISION');this.#open();
    beforeWrite?.();
    const result=this.#db.prepare('INSERT INTO recovery_heads(owner,stream,rev,anchor) VALUES(?,?,0,?) ON CONFLICT(owner,stream) DO NOTHING').run(this.#owner,this.#stream,a.anchor);
    if(result.changes!==1)throw new Error('JOURNAL_EXISTS');return Object.freeze({revision:0,anchor:a.anchor});
  }
  async stage(previous,next,key,beforeWrite){
    const {head,pending}=this.#read();if(pending)throw new Error('RECOVERY_PENDING');
    const a=await checked(previous,this.#owner,this.#stream,key,head.anchor);
    const b=await checked(checkReplacement(a.row,next),this.#owner,this.#stream,key);
    if(a.row.revision!==head.revision||b.row.revision-a.row.revision>64||!a.log.every((wire,i)=>wire===b.log[i]))throw new Error('NON_APPEND');
    this.#open();beforeWrite?.();
    const result=this.#db.prepare('UPDATE recovery_heads SET next_rev=?,next_anchor=?,next_nonce=?,next_cipher=? WHERE owner=? AND stream=? AND rev=? AND anchor=? AND next_rev IS NULL').run(b.row.revision,b.anchor,b.row.nonce,b.row.ciphertext,this.#owner,this.#stream,head.revision,head.anchor);
    if(result.changes!==1)throw new Error('JOURNAL_CONFLICT');return Object.freeze({revision:b.row.revision,anchor:b.anchor});
  }
  async #inspect(observed,key){
    const {head,pending}=this.#read();if(observed===null)throw new Error('CHECKPOINT_MISSING');
    const a=await checked(observed,this.#owner,this.#stream,key);
    if(pending){
      const b=await checked(pending.row,this.#owner,this.#stream,key,pending.anchor);
      if(a.anchor===pending.anchor&&a.row.revision===b.row.revision)return {head,pending,status:'candidate-observed'};
      if(a.anchor===head.anchor&&a.row.revision===head.revision&&a.log.every((w,i)=>w===b.log[i]))return {head,pending,status:'awaiting-write'};
    }else if(a.anchor===head.anchor&&a.row.revision===head.revision)return {head,pending,status:'confirmed'};
    throw new Error('RECOVERY_CONFLICT');
  }
  async inspect(observed,key){
    const s=await this.#inspect(observed,key);this.#open();return Object.freeze({status:s.status,head:s.head,pending:s.pending?Object.freeze({revision:s.pending.row.revision,anchor:s.pending.anchor}):null,candidate:s.status==='awaiting-write'?copyCheckpoint(s.pending.row):null});
  }
  // फक्त verified observed checkpoint चा anchor पुढे न्या; financial DB बदलत नाही.
  async confirm(observed,key,beforeWrite){
    const s=await this.#inspect(observed,key);if(s.status!=='candidate-observed')throw new Error('CANDIDATE_NOT_OBSERVED');
    const p=s.pending;this.#open();beforeWrite?.();
    const result=this.#db.prepare('UPDATE recovery_heads SET rev=next_rev,anchor=next_anchor,next_rev=NULL,next_anchor=NULL,next_nonce=NULL,next_cipher=NULL WHERE owner=? AND stream=? AND rev=? AND anchor=? AND next_rev=? AND next_anchor=? AND next_nonce=? AND next_cipher=?').run(this.#owner,this.#stream,s.head.revision,s.head.anchor,p.row.revision,p.anchor,p.row.nonce,p.row.ciphertext);
    if(result.changes!==1)throw new Error('JOURNAL_CONFLICT');return Object.freeze({revision:p.row.revision,anchor:p.anchor});
  }
  close(){if(!this.#closed){this.#closed=true;this.#db.close();}}
}
