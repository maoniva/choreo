#!/bin/sh
# Installs the packages where the checkout lacks them or has those of another package-lock.json.
set -eu
cd "$(dirname "$0")/.."
stamp=node_modules/.choreo-lock
if [ -f "$stamp" ] && cmp -s package-lock.json "$stamp"; then exit 0; fi
npm ci --prefer-offline --no-audit --no-fund
cp package-lock.json "$stamp"
