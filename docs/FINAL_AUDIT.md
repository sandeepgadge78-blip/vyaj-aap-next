# Independent final audit — 2026-12-06 (IST)

**Latest owner test continuation:** [OWNER_TEST_STATUS.md](OWNER_TEST_STATUS.md) contains updated implementation and actual final local evidence; [OWNER_TEST_CHECKLIST.md](OWNER_TEST_CHECKLIST.md) separates owner/environment steps from further engineering. Previous broad gates remain open.

**Continuation:** Phase 11–15 incremental evidence and current remaining production gates are in [PHASE11_15_STATUS.md](PHASE11_15_STATUS.md). The historical test counts below are superseded by that report; the 38/68 grouped baseline remains unchanged.

## Scope and baseline
Candidate repository `sandeepgadge78-blip/vyaj-aap-next`, branch `phase06/customer-directory`, open unmerged Draft PR #6. Starting verified remote commit `8964df4853e24a382efd49178d340765960fd7f8`, exact starting local tree `48a1f465a36db0580b42f9eb4244d7457c5edc09`. Read the available consolidated handover (v8, including earlier phase evidence), AGENTS, blueprint, decisions, inventory, 24-group parity matrix, phase status documents, financial/security/migration/release contracts and current implementation/test sources. Current checkout is a reconstructed tree, not remote commit history. Old repository remains read-only; prior pinned legacy source `2fe95f785e24430f7543bfc1c666e7b6fc933389` and sampled old-source reviews are evidence, not exhaustive current legacy click-path replay. Unavailable previous conversations and actual source data must not be invented. No production modifications, merge, deployment, paid services, rules publication or live credentials.

## Verified phase gates, not an estimated percentage of code
Each gate below counts once; PASS means the named local/synthetic scope has evidence. A blocked, partially verified or untested gate counts zero. Percent = passed / listed gates, rounded to nearest whole percent. The denominator is these explicit grouped gates; it is neither a percentage of legacy buttons nor a production certification. All phases have open gates.

| Phase | Verified gates (local unless specified) | Open gates | Score |
|---|---|---|---:|
| 01 Requirements | Group inventory; risk/decision baseline | Exhaustive legacy button/conditional path mapping; authorized source data schema/export inventory; action-level parity acceptance | 2/5 = 40% |
| 02 Foundation | Independent repo/branch; modular contracts; demo isolation/budget decisions | Reproducible reviewed dependency lock/CI; native and authenticated demo provisioning | 3/5 = 60% |
| 03 Navigation | Pure TS router; actual Chromium back/forward/history; responsive modes and conceal/lock fixtures | Native/deep-link lifecycle; production accessibility/UX acceptance | 3/5 = 60% |
| 04 Finance | BigInt/rounding/calendar; principal/terms/period locks; explicit allocations/wallet/compound; udhaari/full conversion/posted settlement; double-entry/replay + derived hash proof | Unapproved proration/fee/refund/waiver/partial conversion/fixed transition policy; opening/capital classifications; independent legacy golden/import reconciliation | 5/8 = 63% |
| 05 Storage, auth, recovery | SQLite/IndexedDB atomic checkpoints; encryption/key/receipt reference; PIN/session controls; staged recovery/restore; local changed-only backup; mock OAuth/Drive retry/readback | Trusted remote financial ACK/sync; native key/biometric custody; independently verified device/Drive month-end and 15-day retention; real isolated authentication/OAuth | 6/10 = 60% |
| 06 Parity | Customer/dashboard; profile/guarantor lifecycle; finance form previews and guarded posts; manual reminder/queue; QR/docs/activity/calculators | Exact legacy action parity; unresolved finance/setting policy; native share/notification/device workflows | 5/8 = 63% |
| 07 Business | Expense/transfer/correction; encrypted business profile; presentation settings | Opening/income/capital/auto-cashbook decisions; complete feature manager/default preferences/native acceptance | 3/5 = 60% |
| 08 Reports/backups | Exact XLSX/CSV; A4 browser grouped print; read-only bank candidate reconciliation; encrypted archive dry-run | Real bank/import evidence; physical Marathi font/print/share/Excel QA; independent permanent backup retention | 4/7 = 57% |
| 09 Intelligence/Guardian | Smart draft/SMS/UPI review; assessed ageing/scenario; independent Guardian diagnostics/hash proof | Physical offline voice/image OCR; complete health/external reference dedup; automation/plugin/crash/emergency workflows | 3/6 = 50% |
| 10 QA/release | Local strict builds; local regression E2E; loopback emulator deny-all; offline static PWA/worker | Locked reproducible remote CI/dependency scan; native Android/physical device; real-data migration rehearsal; actual cloud/Drive and trusted head; full release/rollback/owner acceptance | 4/9 = 44% |
| **Overall grouped gate evidence** | **38 verified** | **30 open** | **38/68 = 56%** |

