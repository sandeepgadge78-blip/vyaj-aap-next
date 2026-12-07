# Phase 10 — QA Release Gate, CI Checks & Android Capacitor Contract

Phase 10 establishes repeatable CI/release-gate checks and Capacitor Android bridge configuration while preserving all owner-approval and zero-auto-deploy safety gates (`RELEASE_GATE.md`).

## Implemented in Phase 10 (`phase09-10/guardian-release-gate`)
1. **Unified Release Gate Runner (`scripts/run-release-gate.mjs`, `package.json` `verify:all` & `verify:arch`):**
   - Executes all 4 TypeScript configurations (`tsconfig.finance.json`, `tsconfig.navigation.json`, `tsconfig.navigation-demo.json`, `tsconfig.web.json --noEmit`), Vite production build (`dist/web`), ESLint (`packages`, `tests`, `scripts`), `verify-architecture.mjs`, and all 276 sandboxed Node unit/integration tests in one deterministic command.
2. **Checks-Only CI Workflow (`.github/workflows/ci.yml`):**
   - Runs `npm run verify:all`, `tests/data/journaled-financial-service.test.mjs`, and sequential Chromium browser tests (`tests/browser/*.test.mjs`) on PRs and feature branches with zero production secrets and zero auto-deployment.
3. **Capacitor Android Bridge Config & Runtime Adapter (`apps/android/capacitor.config.json`, `apps/android/src/native-security-contract.ts`, `apps/web/src/app/platformBridge.ts`, `apps/android/README.md`):**
   - Configures strict HTTPS scheme (`allowMixedContent: false`, `webContentsDebuggingEnabled: false`, `webDir: "../../dist/web"`), typed interfaces for Android Keystore / `BiometricPrompt` / `FLAG_SECURE` / SQLite checkpointing, and safe browser PWA vs Capacitor detection in System Info (`SystemGuardianAndRecycle.tsx`).

## Explicit Owner-Approval & Hardware Gates Still Required Before Production Release
1. Stacked branch merge into `develop` (never auto-merged).
2. Live Android Studio / Gradle APK build & physical-device tests (Android SDK / release keystore are external to this host).
3. Live Firebase Spark Demo Auth/Rules publish, Drive OAuth consent screen review, and any owner-approved legacy data migration run.
