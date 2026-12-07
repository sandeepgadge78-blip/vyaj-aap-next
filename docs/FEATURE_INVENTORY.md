# Complete Legacy Feature Inventory (Source-Audited)

Audited read-only from legacy `vyaj-aap` commit `f11696e` (`Add 7-day 1-click weekly encrypted download reminder and Drive/WhatsApp share`). Every existing valid feature, screen, modal, button, tab, and calculation rule below is mandatory to preserve in `vyaj-aap-next` (`Phase 6–9`). Maharashtra Money-Lending Act Section 31 / कलम 31 is absent in `vyaj-aap@f11696e` and remains excluded per owner decision.

## 1. Auth, App Shell, Bottom Nav & Side Drawer (`index.html`, `src/main.js`, `src/ui/dom-utils.js`)
- **Splash & Auth (`#splashScreen`, `#authScreen`):** Email/Password (`#emailLoginForm`, `#emailLoginBtn`), Google Sign-In (`#googleLoginBtn`), Forgot Password (`#forgotPassBtn`), status (`#authMsg`), post-auth PIN gate (`showPinOverlay`).
- **Header (`.app-header`):** Menu button (`#menuOpenBtn`), brand title (`#brandTitleText`), network/sync pills (`#netBadge`, `#syncBadge`), privacy amount mask toggle (`#headerPrivacyBtn`), Marathi Voice shortcut (`#headerVoiceBtn`, gated by `voiceAndOcr`), Smart Notification Bell + count (`#headerBellBtn`, `#bellCountPill`).
- **5-Slot Bottom Navigation (`.bottom-nav`):**
  - Classic default: `Home` (`#navHomeBtn`), `Months` (`#navMonthsBtn` -> `openMonthsPickerModal`), `नवीन` (`#fabNewBorrower` -> `openAddBorrowerModal`), `कॅशबुक` (`#navCashbookBtn` -> `openCashbookModal` or `openMonthActivityModal` fallback), `वसुली` (`#navPayBtn` -> `openQuickCollectModal`).
  - Phase 03/07 modes preserve Classic, Advanced (`home/customers/collection/reports/more`), and Business (`home/day/new/udhaari/cashbook`).
- **Side Drawer (`openSideDrawer`):** Profile (`#drProfTrigger` -> `openProfileModal`); Primary Tools (`new`, `qpay`, `voice`, `ocr`, `udhaari`, `usearch`); Reports & Smart Tools (`health`, `audit`, `analytics`, `notifs`, `customdash`, `risk`, `preview`, `mact`, `pdf`, `excel`, `cashbook`, `emi`, `reminders`, `recovery`, `smsparse`); Security, Backup & System (`guardian`, `sysinfo`, `dailyLedger`, `statement`, `trial`, `backup`, `settings`, `recycle`, `logout`).
- **Shared Dialogs (`src/ui/dom-utils.js`):** `openConfirmDialog` (`vyajConfirmDialog`), `openPromptDialog` (`vyajPromptDialog` with presets/select/checkbox), `printPureWhiteA4` (`#printArea`), `matchesSmartSearch` (Marathi-to-Roman phonetic matching).

## 2. Dashboard (`src/features/dashboard.js`)
- **9 Customizable Sections (`DEFAULT_DASH_SECTIONS`, `openCustomDashboardModal`):**
  1. `modeStrip`: Operating modes (`simple` / `pro` / `enterprise360`, legacy `"ultra"` alias) + `#dashCustomizeBtn`.
  2. `alerts`: Due Udhaari alert (`#dashUdAlertBtn`) + Promise Alert Drawer (`#dashPromiseToggle`, tabs `today` / `tomorrow` / `overdue`, actions: call, WA, jump, `+3d` snooze).
  3. `monthHero`: `#dashMonthPickerBtn` + 5 actions: `#dashPdfBtn`, `#dashExcelBtn`, `#dashMonthActBtn`, `#dashPreviewBtn`, `#dashTodaySummaryBtn` (`openTodaySummaryModal` with date prev/next/today, `all`/`in`/`out` tabs, search, jump, A4 print).
  4. `healthCard`: `#dashHealthTile` (`buildRingSvg` -> `openBusinessHealthModal` 5-pillar 0–100 score + A+/A/B/C grade).
  5. `backupBar`: `#dashQuickBackupBtn`, `#dashSnapshotsBtn`, plus conditional `#dashWeeklyBackupStrip` (7-day 1-click encrypted download, Drive/WA share, dismiss).
  6. `kpiPair`: `#dashAccountsTile` + `#dashPrincipalTile` -> `openDrillListModal`.
  7. `interestRing`: `#dashExpectedTile` + `#dashCollectedTile` -> `openDrillListModal`.
  8. `pendingRing`: `#dashCurPendTile` + `#dashPastPendTile` -> `openPendingSplitModal` (`current` / `past` tabs, search, call, WA, jump).
  9. `toolsStrip`: 8 shortcuts (`udhaari`, `cashbook`, `emi`, `guardian`, `analytics`, `risk`, `audit`, `search`) — in new app all gated consistently by feature flags.

