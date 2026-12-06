// Read-only conflict and migration rehearsal. No remote write, receipt or acknowledgement.
import {planPrefixSync} from './prefix-plan.mjs';
import {guardianQuality} from '../../guardian/src/diagnostics.mjs';
const sum=(rows,key)=>rows.reduce((n,r)=>n+(r[key]??0n),0n);
function totals(b){
 const day=b.history().at(-1)?.date??'1900-01-01',accounts=b.accounts(day.slice(0,7)),profiles=b.profiles({});
 const journal=b.report('1900-01-01',day);
 const quality=guardianQuality(b,day);
 if(!quality.ok||journal.trialDebit!==journal.trialCredit)throw Error('ARCHIVE_RECONCILIATION');
 return Object.freeze({revision:b.revision,accounts:accounts.length,customers:profiles.filter(p=>p.role==='customer').length,guarantors:profiles.filter(p=>p.role==='guarantor').length,
  principal:sum(accounts.filter(a=>a.type==='loan'),'principal'),due:sum(accounts,'due'),wallet:sum(accounts,'wallet'),udhaari:sum(accounts.filter(a=>a.type==='udhaari'),'principal'),
  cashNet:journal.liquidIn-journal.liquidOut,promises:b.promises().length,documents:profiles.filter(p=>p.role==='customer').reduce((n,p)=>n+b.documents(p.id).length+b.documents(p.id,{removed:true}).length,0),
  journalEntries:quality.checkedEntries,balanced:true});
}
export function reviewBusinessArchive(current,archive,headRevision,status){
 if(!Number.isSafeInteger(headRevision)||headRevision<0||headRevision>Number(archive.revision)||!['confirmed','awaiting-write','candidate-observed'].includes(status)||(status==='confirmed')!==(headRevision===Number(archive.revision)))throw Error('ARCHIVE_STATUS');
 const local=current.snapshot(),remote=archive.snapshot(),plan=planPrefixSync(local,remote,local.length);
 const relationship=plan.status==='remote-rewind'?'older-prefix':plan.status==='local-ahead'?'older-prefix':plan.status==='remote-ahead'?'archive-ahead':plan.status;
 return Object.freeze({relationship,shared:plan.shared,current:totals(current),archive:totals(archive),archiveConfirmed:headRevision,archivePending:remote.length-headRevision,archiveStatus:status,
  sourceProvenanceVerified:false,mayAcknowledge:false,mayApply:false,mayOverwrite:false});
}
