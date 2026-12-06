# VYAJ INFINITY X — Owner Test Candidate (synthetic, NOT production)
This package is safe for synthetic manual testing; do not enter real customer records. No merge, deploy, production data, paid services or Firebase publication is authorized. It is not a signed APK or a completed production app.

## 1. Start PC browser test (no dependency installation for prebuilt ZIP)
1. Extract ZIP into a new empty folder. Node.js 22.16+ or 24 LTS must already be installed.
2. Windows: double-click `launch-demo.cmd` and leave its window open. macOS/Linux: from extracted folder run `node scripts/serve-local-demo.mjs`.
3. In Chrome/Edge open `http://localhost:5173/?secure=1`. Use the same hostname/port each time to access that browser's encrypted storage. Do not use a network address.
4. Select Create empty workspace, a unique test name, Generate data key; retain that random key privately (not in chat or Git), enter a new synthetic six-digit PIN, open. Tab PIN is NOT native or permanent. Copy the confirmed head externally after each test write. Create synthetic fixtures. Resume using same database name, data key and latest trusted head; never guess or overwrite an old head.
5. Exercise all menus: dashboard filters/privacy, customer CRUD and accounts, principal/rate changes, full/partial payments and wallet, promises, udhaari, receipts, day/month/year, reports and Excel, bank candidate review, Guardian, lock/navigation, backup schedule, manual encrypted download/restore into a DIFFERENT empty test workspace. Verify exact balances, retained original principal, no duplicate payment on retry, and old/closed month protection.
6. Prepare offline shell, reload, then disconnect internet and repeat synthetic read/write/reopen. Verify backup in an independently selected file. Do not delete existing files or browser data. Record failures (screen, expected/actual without PII).
7. Close the command window to stop the local static server. Data remains in that browser's local encrypted database.

## 2. Isolated Firebase Auth test — only if owner has approved demo account/config
- Open Firebase console and confirm project ID exactly `vyaj-infinity-x-demo` (NOT the old/live project), Spark plan, verified existing test owner, and enabled email/Google providers. Use approved localhost authorization. Copy Web API key, Web App ID and expected UID from that demo console only. No secrets/service-account JSON or client secret.
- Double-click `launch-cloud-probe.cmd` or run `node scripts/serve-local-demo.mjs --cloud-probe` in a separate terminal. Open `http://localhost:5174/`. Confirm demo configuration, prepare, explicitly sign in, verify owner identity/session; check sign-out and background lock. Test Google only with the already intended demo owner, since selecting another account may create a new demo Auth user. Never enter live project config. Probe checks returned issuer/audience/UID/provider/verified-email/expiry; supplied API key must be verified by owner before sign-in. No Firestore read/write or financial session is connected to this page.
- Auth PASS does not prove remote synchronization. Financial writes remain fail-closed under current Spark architecture. No paid backend activation.

## 3. Android device
- Source candidate in GitHub `apps/android`, not a compiled APK in ZIP. Android Studio/Gradle 8.9, JDK17/SDK35 and reviewed dependency install/build required. Repository README has commands. Build debug only and test on Samsung S23 Ultra. Confirm screen capture/recents concealment, pause/resume returns to locked screen, back/exit, local ledger persistence via explicit reopen, network blocked. No real records.
- Device keystore, biometrics, app-file export/restore, durable notifications/5-hour background backup, actual Drive and physical OCR/voice remain additional native engineering/verification, not magically enabled by the wrapper.

## 4. Legacy migration
- New offline backup reader supports pinned old app's v16 AES-GCM envelope, format-3 full account image and explicitly marked partial image. From synthetic app select Legacy encrypted backup review. No import or upload. Use synthetic backups first; do NOT select real backup until separate approval.
- Required for real migration: authorized complete read-only legacy .enc.json export with its passkey retained offline, owner UID, separately verified audit/outbox and source financial totals by accounts/month, and approved unresolved accounting policies. Format-3 export itself omits audit logs and pending outbox, partial export omits documents/statements. Never treat missing records as zero. The report validates encrypted file/record groups/recorded paise sums; it is not an actual migration or independent verification of outstanding balances. Import remains disabled until safe mapping, pre-backup, isolated rehearsal, exact reconciliation and separate activation approval.

## 5. Release/approval
- For source development: `npm ci --ignore-scripts`, reviewed dependency audit, Playwright Chromium and Python Playwright; `sh scripts/verify-with-emulator.sh` (isolated loopback only; Java/emulator cache required). Check exact commit, no skipping failures. Manual CI workflow defined, not dispatched; GitHub Actions quota/approval and default-branch availability needed. No auto deployment.
- Actual owner manual acceptance and production authorization are separate. Preserve all legacy data and unresolved gates. Report results without screenshots showing personal records, private keys or credentials.
