// PROTOTYPE for issue #70, never to be merged: the page over stand-ins only, on port 4751. Everything in it is made up, and lives in a
// temporary folder. Every few minutes the times move on, so that what "runs for 9 minutes" still does so hours later.
// `npm run prototype` builds the page and starts it.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addItem, addThread, emptyT3, t3Command } from "../fixture.ts";

const PORT = 4751;
const root = mkdtempSync(join(tmpdir(), "choreo-prototype-"));
// Before anything of the server is read, so that nothing can fall back to the owner's own folders.
const t3 = t3Command(root);
Object.assign(process.env, { HOME: root, T3_FOLDER: join(root, "t3"), CHOREO_FOLDER: join(root, "store"), T3_CLI: t3, GH_CLI: join(root, "gh-cli") });
const { makeServer } = await import("../../src/server.ts");
const { openT3 } = await import("../../src/runner/t3.ts");
const { openGitHub } = await import("../../src/github.ts");
const { openDetails } = await import("../../src/details.ts");
const { checkAttachment, checkPost, openStore } = await import("../../src/store.ts");

const db = emptyT3(join(root, "t3"));
const store = openStore(join(root, "store"));
let now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

// --- What the tickets say

const REPO = "https://github.com/maoniva/notebook";
const LONG = `## What the owner sees

A long press on a word opens a menu above it, as the iPhone's own menus do. Today the menu opens where the finger is, so the finger covers it, and near the top of the screen it is cut off.

- The menu opens **above** the word, and below it only where there is no room above.
- It points at the word with a small arrow, also when it is pushed in from the edge of the screen.
- The word stays marked while the menu is open.
- A scroll closes it. So does a press anywhere else, which does nothing besides.

## What it holds

| Entry | When | What it does |
| --- | --- | --- |
| Copy | always | Copies the word, or all that is marked |
| Look up | one word | Opens the dictionary of the system |
| Turn into a link | in a note that can be written in | Asks for the address in place |
| Remove the link | on a link | Keeps the words |

## How it is built

The place is worked out in one function, \`placeMenu(word, menu, screen)\`, which knows nothing of the page and so can be tested on numbers alone:

\`\`\`ts
export const placeMenu = (word: Box, menu: Size, screen: Box): Placed => {
  const above = word.top - menu.height - GAP
  return above >= screen.top ? { side: "above", top: above } : { side: "below", top: word.bottom + GAP }
}
\`\`\`

The keyboard counts as the edge of the screen. The notch does too, in landscape.

## Not part of this

- The menu of a picture, which is its own ticket.
- Anything on the Mac, where the menu stays at the pointer.

## Done when

- [ ] The menu never covers the word it is about, nor leaves the screen, in portrait and in landscape.
- [ ] VoiceOver reads the entries in their order, and closing it goes back to the word.
- [ ] The browser tests cover a word in the first line, in the last one, and one beside the edge.
- [ ] Screenshots of all three are posted.
`;
const KEYBOARD = `## What the owner sees

When the keyboard goes away, the toolbar of a note goes with it in one movement. Today it hangs in the middle of the screen for half a second and then jumps.

- The toolbar follows the keyboard's own curve, both up and down.
- Dragging the keyboard away with a finger takes the toolbar along.
- With a hardware keyboard the toolbar stays at the bottom of the screen.

## How it is built

The app says how high the keyboard is and how long it takes to get there. The page keeps that in \`--keyboard\` and \`--keyboard-ms\`, and nothing else measures the screen.

## Done when

- [ ] No frame shows the toolbar away from the keyboard's edge, checked in a screen recording.
- [ ] The text that is written stays in view throughout.
- [ ] It works after the app was in the background.
`;
const PULL = `Closes #1198.

## What changes

The toolbar of a note now moves with the keyboard, on the same curve and for the same time. The app sends both once, when the keyboard starts to move, and the page does the rest in CSS.

- \`keyboard.ts\` is the only place that hears of the keyboard. Three other listeners are gone.
- A drag sends its height for each frame, without a transition.
- The scroll position is kept from the bottom, so that the line being written stays where it is.

## How it was checked

- New browser tests with a stand-in for the app's messages: up, down, dragged halfway and let go, and a hardware keyboard.
- A screen recording on a phone, looked through frame by frame. Its frames are in the artifacts.
- \`npm run check\` passes.

## Left out

The iPad's floating keyboard has no edge to follow. The toolbar stays at the bottom there, as before. It is written down in #1207.

## For the reviewer

Start with \`keyboard.ts\`. The change in \`note.tsx\` is only what it no longer needs, and most of the lines are tests.
`;
type Said = { by: string; ago: number; body: string };
const issues: Record<string, { title: string; body: string; made: number; closed?: boolean; comments: Said[] }> = {
  940: { title: "Native menus on the iPhone", body: "Menus, the keyboard and the selection of the notes are to feel as those of the iPhone's own apps.", made: 3000, comments: [] },
  1195: { title: "A menu opens on a long press", body: "A long press opens the menu, with the haptic of the system.", made: 2900, closed: true, comments: [{ by: "maoniva", ago: 700, body: "Works well." }] },
  1198: { title: "The toolbar leaves with the keyboard", body: KEYBOARD, made: 2890, comments: [
    { by: "maoniva", ago: 1500, body: "The drag is what bothers me most. If the rest takes long, do that first." },
    { by: "notebook-agent", ago: 119, body: "**Reviewed in 3 rounds** by two reviewers. All findings are settled.\n\n- 5 fixed\n- 1 not changed: the name `--keyboard-ms` stays, since the app already sends it so." } ] },
  1200: { title: "The menu of a word opens above it and out of the finger's way", body: LONG, made: 2880, comments: [
    { by: "maoniva", ago: 1480, body: "Look at how Notes does it on the phone itself: the menu moves aside *before* it flips to below. I would like the same." },
    { by: "notebook-agent", ago: 1100, body: "The order is then:\n\n1. above, centred on the word\n2. above, pushed in from the edge\n3. below\n\nI changed the first point of the ticket to say so." },
    { by: "maoniva", ago: 1090, body: "Yes, exactly." } ] },
  1201: { title: "Closing checks on a real phone", body: "Once all tickets landed: go through the spec on a phone, and post a recording.", made: 2870, comments: [] },
  1203: { title: "A second press selects the whole line", body: "Two presses select the word, three the line, as elsewhere on the phone.\n\n## Done when\n\n- [ ] The handles of the selection can still be dragged.", made: 2860, comments: [] },
};
type Checked = { name: string; from: number | null; to: number | null; is: "SUCCESS" | "FAILURE" | "" };
const pulls: Record<string, { ticket: string; title: string; body: string; state: string; made: number; branch: string; size: [number, number, number]; checks: Checked[] }> = {
  1311: { ticket: "1198", title: "The toolbar leaves with the keyboard (#1198)", body: PULL, state: "OPEN", made: 119, branch: "claude/issue-1198-5c1f", size: [312, 148, 11], checks: [
    { name: "Browser tests (WebKit)", from: 9, to: 2.6, is: "FAILURE" }, { name: "Browser tests (Chromium)", from: 9, to: null, is: "" }, { name: "iPhone app", from: 8.4, to: null, is: "" }, { name: "Merge check", from: null, to: null, is: "" },
    { name: "Types", from: 9.2, to: 8.6, is: "SUCCESS" }, { name: "Build", from: 9.2, to: 7.9, is: "SUCCESS" }, { name: "Unit tests", from: 9.2, to: 5.1, is: "SUCCESS" }, { name: "Private names", from: 9.2, to: 9.05, is: "SUCCESS" },
  ] },
  1306: { ticket: "1195", title: "A menu opens on a long press (#1195)", body: "Closes #1195.\n\nThe press is told from a scroll by how far the finger moved in the first 300 ms.", state: "MERGED", made: 420, branch: "claude/issue-1195-0b7e", size: [96, 12, 4], checks: [
    { name: "Types", from: 418, to: 417.3, is: "SUCCESS" }, { name: "Unit tests", from: 418, to: 414, is: "SUCCESS" }, { name: "Browser tests (WebKit)", from: 418, to: 409, is: "SUCCESS" },
  ] },
};

