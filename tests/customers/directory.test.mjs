import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CustomerDirectory,normalizeMobile} from '../../dist/customers/directory.js';
import {createSessionDirectory} from '../../packages/customers/src/session-directory.mjs';
import {OwnerSessionGate} from '../../packages/security/src/owner-session.mjs';
import {UnifiedLedger} from '../../dist/finance/unified.js';
import {parseRate} from '../../dist/finance/core.js';

const owner='demo-owner',date='2026-12-05';
const fields=(patch={})=>({name:'नमुना ग्राहक',mobile:'9876543210',jobType:'govt',companyDept:'नमुना विभाग',
  retirementDate:'2030-02-28',note:'पहिली नोंद',guarantorText:'जुनी नाव नोंद',extraGuarantorsText:'दुसरी नाव नोंद',...patch});
const base=(id,kind)=>({owner,id,date,kind});
const create=(id,target,role='customer',patch={})=>({...base(id,'create'),profile:{id:target,role,...fields(patch)}});
const edit=(id,target,patch={})=>({...base(id,'edit'),target,fields:fields(patch)});
const link=(id,customer='c1',guarantor='g1',kind='link')=>({...base(id,kind),customer,guarantor});
const book=()=>new CustomerDirectory(owner);
const seed=()=>{const d=book();d.commit([create('a','c1'),create('b','c2'),create('g','g1','guarantor')],0n);return d;};
test('Marathi profile, blank optional fields, and contact normalization',()=>{
  const d=book();d.commit([create('a','c1','customer',{name:'  नमुना ग्राहक  ',mobile:'+91 98765-43210',retirementDate:''})],0n);
  assert.equal(d.get('c1').name,'नमुना ग्राहक');assert.equal(d.get('c1').mobile,'9876543210');
  assert.equal(d.get('c1').retirementDate,'');assert.equal(d.revision,1n);
});
test('different people with same mobile stay separate; no implicit merge',()=>{
  const d=seed();assert.deepEqual(d.search({query:'9876543210'}).map(p=>p.id),['c1','c2','g1']);
  assert.deepEqual(d.search({query:'+91 98765 43210',role:'customer'}).map(p=>p.id),['c1','c2']);
});
test('job, role, name, department, legacy guarantor and partial mobile search',()=>{
  const d=seed();d.commit([edit('e','c2',{jobType:'private',name:'दुसरा नमुना'})],d.revision);
  assert.deepEqual(d.search({job:'private'}).map(p=>p.id),['c2']);
  assert.deepEqual(d.search({query:'दुसरा',role:'customer'}).map(p=>p.id),['c2']);
  assert.equal(d.search({query:'विभाग'}).length,3);
  assert.equal(d.search({query:'जुनी नाव'}).length,3);
  assert.equal(d.search({query:'76543'}).length,3);
  assert.throws(()=>d.search({job:'unknown'}),/PROFILE_FILTER/);
});
test('guarantor independent profile, explicit many-to-many links and history',()=>{
  const d=seed();d.commit([link('l1'),link('l2','c2')],d.revision);
  assert.deepEqual(d.customersFor('g1').map(p=>p.id),['c1','c2']);
  d.commit([edit('e','g1',{name:'नवीन जामीनदार'}),link('u','c1','g1','unlink')],d.revision);
  assert.deepEqual(d.linked('c1'),[]);assert.equal(d.linked('c2')[0].name,'नवीन जामीनदार');
  assert.equal(d.snapshot().log.length,7);
  assert.equal(d.get('c1').guarantorText,'जुनी नाव नोंद');
});
test('invalid link direction, missing person and repeat link fail atomically',()=>{
  const d=seed(),before=d.snapshot();
  for(const c of [link('x','g1','c1'),link('x','c1','missing'),link('x','c1','c1'),link('x','c1','g1','unlink')])
    assert.throws(()=>d.commit([c],d.revision),/PROFILE_LINK/);
  assert.throws(()=>d.commit([link('x'),link('y')],d.revision),/PROFILE_LINK_EXISTS/);
  assert.deepEqual(d.snapshot(),before);
});
test('edit preserves identity and history with no money/account fields allowed',()=>{
  const d=seed(),before=d.snapshot();
  assert.throws(()=>d.commit([edit('x','c1',{principal:45000})],d.revision),/PROFILE_FIELDS/);
  assert.throws(()=>d.commit([edit('x','c1',{role:'guarantor'})],d.revision),/PROFILE_FIELDS/);
  assert.deepEqual(d.snapshot(),before);
  d.commit([edit('x','c1',{note:'बदललेली नोंद'})],d.revision);
  assert.equal(d.get('c1').role,'customer');assert.equal(d.get('c1').id,'c1');
  assert(before.log.every((v,i)=>d.snapshot().log[i]===v));
});
test('idempotent retry, conflict, stale revision, atomic batch rollback',()=>{
  const d=book(),c=create('a','c1');
  assert.equal(d.commit([c,c],0n).duplicates,1);
  assert.equal(d.commit([c],0n).posted,0);
  assert.throws(()=>d.commit([create('a','c2')],1n),/PROFILE_ID_CONFLICT/);
  assert.throws(()=>d.commit([create('b','c2')],0n),/PROFILE_VERSION/);
  assert.throws(()=>d.commit([create('b','c2'),edit('e','missing')],1n),/PROFILE_UNKNOWN/);
  assert.equal(d.get('c2'),undefined);assert.equal(d.revision,1n);
});
test('owner tampering, unknown commands, duplicate identity and invalid dates denied',()=>{
  const d=book();
  for(const c of [{...create('a','c1'),owner:'other'}, {...create('a','c1'),date:'2026-02-29'},
    {...create('a','c1'),date:'2026-12-32'}, {...base('x','delete'),target:'c1'}])assert.throws(()=>d.commit([c],0n));
  assert.throws(()=>d.commit([create('a','c1'),create('b','c1','guarantor')],0n),/PROFILE_EXISTS/);
  assert.equal(d.revision,0n);
});
test('phone validation refuses truncation, nonstrings and invalid lengths',()=>{
  for(const v of ['919876543210','09876543210','+919876543210','98765 43210',''])assert.equal(normalizeMobile(v),v===''?'':'9876543210');
  for(const v of ['+449876543210','1239876543210','123456789','98765x43210',9876543210])assert.throws(()=>normalizeMobile(v),/PROFILE_MOBILE/);
});
test('leap days, text size and controls checked, multiline note retained',()=>{
  const d=book();
  for(const patch of [{name:''},{name:'  '},{name:'a'.repeat(201)},{note:'a'.repeat(4001)},{name:'a\u0000b'},{name:'a\u202Eb'},{retirementDate:'2030-02-29'},{jobType:'wrong'}])assert.throws(()=>d.commit([create('a','c1','customer',patch)],0n));
  d.commit([create('a','c1','customer',{retirementDate:'2032-02-29',note:'पहिली\nदुसरी'})],0n);
  assert.equal(d.get('c1').note,'पहिली\nदुसरी');
});
test('immutable replay and versioned owner-bound snapshot',()=>{
  const d=seed();d.commit([link('l')],d.revision);const s=d.snapshot(),r=CustomerDirectory.restore(owner,s);
  assert.deepEqual(r.search(),d.search());assert.deepEqual(r.linked('c1'),d.linked('c1'));assert.deepEqual(r.snapshot(),s);
  assert.throws(()=>s.log.push('bad'));assert.throws(()=>{r.get('c1').note='changed';});
  for(const bad of [{...s,version:2},{...s,owner:'other'},{...s,log:[...s.log,s.log[0]]},{...s,log:[s.log[0]+' ']},{...s,log:[s.log.at(-1)]}])assert.throws(()=>CustomerDirectory.restore(owner,bad));
});
test('prototype, getters, sparse arrays and overlong batch blocked without invoking getter',()=>{
  const d=book(),c=create('a','c1'),a=[c];let called=false;
  Object.defineProperty(c.profile,'name',{get(){called=true;return 'bad';},enumerable:true});
  assert.throws(()=>d.commit(a,0n));assert.equal(called,false);
  const sparse=new Array(2);sparse[1]=create('a','c1');assert.throws(()=>d.commit(sparse,0n));
  assert.throws(()=>d.commit(Array(65).fill(create('a','c1')),0n));
  const proto=Object.create({name:'bad'});assert.throws(()=>d.commit([proto],0n));
});
test('session gate denies wrong owner, locked and stale session access',()=>{
  let time=0;const gate=new OwnerSessionGate(owner,{clock:()=>time});const session=gate.unlock(owner);
  const svc=createSessionDirectory({owner,session,gate});svc.commit([create('a','c1')],0n);
  assert.equal(svc.get('c1').name,'नमुना ग्राहक');
  assert.throws(()=>createSessionDirectory({owner:'other',session,gate}),/SESSION_DENIED/);
  time=60000;assert.throws(()=>svc.search(),/SESSION_EXPIRED/);
  assert.throws(()=>svc.commit([create('b','c2')],1n),/SESSION_DENIED/);
  gate.unlock(owner);assert.throws(()=>svc.get('c1'),/SESSION_DENIED/);
});
test('profile edits cannot mutate actual principal, journal, locked months or financial totals',()=>{
  const l=new UnifiedLedger();
  l.commit([{id:'loan1',date,kind:'open-loan',loan:'loan-a',principal:6500000n,terms:{rate:parseRate('10'),period:'monthly',method:'reducing',flatBase:null,fixedMonthly:null},medium:'cash',compoundEnabled:false}],0n);
  const before=l.snapshot(),report=l.report(date,date);
  const d=seed();d.commit([edit('edit','c1',{name:'बदललेले नाव'}),link('link')],d.revision);
  assert.deepEqual(l.snapshot(),before);assert.deepEqual(l.report(date,date),report);
  assert.equal(l.loan('loan-a','2026-12').actualPrincipal,6500000n);
});
test('Roman Marathi phonetic search retains legacy smart search without merging profiles',()=>{
  const d=book();
  d.commit([create('a','c1','customer',{name:'किरण पाटील'}),create('b','c2','customer',{name:'विश्वास कदम'})],0n);
  assert.deepEqual(d.search({query:'Kiran Patil'}).map(p=>p.id),['c1']);
  assert.deepEqual(d.search({query:'Vishwas Kadam'}).map(p=>p.id),['c2']);
});
