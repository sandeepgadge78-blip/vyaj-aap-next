import {test} from 'node:test';
import assert from 'node:assert/strict';
import {UnifiedLedger} from '../../dist/finance/unified.js';
import {settlementQuote} from '../../dist/finance/settlement.js';

test('Phase 09 stress: 40 loans + 15 udhaari + rate change + convert + foreclosure + compound + lock reconcile identically on replay', () => {
  const ledger = new UnifiedLedger();
  const baseTerms = {rate: 20000n, period: 'monthly', method: 'reducing', flatBase: null, fixedMonthly: null};
  const batch = [];

  batch.push({
    id: 'cap_init',
    date: '2026-01-01',
    kind: 'manual',
    entry: {id: 'cap_init', date: '2026-01-01', postings: [{account: 'cash', debit: 500000000n, credit: 0n}, {account: 'capital', debit: 0n, credit: 500000000n}]}
  });

  for (let i = 1; i <= 40; i++) {
    batch.push({
      id: `op_${i}`,
      date: '2026-01-05',
      kind: 'open-loan',
      loan: `L${i}`,
      principal: BigInt(i * 100000),
      terms: baseTerms,
      medium: i % 2 === 0 ? 'upi' : 'cash',
      compoundEnabled: i % 5 === 0
    });
  }

  for (let u = 1; u <= 15; u++) {
    batch.push({
      id: `ud_op_${u}`,
      date: '2026-01-06',
      kind: 'udhaari',
      command: {id: `ud_op_${u}`, account: `U${u}`, date: '2026-01-06', kind: 'open', amount: 250000n, medium: 'cash'}
    });
  }

  // Month 1 assess + partial payments + conversion + future rate edit + manual reverse
  for (let i = 1; i <= 40; i++) {
    batch.push({id: `as1_${i}`, date: '2026-01-31', kind: 'assess', loan: `L${i}`});
  }
  batch.push({
    id: 'rate_chg_1',
    date: '2026-01-31',
    kind: 'terms',
    loan: 'L1',
    effectiveMonth: '2026-02',
    terms: {...baseTerms, rate: 15000n}
  });
  batch.push({
    id: 'ud_rep_1',
    date: '2026-02-02',
    kind: 'udhaari',
    command: {id: 'ud_rep_1', account: 'U1', date: '2026-02-02', kind: 'repay', amount: 50000n, medium: 'upi'}
  });
  batch.push({
    id: 'conv_u1',
    date: '2026-02-03',
    kind: 'convert-udhaari',
    udhaari: 'U1',
    loan: 'L_CONV_1',
    terms: baseTerms,
    compoundEnabled: false
  });
  batch.push({
    id: 'exp_tmp',
    date: '2026-02-05',
    kind: 'manual',
    entry: {id: 'exp_tmp', date: '2026-02-05', postings: [{account: 'expense', debit: 15000n, credit: 0n}, {account: 'cash', debit: 0n, credit: 15000n}]}
  });
  batch.push({id: 'rev_exp', date: '2026-02-06', kind: 'reverse-manual', target: 'exp_tmp'});

  // Pay dues on L5 (compoundEnabled) vs pay on L1
  const t0 = performance.now();
  for (let off = 0; off < batch.length; off += 48) {
    ledger.commit(batch.slice(off, off + 48), ledger.revision);
  }

  // Pay 2026-01 dues + assess 2026-02 + lock 2026-01
  const l1View = ledger.loan('L1', '2026-01');
  const l5View = ledger.loan('L5', '2026-01');
  ledger.commit([
    {
      id: 'pay_l1',
      date: '2026-02-10',
      kind: 'collect',
      loan: 'L1',
      effectiveMonth: null,
      command: {id: 'pay_l1', date: '2026-02-10', kind: 'payment', amount: l1View.due, medium: 'cash', split: {dues: [{month: '2026-01', amount: l1View.due}], principal: 0n}, advance: 0n}
    },
    {
      id: 'cmp_l5',
      date: '2026-02-10',
      kind: 'collect',
      loan: 'L5',
      effectiveMonth: '2026-02',
      command: {id: 'cmp_l5', date: '2026-02-10', kind: 'compound'}
    },
    {id: 'lock_jan', date: '2026-02-11', kind: 'lock', through: '2026-01'}
  ], ledger.revision);

  const sq = settlementQuote({
    month: ledger.loan('L1', '2026-02').month,
    startDate: '2026-01-05',
    asOf: '2026-02-15',
    paidCurrent: 0n,
    pastDue: 0n,
    lateFee: 0n,
    wallet: 0n,
    proration: 'assessed-month'
  });
  assert.ok(sq.proRata.payable > 0n);

  const replayed = UnifiedLedger.restore(ledger.snapshot());
  const elapsedMs = performance.now() - t0;
  assert.equal(replayed.reconcile().ok, true);
  assert.deepEqual(replayed.report('2026-01-01', '2026-12-31'), ledger.report('2026-01-01', '2026-12-31'));
  assert.equal(replayed.loan('L_CONV_1', '2026-02').actualPrincipal, 200000n);
  assert.equal(replayed.udhaari('U1').status, 'converted');
  assert.ok(replayed.loan('L5', '2026-02').actualPrincipal > l5View.actualPrincipal);
  assert.ok(elapsedMs < 3000, `Expected <3s replay, got ${elapsedMs}ms`);
});