## 3. Customer 360, Loans, Interest, Payments & Settlement (`src/features/borrowers.js`, `borrowers-modals.js`, `foreclosure.js`, `qr-offline.js`)
- **Search & Filter Shell (`#vyajSearchInput`, `#vyajFilterPills`):** Status (`all`, `paid`, `partial`, `pending`), Job (`govt`, `private`), Account (`closed`).
- **Card Front & Closed Card:** Expand/collapse, quick call, edit mobile, edit guarantor chip, quick pay focus; closed cards expose `passbook` and `reopen`.
- **4-Tab Active Borrower Card:**
  1. **`ledger` ("हिशोब"):** Rate sync banner (`sync-rate-int`), pay input + mode (`Cash`/`UPI`/`Bank`), `collect-pay`, `reset-pay`, `add-manual-due` (`openManualPastDueModal`), `pay-past`.
  2. **`loan` ("मुद्दल/दर"):** `sync-rate-int`, `add-prin`, `red-prin`, plus V16 banking controls (`wallet-add`, `wallet-apply`, `comp-toggle`, `comp-run`, Historical Terms Lock `#lkPer`/`#lkTyp`/`#lkRate`/`#lkPrin`/`#lkFix`/`#lkYm` + `save-lock`).
  3. **`contact` ("वायदे/संपर्क"):** `edit-mob`, `call`, `wa-receipt`, `wa-remind`, `prom-add`/`prom-edit`/`prom-toggle`/`prom-del` (`openPromiseModal` with date nav + quick presets), `#noteInp` + `save-note`.
  4. **`tools` ("साधने"):** `full-edit` (`openEditBorrowerModal`), `passbook` (`openPassbookModal`: `all`/`principal`/`interest` tabs, A4 PDF, WA), `receipt` (`openDigitalReceiptModal`: offline SVG UPI QR via `src/ui/qr-offline.js`, Print, WA), `vachan` (`openVachanChitthiModal`: A4 promissory note print), `docs` (`openDocsModal`: upload image resized <=800px JPEG 0.65 / view / delete), `foreclose`/`close-acc` (`openForeclosureModal`: pro-rata vs full month, editable settlement amount, wallet deduction, Cash/UPI/Bank + post to cashbook toggle, WA quote, close account), `soft-del`.

## 4. Udhaari (`src/features/udhaari.js`)
- **Main Modal (`udhaariModal`):** Add toggle form (`name`, `mobile`, `amount`, `givenDate`, `promiseDate`, `mode`, `note`, auto-cashbook checkbox, duplicate-name top-up shortcut), tabs (`pending`, `due`, `paid`), search, per-row actions (`pay`, `topup`, `passbook`, `edit`, `call`, `wa`, `del`), A4 print.
- **Sub-Modals:** `udhaariTopUpModal`, `udhaariEditModal`, `udhaariConvertModal` (convert udhaari to interest-bearing borrower loan noncash), `udhaariPassbookModal` (top-up, convert, edit, WA, print, offline UPI QR).

## 5. Monthly Notes, Cashbook, Ledger Controls & Reports (`month-activity.js`, `tools-suite.js`, `ledger-controls.js`, `pdf-reports.js`, `css/print-a4.css`)
- **Monthly Activity (`monthActivityModal`):** 4 tabs (`newAcc`, `principal`, `interest`, `udhaari`), search, totals, A4 PDF.
- **Daily Cashbook (`cashbookModal`):** Month filter, `in`/`out`/`net` KPIs, add entry (`Cash`/`UPI`/`Bank`), delete entry, formula-safe CSV export.
- **Daily Ledger (`dailyLedger`):** Date picker, mode reconciliation (`Cash`/`UPI`/`Bank` collection vs cashbook vs delta), print receipt (`ledgerReceipt`), post missing cashbook entry, receipt correction (`correctReceipt`).
- **Month Statement & Closing (`monthStatement`):** Month picker, read archived statement (`borrowers`, `udhaari`, `cashbook`), print, or lock/close open month (`closeMonth`).
- **Restore Trial (`restoreTrial`):** Compare encrypted `.enc.json`, cloud backup, or local snapshot against live state.
- **Master Monthly PDF (`generateMasterMonthlyPdf`, `css/print-a4.css`):** Pure white A4 portrait; KPI strip; 9-column Interest Accounts table + footer totals; 8-column Separate Udhaari table + footer totals.
- **Excel/CSV (`exportMonthlyExcelCsv`):** UTF-8 BOM + `\r\n`, formula-injection escaping (`csvCell`), 13-column Interest table + 9-column Udhaari section.

