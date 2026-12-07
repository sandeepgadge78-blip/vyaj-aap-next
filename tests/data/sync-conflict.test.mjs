import {test} from 'node:test';
import assert from 'node:assert/strict';
import {UnifiedLedger} from '../../dist/finance/unified.js';
import {resolveSyncConflict} from '../../packages/sync/src/conflict-resolver.mjs';

function makeWires(events){
  const l=new UnifiedLedger();
  l.commit(events,0n);
  return l.snapshot();
}
const ev=(id,amount=100n,date='2026-12-05')=>({
  id,date,kind:'manual',
  entry:{id,date,postings:[{account:'cash',debit:amount,credit:0n},{account:'capital',debit:0n,credit:amount}]}
});

test('sync conflict resolver handles matching, local-ahead, remote-ahead and rewind',()=>{
  const [a,b]=makeWires([ev('a',100n),ev('b',200n)]);
  const [,c]=makeWires([ev('a',100n),ev('c',300n)]);
  assert.equal(resolveSyncConflict({localLog:[a],remoteLog:[a],confirmedCount:1}).action,'none');
  const la=resolveSyncConflict({localLog:[a,b],remoteLog:[a],confirmedCount:1});
  assert.equal(la.action,'push-local-suffix');
  assert.deepEqual(la.pendingToPush,[b]);
  const ra=resolveSyncConflict({localLog:[a],remoteLog:[a,c],confirmedCount:1});
  assert.equal(ra.action,'adopt-remote');
  assert.deepEqual(ra.adoptedEvents,[c]);
  const rw=resolveSyncConflict({localLog:[a,b],remoteLog:[a],confirmedCount:2});
  assert.equal(rw.action,'blocked-rewind');
  assert.equal(rw.requiresUserReview,true);
});

test('blocks same-ID conflict, closed month violation and proposes non-auto rebase for disjoint multi-device edits',()=>{
  const baseEv=ev('base',500n,'2026-11-05');
  const [base,localSame]=makeWires([baseEv,ev('tx1',100n,'2026-12-05')]);
  const [,remoteDiff]=makeWires([baseEv,ev('tx1',250n,'2026-12-05')]);
  const conflict=resolveSyncConflict({localLog:[base,localSame],remoteLog:[base,remoteDiff],confirmedCount:1});
  assert.equal(conflict.action,'blocked-id-conflict');
  assert.deepEqual(conflict.conflictingIds,['tx1']);

  const [,novLate]=makeWires([baseEv,ev('nov-late',100n,'2026-11-20')]);
  const closed=resolveSyncConflict({localLog:[base],remoteLog:[base,novLate],confirmedCount:1,closedMonths:['2026-11']});
  assert.equal(closed.action,'blocked-closed-month');

  const [,remoteDisjoint]=makeWires([baseEv,ev('pc1',200n,'2026-12-05')]);
  const [,localDisjoint]=makeWires([baseEv,ev('mob1',100n,'2026-12-06')]);
  const rebase=resolveSyncConflict({localLog:[base,localDisjoint],remoteLog:[base,remoteDisjoint],confirmedCount:1});
  assert.equal(rebase.action,'rebase-proposal');
  assert.equal(rebase.requiresUserReview,true);
  assert.equal(rebase.autoApplied,false);
  assert.deepEqual(rebase.candidateLog,[base,remoteDisjoint,localDisjoint]);
});
