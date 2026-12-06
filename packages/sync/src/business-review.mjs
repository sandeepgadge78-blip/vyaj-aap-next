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
// Compare identity-level records, not only totals: equal aggregate values can mask omissions.
function compareRecords(left,right){
 const a=new Map(left),b=new Map(right);let missing=0,added=0,changed=0;
 for(const [k,v] of a){if(!b.has(k))missing++;else if(b.get(k)!==v)changed++;}
 for(const k of b.keys())if(!a.has(k))added++;
 return Object.freeze({missing,added,changed});
}
const serialize=v=>JSON.stringify(v,(_k,x)=>typeof x==='bigint'?x.toString():x);
function detail(b,month){
 const journal=new Map(),wires=b.snapshot();
 for(const e of b.entries()){
  const ym=e.date.slice(0,7);
  if(!journal.has(ym))journal.set(ym,[]);
  journal.get(ym).push(e);
 }
 const rows=(items,key)=>items.map(x=>[x[key],serialize(x)]);
 return {accounts:rows(b.accounts(month),'id'),profiles:rows(b.profiles({}),'id'),promises:rows(b.promises(),'id'),
  months:[...journal].map(([ym,entries])=>[ym,serialize(entries)]),
  events:b.history().map((e,i)=>[e.id,wires[i]])};
}
export function reconcileBusinessRecords(current,archive){
 const month=[current.history().at(-1)?.date??'1900-01-01',archive.history().at(-1)?.date??'1900-01-01'].sort().at(-1).slice(0,7);
 const a=detail(current,month),b=detail(archive,month);
 const groups=Object.freeze(Object.fromEntries(Object.keys(a).map(k=>[k,compareRecords(a[k],b[k])])));
 return Object.freeze({month,groups,exact:Object.values(groups).every(x=>x.missing===0&&x.added===0&&x.changed===0)});
}
export function reviewBusinessArchive(current,archive,headRevision,status){
 if(!Number.isSafeInteger(headRevision)||headRevision<0||headRevision>Number(archive.revision)||!['confirmed','awaiting-write','candidate-observed'].includes(status)||(status==='confirmed')!==(headRevision===Number(archive.revision)))throw Error('ARCHIVE_STATUS');
 const local=current.snapshot(),remote=archive.snapshot(),plan=planPrefixSync(local,remote,local.length);
 const relationship=plan.status==='remote-rewind'?'older-prefix':plan.status==='local-ahead'?'older-prefix':plan.status==='remote-ahead'?'archive-ahead':plan.status;
 return Object.freeze({relationship,shared:plan.shared,current:totals(current),archive:totals(archive),archiveConfirmed:headRevision,archivePending:remote.length-headRevision,archiveStatus:status,
  records:reconcileBusinessRecords(current,archive),sourceProvenanceVerified:false,mayAcknowledge:false,mayApply:false,mayOverwrite:false});
}
