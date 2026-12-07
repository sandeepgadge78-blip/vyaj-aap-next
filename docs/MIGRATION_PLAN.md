# Legacy Migration Plan (Frozen Baseline `vyaj-aap@f11696e`)

Legacy repository `C:\Users\sande\.gemini\antigravity\scratch\vyaj-aap` is **read-only reference** (`f11696e`). Zero writes to legacy code, Firestore, or production backups.

## 1. Audited Legacy Storage Sources

### A. Firestore Paths (`users/{uid}/...`)
- `users/{uid}`: `{ bizProfile: { bizName, ownerName, mobile, upiId }, selfUpiId, selfWaNumber, webhookUrl, fcmTokens?, fcmUpdatedAt? }`
- `users/{uid}/borrowers/{id}`: core borrower doc + maps (`paidMonths`, `partialPayments`, `customPastDues`, `customCashPaid`, `manualDueCollected`, `extraOut`, `extraIn`, `v16InterestLocks`, `paymentIds`) + arrays (`extraPrincipals`, `principalReductions`, `principalHistory`, `principalAdjustments`, `paymentHistory`, `processedTxIds`, `receiptCorrections`, `v16Terms`, `promiseList`, `followUps`, `versionHistory`) + objects (`v16TermDefaults`, `v18Compound`, `v16AdvanceWallet`, `settlement`).
  - Subcollections: `documents/{docId}` (`docName`, `dataUrl`, `uploadedAt`), `payments/{txId}` (`id`, `txId`, `ym`, `amount`, `mode`, `type`, `createdAt`, `recordedAt?`).
- `users/{uid}/udhaari/{id}`: `{ name, mobile, amount, originalAmount, paidAmount, givenDate, givenYm, givenMode, promiseDate, note, status ("pending"|"partial"|"paid"|"converted"), returnedDate, returnedYm, additions, additionIds, paymentIds, payments, docVersion, isDeleted, deletedAt?, convertedToBorrowerId?, convertedYm?, convertedAt?, convertedAmount?, createdAt, updatedAt }`.
- `users/{uid}/monthlyArchives/{YYYY-MM}`: **Note two legacy shapes exist**:
  - `closeMonth` (`month-control.js`): `{ ym, closed: true, archivedAt, summary, records, udhaari, cashbook }`.
  - `saveMonthlyArchive` (`backup-vault.js`): `{ ym, archivedAt, summary, udhaariSummary, records }` (no `closed` flag).
- `users/{uid}/meta/appSettings` (`autoLockMs`, `defaultRate`, `autoCashbookLink`), `users/{uid}/meta/cashbook` (`{ entries[], updatedAt }`), `users/{uid}/meta/ledgerRevision`, `users/{uid}/meta/managedLedger`.
- `users/{uid}/auditLogs/{id}`, `users/{uid}/proBackups/latest`, `users/{uid}/cloudBackups/{id}`, `users/{uid}/backupSeals/{id}`.

### B. Legacy Browser Persistence (`localStorage` & IndexedDB)
- **IndexedDB:** `"vyaj_infinity_offline_v1"` (v1, store `"pending_tx"`, keyPath `"txId"`, AES-256-GCM encrypted `{ txId, uid, action, encrypted, retries, createdAt, lastError?, isPermanent? }`).
- **`localStorage` keys:** `vyaj_theme`, `vyaj_infinity_modes_v1[:uid]`, `vyaj_aap_cashbook_v1:{uid}`, `vyaj_aap_settings_v1:{uid}`, `hishob_biz_profile:{uid}`, `vyaj_recent_tx_ids_v1:{uid}`, `vyaj_offline_device_salt_v1`, `vyaj_aap_auto_snapshot_backups_v2:{uid}`, `vyaj_aap_settings_live_backup_meta_v2:{uid}`, `hishob_emergency_vault:{uid}`, `vyaj_aap_weekly_enc_export_v1:{uid}`, `vyaj_aap_weekly_enc_dismiss_v1:{uid}`, `vyaj_pre_migration_safety_snap_v1:{uid}`, `vyaj_aap_pin_hash_v1:{uid}`, `vyaj_custom_dash_layout_v1:{uid}`, `vyaj_auto_push_sent_slots_v2:{uid}`, `vyaj_wa_recovery_sent_v1:{uid}`, `vyaj_infinity_version_baseline_v1:{uid}`, `vyaj_aap_error_logs_v1`.
- **Encrypted Export Envelope (`.enc.json` v16 / legacy v12):** `{ v: 16, app: "VyajInfinityX", sha256, salt, iv, data }` wrapping `format: 3` account image (`ownerUid`, `borrowers`, `udhaari`, `documents`, `statements`, `cashbook`, `profile`, `settings`).

## 2. Mandatory Migration Rules & Legacy Edge Cases to Sanitize
1. **Never invent missing `originalPrincipal`:** Preserve exact `v17OpeningPrincipal ?? originalPrincipal ?? principal` provenance and flag missing metadata explicitly during dry-run.
2. **Strict decimal parsing via adapter:** Legacy `toPaise` silently coerced invalid strings to `0n`; the migration adapter must normalize valid numbers/strings to integer `BigInt` paise and fail closed / report unknowns for malformed values.
3. **UTC vs IST date repair:** Legacy `addExtraPrincipalLocal` / `reducePrincipalLocal` wrote UTC `toISOString()` dates (`borrowers-repo.js:1187, 1238`); importer must verify `ym` vs `Asia/Kolkata` conversion and preserve historical `v16InterestLocks` / `monthlyArchives` invariants.
4. **Normalize both `monthlyArchives` shapes:** Distinguish `closed: true` locked months from informational monthly archive snapshots so closed months stay locked and unclosed snapshots do not silently lock open months.
5. **Preserve legacy `legacyId` & `paymentIds`:** Keep 1:1 customer, udhaari, receipt, and `txId` mappings without auto-merging distinct borrowers who share a mobile number.
6. **Split single-doc `cashbook`:** Expand `users/{uid}/meta/cashbook.entries[]` into bounded ledger/cashbook entries in `vyaj-aap-next` (avoiding the 1 MiB single-document ceiling).
7. **Execution Gate:** Synthetic fixture tests -> Dry-run report -> Owner review -> Verified pre-import backup -> Isolated demo staging -> Full balance reconciliation -> Separate owner approval before any real migration.
