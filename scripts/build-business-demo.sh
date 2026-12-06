#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tsc -p tsconfig.finance.json
tsc -p tsconfig.customers.json
rm -rf dist/business-demo # generated build only
mkdir -p dist/business-demo/dist/finance dist/business-demo/dist/customers dist/business-demo/packages/accounts/src dist/business-demo/packages/data/src dist/business-demo/packages/guardian/src
cp apps/web/business-demo/index.html apps/web/business-demo/style.css apps/web/business-demo/main.mjs apps/web/business-demo/ledger-worker.mjs apps/web/business-demo/read-worker.mjs apps/web/business-demo/manifest.webmanifest apps/web/business-demo/icon-192.png apps/web/business-demo/icon-512.png dist/business-demo/
cp dist/finance/*.js dist/business-demo/dist/finance/
cp dist/customers/*.js dist/business-demo/dist/customers/
cp packages/accounts/src/business-ledger.mjs packages/accounts/src/business-views.mjs packages/accounts/src/dashboard.mjs packages/accounts/src/notification-policy.mjs packages/accounts/src/notifications.mjs packages/accounts/src/document-workflows.mjs packages/accounts/src/qr-matrix.mjs packages/accounts/src/master-report.mjs packages/accounts/src/report-xlsx.mjs packages/accounts/src/bank-reconciliation.mjs packages/accounts/src/preferences.mjs dist/business-demo/packages/accounts/src/
cp packages/data/src/command-copy.mjs packages/data/src/ledger-hash-chain.mjs dist/business-demo/packages/data/src/
mkdir -p dist/business-demo/packages/intelligence/src
cp packages/intelligence/src/readonly-tools.mjs dist/business-demo/packages/intelligence/src/
cp packages/guardian/src/diagnostics.mjs dist/business-demo/packages/guardian/src/
mkdir -p dist/business-demo/packages/security/src dist/business-demo/packages/backup/src dist/business-demo/packages/sync/src
cp packages/sync/src/prefix-plan.mjs packages/sync/src/business-review.mjs dist/business-demo/packages/sync/src/
cp packages/accounts/src/firebase-business-session.mjs packages/accounts/src/web-business.mjs packages/accounts/src/business-session.mjs dist/business-demo/packages/accounts/src/
cp packages/data/src/browser-checkpoint.mjs packages/data/src/financial-checkpoint-service.mjs packages/data/src/indexeddb-checkpoint.mjs packages/data/src/indexeddb-recovery-journal.mjs packages/data/src/recovery-validation.mjs dist/business-demo/packages/data/src/
cp packages/security/src/firebase-owner-gateway.mjs packages/security/src/app-lock.mjs packages/security/src/owner-session.mjs packages/security/src/demo-pin-verifier.mjs dist/business-demo/packages/security/src/
cp packages/backup/src/browser-archive.mjs packages/backup/src/local-backup-vault.mjs packages/backup/src/drive-demo-upload.mjs dist/business-demo/packages/backup/src/
tsc -p tsconfig.navigation.json
mkdir -p dist/business-demo/dist/navigation
cp dist/navigation/core.js dist/business-demo/dist/navigation/

mkdir -p dist/business-demo/packages/migration/src
cp packages/migration/src/legacy-review.mjs dist/business-demo/packages/migration/src/
cp apps/web/business-demo/migration-review.html apps/web/business-demo/migration-review.mjs dist/business-demo/
node scripts/build-offline-shell.mjs