// --- A stand-in for `gh`, which reads what `seed` wrote

writeFileSync(join(root, "gh.mjs"), `import { readFileSync, existsSync } from "node:fs";
const [what, , number] = process.argv.slice(2);
const read = (kind, id) => { const path = ${JSON.stringify(root)} + "/gh-" + kind + "-" + id + ".json"; return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null; };
if (what === "api") {
  const data = {};
  for (const [, key, kind, id] of process.argv.join(" ").matchAll(/(q\\d+): repository\\([^)]*\\) \\{ (issue|pullRequest)\\(number: (\\d+)\\)/g)) {
    const found = read(kind === "issue" ? "issue" : "pr", id);
    data[key] = found && (kind === "issue" ? { issue: { title: found.title, state: found.state } } : { pullRequest: { state: found.state, commits: { nodes: [{ commit: { oid: "a", statusCheckRollup: { contexts: { nodes: found.statusCheckRollup } } } }] } } });
  }
  console.log(JSON.stringify({ data }));
} else { const found = read(what, number); if (!found) process.exit(1); console.log(JSON.stringify(found)); }
`);
writeFileSync(join(root, "gh-cli"), `#!/bin/sh\nexec '${process.execPath}' '${join(root, "gh.mjs")}' "$@"\n`);
chmodSync(join(root, "gh-cli"), 0o755);

