import {statSync} from 'node:fs';
import {resolve} from 'node:path';
import {UnifiedLedger} from '../../../dist/finance/unified.js';
import {FinancialCheckpointService} from './financial-checkpoint-service.mjs';
import {CheckpointRecoveryJournal} from './recovery-journal.mjs';
import {SqliteCheckpointPort} from './sqlite-checkpoint-port.mjs';

// दोन्ही फाइलचे स्थान आणि मालकाची key विश्वासार्ह स्थानिक caller पुरवतो.
export function openNodeFinancialService({ledgerPath,journalPath,gate,owner,stream,key,session}) {
  gate.assert(session,owner);
  if(typeof gate.consumeCritical!=='function')throw new TypeError('RECOVERY_DEPENDENCY');
  if(typeof journalPath!=='string'||!journalPath||journalPath===':memory:'||journalPath.startsWith('file:'))throw new RangeError('JOURNAL_PATH');
  if(typeof ledgerPath==='string'&&resolve(ledgerPath)===resolve(journalPath))throw new RangeError('JOURNAL_PATH');
  const port=new SqliteCheckpointPort(ledgerPath);
  let journal;
  function close() {
    try{journal?.close();}finally{port.close();}
  }
  try {
    const stored=statSync(ledgerPath,{bigint:true});
    const existing=statSync(journalPath,{bigint:true,throwIfNoEntry:false});
    if(existing&&existing.dev===stored.dev&&existing.ino===stored.ino)throw new RangeError('JOURNAL_PATH');
    journal=new CheckpointRecoveryJournal(journalPath,owner,stream);
    const service=new FinancialCheckpointService({
      port,journal,restore:log=>UnifiedLedger.restore(log),gate,owner,stream,key,session
    });
    return Object.freeze({service,close});
  }catch(error){close();throw error;}
}
