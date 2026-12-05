import {createBrowserLedgerBackup} from './browser-ledger-backup.mjs';
import {UnifiedLedger} from '../../../dist/finance/unified.js';
import {FinancialCheckpointService} from './financial-checkpoint-service.mjs';
import {IndexedDbCheckpointPort} from './indexeddb-checkpoint.mjs';
import {IndexedDbRecoveryJournal} from './indexeddb-recovery-journal.mjs';
// Demo composition: वास्तविक auth, key custody आणि trusted anchor caller कडे.
export async function openWebFinancialService({name,gate,owner,stream,key,session}){
  gate.assert(session,owner);
  const port=await IndexedDbCheckpointPort.open(name);
  try{
    const journal=new IndexedDbRecoveryJournal(port,owner,stream);
    // जुन्या session ने सामान्य व्यवहार करता येतात. Recovery साठी App Lock ची परवानगी लागते.
    const recoveryGate=typeof gate.consumeCritical==='function'?gate:{
      assert:(token,id)=>gate.assert(token,id),
      consumeCritical(){throw new Error('CRITICAL_DENIED');}
    };
    const service=new FinancialCheckpointService({port,journal,restore:UnifiedLedger.restore,gate:recoveryGate,owner,stream,key,session});
    const backup=createBrowserLedgerBackup({name,port,owner,stream,key,gate:recoveryGate,session});
    return Object.freeze({service,backup,close:()=>{backup.vault.close();port.close();}});
  }catch(e){port.close();throw e;}
}
