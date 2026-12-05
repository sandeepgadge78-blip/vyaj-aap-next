#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tsc -p tsconfig.navigation-demo.json
cp apps/web/demo/index.html apps/web/demo/style.css dist/navigation-demo/
