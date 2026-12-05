# Phase 05N — half-monthly, monthly permanent retention and safe cleanup

Adds retention tiers and verified cleanup to `packages/backup/src/local-backup-vault.mjs` and connects archive decryption verification from `packages/data/src/browser-ledger-backup.mjs`.

## Capabilities implemented
- **Half-monthly checkpoints (`half-monthly`):** Enabled by default (`halfMonthlyEnabled: true`) and configurable via `prepareConfigureRetention(secret, { halfMonthlyEnabled })` with an `export` critical permit. On or after the 15th day of each `Asia/Kolkata` business month, the 5-hour schedule records or tags a verified checkpoint for that month.
- **Month-transition permanent promotion (`monthly-permanent`):** When the business clock crosses into a new `Asia/Kolkata` month, the previous month's latest verified copy is promoted to `monthly-permanent` only if archive verification passes (`SHA-256`, `openArchive` AES-GCM decryption, `UnifiedLedger` validation) and `pendingEvents === 0`.
- **Explicit month-end finalization (`prepareMonthlyFinal`) & protected copies (`prepareSaveCopy`):** Supports `manual` and `emergency` copies (`export` permit) and explicit month-end finalization (`month-close` permit).
- **Safe redundant temporary cleanup (`preparePruneMonth`):** Requires a `delete` critical permit, confirms a verified `monthly-permanent` copy exists for the target month, re-verifies `SHA-256` + AEAD decryption + `UnifiedLedger` + `pendingEvents === 0`, and deletes only redundant temporary copies of that target month while preserving `monthly-permanent`, `emergency`, `manual`, the active latest working copy (`clock.saved`), and all other months.

## Known pending scope
- Cloud Drive upload/retention (`00-DEMO`..`05-Manual`), Android native folder scheduling, live demo Firestore sync, legacy migration, and React UI remain pending for subsequent phases.
