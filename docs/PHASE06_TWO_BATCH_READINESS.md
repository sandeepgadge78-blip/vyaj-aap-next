# Phase 06 — two consolidated implementation batches
Parent 59ac39704e8bdb9c00cc50380d35d3a54be02c3d (Phase 06A). Legacy pinned baseline 2fe95f785e24430f7543bfc1c666e7b6fc933389. This is a tested partial parity candidate, NOT every screen/option completed and NOT production-ready. No merge, old-data import, live Firebase/Drive, paid billing or deployment.

## Batch 1: Customer 360 and account/transaction integration
- Single owner-scoped canonical BusinessLedger stream with up to 2,000 events and 64-command batches; 8 MiB checkpoint limit inherited. Replays independently and reconciles directory + financial projection. No separate writes across customer and financial DBs; profile and opened loan/udhaari may appear atomically in one batch. Existing Phase 05/06A databases untouched, no migration assumed.
- Stable customer IDs, multiple accounts, immutable original principal, current actual balances, separate selected-month terms, account labels, name/phone/job/profile and account filters, independent guarantor association per account. Guarantor liability is not inferred. No direct monetary edit via profiles.
- Existing supported loan and udhaari financial events delegate to UnifiedLedger with BigInt exact arithmetic, journal invariants, globally unique integrated event IDs and stale revision rejection. Unsupported conversion and unapproved financial strategies remain rejected.
- Active/closed/recycled logical lifecycle; close only if actual principal, dues, wallet all zero and no pending promise; no physical deletion. Recover recycled to closed, then reopen explicitly. Account status is not a historical as-of projection. Financial period lock retained. Browser critical action permit required for close, recycle, restore, reopen, period lock, reversal, data export. A batch with different critical action types is refused.
- Isolated IndexedDB AES-GCM integrated stream, explicit current anchor, validated recovery, owner/session gate. No key custody change. Combined independent encrypted file covers integrated profile, account, financial and promise events (including confirmed/pending boundary); backup requires confirmed head anchor. Restore into empty target only, re-encrypts under target key; correct pending status retained and exact readback checked. No auto overwrite/cutover or remote upload. Prior single-stream financial/CustomerDirectory backups remain unchanged; migration into the integrated stream still requires explicit review.

## Batch 2: Legacy functional read models and synthetic screen
- Promise create/edit/complete/reopen/cancel, pending/today/overdue/upcoming, reschedule 3/7 days, private reminder preview 3/1/0 days at 10/16/18 IST. No notification queue/delivery or message sent.
- Daily and monthly activity derived from actual journal entries; in/out/net, noncash wallet apply/compound, mutually exclusive activity buckets with metadata separate, account/category filter, passbook all/principal/interest/wallet; subfilter rows are whole transactions not allocated component totals. Current balance fields are not past-month statements. CSV exact paise formatting; formula-safe textual cells. Receipt preview only real receipt-like payment/repayment checked against actual journal cash inflow, not wallet application or accrual; no automatic sharing.
- Four-tab responsive synthetic memory demo (हिशोब, मुद्दल/दर, वायदे/संपर्क, साधने), real derived sample values, month and customer search controls, sample promise operations, daily/month activity, passbook and receipt. No production edits or persistence in this screen. Encrypted service tested separately. Build outputs remain outside Git.

## Complete grouped parity disposition
| Area | Delivered/reused | Remaining (not silently removed) |
|---|---|---|
| DASH | Customer/account query, sample totals, day/month preview | Full dashboard, rings, alerts, filters/drilldowns, widgets, privacy/voice/modes |
| NAV | Previous navigation demo; four-tab customer demo | Production composition, full modal/back integration |
| CUST | Profile/guarantor domain, linked accounts, Customer360, account labels, lifecycle | Complete edit forms/actions/status/payment filters, production UI, migration |
| PRIN | Original/current principal + timeline through existing core | Exact legacy rule golden tests, full edit workflow, owner-specific proration/fixed transition |
| PAY | Linked existing collect, payment, apply, refund | Past-dues manual adjustment, payment reversal/reset/correction and full allocation forms |
| WAL | Existing exact wallet and compound reference linked | Full controls, owner-reviewed opt-in policies |
| UDH | Linked open/topup/repay, closing/reopen/recycle, passbook row | Noncash integrated conversion, partial conversion policy, full screen |
| PROM | Promise lifecycle, reschedule and reminder preview | Notification scheduler/history/test, daily closing time, WA queue/manual share |
| DOC | Passbook/receipt preview | QR receipt/request, promissory note, document upload/view/delete, native call/share |
| SETT | Phase 04 quote reference retained | Integrated settlement commit and waiver, policy/financial golden tests |
| DAY | Derived day view/CSV and demo | Full date picker/drilldowns, PDF/Excel, correction and reconciliation UI |
| MONTH | Derived exact activity with buckets | Historic as-of snapshots, import origin, full filters, closed reports/PDF |
| CASH | Existing exact reconciled accounting reports | Bank statement reconciliation/UI, receipt correction and classification review |
| CLOSE | Existing month lock and PIN | Immutable archive/statement workflow and closure policy validation |
| REPORT | Transaction activity CSV, formatting and receipt/passbook previews | Complete 13-column A4 PDF and Excel/customer/guarantor reports (Phase 08) |
| CALC | Phase 04 reference retained | Calculator UI/share and legacy regression |
| SMART | Inventory retained | Voice/OCR, SMS/UPI parsing, review workflows |
| ANALYT | Existing financial reports | Risk/ageing/profit trends and full dashboard |
| SEC | Prior AppLock + critical integration | Native biometric/PIN provisioning/privacy/screenshots, UI lock clears views |
| BACK | Integrated encrypted export/empty-target restore, prior vault retained | Full combined scheduler/retention, weekly reminder, external phone/Drive, approved migration |
| SYNC | Prior local recovery; integrated IndexedDB | Actual secure multi-device cloud sync and trusted anchor custody |
| GUARD | Reconciliation + event/pending checks | All six diagnostics/guardian tabs, comparison/audit export, emergency modes |
| RECYCLE | Reversible zero-balance archive, append history | Full UI/audit controls and policy-approved permanently delete semantics |
| PWA | Prior shell/reference | Installable production app/service worker/update test |

All Phase 05 device/cloud/independent destination/real security/release gates remain. No full parity claim. The full feature inventory remains authoritative; unresolved business behavior requires decisions, not fabricated implementation.

## Actual final verification
- 330/330 Node tests PASS (318 prior + 12 business).
- 53/53 Chromium tests PASS (46 prior + 5 integrated encrypted browser + 2 demo interaction). Actual recovery, wrong key, PIN-required critical operations, no overwrite, combined pending backup restore, ciphertext-only DB, mobile/desktop DOM controls. The first UI test attempts failed due missing glyph metrics in the available Lambda Chromium and nonfunctional system Chromium wrapper; final DOM and click/event checks passed using alternate binary. Full Marathi font visual quality/physical device NOT TESTED. The final UI test uses DOM text values and actual button clicks; desktop form changes are dispatched as DOM change/input events.
- 13/13 browser navigation PASS and 1/1 local Firestore owner-only probe PASS (real cloud disabled).
- Total 397 distinct tests PASS, 0 final failures. TypeScript finance/navigation/customers strict, ESLint MJS, syntax, navigation and business demo builds PASS. Full production build, real Android/iOS/Windows app, live Firebase/Drive, full legacy feature parity NOT TESTED/INCOMPLETE.
- Resume on phase06/customer-directory branch after this commit. Release blocked until all documented gates and remaining parity are satisfied. No merge or deployment.
