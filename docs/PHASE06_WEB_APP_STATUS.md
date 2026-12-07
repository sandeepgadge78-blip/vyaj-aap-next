# Phase 06 — React + Vite + TypeScript Web App Foundation

Builds the interactive browser application in `apps/web` (`vite.config.ts`, `tsconfig.web.json`) on top of the verified Phase 03 navigation core, Phase 04 `BigInt` financial core, Phase 05 encrypted IndexedDB storage & crash recovery, Phase 05L/05N backup vault, and Phase 05O migration dry-run planner.

## Implemented in this slice
- **App Shell & Security (`apps/web/src/app/App.tsx`, `engine.ts`, `LockScreen.tsx`):** 6-digit PBKDF2-SHA256 PIN setup & unlock, 5-attempt 30s lockout, 60s inactivity/visibility/pagehide lock (`navigation/core.ts` + `AppLockController`), non-extractable AES-GCM local ledger `CryptoKey` in IndexedDB, critical PIN permit modal, and crash recovery resume prompt.
- **Navigation & Shell:** Header privacy toggle (`₹•••••`), Menu & Notifications overlays with single-guard `popstate` history (no stale modal replay), and Classic / Advanced / Business 5-slot bottom bar.
- **Dashboard & Operating Modes:** `Simple` / `Pro` / `Ultra` modes, month selector (`YYYY-MM`), `BigInt` KPI cards (`totalPrincipal`, `netLiquid`, `totalDue`, `interestIncome`, `totalUdhaariOutstanding`), and quick actions.
- **Customer 360 & Loans (`CustomerWorkspace.tsx`):** Smart search, status/job filters, `open-loan`, 4 tabs (`हिशोब` assess/collect/wallet, `मुद्दल/दर` principal add/reduce & future effective-month rate changes, `वायदे/संपर्क` contact/promises/notes, `साधने` live `settlementQuote` foreclosure preview & close/reopen).
- **Udhaari & Cashbook (`UdhaariCashbook.tsx`):** Udhaari open/topup/repay + pending/paid filter, Quick Collection, Double-entry Cashbook (`cash`/`bank` vs `capital`/`expense`) + journal table + month lock (`lock`).
- **Calculators, Backup & Migration Dry-Run (`ToolsBackupSettings.tsx`):** `BigInt` Interest Preview (`monthly`/`daily`/`yearly Actual/365`) & `emi` calculator (`reducing`/`flat` 1–360 months), `VYAJBKP1` `.vyaj` export/restore, `manual`/`emergency`/`monthly-permanent` vault controls, legacy `.enc.json` / `format: 3` dry-run migration validator, and theme/flag controls (`ALWAYS_ON_GUARDS` non-disableable).

## Remaining Phase 06–10 scope
- A4 portrait Master PDF & UTF-8 BOM Excel/CSV export UI, Digital Receipt + Offline UPI QR modal, Document Vault image upload UI, Marathi Voice / OCR / Bank SMS parser UI, Analytics charts / Risk Radar / Universal Search UI, System Guardian 6-tab UI, live Firebase Auth/Firestore sync UI, Google Drive OAuth UI, and Capacitor Android native build.
