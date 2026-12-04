import {copyCheckpoint,copyLog,openCheckpoint,sealCheckpoint,checkpointAnchor} from './browser-checkpoint.mjs';
import {copyFinancialCommands} from './command-copy.mjs';
function anchorRequired(v){if(typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))throw new Error('ANCHOR_REQUIRED');return v;}
function id(v){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new RangeError('ID');return v;}
function sameLog(a,b){return a.length===b.length&&a.every((w,i)=>w===b[i]);}
// Trusted dependency boundary: port, restore आणि gate application composition root कडून.
export class FinancialCheckpointService{
  #port;#restore;#gate;#owner;#stream;#key;#session;#busy=false;
  constructor({port,restore,gate,owner,stream,key,session}){
    if(!port||!['load','initialize','replace'].every(k=>typeof port[k]==='function')||typeof restore!=='function'||typeof gate?.assert!=='function')throw new TypeError('DEPENDENCY');
    this.#port=port;this.#restore=restore;this.#gate=gate;this.#owner=id(owner);this.#stream=id(stream);this.#key=key;this.#session=session;this.#guard();
  }
  #guard(){this.#gate.assert(this.#session,this.#owner);}
  #replay(log){const ledger=this.#restore(copyLog(log));if(ledger.revision!==BigInt(log.length)||!sameLog(copyLog(ledger.snapshot()),log)||ledger.reconcile().ok!==true)throw new Error('FINANCIAL_REPLAY');return ledger;}
  async #run(work){this.#guard();if(this.#busy)throw new Error('SERVICE_BUSY');this.#busy=true;try{return await work();}finally{this.#busy=false;}}
  async #read(anchor){const row=copyCheckpoint(await this.#port.load(this.#owner,this.#stream));this.#guard();const state=await openCheckpoint(row,this.#owner,this.#stream,this.#key,anchorRequired(anchor));this.#guard();return {row,state,ledger:this.#replay(state.log)};}
  // Write सुरू झाल्यानंतर lock झाला तरी database commit रद्द करण्याची हमी नाही.
  #afterWrite(){try{this.#guard();}catch{throw new Error('SESSION_CHANGED_WRITE_MAY_HAVE_COMMITTED');}}
  initialize(){return this.#run(async()=>{this.#replay([]);const row=await sealCheckpoint(this.#owner,this.#stream,[],this.#key),anchor=await checkpointAnchor(row);this.#guard();await this.#port.initialize(row);this.#afterWrite();return Object.freeze({revision:0n,anchor});});}
  read(expectedAnchor){return this.#run(async()=>{const {state,ledger}=await this.#read(expectedAnchor);this.#guard();return Object.freeze({revision:ledger.revision,anchor:state.anchor,log:state.log});});}
  commit(events,expectedRevision,expectedAnchor){return this.#run(async()=>{
    // async read आधी caller चा payload detached ठेवा.
    if(!Array.isArray(events)||events.length<1||events.length>64||typeof expectedRevision!=='bigint'||expectedRevision<0n)throw new RangeError('COMMAND');
    const commands=copyFinancialCommands(events),{row,state,ledger}=await this.#read(expectedAnchor);
    const result=ledger.commit(commands,expectedRevision),next=copyLog(ledger.snapshot());
    if(!Number.isSafeInteger(result.posted)||result.posted<0||!Number.isSafeInteger(result.duplicates)||result.duplicates<0||result.posted+result.duplicates!==commands.length||next.length!==state.log.length+result.posted||result.revision!==BigInt(next.length)||!state.log.every((w,i)=>w===next[i]))throw new Error('NON_APPEND');
    this.#replay(next);this.#guard();if(result.posted===0)return Object.freeze({posted:0,duplicates:result.duplicates,revision:result.revision,anchor:state.anchor});
    const sealed=await sealCheckpoint(this.#owner,this.#stream,next,this.#key),anchor=await checkpointAnchor(sealed);this.#guard();await this.#port.replace(row,sealed);this.#afterWrite();return Object.freeze({posted:result.posted,duplicates:result.duplicates,revision:result.revision,anchor});
  });}
}
