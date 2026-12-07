import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyArchitecture} from '../../scripts/verify-architecture.mjs';

test('architecture boundaries, secret absence, default-deny rules, PWA & CSV guards pass', () => {
  const res = verifyArchitecture();
  assert.equal(res.ok, true, `Unexpected violations: ${res.violations.join(', ')}`);
  assert.ok(res.checkedFinanceFiles >= 8);
});
