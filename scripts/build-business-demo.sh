#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tsc -p tsconfig.finance.json
tsc -p tsconfig.customers.json
mkdir -p dist/business-demo/dist/finance dist/business-demo/dist/customers dist/business-demo/packages/accounts/src dist/business-demo/packages/data/src dist/business-demo/packages/guardian/src
cp apps/web/business-demo/index.html apps/web/business-demo/style.css apps/web/business-demo/main.mjs dist/business-demo/
cp dist/finance/*.js dist/business-demo/dist/finance/
cp dist/customers/*.js dist/business-demo/dist/customers/
cp packages/accounts/src/business-ledger.mjs packages/accounts/src/business-views.mjs packages/accounts/src/dashboard.mjs packages/accounts/src/notification-policy.mjs packages/accounts/src/notifications.mjs packages/accounts/src/document-workflows.mjs packages/accounts/src/qr-matrix.mjs packages/accounts/src/master-report.mjs packages/accounts/src/preferences.mjs dist/business-demo/packages/accounts/src/
cp packages/data/src/command-copy.mjs dist/business-demo/packages/data/src/
cp packages/guardian/src/diagnostics.mjs dist/business-demo/packages/guardian/src/