// --- What the reviews found, and what came of it

type Found = { summary: string; place: string; blocking: boolean; is: "fixed" | "declined" | null; reason: string };
const found = (blocking: boolean, place: string, summary: string, is: Found["is"] = null, reason = ""): Found => ({ blocking, place, summary, is, reason });
type Round = { reviews: [Found[], Found[]] };
const LONG_FINDING = `In landscape the notch covers the first entry of the menu. \`screen.left\` is 0 there and leaves out \`safe-area-inset-left\`, which the ticket names as an edge of the screen.

To see it, turn the phone to the left, press a word at the start of a line, and look at Copy: only its last two letters show, and a press on what is left of it lands on the note below.

What happens, step by step:

1. \`placeMenu\` centres the menu on the word, which puts its left edge at -61.
2. It is pushed in to \`screen.left + GAP\`, so to 6.
3. The notch takes 59 pixels on that side, so 53 of them are covered.

\`\`\`ts
const left = clamp(centre - menu.width / 2, screen.left + GAP, screen.right - menu.width - GAP)
\`\`\`

The function itself is right. What it is given is not: \`screenNow()\` in \`menu.tsx\` builds the box from \`innerWidth\` and \`innerHeight\` alone. The top has the same fault in portrait, though there the header hides it, so nobody sees it until the header scrolls away.

The tests do not catch this, since their browser has no notch and every inset is 0. One can be set with a custom property, as \`viewer.tsx\` does with \`--unsafe-left\`.

Two ways to mend it:

- Take the four insets off in \`screenNow()\`. This is the smaller change, and all that call it gain from it.
- Hand the insets to \`placeMenu\`. That can be tested on numbers alone, but each caller then has to know of them.

I would take the first, with a test that sets \`--unsafe-left\` to 59 and expects the menu at 65.`;
const MENU: Round[] = [
  { reviews: [[
    found(true, "web/src/menu/place.ts:31", "With the keyboard open, the menu of a word in the last line opens below the edge of what can be seen. `screen` is the window's height, and the keyboard is not taken off.", "fixed", "`screen` now ends at the keyboard. A test has a word right above it."),
    found(true, "web/src/menu/menu.tsx:77", "A scroll closes the menu only when it starts on the note. One that starts on the menu itself moves the page below and leaves the menu behind.", "fixed", "It now listens on the window, in the capture phase."),
    found(false, "web/src/menu/menu.tsx:12", "`MenuThing` says nothing about what it is. `WordMenu` would.", "fixed", "Renamed."),
  ], [
    found(true, "web/src/menu/menu.tsx:104", "After the menu closes, the focus goes to the page and not to the word, so VoiceOver starts again at the top. The ticket asks for it to go back.", "fixed", "The focus goes back to the word, and a browser test checks that."),
    found(false, "web/src/menu/place.ts:8", "`GAP` of 6 pixels differs from the 8 that every other menu of the app has.", "declined", "The arrow takes up 2 of the 8, so the space that is seen is the same. A comment now says so."),
  ]] },
  { reviews: [[
    found(true, "web/src/menu/place.ts:44", "The arrow points past the word when the menu was pushed in by more than half its width, as with a one-letter word at the edge.", "fixed", "The arrow is held within the word's own box."),
  ], [
    found(false, "test/browser/menu.spec.ts:58", "The test waits 300 ms for the menu. It would be steadier to wait until it is visible.", "fixed", "It waits for the menu now."),
  ]] },
  { reviews: [[
    found(true, "web/src/menu/place.ts:52", LONG_FINDING),
  ], [
    found(false, "web/src/menu/menu.tsx:90", "The entries are made anew on each frame while the menu is pushed in. A `useMemo` would do, though it is not slow today."),
  ]] },
];
const TOOLBAR: Round[] = [
  { reviews: [[
    found(true, "web/src/lib/keyboard.ts:40", "When the app comes back from the background the keyboard is gone, but no message says so. The toolbar stays up.", "fixed", "The page asks for the height when it is shown again."),
    found(false, "web/src/lib/keyboard.ts:12", "`--keyboard-ms` could be `--keyboard-time`, as the other times are called.", "declined", "The app already sends it under this name, and older apps would break."),
  ], [
    found(true, "web/src/components/note.tsx:131", "The line being written jumps by the height of the toolbar on the first letter after the keyboard opens.", "fixed", "The scroll position is kept from the bottom."),
    found(false, "web/src/lib/keyboard.ts:55", "The listener is never taken off.", "fixed", "It is, when the note closes."),
  ]] },
  { reviews: [[found(true, "web/src/lib/keyboard.ts:61", "A drag that is let go halfway leaves the transition off, so the way back jumps.", "fixed", "The transition is back on as the finger leaves.")], [found(false, "test/browser/keyboard.spec.ts:20", "Two tests differ only in a number.", "fixed", "They are one test with both numbers.")]] },
  { reviews: [[], []] },
];

