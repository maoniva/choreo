// PROTOTYPE, throwaway: `npm run prototype` serves the page over stand-ins, with some sixty artifacts, on port 4753.
// Three looks of the artifacts panel, with ?variant=A, B or C, for https://github.com/maoniva/choreo/issues/72.
// It reads no real T3 Code and writes to none. All it has is in a new folder in the system's temporary one.
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkAttachment, openStore } from "../../src/store.ts";
import { addItem, addThread, emptyT3, t3Command } from "../fixture.ts";
import { FILES, makeFiles } from "./make-files.ts";

await makeFiles();
const root = mkdtempSync(join(tmpdir(), "choreo-prototype-artifacts-"));
const db = emptyT3(join(root, "t3"));
const store = openStore(join(root, "store"));
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
const iso = (hours: number) => ago(hours).toISOString();

const TICKETS = [
  { number: 1200, title: "The iPhone's menus once more", blockedBy: [] }, { number: 1201, title: "Tables that scroll sideways", blockedBy: [] },
  { number: 1202, title: "Covers for notes, which load late and are cut to one shape wherever they are listed", blockedBy: [] },
  { number: 1203, title: "Open a note faster", blockedBy: [1201] }, { number: 1204, title: "A new icon", blockedBy: [] }, { number: 1205, title: "Closing checks", blockedBy: [1203, 1204] },
];
const run = db.prepare("insert into workflow_runs values (?, ?, ?, ?, null, ?, ?, ?, null, ?, ?)");
const step = db.prepare("insert into workflow_steps values (?, ?, ?, ?, null, ?, ?, ?, ?)");
run.run("spec", "implement-spec", "Notes that are nicer to look at", "waiting", '{"spec":940,"branch":"spec-looks","notify":"first"}', null, null, iso(75), null);
step.run("spec", "graph/start", "step", "completed", null, iso(75), iso(75), JSON.stringify({ tickets: TICKETS, landed: [] }));
for (const [ticket, from, to] of [[1200, 74, 50], [1201, 73, 28], [1204, 49, 26]] as const) {
  run.run(`t${ticket}`, "implement-ticket", `#${ticket}`, "completed", JSON.stringify({ ticket, base: "spec-looks" }), "{}", "spec", iso(from), iso(to + 1));
  run.run(`m${ticket}`, "merge-ticket", `#${ticket}`, "completed", JSON.stringify({ ticket, base: "spec-looks" }), "{}", "spec", iso(to + 1), iso(to));
}
for (const [ticket, from, at] of [[1202, 27, "review-opus/1"], [1203, 25, "implement"]] as const) {
  run.run(`t${ticket}`, "implement-ticket", `#${ticket}`, "waiting", JSON.stringify({ ticket, base: "spec-looks" }), null, "spec", iso(from), null);
  step.run(`t${ticket}`, at, "agent", "running", `agent-${ticket}`, iso(3), null, null);
}
for (const [id, title] of [["first", "Nicer notes"], ["agent-1202", "#1202 review"], ["agent-1203", "#1203 implement"], ["loose", "A cover for the newsletter"]] as const) {
  addThread(db, id, { title, updatedAt: iso(1) });
  addItem(db, id, 1, { type: "assistant_message", text: "This is a stand-in thread of the prototype." });
}