Evidence mapping: Phase 01–02 `MASTER_BLUEPRINT`, `PROJECT_DECISIONS`, `FEATURE_INVENTORY`, `SETUP_STATUS`; Phase 03 `PHASE03_*`, navigation TS + Python and business UI regression; Phase 04 `PHASE04*`, finance and business test suites; Phase 05 `PHASE05_FINAL_READINESS` + 05A–P reports, data + browser recovery/vault + local emulator suites; Phase 06 `PHASE06_FINAL_READINESS` + 06A–L reports, current business/customer/test suites; Phase 07–10 v8 handover, source packages and fresh regression. Historical claims of completion are explicitly superseded by this gated audit. The 75 named logical modules are an architecture taxonomy, not 75 delivered production modules. Several package directories and Android project are placeholders; current web app is DOM/MJS/TS, not the proposed React/Vite/Capacitor product.

## Confirmed findings and correction
| ID | Severity / actual observation | Correction and evidence |
|---|---|---|
| A-01 | Performance: previous dashboard recalculated historical projection, all balances and journal activity for every sort/filter. `web-business` restored a second ledger on every read. | Cache immutable dashboard aggregates per ledger identity/revision and month/cutoff; two entries max. Reuse a session-scoped restored read model only after full authenticated storage/anchor/recovery read; clear on changed head, error/lock/close. Cross-tab stale head still rejected. `dashboard.test.mjs`, `business-integration.test.mjs`. |
| A-02 | Integrity gap: double entry and encrypted SHA-256 ciphertext anchors already existed, but no deterministic per-event and posting hash-chain proof for independent comparisons. | Reuse canonical event wires and existing balanced postings; domain-separated SHA-256 chain per sequence, owner and stream, final head binds counts and both chain heads. Exact decimal strings for BigInt. Independent golden vectors, reorder/truncation/posting alteration/owner mismatch and invalid journal tests. Guardian audit action computes only after canonical replay and independent balance checks, and compares an explicitly supplied retained head at its declared revision (including a historic prefix). No new ledger schema or unsafe repair. |
| A-03 | UI responsiveness: XLSX generation executed synchronously on main UI thread; cryptographic chain must not add more blocking. | Dedicated one-job module worker for all six UI XLSX routes (activity/master/custom/annual/cashbook/passbook) and hash-chain audit. Worker receives only necessary report data or canonical log, never key/PIN/auth token, no database/write adapter. Timeout, busy rejection, cancellation on commit/privacy/lock/pagehide; discard results on stale revision/generation, retain critical PIN export. Chromium actual XLSX and hash chain, actual offline PWA worker, cancellation/timeout tests. |
| A-04 | Documentation stale: old risk register and test plan said no runtime/no tests despite current verified implementation. | Preserve historical records, add final audit and current explicit partial classifications. No false production acceptance. |
| A-05 | Release dependency gap: package manifest lacks reviewed dependency lock; no executable CI workflow. | Attempted exact tested dev-tool lock in isolated temporary directory; registry operation timed out without lock. No unverified dependency manifest or lock committed. No remote CI claimed. Requires legitimate registry access and reproducible review. |
| A-06 | Production scale risk: business/checkpoint log bounded to 2,000 events/8 MiB and 64 command batches; replay/commit still synchronous and whole-log. UI render and initial report projections can still block on large histories. | Preserved fail-closed bounds; local cache and worker reduce repeated read/export work without weakening validation. Durable segmented journal/read-model and stress/device tests require a compatible migration design; do not raise bounds or claim zero-hang. |
| A-07 | Real deployment/security boundary absent: deny-all candidate Firestore, mocked SDK/Drive, external anchor not independently provisioned, physical Android absent. | Maintain fail-closed cloud writes, no fake credentials/remote ACK; previous encryption and recovery unchanged. Local emulator tests validate only owner probe and deny-all file. Production remains blocked. |

