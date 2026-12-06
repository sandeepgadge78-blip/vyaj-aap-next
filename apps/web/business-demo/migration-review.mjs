import {reviewLegacyArchive} from './packages/migration/src/legacy-review.mjs';
import {formatPaise} from './packages/accounts/src/business-views.mjs';
const $=id=>document.getElementById(id);
let generation=0,busy=false;
function clear(){
 generation++;busy=false;$('review-form').reset();$('result').replaceChildren();$('status').textContent='Review cleared.';$('review').disabled=false;
}
$('clear').addEventListener('click',clear);
window.addEventListener('pagehide',clear);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')clear();});
$('review-form').addEventListener('submit',async event=>{
 event.preventDefault();if(busy)return;busy=true;const token=++generation;
 $('review').disabled=true;$('result').replaceChildren();$('status').textContent='Verifying locally…';
 const file=$('archive').files[0],passkey=$('passkey').value,owner=$('owner').value;
 $('passkey').value='';$('archive').value='';
 try{
  const r=await reviewLegacyArchive(file,passkey,owner);
  if(token!==generation||document.visibilityState!=='visible')return;
  const lines=[r.partial?'PARTIAL cache image — do not use for migration':'Format 3 account image — additional independent source evidence required',
   'Encrypted file fingerprint: '+r.fileFingerprint,...Object.entries(r.counts).map(([k,v])=>k+': '+v),
   ...Object.entries(r.recordedSums).map(([k,v])=>k+': ₹'+formatPaise(BigInt(v))),
   'Recorded sums only, including closed/deleted rows; not verified actual outstanding balances.',
   'Audit log, offline queue and source provenance NOT verified. Import disabled.'];
  for(const line of lines){const p=document.createElement('p');p.textContent=line;$('result').append(p);}
  $('status').textContent='Review complete. No data changed.';
 }catch{if(token===generation)$('status').textContent='Review stopped: invalid file, owner, passkey or unsupported records.';}
 finally{if(token===generation){busy=false;$('review').disabled=false;}}
});
