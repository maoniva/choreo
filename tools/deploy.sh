#!/bin/bash
# Puts a commit in the place of the running Choreo, or of its preview, and goes back if the page does not answer then.
# Each release is a checkout of its own in ~/.local/share/choreo-live/releases, so work in another one changes nothing here.
#   tools/deploy.sh live [<commit>]     the page and `choreo`, from main; also T3 Code's copy of the workflow, and new apps if they changed
#   tools/deploy.sh preview [<commit>]  a second page beside it, from main or a spec's branch, with a copy of Choreo's folder
# The last line it prints is JSON: {"url": ..., "said": ...}.
set -euo pipefail
place=${1:-} wanted=${2:-origin/main}
case "$place" in
live) port=4747 unit=choreo ;;
preview) port=4748 unit=choreo-preview ;;
*) sed -n '2,6s/^# //p' "$0" >&2; exit 2 ;;
esac
export PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$HOME/.local/bin:$PATH"
repo=$(dirname "$(git -C "$(dirname "$(readlink -f "$0")")" rev-parse --path-format=absolute --git-common-dir)")
home=$HOME/.local/share/choreo-live
data=$HOME/.local/share/choreo
link=$home/$([ "$place" = live ] && echo current || echo preview)
mkdir -p "$home/releases"
exec 9>"$home/lock"
flock 9
log() { echo "deploy: $*" >&2; }

# Another fetch at the same moment makes one of them fail.
for attempt in 1 2 3 4 5; do git -C "$repo" fetch -q origin && break; [ "$attempt" != 5 ] || exit 1; sleep $((attempt * 2)); done
commit=$(git -C "$repo" rev-parse --verify "$wanted^{commit}")
from=(origin/main); [ "$place" = live ] || from+=('origin/spec-*')
[ -n "$(git -C "$repo" branch -r --contains "$commit" --list "${from[@]}")" ] || { log "$wanted is not merged into ${from[*]}"; exit 1; }

release=$home/releases/$place-${commit:0:12}
if [ ! -f "$release/.built" ]; then
    [ -e "$release/.git" ] || git -C "$repo" worktree add -q --force --detach "$release" "$commit"
    (cd "$release" && tools/packages.sh && npm run --silent build) >&2
    touch "$release/.built"
fi

if [ "$place" = preview ]; then
    mkdir -p -m 700 "$data-preview"
    for each in posts media replies linear-keys threads.json; do
        rm -rf "${data:?}-preview/$each"
        [ ! -e "$data/$each" ] || cp -a --reflink=auto "$data/$each" "$data-preview/$each"
    done
    # The projects made in the preview stay for as long as it goes on with the same work. Once that is live, or when it changes to other
    # work, whose tables can differ, it starts again from a copy of the real ones, and the file with them is kept as last.sqlite.
    shown=$(git -C "$link" rev-parse HEAD 2>/dev/null || true)
    is_in() { git -C "$repo" merge-base --is-ancestor "$1" "$2" 2>/dev/null; }
    if [ -n "$shown" ] && [ -e "$data-preview/choreo.sqlite" ] && is_in "$shown" "$commit" && ! is_in "$shown" "$(git -C "$home/current" rev-parse HEAD)"; then
        log "the preview keeps its projects"
    else
        # Not a plain copy, which could catch the database in the middle of a write. Under another name first, since the preview that still
        # runs can make the file again at any moment.
        rm -f "$data-preview"/next.sqlite*
        [ ! -e "$data/choreo.sqlite" ] || (umask 077; node -e 'new (require("node:sqlite").DatabaseSync)(process.argv[1], { readOnly: true, timeout: 5000 }).prepare("vacuum into ?").run(process.argv[2])' "$data/choreo.sqlite" "$data-preview/next.sqlite")
        [ ! -e "$data-preview/choreo.sqlite" ] || mv -fT "$data-preview/choreo.sqlite" "$data-preview/last.sqlite"
        rm -f "$data-preview"/choreo.sqlite*
        [ ! -e "$data-preview/next.sqlite" ] || mv -fT "$data-preview/next.sqlite" "$data-preview/choreo.sqlite"
    fi
fi

point() { ln -sfn "$1" "$link.next"; mv -T "$link.next" "$link"; }
restart() {
    systemctl --user link --quiet --force "$link/$unit.service"
    systemctl --user daemon-reload
    systemctl --user restart "$unit"
}
# The page it serves is this release's, and what the page asks for is answered.
answers() {
    for _ in $(seq 45); do
        if curl -sf --max-time 5 "http://127.0.0.1:$port/" | cmp -s - "$1/dist/index.html" \
            && curl -sf --max-time 20 -o /dev/null "http://127.0.0.1:$port/api/state"; then return 0; fi
        sleep 1
    done
    return 1
}
before=$(readlink -f "$link" 2>/dev/null || true)
[ -d "$before" ] || before=
if [ "$before" != "$release" ] || ! answers "$release"; then
    point "$release"
    restart
    if ! answers "$release"; then
        log "$place did not answer with $commit; its log: journalctl --user -u $unit"
        if [ -n "$before" ] && [ "$before" != "$release" ]; then point "$before"; restart; answers "$before" && log "went back to $before"; fi
        exit 1
    fi
fi

name=$(tailscale status --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).CertDomains?.[0] ?? ""')
tailscale serve status --json | grep -q "\"$port\"" || tailscale serve --bg --https=$port $port >&2
said="Choreo's $place is at ${commit:0:9}."
if [ "$place" = live ]; then
    ln -sfn "$link/bin/choreo" "$HOME/.local/bin/choreo"
    if [ -n "$before" ] && ! git -C "$repo" diff --quiet "$(git -C "$before" rev-parse HEAD)" "$commit" -- src-tauri tools/app.ts src/apps.ts; then
        mkdir -p "$HOME/.cache/choreo-app-target"
        ln -sfn "$HOME/.cache/choreo-app-target" "$release/src-tauri/target"
        if (cd "$release" && node tools/app.ts share) >&2; then said="$said New Mac and iPhone apps are out."; else said="$said The apps could NOT be built: run \`node tools/app.ts share\` and see why."; fi
    fi
fi

# The three newest of each place stay, to go back to.
for old in $(ls -dt "$home/releases/$place-"* | tail -n +4); do
    [ "$old" = "$before" ] || git -C "$repo" worktree remove --force "$old" || log "kept $old"
done

if [ "$place" = live ]; then
    # Last, because T3 Code reads its workflows again when one changes.
    kept=$HOME/.t3/workflows/choreo-implement.ts
    if ! cmp -s "$release/workflows/choreo-implement.ts" "$kept"; then
        cp "$release/workflows/choreo-implement.ts" "$home/workflow.next"
        mv "$home/workflow.next" "$kept"
        said="$said T3 Code has the new workflow."
    fi
fi
node -p 'JSON.stringify({ url: process.argv[1], said: process.argv[2] })' "https://$name:$port/" "$said"