// --- T3 Code's rows

const run = (id: string, workflow: string, title: string, status: string, input: object, parent: string | null, from: number, to: number | null, result: object | null = null) =>
  db.prepare("insert into workflow_runs values (?, ?, ?, ?, null, ?, ?, ?, null, ?, ?)").run(id, workflow, title, status, JSON.stringify(input), result && JSON.stringify(result), parent, ago(from), to === null ? null : ago(to));
const step = (of: string, name: string, kind: string, thread: string | null, from: number, to: number | null, result: unknown = null) =>
  db.prepare("insert into workflow_steps values (?, ?, ?, ?, null, ?, ?, ?, ?)").run(of, name, kind, to === null ? "running" : "completed", thread, ago(from), to === null ? null : ago(to), result === null ? null : JSON.stringify(result));

type Talk = { model: string; from: number; to: number | null; task: string; says: [string, string][]; ends: string };
// A thread with a task, some steps with a word before each, and an answer.
const thread = (id: string, title: string, { model, from, to, task, says, ends }: Talk) => {
  addThread(db, id, { title, updatedAt: ago(to ?? 1), payload: { modelSelection: { model } } });
  db.prepare("insert into orchestration_v2_projection_runs values (?, ?, ?, 1, ?, ?, ?)").run(`${id}-run`, id, to === null ? "running" : "completed", ago(from), to === null ? null : ago(to), JSON.stringify({ startedAt: ago(from) }));
  let ordinal = 1;
  const at = (part: number) => ago(from - (from - (to ?? 1)) * part);
  const item = (part: number, what: Record<string, unknown>) => addItem(db, id, ordinal++, { runId: `${id}-run`, startedAt: at(part), completedAt: at(part), updatedAt: at(part), ...what });
  item(0, { type: "user_message", inputIntent: "turn_start", createdBy: "agent", text: task });
  says.forEach(([words, command], index) => {
    const part = (index + 1) / (says.length + 2);
    item(part, { type: "assistant_message", text: words });
    item(part, { type: "command_execution", input: command, output: "", exitCode: 0, status: "completed" });
  });
  if (to !== null) item(1, { type: "assistant_message", text: ends });
};

