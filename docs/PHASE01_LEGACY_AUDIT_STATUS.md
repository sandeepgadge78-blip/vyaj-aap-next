# Phase 01 — Complete Legacy Source Audit & Behavioral Freeze

Audited read-only against `C:\Users\sande\.gemini\antigravity\scratch\vyaj-aap` at commit `f11696e` (`Add 7-day 1-click weekly encrypted download reminder and Drive/WhatsApp share`). Zero modifications made to `vyaj-aap`.

## Audit Scope Covered
- **UI & Feature Modules (10):** `index.html`, `src/main.js`, `src/ui/dom-utils.js`, `src/ui/qr-offline.js`, `src/features/dashboard.js`, `borrowers.js`, `borrowers-modals.js`, `foreclosure.js`, `month-activity.js`, `udhaari.js`.
- **Core Finance & Data Repos (15):** `src/core/ledger-v16.js`, `financial-validator.js`, `store.js`, `feature-flags.js`, `firebase.js`, `src/data/borrowers-repo.js`, `udhaari-repo.js`, `cashbook-repo.js`, `receipt-book.js`, `month-control.js`, `trusted.js`, `offline-queue.js`, `backup-vault.js`, `migration-engine.js`, `account-image.js`.
- **Tools, Reports, Smart Suite, Security, Reminders & Guardian (17):** `pdf-reports.js`, `tools-suite.js`, `smart-suite.js`, `ocr-scanner.js`, `statement-parser.js`, `analytics-pro.js`, `security-pin.js`, `reminders-fcm.js`, `recovery-queue.js`, `ledger-controls.js`, `src/guardian/*`, `css/print-a4.css`.
- **Rules, Functions, PWA & Docs (13):** `firestore.rules`, `functions/*`, `docs/BUG_REGISTER.md`, `docs/ARCHITECTURE.md`, `docs/ledger-release.md`, `sw.js`, `manifest.json`, `scripts/check-architecture.mjs`, `.github/workflows/*`.

## Deliverables Updated
- `docs/FEATURE_INVENTORY.md`: Complete inventory of every screen, drawer entry, bottom nav slot, dashboard section, 4-tab borrower card, modal/dialog, calculator, PDF/CSV column, voice/OCR/SMS parser, reminder/queue action, security setting, and 6-tab guardian engine. Confirmed zero Maharashtra Money-Lending Act Section 31 / कलम 31 code exists.
- `docs/FEATURE_PARITY_MATRIX.csv`: All 24 parity groups updated from `PLANNED_GROUP_NOT_VERIFIED` to audited `CORE_VERIFIED_UI_PENDING` or `AUDITED_UI_PENDING` with exact legacy file/symbol mappings.
- `docs/MIGRATION_PLAN.md`: Frozen source baseline `f11696e`, complete Firestore paths, IndexedDB & `localStorage` keys, `.enc.json` v16 envelope, incompatible `monthlyArchives` shapes, and mandatory sanitization rules.
- `docs/BUG_REGISTER.md`: Cataloged all `BR-01..BR-07` entries plus newly audited UI, financial, security, reminder, and Time Machine defects (`NAV-02..NAV-04`, `FIN-03..FIN-07`, `UI-01..UI-04`, `SEC-02..SEC-03`, `REM-01`, `GUARD-01`) so none are copied into `vyaj-aap-next`.

## Next Recommended Phase
- **Phase 06 Foundation (`apps/web`):** Pin Vite + React + TypeScript dependencies in `package.json`, unify `phase03/navigation-core` with `packages/financial-core` + `packages/data` + `packages/security` + `packages/backup`, and build the first real interactive UI screens (PIN/App Lock, App Shell + Bottom Nav + Drawer, Dashboard, Customer 360) with `CORE_VERIFIED_UI_PENDING` and `AUDITED_UI_PENDING` rows promoted to Playwright-verified parity tests.