const LONG = "The whole list, scrolled to its end on the smallest phone we still support, to show that the last row is no longer hidden behind the bar at the foot and that the headings of the months stay in place while the rows go by below them";
type File = string | [name: string, caption: string];
type Given = { ticket?: number; hours: number; title: string; files?: File[]; links?: [label: string, url: string][] };
const POSTS: Given[] = [
  { hours: 74.5, title: "The spec", files: [["spec-as-sent.pdf", "The spec as it was sent"], "flow.svg", "decisions.md"], links: [["Notes on the look, a shared board", "https://boards.example.com/notes-look"]] },
  { ticket: 1200, hours: 72, title: "Where the menu opens", files: [["menu-above-the-word.png", "Above the word"], ["menu-below-the-word.png", "Below the word"], ["design-options.html", "Three ways to show a menu"]] },
  { ticket: 1200, hours: 60, title: "On a phone", files: ["IMG_4417.jpg", ["menu-dark.png", "In the dark"], ["opening-a-menu.mp4", "A long press opens it"], "ScreenRecording_12-30-2026 10-21-07_1.mp4", ["list-blue.png", ""]] },
  { ticket: 1200, hours: 51, title: "Checked", files: ["test-run.log", "cut-off.png"], links: [["Install the build on an iPhone", "itms-services://?action=download-manifest&url=https://apps.example.com/a.plist"]] },
  { ticket: 1201, hours: 50, title: "Tables", files: [["table-in-a-note.png", "A table in a note"], ["table-in-a-note-dark.png", "The same in the dark"], ["table-walkthrough.mp4", "Scrolling it sideways with the wheel, a finger and the keyboard, then adding a row at its end"], "toolbar.png"] },
  { ticket: 1201, hours: 30, title: "Try it", files: [["try-the-table.html", "Try the table yourself"], "coverage.html", "schema.json"], links: [["How other editors do wide tables", "https://www.example.org/articles/wide-tables-in-editors"]] },
  { ticket: 1204, hours: 47, title: "Icons", files: [["icon-1024.png", "Light"], ["icon-dark-1024.png", "Dark"], ["favicon.png", "The small one, at its own 32 pixels"], ["palette.png", "Colours to pick from"]] },
  { ticket: 1204, hours: 27, title: "All of it", files: ["fixtures.zip"], links: [["Icon grid", "https://design.example.com/icon-grid"]] },
  { ticket: 1202, hours: 24, title: "Covers", files: ["cover-coast.jpg", "cover-forest.jpg", ["cover-night.jpg", "Night"], ["panorama.jpg", "One that is much wider than it is high"], ["covers.mp4", "They load as they come into view"]] },
  { ticket: 1202, hours: 8, title: "On each screen", files: [["ipad-portrait.png", "iPad"], ["editor-wide.png", "Mac"], ["editor-wide-dark.png", "Mac, dark"], ["editor-ultrawide.png", "On a very wide screen"], "list-dark.png", ["accessibility.html", "Contrast and focus"]], links: [["Which sizes to export", "https://docs.example.com/export"]] },
  { ticket: 1203, hours: 5, title: "Measured", files: [["open-times.png", "Before and after, build by build"], ["open-times-dark.png", ""], ["speed-report.html", "How fast a note opens"], "timings.csv", ["whole-list-scrolled-2026-12-30T10-14-22.png", LONG]] },
  { ticket: 1203, hours: 2, title: "How it feels", files: [["scrolling-the-list.mp4", "Nothing jumps any more"], ["dark-switch.mp4", ""], ["before-and-after.png", "Before and after"]], links: [["The trace of the slow one", "https://traces.example.com/t/8841"]] },
  { hours: 26, title: "To try", files: [["Notebook-0.14.2-arm64-universal-signed-release-candidate.ipa", ""], ["Notebook.dmg", "For the Mac"], ["release-notes.pdf", "What is new, for the shop"], "handover.md", "old-notes.sqlite"], links: [["Preview of the site", "https://preview.example.com"]] },
];
const inputOf = ({ ticket, title, files = [], links = [] }: Given, key: string) => checkAttachment({
  key, workspace: "notebook", spec: "940", ...(ticket ? { ticket: String(ticket) } : {}), title, from: "Stand-in",
  links: links.map(([label, url]) => ({ label, url })),
  artifacts: files.map((file) => (typeof file === "string" ? { path: join(FILES, file) } : { path: join(FILES, file[0]), caption: file[1] })),
});
POSTS.forEach((post, at) => store.post(inputOf(post, `post-${at}`), ago(post.hours)));

// A project without a run. Posts cannot be of one yet (that is #63), so what is stored of these is changed by hand.
const loose = store.projects.add({ id: "0123456789abcdef0123456789abcdef", workspace: "notebook", title: "A cover for the newsletter", leadThread: "loose" }, ago(30));
const LOOSE: Given[] = [
  { hours: 28, title: "First tries", files: ["cover-coast.jpg", ["cover-forest.jpg", "Too dark for the text"], "palette.png"] },
  { hours: 6, title: "With the text", files: [["design-options.html", "The three next to each other"], ["before-and-after.png", "Serif or not"], "covers.mp4", "handover.md"], links: [["Where the newsletter is sent from", "https://mail.example.com/campaigns/12"]] },
  { hours: 0.5, title: "The one", files: [["cover-night.jpg", "The one that was picked"], "fixtures.zip"] },
];
LOOSE.forEach((post, at) => store.post(inputOf(post, `loose-${at}`), ago(post.hours)));
for (const name of readdirSync(join(store.folder, "posts"))) {
  const path = join(store.folder, "posts", name);
  const post = JSON.parse(readFileSync(path, "utf8"));
  if (post.key.startsWith("loose-")) writeFileSync(path, JSON.stringify({ ...post, spec: null, project: loose.id }));
}

const gh = join(root, "gh-cli");
// It says of every issue that is asked for what the first one is called, which here is the spec's.
writeFileSync(gh, `#!/bin/sh
case "$1 $2" in
"issue view") echo '{"title":"Notes that are nicer to look at","state":"OPEN","body":"A stand-in.","createdAt":"2026-12-30T10:00:00Z"}';;
*) echo '{"data":{'"$(printf '%s' "$*" | grep -o 'q[0-9]*: repository[^}]*issue(number: 940)' | grep -o '^q[0-9]*' | sed 's/.*/"&":{"issue":{"title":"Notes that are nicer to look at","state":"OPEN"}}/' | paste -sd, -)"'}}';;
esac
`);
chmodSync(gh, 0o755);
const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../../src/server.ts")], {
  env: { HOME: root, PATH: "/usr/bin:/bin", PORT: process.env.PORT ?? "4753", T3_FOLDER: join(root, "t3"), CHOREO_FOLDER: store.folder, T3_CLI: t3Command(root), GH_CLI: gh }, stdio: "inherit" });
const end = () => { server.kill(); rmSync(root, { recursive: true, force: true }); process.exit(); };
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, end);
server.on("exit", end);