## 6. Calculators, Smart Suite, Analytics & Reminders (`tools-suite.js`, `smart-suite.js`, `ocr-scanner.js`, `statement-parser.js`, `analytics-pro.js`, `reminders-fcm.js`, `recovery-queue.js`)
- **Interest Preview (`interestPreviewModal`):** `dates` vs `duration` tabs; `monthly`/`daily`/`yearly Actual/365`; `simple` vs `compound_monthly`; WA quote. *(Note: use exact calendar logic in new app rather than 30-day approximation.)*
- **EMI Calculator (`emiModal`):** `reducing` (BigInt 10^18 fixed-point) and `flat`, 1–360 months, full schedule.
- **Marathi Voice (`marathiVoiceModal`):** Web Speech `mr-IN`, Devanagari digits & Marathi number words (`हजार`, `शंभर`, `दीड`, `अडीच`, `साडे तीन`), strict 2-step review + confirm before payment commit.
- **OCR Scanner (`ocrScannerModal`):** Grayscale + contrast preprocessing, `eng` / `eng+mar` Tesseract, UTR/mobile/amount/date extraction, strict 2-step review + confirm.
- **Bank SMS / UPI Parser (`statementParserModal`):** Multi-SMS split, UTR/mobile/amount/borrower matching, editable draft rows + confirm dialog.
- **Analytics Pro (`analyticsProModal`):** 3 tabs: `yearly` (12-month horizontal bar chart, net cashbook, next-month forecast), `risk` (0–100 `computeCustomerRisk` high/med/low filters), `search` (`Universal Search` across borrowers, udhaari, cashbook, auditLogs).
- **Reminders & Recovery Queue (`remindersModal`, `recoveryQueueModal`):** 10/4/6 IST push schedule + 3/1/0 day requirement (`PROJECT_DECISIONS.md`); FCM token sync; WA batch recovery queue (`vyaj` / `udhaari` tabs, priority sort, send next, hide sent, reset today, call, jump).

## 7. Security, Backup Vault, Recycle/Audit & System Guardian (`security-pin.js`, `backup-vault.js`, `src/guardian/*`, `sw.js`)
- **Security & Settings (`profileModal`, `settingsModal`):** Email/Google auth, PIN lock (upgraded to 6-digit + 60s inactivity + app-lock in `vyaj-aap-next`), 5-attempt 30s lockout, WebAuthn biometric, auto-lock options, default rate, auto-cashbook toggle, Dark/Light theme, privacy hide, safe cache clear, operating mode & feature flags (`ALWAYS_ON_GUARDS` cannot be turned off).
- **Backup Vault (`backupVaultModal`, `weeklyBackupPromptModal`):** Live backup, encrypted `.enc.json` export/share/import, cloud backup restore, pre-restore safety snapshot, monthly archive, emergency vault, last 3 local snapshots; in `vyaj-aap-next` upgraded to `VYAJBKP1` + 5-hr/15-day/monthly-permanent vault.
- **Recycle & Audit (`recycleAuditModal`):** Restore soft-deleted borrower, permanent delete (only if `isDeleted`), server-stamped audit log indicator.
- **System Guardian (`systemGuardianModal`, 6 tabs):** `errors` (`runFinancialErrorScan` + `runFinancialReconciliationAudit`), `timemachine` (`inspectPortfolioAtDate`), `compare` (`captureVersionBaseline` + `compareWithBaseline`), `tests` (`runAllFinancialSelfTests` 15 checks + offline encrypted queue sync/discard), `crashlogs` (`getErrorLogs` max 40, copy, clear, safe recovery), `sysinfo` (SW/cache/storage quota/engine specs).
- **PWA (`manifest.json`, `sw.js`):** Standalone portrait PWA, precached modules, network-first HTML, stale-while-revalidate same-origin assets, cache-first SDK assets.
