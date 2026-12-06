#!/bin/sh
# Local synthetic release gates only. Never deploy, authenticate to production or install dependencies.
set -eu
cd "$(dirname "$0")/.."
export PATH="$PWD/node_modules/.bin:$PATH"
sh scripts/build-business-demo.sh
sh scripts/build-navigation-demo.sh
sh scripts/build-cloud-probe.sh
node scripts/verify-built-graph.mjs
node scripts/verify-built-graph.mjs cloud-probe
eslint packages tests
node --check apps/web/business-demo/main.mjs
node --check apps/web/business-demo/ledger-worker.mjs
node --check apps/web/business-demo/read-worker.mjs
node --check dist/business-demo/sw.js
node --check apps/web/business-demo/migration-review.mjs
node --check apps/web/cloud-probe/probe.mjs
node --check scripts/serve-local-demo.mjs
node --test tests/finance/*.test.mjs tests/data/*.test.mjs tests/customers/*.test.mjs tests/business/*.test.mjs tests/navigation/*.test.mjs tests/migration/*.test.mjs
node --test --test-concurrency=1 tests/browser/*.test.mjs
python tests/navigation/browser_test.py
# The test itself rejects non-loopback hosts and uses an explicit demo-only project.
: "${FIRESTORE_EMULATOR_HOST:?Start an isolated local Firestore emulator first}"
node --test tests/emulator/owner-probe.test.mjs