const OPUS = "claude-opus-5-6", SONNET = "claude-sonnet-5-6";
const reviewed = (of: string, ticket: string, thread_: string, rounds: Round[], times: { review: [number, number]; fix: [number, number | null] | null }[]) => rounds.forEach(({ reviews }, index) => {
  const round = index + 1, { review: [from, to], fix } = times[index]!;
  [["opus", OPUS], ["second", SONNET]].forEach(([name, model], who) => {
    const id = `${thread_}-${name}-${round}`, own = reviews[who]!;
    step(of, `review-${name}/${round}`, "agent", id, from, to + who * 2, { findings: own.map(({ summary, place, blocking }) => ({ summary, place, blocking })) });
    thread(id, `#${ticket} review ${name} ${round}`, { model: model!, from, to: to + who * 2, task: `Review #${ticket} at its newest commit, against the ticket and the rules of the repository. Name what blocks the merge, and at most three suggestions.`,
      says: [["I read the ticket first, and then the change as a whole.", "gh issue view " + ticket], ["Now the tests, to see what they leave out.", "npm test"]], ends: own.length === 0 ? "I found nothing that has to change." : own.map((each) => `- ${each.blocking ? "**Blocks:** " : ""}${each.summary} (\`${each.place}\`)`).join("\n") });
  });
  if (fix) step(of, `fix/${round}`, "agent", thread_, fix[0], fix[1], fix[1] === null ? null : { finished: true, left: "", answers: reviews.flat().map((each) => ({ finding: each.summary, accepted: each.is === "fixed", reason: each.reason })) });
});

