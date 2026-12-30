#!/bin/sh
# What has to pass before a push: private names in what is new since --base, types, the build and the tests. GitHub runs the
# same, and the tests in browsers too. Steps that do not wait for each other run at once, and all that fail are reported.
# Usage: tools/precheck.sh [--base <ref>]
set -eu
cd "$(dirname "$0")/.."
base=origin/main
[ "${1:-}" != --base ] || base=${2:?--base needs a ref}
tools/packages.sh
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
node tools/check-public.ts --base "$base" >"$logs/public" 2>&1 & public=$!
npm run --silent types >"$logs/types" 2>&1 & types=$!
npm run --silent build >"$logs/build" 2>&1 & build=$!
npm test >"$logs/test" 2>&1 & test=$!
failed=
wait $public || failed="$failed public"
wait $types || failed="$failed types"
wait $build || failed="$failed build"
wait $test || failed="$failed test"
for each in $failed; do printf '\n--- %s failed\n' "$each"; tail -n 60 "$logs/$each"; done
[ -z "$failed" ] && echo "precheck passed"
