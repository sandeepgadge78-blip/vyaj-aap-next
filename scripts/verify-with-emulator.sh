#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PATH="$PWD/node_modules/.bin:$PATH"
# Firebase CLI reads only loopback emulator config; the tests explicitly reject all nonlocal hosts.
CI=true firebase emulators:exec --only firestore --project demo-vyaj-owner-probe --config firebase.demo.json 'sh scripts/verify-release.sh'
