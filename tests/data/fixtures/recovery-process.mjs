import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {AppLockController} from '../../../packages/security/src/app-lock.mjs';
import {openNodeFinancialService} from '../../../packages/data/src/node-financial-service.mjs';
import {SqliteCheckpointPort} from '../../../packages/data/src/sqlite-checkpoint-port.mjs';
import {CheckpointRecoveryJournal} from '../../../packages/data/src/recovery-journal.mjs';

export const demoEvent=(id,amount=12345678901234567n)=>({
  id,date:'2026-12-05',kind:'manual',
  entry:{id,date:'2026-12-05',postings:[
    {account:'cash',debit:amount,credit:0n},{account:'capital',debit:0n,credit:amount}
  ]}
});

export async function openDemoLedger(dir,bytes,owner='demo',stream='ledger'){
  const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
  const gate=new AppLockController({owner,verifyOwner:async()=>owner,verifyPin:async pin=>pin==='123456'});
  await gate.authenticate();
  const session=await gate.unlock('123456');
  const handle=openNodeFinancialService({
    ledgerPath:join(dir,'ledger.db'),journalPath:join(dir,'journal.db'),gate,owner,stream,key,session
  });
  return {...handle,gate,key,session,permit:anchor=>gate.authorizeCritical(session,'restore',anchor,'123456')};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {dir,hex,point,anchor}=JSON.parse(readFileSync(0,'utf8'));
  const db=await openDemoLedger(dir,Buffer.from(hex,'hex'));
  const points={
    'before-stage':[CheckpointRecoveryJournal,'stage',false],
    'after-stage':[CheckpointRecoveryJournal,'stage',true],
    'after-replace':[SqliteCheckpointPort,'replace',true],
    'after-resume-replace':[SqliteCheckpointPort,'replace',true],
    'after-confirm':[CheckpointRecoveryJournal,'confirm',true],
    'after-empty-write':[SqliteCheckpointPort,'initialize',true]
  };
  const [type,method,after]=points[point],original=type.prototype[method];
  type.prototype[method]=async function(...args){
    if(after)await original.apply(this,args);
    // चाचणीतील स्वतंत्र process इथेच थांबतो. फाइल बंद करण्याची संधी मिळत नाही.
    process.kill(process.pid,'SIGKILL');
  };
  if(point==='after-empty-write')await db.service.initialize();
  else if(point==='after-resume-replace'){
    const {pending}=await db.service.inspectRecovery();
    await db.service.resumeRecovery(pending.anchor,await db.permit(pending.anchor));
  }else await db.service.commit([demoEvent('payment')],0n,anchor);
  throw new Error('CRASH_POINT_NOT_REACHED');
}