const seed = () => {
  now = Date.now();
  db.exec("begin");
  for (const table of ["workflow_runs", "workflow_steps", "workflow_waits", "orchestration_v2_projection_threads", "orchestration_v2_projection_runs", "orchestration_v2_projection_turn_items", "orchestration_v2_projection_runtime_requests"]) db.exec(`delete from ${table}`);
  addThread(db, "lead", { title: "Native menus on the iPhone", updatedAt: ago(20), payload: { modelSelection: { model: OPUS } } });
  addItem(db, "lead", 1, { type: "user_message", inputIntent: "turn_start", createdBy: "user", text: "Build the spec, and tell me when a menu can be tried.", startedAt: ago(500), updatedAt: ago(500) });
  addItem(db, "lead", 2, { type: "assistant_message", text: "It runs. The first ticket landed, and two are close.", startedAt: ago(400), updatedAt: ago(400) });
  const input = (ticket: number) => ({ ticket, base: "spec-native" });
  run("spec", "implement-spec", "Spec #940", "running", { spec: 940, branch: "spec-native", notify: "lead" }, null, 500, null);
  step("spec", "graph/start", "step", null, 499, 499, { landed: [1195], tickets: Object.entries(issues).filter(([id]) => id !== "940").map(([id, { title }]) => ({ number: Number(id), title, blockedBy: id === "1201" ? [1198, 1200, 1203] : [] })) });

  run("t1195", "implement-ticket", "#1195", "completed", input(1195), "spec", 498, 408, { branch: "x", rounds: 1 });
  step("t1195", "implement", "agent", "a1195", 497, 450, { finished: true, left: "" });
  thread("a1195", "#1195 implement", { model: OPUS, from: 497, to: 450, task: "Implement #1195.", says: [["I start with a test for the press.", "npm test"]], ends: "The menu opens on a long press." });
  reviewed("t1195", "1195", "a1195", [{ reviews: [[], []] }], [{ review: [449, 430], fix: null }]);
  step("t1195", "open-pr", "step", null, 420, 419, `${REPO}/pull/1306`);
  step("t1195", "pr-checks/1", "step", null, 419, 408, "");
  run("m1195", "merge-ticket", "Merge #1195", "completed", input(1195), "spec", 408, 405, {});
  step("m1195", "merge", "step", null, 408, 405, "");

  // Its reviews are done. Its checks failed once, and run again.
  run("t1198", "implement-ticket", "#1198", "running", input(1198), "spec", 300, null);
  step("t1198", "implement", "agent", "a1198", 299, 232, { finished: true, left: "The iPad's floating keyboard has no edge to follow. It is filed as #1207." });
  thread("a1198", "#1198 implement", { model: OPUS, from: 299, to: 12, task: "Implement #1198, test first.", says: [["The app sends the keyboard's height already. What is missing is how long it takes.", "rg -n keyboard web/src"], ["A drag needs its height for each frame, without a transition.", "npm run test:browser -- keyboard"], ["The recording shows no frame with a gap.", "ffmpeg -i drag.mp4 frames/%03d.png"]], ends: "The toolbar moves with the keyboard, and all findings are answered." });
  reviewed("t1198", "1198", "a1198", TOOLBAR, [{ review: [231, 214], fix: [213, 180] }, { review: [179, 166], fix: [165, 142] }, { review: [141, 121], fix: null }]);
  step("t1198", "open-pr", "step", null, 119, 118, `${REPO}/pull/1311`);
  step("t1198", "pr-checks/1", "step", null, 118, 100, "### Browser tests (WebKit) (https://example.com)\nexpected 0, got 34");
  step("t1198", "checks-fix/1", "agent", "a1198", 99, 12, { finished: true, left: "", answers: [] });
  step("t1198", "pr-checks/2", "step", null, 10, null);

  // It fixes what the third review found.
  run("t1200", "implement-ticket", "#1200", "running", input(1200), "spec", 260, null);
  step("t1200", "implement", "agent", "a1200", 259, 196, { finished: true, left: "" });
  thread("a1200", "#1200 implement", { model: OPUS, from: 259, to: null, task: "Implement #1200, test first. Then answer what the reviews find.", says: [["I write `placeMenu` first, since it can be tested on numbers alone.", "npm test -- place"], ["Now the menu itself, and the word that stays marked.", "npm run test:browser -- menu"], ["The third review is right about the notch. `screen` has to start after it.", "rg -n safe-area web/src"]], ends: "" });
  reviewed("t1200", "1200", "a1200", MENU, [{ review: [195, 176], fix: [175, 128] }, { review: [127, 112], fix: [111, 78] }, { review: [77, 58], fix: [56, null] }]);

  run("t1203", "implement-ticket", "#1203", "running", input(1203), "spec", 24, null);
  step("t1203", "implement", "agent", "a1203", 23, null);
  thread("a1203", "#1203 implement", { model: SONNET, from: 23, to: null, task: "Implement #1203.", says: [["The second press comes as a `selectionchange`.", "rg -n selectionchange web/src"]], ends: "" });
  db.exec("commit");

  for (const [id, { title, body, made, closed, comments }] of Object.entries(issues)) writeFileSync(join(root, `gh-issue-${id}.json`), JSON.stringify({ title, body, state: closed ? "CLOSED" : "OPEN", createdAt: ago(made), comments: comments.map((each, index) => ({ id: `${id}-${index}`, author: { login: each.by }, createdAt: ago(each.ago), body: each.body })) }));
  for (const [id, { title, body, state, made, branch, size, checks }] of Object.entries(pulls)) writeFileSync(join(root, `gh-pr-${id}.json`), JSON.stringify({
    title, body, state, createdAt: ago(made), isDraft: false, additions: size[0], deletions: size[1], changedFiles: size[2], headRefName: branch, baseRefName: "spec-native",
    statusCheckRollup: checks.map(({ name, from, to, is }) => ({ name, status: to === null ? "IN_PROGRESS" : "COMPLETED", conclusion: is, startedAt: from === null ? null : ago(from), completedAt: to === null ? null : ago(to), detailsUrl: `${REPO}/actions` })),
  }));
  for (const name of readdirSync(join(root, "store/posts"))) {
    const path = join(root, "store/posts", name), post = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, JSON.stringify({ ...post, postedAt: ago(postedAgo[post.key]!) }));
  }
};

// --- What the agents posted

