# Phase 05O — verified manual encrypted Drive upload (demo only)
Baseline: develop f732218fe57df29bb57354de66cf098fabfe53e5 (Phase 05N). Additive implementation; no legacy repository, real account, production records, billing, or deployment.

## Implemented
- `packages/backup/src/drive-demo-upload.mjs` implements a Drive v3 transport with injected Fetch-like request and in-memory access-token provider. A pinned Drive account permission ID, owned unshared root named VYAJ INFINITY X — BACKUP and owned unshared child named 00-DEMO are required. No credential values, recovery secret, owner identity or ledger plaintext are included in the upload body. Only encrypted VYAJBKP1 bytes and format/fingerprint metadata are uploaded. The actual client must use a least-privilege drive.file token and trusted, explicitly provisioned folder/account IDs.
- `vault.prepareDriveUpload(time, recoveryKey, transport, fileId?)` verifies the existing encrypted vault copy with its SHA-256, authenticated encryption and financial replay through the existing verifier before creating a PIN-authorized plan. The export approval binds owner, stream, exact account/folders/file ID and fingerprint. No financial or local vault mutations.
- Drive pre-generated file ID permits a retry of the same plan after an ambiguous network outcome. Existing matching files and 409 responses are checked by metadata and bounded binary readback; conflicting IDs, sharing, account mismatch or corrupt readback fail closed. No overwrite, move, trash or delete API. Keep the reserved ID to retry; never generate a fresh ID blindly after an ambiguous result. Independent plans/devices are not yet globally deduplicated. The transport is a trusted infrastructure adapter, not a public user API; call through the vault.
- Session and vault closure are checked before and after network operations. A request already accepted by the server cannot be undone on lock. The next authorized retry must recheck the same ID. No live OAuth or Drive interaction was performed.

## Next-chat handoff
- **Current:** Phase 05O first manual upload slice on separate feature branch; do not merge without owner approval. Use the exact draft branch HEAD for continuation. Review open PR state and rebase only if needed; do not recreate completed work.
- **Next:** persistent per-copy upload intent/receipt, cross-tab coordination and fingerprint deduplication, explicit folder provisioning (including 01-Latest..05-Manual), GIS OAuth consent / expiry / timeout handling, actual isolated 00-DEMO upload after owner authorizes the connection. No background guarantee; no cloud deletes until verified final-copy retention and safe cleanup invariants are tested. Then Android folder scheduling, demo Firestore sync, React UI, legacy feature parity and migration in the approved blueprint order.
- **Risks:** real Google Drive behavior, browser OAuth/CORS, token expiry and native Android remain unverified; the current plan relies on trusted callers and manual retention of retry IDs. Production release remains NO-GO. Review Phase 05N month-label/final-copy policy and uniqueness before enabling cleanup across months or devices.
- Repository metadata was observed Public even though PROJECT_DECISIONS requests private; no sensitive information in commits; owner must review visibility. Do not touch production or enable billing.

## Verification (synthetic local, 2026-12-05)
- Node v24.22.3: finance, data, navigation core suites 293/293 PASS (includes 9 new transport tests).
- Chromium 140 via existing @sparticuz binary: browser backup, local vault and recovery suites 36/36 PASS, includes new vault integration test. System Chromium launcher lacked its binary; alternative succeeded. Navigation Python suite 13/13 PASS with alternate browser executable supplied by harness.
- TypeScript strict finance and navigation compile; navigation demo build; ESLint; MJS syntax: PASS.
- Firestore Emulator: synthetic owner-only probe 1/1 PASS, using demo-vyaj-owner-probe on loopback; expected denials observed. No production rules changes.
- Actual Drive API / GIS login, Android device, full production build and release: NOT TESTED. The fake REST fixture validates request shape and failure behavior only; this is not a live cloud integration claim.

Google Drive developer references:
- https://developers.google.com/workspace/drive/api/guides/create-file
- https://developers.google.com/workspace/drive/api/reference/rest/v3/files/generateIds

## Superseding handoff
Phase 05P adds the durable intent/receipt journal. Continue from [the current Phase 05P handoff](PHASE05P_DRIVE_JOURNAL_STATUS.md).
