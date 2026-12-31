#!/bin/sh
# Gets a machine in Claude Code's cloud ready for this repository: Node 24, the packages, and the browsers of the tests.
# Run it once; it says which file each later shell has to source.
set -eu
cd "$(dirname "$0")/.."
env_file=/tmp/choreo-env.sh
# As `engines` in package.json asks.
is_new_enough() { "$1" -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 24 || (major === 24 && minor >= 2) ? 0 : 1)' 2>/dev/null; }
node=
for each in "$(command -v node || true)" /opt/node24/bin/node "$HOME"/.nvm/versions/node/v24*/bin/node /tmp/choreo-node/bin/node; do
    if [ -n "$each" ] && [ -x "$each" ] && is_new_enough "$each"; then node=$each; break; fi
done
if [ -z "$node" ]; then
    archive=$(curl -sSfL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | awk '/linux-x64.tar.xz$/ { print $2 }')
    mkdir -p /tmp/choreo-node
    curl -sSfL "https://nodejs.org/dist/latest-v24.x/$archive" | tar -xJ --strip-components=1 -C /tmp/choreo-node
    node=/tmp/choreo-node/bin/node
fi
printf 'export PATH="%s:$PATH"\n' "$(dirname "$node")" >"$env_file"
. "$env_file"
tools/packages.sh
if npx playwright install --with-deps chromium webkit >/tmp/choreo-browsers.log 2>&1; then browsers="chromium and webkit"
else browsers="none, so leave the browser tests to GitHub and say so (/tmp/choreo-browsers.log)"; fi
echo "ready: node $(node -v), browsers: $browsers. In each shell: . $env_file"
