# Phase 06 — Complete Legacy Parity Web App (`apps/web`)

Phase 06 delivers full offline-first legacy feature parity in React + Vite + TypeScript on top of Phase 03 navigation core, Phase 04 `BigInt` financial core, and Phase 05 encrypted IndexedDB storage, recovery journal, retention vault, and migration dry-run engine.

## Implemented Parity Modules
1. **Security, Lock & PWA Shell (`LockScreen.tsx`, `manifest.webmanifest`, `sw.js`, `ToolsBackupSettings.tsx`):**
   - 6-digit PBKDF2-SHA256 PIN setup & unlock, 5-attempt lockout, 60s inactivity / background / `pagehide` lock, single-use Critical PIN permits, WebAuthn availability indicator, Safe Cache Clean, and standalone portrait PWA offline shell.
2. **Customizable 9-Section Dashboard & Navigation (`App.tsx`):**
   - `modeStrip` (`Simple` / `Pro` / `Enterprise 360`), `alerts` + Promise Alert Drawer, `monthHero` (Master A4 PDF / UTF-8 BOM CSV / Month Activity / Day Summary), `healthCard` (0–100 score across 5 financial pillars), `backupBar` (weekly `.vyaj` reminder), `kpiPair` drilldowns, collection progress & pending split visualizations, `toolsStrip` (feature-flag gated), Privacy Mask (`₹•••••`), Voice/SMS shortcut, Smart Notification Center, Menu + Bottom Bar layouts (`classic` / `advanced` / `business`).
3. **Customer 360, Loans, Docs, Settlement & QR (`CustomerWorkspace.tsx`, `qrOffline.ts`, `reports.ts`):**
   - Customer create/edit/soft-delete, phonetic/Marathi digit search, status & occupation filters, Guarantor badge, Customer Risk badge (`0–100` repayment-only, zero occupation bias).
   - 4 tabs (`हिशोब`, `मुद्दल/दर`, `वायदे/संपर्क`, `साधने`), FIFO dues allocation (`allocateDuesFifo`), future effective-month rate updates, Advance Wallet Apply/Refund, opt-in compound capitalization, +1/+3/+7d promise presets, Passbook (`all`/`principal`/`interest` + A4 PDF), Digital Receipt + 100% Offline ISO-18004 SVG UPI QR, Vachan Chitthi A4 Print, Foreclosure Quote + Settlement Close/Reopen, and Document Vault image upload/preview/delete.
4. **Udhaari, Daily & Monthly Summaries, Cashbook (`UdhaariCashbook.tsx`, `DayAndMonthScreens.tsx`):**
   - Udhaari open with duplicate-name topup prompt, due/pending/paid tabs, repay/topup, Passbook + Offline QR + A4 Print + WA, Soft-delete, atomic non-cash `convert-udhaari` to interest loan, Double-entry Cashbook + Journal reversal (`reverse-manual`) + Month Lock (`lock`), Daily Business Summary (`day` with prev/next/today, all/in/out tabs, A4 PDF), Monthly Activity Notes (`months` with 4 tabs + A4 PDF).
5. **Calculators, Analytics/Risk/Search, Smart Tools, WA Recovery, System Guardian & Recycle (`ToolsBackupSettings.tsx`, `AnalyticsRiskSearch.tsx`, `SmartToolsAndRecovery.tsx`, `SystemGuardianAndRecycle.tsx`):**
   - `BigInt` Interest Preview (periods + between-dates + quote copy) & EMI Calculator (`reducing` / `flat` 1–360 months).
   - 12-month cashflow chart & 3-month efficiency forecast, Repayment-only Risk Radar, Universal Search.
   - Marathi Voice / Bank SMS / Offline OCR Receipt parser with **strict 2-step confirmation** before ledger commit.
   - WA Recovery Queue (`vyaj` / `udhaari`, priority 1..5, daily cooldown, `10/4/6 IST` & `3/1/0-day` schedule toggles).
   - System Guardian 6 tabs (Financial Audit, Time Machine replay slider, Baseline Compare, Live Browser Self-Tests, Crash Monitor max 40, System Info), Recycle Bin restore / PIN-guarded meta purge, and Immutable Audit Log.

## Remaining Beyond Phase 06 (Phases 07–10 / Owner-Gated)
- Live Firebase Auth / Firestore cloud sync wiring & Google Drive OAuth sync execution on Demo project.
- Capacitor Android native packaging & APK build (`apps/android`).
- Merging stacked branches into `develop` (requires explicit owner approval).