## Architecture placement of three requested features
- Read-Model: `packages/accounts/src/dashboard.mjs` and `web-business.mjs`, consumed by Dashboard/customer filters and existing read API. Derived, RAM-only, revision/anchor scoped; no new Firestore document/write/listener or duplicate authoritative balances. Current demo already uses zero Firestore financial reads, so no observed cloud-cost reduction or projected savings claim. Future remote model must be generated by a trusted append/ACK path, version/owner bound, validated/rebuilt from ledger, and measured using real usage under Spark; no unsafe client aggregate writes.
- Double-Entry + Hash Chain: existing `financial-core/src/{core,unified,accounting}.ts` remains authoritative, `packages/data/src/ledger-hash-chain.mjs` derived proof, Guardian > Audit > Verify hash chain in background. No additional transactions, no change to historical ciphertext/archives/wires. An independently retained prior revision may be compared against the reconstructed exact prefix after legitimate appends. A locally recomputed head alone does not prove anti-rollback; independent trusted retained head/signature/receipt still required. No password or key used for the derived proof. Exact positive/negative posting checks and canonical replay precede comparison.
- Web Workers: `apps/web/business-demo/{ledger-worker,read-worker}.mjs`, explicit export and hash-proof work. Same-origin static module, existing CSP worker-source self, offline static build includes both scripts and hash module. Critical writes, storage/recovery, authority, PIN and final download remain on trusted main application path. Bounded job lifetime; no automatic network job. Heavy commit/replay/DOM render, native work and benchmark acceptance remain open; no guarantee of zero hang.

## Complete pending work register (grouped; keep every prior requirement)
P0 — Release-blocking: genuine owner identity/key custody/lockout and recovery, external trusted signer/anchor/ACK, safe multi-device sync/conflict/pending queue; versioned legacy export and exact reconciliation for all IDs, original principal, historic terms and month locks, allocations, documents/audit/pending; no invented data; independently retained backup and verified recovery, device/Drive true month-end/15-day retention with no unsafe cleanup; approved financial rules and complete exact click-path acceptance; native Android/platform permission/lifecycle/security and production-grade dependency lock/CI/rollback. Candidate currently has deny-all remote rules by choice, not broken permissions to relax. Verify previous exposed OAuth secret revocation without exposing it. No paid backend or live data by assumption.

