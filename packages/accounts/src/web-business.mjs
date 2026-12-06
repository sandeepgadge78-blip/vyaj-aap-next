import {reviewBusinessArchive} from '../../sync/src/business-review.mjs';
import {masterXlsx,activityXlsx,annualXlsx,cashbookXlsx} from './report-xlsx.mjs';
import {reconcileBank} from './bank-reconciliation.mjs';
import {portfolioReview,reviewPaymentDraft,universalSearch} from '../../intelligence/src/readonly-tools.mjs';
import {guardianAudit,guardianCompare,guardianQuality} from '../../guardian/src/diagnostics.mjs';
import {masterMonthlyReport,masterMonthlyCsv,scopedMonthlyReport,annualJournalReport} from './master-report.mjs';
import {receiptDocument,paymentRequest,noteDraft,passbookDraft} from './document-workflows.mjs';
import {notificationCentre,messageQueue,dailyClosingSummary} from './notifications.mjs';
import {dashboardView} from './dashboard.mjs';
import {BusinessLedger} from './business-ledger.mjs';
import {dayView,monthNotes,passbook,receiptPreview,receiptCorrectionPreview,reminderPreview,activityView,activityCsv,activityExplorer} from './business-views.mjs';
import {FinancialCheckpointService} from '../../data/src/financial-checkpoint-service.mjs';
import {IndexedDbCheckpointPort} from '../../data/src/indexeddb-checkpoint.mjs';
import {IndexedDbRecoveryJournal} from '../../data/src/indexeddb-recovery-journal.mjs';
import {copyFinancialCommands} from '../../data/src/command-copy.mjs';
import {createLocalBackupVault} from '../../backup/src/local-backup-vault.mjs';
import {calendarDay} from '../../../dist/finance/core.js';
import {archiveApproval,sealArchive,openArchive} from '../../backup/src/browser-archive.mjs';
import {checkpointAnchor,sealCheckpoint} from '../../data/src/browser-checkpoint.mjs';
import {recoveryRecord} from '../../data/src/indexeddb-recovery-journal.mjs';
import {inspectRecoveryCheckpoint} from '../../data/src/recovery-validation.mjs';