const postedAgo: Record<string, number> = {};
const files = join(root, "files");
mkdirSync(files);
const phone = (name: string, menuAt: number | null, dark: boolean, bar: number | null = null) => {
  const [paper, ink, faint, box] = dark ? ["#111", "#eee", "#444", "#2c2c2e"] : ["#fff", "#222", "#ccc", "#f2f2f7"];
  const lines = Array.from({ length: 13 }, (_, index) => `<rect x="24" y="${96 + index * 34}" width="${[300, 330, 270, 342, 210][index % 5]}" height="10" rx="5" fill="${faint}"/>`).join("");
  const menu = menuAt === null ? "" : `<rect x="140" y="${menuAt + 48}" width="70" height="20" rx="4" fill="#0a84ff" opacity=".35"/><rect x="60" y="${menuAt}" width="236" height="38" rx="10" fill="${box}" stroke="${faint}"/><path d="M168 ${menuAt + 38}l8 8 8-8z" fill="${box}"/><text x="80" y="${menuAt + 24}" font-size="14" fill="${ink}">Copy     Look up     Link</text>`;
  const keys = bar === null ? "" : `<rect y="${bar}" width="390" height="44" fill="${box}"/><text x="24" y="${bar + 28}" font-size="16" fill="${ink}">B   I   •   ✓</text><rect y="${bar + 44}" width="390" height="400" fill="${faint}"/>`;
  writeFileSync(join(files, name), `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="640" viewBox="0 0 390 640" font-family="sans-serif"><rect width="390" height="640" fill="${paper}"/><text x="24" y="60" font-size="22" font-weight="700" fill="${ink}">Shopping for the trip</text>${lines}${menu}${keys}</svg>`);
  return join(files, name);
};
writeFileSync(join(files, "menu-report.html"), "<!doctype html><meta charset=utf-8><title>Where the menu opens</title><body style='font:16px sans-serif;margin:2rem'><h1>Where the menu opens</h1><p>A stand-in for a report: 24 places of a word, and the side the menu took.</p>");
writeFileSync(join(files, "webkit.log"), "keyboard.spec.ts:44 expected 0, got 34\n");
const attach = (key: string, minutes: number, ticket: string, title: string, artifacts: [string, string][], links: object[] = []) => {
  postedAgo[key] = minutes;
  store.post(checkAttachment({ key, workspace: "notebook", spec: "940", ticket, from: "implementer", title, links, artifacts: artifacts.map(([path, caption]) => ({ path, caption })) }));
};
attach("menu-first", 197, "1200", "The menu, first version", [[phone("middle.svg", 250, false), "A word in the middle"], [phone("first-line.svg", 130, false), "In the first line, where it goes below"], [phone("dark.svg", 250, true), "In the dark"]]);
attach("menu-second", 79, "1200", "After review 2", [[phone("edge.svg", 330, false), "Beside the edge, with the arrow on the word"], [join(files, "menu-report.html"), "Where the menu opens, in 24 places"]], [{ label: "Try it in the browser", url: "https://example.com/menu" }]);
attach("toolbar", 143, "1198", "Frames of the recording", [[phone("up.svg", null, false, 330), "The keyboard is up"], [phone("half.svg", null, false, 470), "Dragged halfway"], [phone("down.svg", null, false, 590), "Gone"]]);
attach("log", 14, "1198", "", [[join(files, "webkit.log"), "Log of the failed browser tests"]]);
postedAgo.told = 60;
store.post(checkPost({ key: "told", workspace: "notebook", spec: "940", kind: "message", title: "Two tickets are close", text: "The toolbar waits only for its checks, and the menu is in its third review.", from: "orchestrator" }));

seed();
setInterval(seed, 4 * 60_000);
const server = makeServer({ runner: openT3(join(root, "t3"), t3), store, github: openGitHub(join(root, "gh-cli")), details: openDetails(store.folder, join(root, "gh-cli")), pageFolder: join(import.meta.dirname, "../../dist") });
server.listen(PORT, "127.0.0.1", () => console.log(`The prototype on http://127.0.0.1:${PORT}/?variant=A#/notebook-940/tickets/1200`));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { console.log(`Ended by ${signal}`); rmSync(root, { recursive: true, force: true }); process.exit(0); });
