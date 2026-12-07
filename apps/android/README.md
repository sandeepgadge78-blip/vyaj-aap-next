# Android Native Bridge (`apps/android`)

Phase 10 establishes Capacitor Android configuration and strict typed security bridge contracts:
- `capacitor.config.json`: HTTPS Android scheme (`allowMixedContent: false`, `webContentsDebuggingEnabled: false`, `webDir: "../../dist/web"`).
- `src/native-security-contract.ts`: Interfaces for Android Keystore, `BiometricPrompt`, `FLAG_SECURE` screen privacy, SQLite encrypted checkpointing (`packages/data/src/sqlite-store.mjs`), and background WorkManager catchup scheduling.
- Web/PWA runtime uses `apps/web/src/app/platformBridge.ts` to detect whether running inside Capacitor Android vs browser PWA cleanly without breaking offline functionality.

## Native APK Compilation (Pending Host Android SDK / Signing Setup)
Gradle / Android SDK / Keystore signing are not executed on this headless host without owner signing credentials. To wrap & build on an Android SDK machine:
1. Build web bundle: `npm run build:web`
2. Initialize Capacitor Android shell (`npx cap add android` / `npx cap sync android`) referencing `apps/android/capacitor.config.json`
3. Verify `FLAG_SECURE`, `BiometricPrompt`, 60s lock on pause, and SQLite recovery tests on a real device/emulator.