const stream='business-integrated-v1';
const businessDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
function checkedArchive(payload,owner,restore){
 const fields=['version','owner','stream','status','headRevision','log'];
 if(!payload||Object.getPrototypeOf(payload)!==Object.prototype||payload.owner!==owner||payload.stream!==stream||
    !((payload.version===1&&Object.keys(payload).length===6)||(payload.version===2&&Object.keys(payload).length===7&&Object.hasOwn(payload,'createdBusinessDate')))||
    !fields.every(k=>Object.hasOwn(payload,k))||!['confirmed','awaiting-write','candidate-observed'].includes(payload.status)||
    !Number.isSafeInteger(payload.headRevision)||payload.headRevision<0||!Array.isArray(payload.log)||payload.headRevision>payload.log.length)throw new Error('BUSINESS_BACKUP');
 if(payload.version===2)calendarDay(payload.createdBusinessDate);
 const pendingCount=payload.log.length-payload.headRevision,all=restore(payload.log);
 if(pendingCount>64||(payload.status==='confirmed')!==(pendingCount===0))throw new Error('BUSINESS_BACKUP');
 restore(payload.log.slice(0,payload.headRevision));
 return {all,pendingCount,summary:Object.freeze({owner,stream,createdBusinessDate:payload.createdBusinessDate??null,status:payload.status,confirmedEvents:payload.headRevision,pendingEvents:pendingCount})};
}
function action(c){
  if(c.kind==='business-profile')return 'business-settings';
  if(c.kind==='cashbook-correction')return 'reversal';
  if(c.kind==='convert-account'||c.kind==='settle-account')return 'settlement';
  if(c.kind==='recycle-account'||c.kind==='document-remove')return 'delete';
  if(c.kind==='restore-account'||c.kind==='reopen-account'||c.kind==='document-restore')return 'restore';
  if(c.kind==='close-account'||c.kind==='finance'&&c.event?.kind==='lock')return 'month-close';
  if(c.kind==='finance'&&['reverse-manual','void-payment'].includes(c.event?.kind))return 'reversal';
  return null;
}
function critical(commands){
  const actions=new Set(commands.map(action).filter(Boolean));
  if(actions.size>1)throw new Error('BUSINESS_CRITICAL_MIXED');
  return [...actions][0]??null;
}
const sha=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v,(_k,x)=>typeof x==='bigint'?{$bigint:x.toString()}:x)))),b=>b.toString(16).padStart(2,'0')).join('');
export async function openWebBusiness({name,owner,key,gate,session}){
  if(typeof name!=='string'||!/^vyaj-demo-business-[A-Za-z0-9_-]{1,60}$/.test(name)||typeof gate?.consumeCritical!=='function')throw new Error('BUSINESS_CONFIG');
  let closed=false,readModel=null;const vaults=new Set();
  const guard=()=>{if(closed)throw new Error('BUSINESS_CLOSED');try{return gate.assert(session,owner);}catch(e){readModel=null;throw e;}};guard();
  const port=await IndexedDbCheckpointPort.open(name);
  try{
    guard();const restore=log=>BusinessLedger.restore(owner,log);
    const journal=new IndexedDbRecoveryJournal(port,owner,stream,restore);
    const scopedGate={assert:(s,o)=>{guard();return gate.assert(s,o);},consumeCritical:(...args)=>{guard();return gate.consumeCritical(...args);}};
    const service=new FinancialCheckpointService({port,journal,restore,gate:scopedGate,owner,stream,key,session});
    // Local read-model cache is session scoped and keyed by the independently checked head.
    // Always verify stored row/recovery state first; a cache hit must never hide a cross-tab change.
    async function read(anchor,select){
      guard();let state;try{state=await service.read(anchor);guard();}catch(e){readModel=null;throw e;}
      if(!readModel||readModel.anchor!==state.anchor)readModel={anchor:state.anchor,ledger:restore(state.log)};
      const data=select(readModel.ledger);guard();return Object.freeze({revision:state.revision,anchor:state.anchor,data});
    }
    async function backupPayload(expectedHeadAnchor,dated=false){
      guard();const {row,entry}=await port.snapshot(owner,stream);
      const record=recoveryRecord(entry);if(record.head.anchor!==expectedHeadAnchor)throw new Error('ANCHOR_CONFLICT');
      const state=await inspectRecoveryCheckpoint(record,row,owner,stream,key,restore);guard();
      return {version:dated?2:1,owner,stream,status:state.status,headRevision:record.head.revision,log:state.log,...(dated?{createdBusinessDate:businessDay.format(new Date())}:{})};
    }
    return Object.freeze({
      // trusted composition root only; never accept a head read from the same database as external proof.
      async projection(anchor){guard();const state=await service.read(anchor);guard();return Object.freeze({revision:state.revision,anchor:state.anchor,log:state.log});},
      openVault(getTrustedAnchor){
        guard();if(typeof getTrustedAnchor!=='function'||vaults.size)throw new Error('BUSINESS_VAULT_CONFIG');
        const vault=createLocalBackupVault({name,owner,stream,gate:scopedGate,session,autoPromoteMonthly:false,captureMonthEnd:true,
          snapshot:async()=>backupPayload(await getTrustedAnchor(),true),
          seal:async(payload,secret)=>{checkedArchive(payload,owner,restore);return sealArchive(payload,secret);},
          verify:async(file,secret)=>{const {payload,fingerprint}=await openArchive(file,secret,owner,stream);const {summary}=checkedArchive(payload,owner,restore);guard();return {summary,fingerprint,log:payload.log};}});
        vaults.add(vault);
        // Permanent finalization & cleanup deliberately unavailable: closure/independent destination proof pending.
        return Object.freeze({prepareSchedule:vault.prepareSchedule,stop:vault.stop,prepareConfigureRetention:vault.prepareConfigureRetention,
          prepareSaveCopy:vault.prepareSaveCopy,listEntries:vault.listEntries,status:vault.status,prepareDownload:vault.prepareDownload,
          prepareDriveUpload:vault.prepareDriveUpload,driveUploadStatus:vault.driveUploadStatus,weeklyReadbackStatus:vault.weeklyReadbackStatus,snoozeWeeklyReadback:vault.snoozeWeeklyReadback,
          async reviewReadback(time,secret,device,drive,month){
            if(typeof month!=='string'||!/^\d{4}-\d{2}$/.test(month))throw Error('VAULT_MONTH');
            calendarDay(month+'-01');const [y,m]=month.split('-').map(Number),end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
            const proof=await vault.reviewReadback(time,secret,device,drive);guard();
            const current=restore(proof.currentLog),archive=restore(proof.log),prefix=current.viewAt(end).snapshot();
            const lockedThrough=current.history().filter(c=>c.kind==='finance'&&c.event.kind==='lock').at(-1)?.event.through??null;
            const monthEnd=proof.summary.createdBusinessDate===end&&archive.snapshot().length===prefix.length&&archive.snapshot().every((x,i)=>x===prefix[i]);
            return Object.freeze({fingerprint:proof.fingerprint,archiveDate:proof.summary.createdBusinessDate,month,end,lockedThrough,
              monthEnd,monthLocked:lockedThrough!==null&&lockedThrough>=month,deviceBytesMatched:proof.deviceBytesMatched,driveBytesMatched:proof.driveBytesMatched,
              exactHead:proof.exactHead,pending:proof.summary.pendingEvents,currentPending:proof.currentPending,
              sourceProvenanceVerified:false,permanentEligible:false,cleanupEligible:false});
          }});
      },
      initialize(){guard();return service.initialize();},enrollExistingEmpty(){guard();return service.enrollExistingEmpty();},
      inspectRecovery(){guard();return service.inspectRecovery();},resumeRecovery(anchor,permit){guard();return service.resumeRecovery(anchor,permit);},
      async prepareCommit(events,revision,anchor){
        guard();const commands=copyFinancialCommands(events),required=critical(commands);
        const state=await service.read(anchor);const b=restore(state.log);b.commit(commands,revision);
        const digest=await sha(['business-command-v1',name,owner,anchor,revision,commands]);guard();
        return Object.freeze({digest,action:required,async commit(permit){
          guard();if(required)gate.consumeCritical(session,permit,required,digest);
          return service.commit(commands,revision,anchor);
        }});
      },
      bankReconciliation:(a,options)=>read(a,b=>reconcileBank(b,options)),
      async prepareXlsx(anchor,kind,options){
        const state=await read(anchor,b=>{
          if(kind==='master')return masterXlsx(options.scope?scopedMonthlyReport(b,options.month,options.asOf,options.scope):masterMonthlyReport(b,options.month,options.asOf));
          if(kind==='activity')return activityXlsx(activityExplorer(b,options).filtered);
          if(kind==='annual')return annualXlsx(annualJournalReport(b,options.year,options.asOf));
          if(kind==='cashbook')return cashbookXlsx(b.viewAt(options.to).report(options.from,options.to),options.from,options.to);
          if(kind==='passbook')return activityXlsx(passbook(b.viewAt(options.to),options.account,options.from,options.to,{part:options.part}));
          if(kind==='custom')return activityXlsx(activityView(b.viewAt(options.to),options.from,options.to));
          throw Error('REPORT_KIND');
        });
        const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await state.data.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
        const digest=await sha(['business-xlsx-v1',name,owner,anchor,kind,fingerprint]);guard();
        return Object.freeze({digest,download(permit){guard();gate.consumeCritical(session,permit,'export',digest);return state.data;}});
      },
      masterReport:(a,month,asOf)=>read(a,b=>masterMonthlyReport(b,month,asOf)),
      scopedReport:(a,month,asOf,scope)=>read(a,b=>scopedMonthlyReport(b,month,asOf,scope)),
      annualReport:(a,year,asOf)=>read(a,b=>annualJournalReport(b,year,asOf)),
      async prepareScopedCsv(anchor,month,asOf,scope){
        const state=await read(anchor,b=>masterMonthlyCsv(scopedMonthlyReport(b,month,asOf,scope)));
        const digest=await sha(['business-scoped-csv-v1',name,owner,anchor,state.data]);guard();
        return Object.freeze({digest,download(permit){guard();gate.consumeCritical(session,permit,'export',digest);return new Blob([state.data],{type:'text/csv;charset=utf-8'});}});
      },
      async prepareMasterCsv(anchor,month,asOf){
        const state=await read(anchor,b=>masterMonthlyCsv(masterMonthlyReport(b,month,asOf)));
        const digest=await sha(['business-master-csv-v1',name,owner,anchor,state.data]);guard();
        return Object.freeze({digest,download(permit){guard();gate.consumeCritical(session,permit,'export',digest);return new Blob([state.data],{type:'text/csv;charset=utf-8'});}});
      },
      businessProfile:a=>read(a,b=>b.businessProfile()),
      cashbookEntries:a=>read(a,b=>b.cashbookEntries()),
      activityExplorer:(a,filters)=>read(a,b=>activityExplorer(b,filters)),
      documents:(a,customer,filters)=>read(a,b=>b.documents(customer,filters)),
      document:(a,customer,id)=>read(a,b=>b.document(customer,id)),
      receiptDocument:(a,customer,id)=>read(a,b=>receiptDocument(b,customer,id)),
      paymentRequest:(a,customer,id,date,amount)=>read(a,b=>paymentRequest(b,customer,id,date,amount)),
      noteDraft:(a,customer,id,date)=>read(a,b=>noteDraft(b,customer,id,date)),
      passbookDraft:(a,customer,id,from,to,part)=>read(a,b=>passbookDraft(b,customer,id,from,to,part)),
      notificationCentre:(a,filters)=>read(a,b=>notificationCentre(b,filters)),
      messageQueue:(a,filters)=>read(a,b=>messageQueue(b,filters)),
      dailyClosing:(a,date)=>read(a,b=>dailyClosingSummary(b,date)),
      async recoveryDiagnostics(expectedAnchor){
        guard();if(typeof expectedAnchor!=='string'||! /^[a-f0-9]{64}$/.test(expectedAnchor))throw Error('ANCHOR_REQUIRED');
        const {status,head,pending}=await service.inspectRecovery();guard();
        if(!head||head.anchor!==expectedAnchor)throw Error('ANCHOR_CONFLICT');
        const pendingEvents=pending?pending.revision-head.revision:0;
        return Object.freeze({status,confirmedRevision:head.revision,pendingEvents,cloudSyncVerified:false});
      },
      universalSearch:(a,asOf,query)=>read(a,b=>universalSearch(b,asOf,query)),
      portfolioReview:(a,asOf,options)=>read(a,b=>portfolioReview(b,asOf,options)),
      smartDraft:(a,source,input)=>read(a,()=>reviewPaymentDraft(source,input)),
      guardianQuality:(a,asOf)=>read(a,b=>guardianQuality(b,asOf)),
      guardianAudit:a=>read(a,b=>guardianAudit(b,owner)),
      guardianCompare:(a,baseline,asOf)=>read(a,b=>guardianCompare(b,baseline,asOf)),
      dashboard:(a,filters)=>read(a,b=>dashboardView(b,filters)),
      accounts:(a,ym,f)=>read(a,b=>b.accounts(ym,f)),profiles:(a,f)=>read(a,b=>b.profiles(f)),customer360:(a,id,ym)=>read(a,b=>b.customer360(id,ym)),
      promises:(a,f)=>read(a,b=>b.promises(f)),day:(a,d,f)=>read(a,b=>dayView(b,d,f)),month:(a,ym)=>read(a,b=>monthNotes(b,ym)),
      passbook:(a,id,from,to,f)=>read(a,b=>passbook(b,id,from,to,f)),receipt:(a,id)=>read(a,b=>receiptPreview(b,id)),
      settlement:(a,id,date)=>read(a,b=>b.settlement(id,date)),
      correctionPreview:(a,id)=>read(a,b=>receiptCorrectionPreview(b,id)),
      reminders:(a,d)=>read(a,b=>reminderPreview(b,d)),report:(a,from,to)=>read(a,b=>b.report(from,to)),
      async prepareActivityCsv(anchor,filters){
        const state=await read(anchor,b=>activityCsv(activityExplorer(b,filters).filtered));
        const digest=await sha(['business-activity-csv-v1',name,owner,anchor,state.data]);guard();
        return Object.freeze({digest,download(permit){guard();gate.consumeCritical(session,permit,'export',digest);return new Blob([state.data],{type:'text/csv;charset=utf-8'});}});
      },
      async prepareCsv(anchor,from,to,filters){
        const state=await read(anchor,b=>activityCsv(activityView(b,from,to,filters)));
        const digest=await sha(['business-csv-v1',name,owner,anchor,state.data]);guard();
        return Object.freeze({digest,download(permit){guard();gate.consumeCritical(session,permit,'export',digest);return new Blob([state.data],{type:'text/csv;charset=utf-8'});}});
      },
      async prepareBackup(secret,expectedHeadAnchor){
        const payload=await backupPayload(expectedHeadAnchor);
        const {file,fingerprint}=await sealArchive(payload,secret);
        const digest=await archiveApproval('export',name,owner,stream,fingerprint);guard();
        return Object.freeze({digest,fingerprint,revision:payload.log.length,pending:payload.log.length-payload.headRevision,
          download(permit){guard();gate.consumeCritical(session,permit,'export',digest);return file;}});
      },
      async reviewArchive(anchor,file,secret){
        guard();const state=await service.read(anchor);guard();
        const {payload,fingerprint}=await openArchive(file,secret,owner,stream);guard();
        const {all}=checkedArchive(payload,owner,restore);
        const result=reviewBusinessArchive(restore(state.log),all,payload.headRevision,payload.status);guard();
        return Object.freeze({...result,fingerprint});
      },
      async previewRestore(file,secret){
        guard();const {payload,fingerprint}=await openArchive(file,secret,owner,stream);guard();
        const {all,pendingCount}=checkedArchive(payload,owner,restore);
        const headLog=payload.log.slice(0,payload.headRevision);restore(headLog);
        const base=await sealCheckpoint(owner,stream,headLog,key),head={revision:base.revision,anchor:await checkpointAnchor(base)};
        let pending=null;
        if(pendingCount){const row=await sealCheckpoint(owner,stream,payload.log,key);pending={row,anchor:await checkpointAnchor(row)};}
        const target=payload.status==='candidate-observed'?pending.row:base;
        const digest=await archiveApproval('restore',name,owner,stream,fingerprint,[head.anchor,pending?.anchor??null]);guard();
        return Object.freeze({digest,revision:all.revision,pending:pendingCount,summary:all.reconcile(),async apply(permit){
          guard();await port.installSnapshot(target,{version:1,head,pending},()=>{guard();gate.consumeCritical(session,permit,'restore',digest);});
          guard();const check=await port.snapshot(owner,stream),result=await inspectRecoveryCheckpoint(recoveryRecord(check.entry),check.row,owner,stream,key,restore);
          if(result.status!==payload.status||result.log.length!==payload.log.length||!result.log.every((w,i)=>w===payload.log[i]))throw new Error('BUSINESS_RESTORE_READBACK');
          guard();return Object.freeze({anchor:head.anchor,pendingAnchor:pending?.anchor??null,status:result.status});
        }});
      },
      close(){if(!closed){closed=true;readModel=null;for(const vault of vaults)vault.close();vaults.clear();port.close();}}
    });
  }catch(e){port.close();throw e;}
}
