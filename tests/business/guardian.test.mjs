import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BusinessLedger} from '../../packages/accounts/src/business-ledger.mjs';
import {guardianAudit,guardianCompare} from '../../packages/guardian/src/diagnostics.mjs';
import {presentationPreferences,saveDemoPreferences,loadDemoPreferences} from '../../packages/accounts/src/preferences.mjs';
import {parseRate} from '../../dist/finance/core.js';
test('presentation preferences safe whitelist, round trip, rejection and unavailable storage',()=>{
 let raw=null;const storage={getItem:()=>raw,setItem:(_k,v)=>{raw=v;}};
 const p=presentationPreferences({theme:'light',density:'compact'}),widgets=[...p.widgets].reverse().map((w,i)=>({...w,visible:i!==0}));
 assert(saveDemoPreferences(storage,{...p,widgets}));assert.deepEqual(loadDemoPreferences(storage),presentationPreferences({...p,widgets}));
 assert.throws(()=>presentationPreferences({...p,pin:'123456'}),/PREFERENCES_FIELDS/);
 assert.throws(()=>presentationPreferences({...p,widgets:[...widgets.slice(0,4),widgets[0]]}),/DASH_WIDGETS/);
 assert.throws(()=>presentationPreferences({theme:'arbitrary'}),/PREFERENCES_VALUE/);
 raw='{"theme":"light","owner":"private"}';assert.equal(loadDemoPreferences(storage).theme,'dark');
 assert.equal(saveDemoPreferences({setItem(){throw Error();}},p),false);
 assert.equal(loadDemoPreferences({getItem(){throw Error();}}).density,'standard');
});
test('Guardian replays journal, redacts identity, compares exact history and never writes',()=>{
 const owner='demo',date='2026-12-05',b=new BusinessLedger(owner),base=(id,kind)=>({owner,id,date,kind});
 b.commit([{...base('p','profile'),event:{owner,id:'p',date,kind:'create',profile:{id:'c',role:'customer',name:'private name',mobile:'0000000001',jobType:'',companyDept:'',retirementDate:'',note:'private note',guarantorText:'',extraGuarantorsText:''}}},
 {...base('o','open-account'),customer:'c',label:'private loan',event:{id:'o',date,kind:'open-loan',loan:'l',principal:4500000n,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:false}},
 {...base('a','finance'),event:{id:'a',date,kind:'assess',loan:'l'}}],0n);
 const log=b.snapshot(),audit=guardianAudit(b,owner);assert(audit.ok);assert.equal(audit.revision,3n);assert.equal(audit.journal.debit,audit.journal.credit);assert.equal(audit.journal.cashNet,-4500000n);
 assert(!JSON.stringify(audit,(_k,v)=>typeof v==='bigint'?String(v):v).includes('private'));
 const v=guardianCompare(b,'2026-12-04',date);assert.equal(v.before.accounts,0);assert.equal(v.delta.principal,4500000n);assert.equal(v.delta.due,450000n);assert.equal(v.delta.cashNet,-4500000n);
 assert.throws(()=>guardianCompare(b,date,'2026-12-04'),/GUARDIAN_DATE_ORDER/);assert.throws(()=>guardianAudit(b,'other'),/BUSINESS_OWNER/);
 assert.deepEqual(b.snapshot(),log);
});
