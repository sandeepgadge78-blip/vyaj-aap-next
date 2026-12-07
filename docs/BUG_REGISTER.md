# Risk and Bug Register (Legacy Audit Updated `vyaj-aap@f11696e`)

Status open for new `vyaj-aap-next` implementation unless marked verified by tests on `vyaj-aap-next`.

## Core & Architecture Risks (Baseline + Audited Legacy Reference)
- **NAV-01** (`src/ui/dom-utils.js:166-168, 326-371`): Legacy modal `pushState` without history reconciliation on close. **Core stack verified in `phase03/navigation-core` (16/16 PASS); React UI shell integration open.**
- **NAV-02** (`src/ui/dom-utils.js:127-131` + `udhaari.js:519-539`): Re-rendering an already-open modal prematurely invokes `onClose` callbacks. Must not reproduce in React modal controller.
- **NAV-03** (`main.js:407`, `dashboard.js:629,793`, `month-activity.js:328`, `udhaari.js:720`): Search typing replaces modal `innerHTML`, breaking Marathi IME composition and wiping unsaved add-form fields.
- **NAV-04** (`main.js:641-697` + feature modules): Module-level UI state (`openCardId`, `activeTabByCard`, `derivedCache`, search/form toggles) not reset on logout/user switch.
- **FIN-01** (`ledger-v16.js` / `borrowers-repo.js`): Principal edit vs displayed balance/interest mismatch, `v16Terms` `hasMatchedTerm` fallback, `buildHistoricalTermUpdate` overwriting root `ratePeriod`, and `evaluateCompound` reading `b.principal` instead of term principal. **Core engine verified in `packages/financial-core` (129/129 PASS); UI integration open.**
- **FIN-02** (`borrowers-repo.js`): Repeated payment retries & concurrency. **Core + durable recovery verified (`284/284` Node + `45/45` Chromium).**
- **FIN-03** (`src/data/receipt-book.js:70, 114, 130-138`): `correctReceiptLocal` forces corrections onto `getIstCurrentYm()`, does not reverse `paidMonths`/`extraOut`/`v16AdvanceWallet` on negative delta, and skips `docVersion` increment on Udhaari. **Must fix via proper compensating ledger correction before Phase 6.**
- **FIN-04** (`src/data/borrowers-repo.js:906-907, 925-927`): `resetMonthPaymentLocal` allows resetting a month that has partial `extraIn` without reverting source `extraOut`.
- **FIN-05** (`src/data/borrowers-repo.js:1187, 1238`): Principal additions/reductions stamp UTC `toISOString()` instead of `Asia/Kolkata` date, risking month-end shift.
- **FIN-06** (`src/core/ledger-v16.js:462-463, 537` & `borrowers-repo.js:570-576`): 240-month loop cap; closed account with missing `settlement.date` zeroes all history; `reopenAccountLocal` leaves stale `settlement` / wallet deduction.
- **FIN-07** (`src/features/tools-suite.js:120-147` & `analytics-pro.js:234-253, 421`): Interest preview 30-day month approximation; analytics collection % excludes closed expected interest while including closed collections and truncates before `Math.round`; float `Number(...)` math across UI modals.
- **UI-01** (`dashboard.js:849, 859`): Converted Udhaari counted in `activeUdCount` (`!u.isFull` missing `&& !u.isConverted`).
- **UI-02** (`dashboard.js:937, 1113-1126` vs `main.js:204-259`): Dashboard shortcuts ignore feature flags (`udhaari`, `cashbook`, `emiCalculator`, `analyticsCharts`, `financialAudit`, `monthActivity`, `interestPreview`).
- **UI-03** (`month-activity.js:181, 277-278`): Negative Udhaari correction renders as `"उधारी परत"` with `"+-₹..."`.
- **UI-04** (`foreclosure.js:181-199`): Foreclosure WA button quotes `activeNetP` instead of edited `#fcSettleInp`.
- **LEG-01..LEG-04** (`BUG_REGISTER.md` `BR-01..BR-05`): Restore/soft-delete across >5 months, metadata vs `versionHistory`, missing `originalPrincipal`, multi-payment Udhaari restore. **Addressed in `packages/data` + `MIGRATION_PLAN.md`.**
- **LEG-05** (`BUG_REGISTER.md` `BR-06`, `firestore.rules:355-358`): Firestore 1000-expression AST limit in emulator `verboseError` on `borrowerLedgerUpdate`. Keep `vyaj-aap-next` Firestore rules compact and emulator-tested.
- **LEG-06** (`BUG_REGISTER.md` `BR-07`): Oversized modal modules. Mitigated by modular `packages/features/*`.
- **CLOUD-01**: Spark plan has no server Cloud Functions (`functions/*` require Blaze); fail closed for unsafe remote invariants.
- **SEC-01..SEC-03** (`security-pin.js:193-198, 255-261, 518-520`): Legacy non-HTTPS `btoa` PIN fallback, client-only `localStorage` lockout/WebAuthn bypass, `dismissPinOverlay()` without PIN check, auto-triggering biometric while locked out. **Replaced by `AppLockController` + 6-digit PIN + WebCrypto in `packages/security`.**
- **REM-01** (`reminders-fcm.js:11, 106-153`): 3/1/0-day reminder schedule not implemented in legacy (only 10/4/6 IST same-day/overdue); SW scope mismatch (`./push/` vs root `getRegistration()`).
- **GUARD-01** (`time-machine.js:147-150`): Time Machine deletes `paidMonths[m]` whenever any future payment exists in that month (`|| futP > 0n`).
- **BACKUP-01 / REPORT-01**: Drive OAuth expiry/background limits; pure A4 portrait PDF & labeled totals.
