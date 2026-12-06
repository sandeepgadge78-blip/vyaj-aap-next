# Local verification tooling
`sh scripts/build-business-demo.sh` compiles the synthetic business workspace and its hashed, static-only offline shell. `sh scripts/build-navigation-demo.sh` builds navigation fixtures. No production data or credentials are required.

`sh scripts/verify-release.sh` runs the local build, lint, Node, Chromium, navigation and Firestore emulator checks using already-installed tools. Set `VYAJ_TEST_CHROMIUM` to a working local Chromium executable and `FIRESTORE_EMULATOR_HOST` to the isolated loopback emulator (`127.0.0.1:port`). Missing prerequisites or failed gates fail the script. This does not certify native devices, real Firebase/Drive, migration, release-lock reproducibility, or production readiness. No merge or deployment is performed.
