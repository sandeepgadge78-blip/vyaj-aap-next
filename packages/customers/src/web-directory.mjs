import {CustomerDirectory} from '../../../dist/customers/directory.js';
import {FinancialCheckpointService} from '../../data/src/financial-checkpoint-service.mjs';
import {IndexedDbCheckpointPort} from '../../data/src/indexeddb-checkpoint.mjs';
import {IndexedDbRecoveryJournal} from '../../data/src/indexeddb-recovery-journal.mjs';

// Phase 05 चा पडताळलेला encrypted checkpoint protocol वापरतो, पण स्वतंत्र DB आणि stream.
const stream='customer-directory-v1';
export async function openWebCustomerDirectory({name,owner,key,gate,session}){
  if(typeof name!=='string'||!/^vyaj-demo-customers-[A-Za-z0-9_-]{1,60}$/.test(name))throw new Error('CUSTOMER_DB_NAME');
  let closed=false;
  const guard=()=>{if(closed)throw new Error('CUSTOMER_CLOSED');return gate.assert(session,owner);};
  guard();
  const port=await IndexedDbCheckpointPort.open(name);
  try{
    guard();
    const restore=log=>{
      const dir=CustomerDirectory.restore(owner,{version:1,owner,log});
      return {get revision(){return dir.revision;},snapshot:()=>dir.snapshot().log,
        commit:(events,revision)=>dir.commit(events,revision),reconcile:()=>dir.reconcile()};
    };
    const journal=new IndexedDbRecoveryJournal(port,owner,stream,restore);
    const scopedGate={assert:(token,id)=>{guard();return gate.assert(token,id);},
      consumeCritical:(token,permit,action,digest)=>{guard();return gate.consumeCritical(token,permit,action,digest);}};
    if(typeof gate.consumeCritical!=='function')throw new Error('CUSTOMER_RECOVERY_GATE');
    const checkpoint=new FinancialCheckpointService({port,journal,restore,gate:scopedGate,owner,stream,key,session});
    const active=guard;
    const run=(work)=>{active();return work();};
    async function readDirectory(anchor,select){
      active();
      const state=await checkpoint.read(anchor);
      const dir=CustomerDirectory.restore(owner,{version:1,owner,log:state.log});
      active();
      return Object.freeze({anchor:state.anchor,revision:state.revision,rows:select(dir)});
    }
    return Object.freeze({
      initialize:()=>run(()=>checkpoint.initialize()),
      enrollExistingEmpty:()=>run(()=>checkpoint.enrollExistingEmpty()),
      inspectRecovery:()=>run(()=>checkpoint.inspectRecovery()),
      resumeRecovery:(anchor,permit)=>run(()=>checkpoint.resumeRecovery(anchor,permit)),
      commit:(events,revision,anchor)=>run(()=>checkpoint.commit(events,revision,anchor)),
      search:(anchor,filters)=>readDirectory(anchor,d=>d.search(filters)),
      get:(anchor,id)=>readDirectory(anchor,d=>d.get(id)),
      linked:(anchor,id)=>readDirectory(anchor,d=>d.linked(id)),
      customersFor:(anchor,id)=>readDirectory(anchor,d=>d.customersFor(id)),
      close(){if(!closed){closed=true;port.close();}}
    });
  }catch(e){port.close();throw e;}
}
