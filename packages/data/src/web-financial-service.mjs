import {UnifiedLedger} from '../../../dist/finance/unified.js';
import {FinancialCheckpointService} from './financial-checkpoint-service.mjs';
import {IndexedDbCheckpointPort} from './indexeddb-checkpoint.mjs';
// Demo composition: वास्तविक auth, key custody आणि trusted anchor caller कडे.
export async function openWebFinancialService({name,gate,owner,stream,key,session}){
  gate.assert(session,owner);
  const port=await IndexedDbCheckpointPort.open(name);
  try{
    const service=new FinancialCheckpointService({port,restore:log=>UnifiedLedger.restore(log),gate,owner,stream,key,session});
    return Object.freeze({service,close:()=>port.close()});
  }catch(e){port.close();throw e;}
}