| Parity group | Outstanding acceptance / implementation work |
|---|---|
| DASH | Actual sync status, exact legacy buttons/dual-ring/drilldowns, favourites/recent/saved filters, large-list pagination/virtualization; compare local and trusted remote read model if authorized. |
| NAV | Native Back/exit, deep links, dialog/dirty-draft/focus/accessibility and entire action map. |
| CUST | All legacy customer/guarantor/contact forms and action combinations, full migration and call/share QA. |
| PRIN | Signed-off proration/fixed transition/rate effective/defaults and historic golden cases. |
| PAY | All month-past-due and half/full/quick/voice options, approved other correction/refund rules, persistent UTR dedup and physical payment evidence. |
| WAL | Approved refund/fee/compound eligibility/fixed-interest behavior and full click-path equivalence. |
| UDH | All legacy edit/repayment/closure/share paths; approved partial conversion. |
| PROM | Actual offline native scheduling, lock-screen privacy, test/delivery, explicit user share; closing time decision. |
| DOC | Real native share/call/print/document permissions, Marathi fonts and full legacy action verification. |
| SETT | Approved full/pro-rata/waiver/partial/fee/reopen policy, verify quote vs actual. |
| DAY | Real dated reconciliation and every filter/drilldown/share combination. |
| MONTH | Import origin, historical full action mapping and immutable month/year statement. |
| CASH | Approved opening/real income/capital/auto-cashbook categories; real bank reconciliation and correction policy. |
| CLOSE | Verified closed month permanent statement/archive and independent retention proof. |
| REPORT | Physical Marathi printing, real Excel/import/export verification, all legacy variants/user settings and exact totals. |
| CALC | Legacy golden inputs and physical share/tool integration, unresolved day-count policies. |
| SMART | Real offline Marathi/English image OCR/on-device voice, vendor SMS formats, durable reference dedup, manual confirmation. |
| ANALYT | Full independently verified safety health pillar, charts/forecast acceptance without fake predictions. |
| SEC | Real owner login/biometrics/face/screen-off/recents/screenshot protection, failed-attempt alert, secure native PIN/key provisioning, rate/default settings. |
| BACK | Reliable native 5-hour/15-day/monthly independent copies, Drive consent/auth/receipt/drop, phone folder, safe verified cleanup/pre-restore and manual/weekly share. |
| SYNC | Trusted protocol, durable key/anchor, remote atomic enforcement & ACK, real offline multi-device convergence/conflict; remain fail-closed under Spark. |
| GUARD | Real performance/crash/queue/update recovery, safe cache cleanup and emergency read-only, independently retained hash head; worker/scale benchmarks. |
| RECYCLE | Full safe legacy action mapping, authorized deletion semantics only; verify historical restore/migration. |
| PWA | Physical install/updates, old-cache cleanup after safe rollout, manifest and hosting CSP headers, rollback/restart device QA. |
| Additional approved advanced scope | Automation builder, plugin isolation/interface, custom reporting, draft recovery, accessibility, versioned migrations, optional local AI. Never bypass current ledger/authorization. |

## Verification and release outcome
| Gate | Actual result |
|---|---:|
| Node finance/data/customers/business/navigation | 383/383 PASS |
| Chromium browser complete regression | 90/90 PASS |
| Python Chromium navigation | 13/13 PASS |
| Isolated Firestore emulator (owner-only synthetic read probe and actual candidate deny-all) | 2/2 PASS |
| Distinct local tests | 488/488 PASS, zero final failures |
| Final retained-prefix comparison extension: affected Chromium Guardian, XLSX and PWA | 3/3 PASS (already counted in distinct 90) |
| Strict TS + both demo builds, ESLint, MJS syntax, diff whitespace | PASS |
| Built static import graph | 46 JavaScript modules, 0 cycles, 0 missing static imports |
| Static PWA assets | 50 SHA-256-bound assets; actual offline worker and tamper rejection PASS |
| Production dependency vulnerability scan, clean install/reproducible lock, remote CI, native/full release | NOT VERIFIED |

Full local run used Node 24.22.3, TS 5.8.3, ESLint 9.39.1, Chromium 140 and installed Playwright; Firestore emulator v1.19.8, loopback only. Full 90 browser suite then affected 3/3 retest after historic-prefix UI/worker refinement; no repeated unchanged full tests. Initial targeted browser compare failed due to maximum-length Chrome input replacement behavior; exact DOM value fixture corrected, final targeted and broad tests pass. No runtime dependency or persisted database/ledger format change. Registry lock attempt returned no lock within the timeout. No claim that all 488 tests were rerun after last isolated prefix extension, no remote CI pass inferred. Source-based risk review and local synthetic tests do not prove absence of hidden bugs. Actual bank/customer data and current live legacy app were not touched.

**Release decision: NO-GO for production.** Safe local/synthetic candidate improvements are verified. P0 prerequisites above remain. Keep draft branch, no merge/deploy/publish Firebase rules/real data/paid services. Review the exact GitHub head and handover for continuation.
