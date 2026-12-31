// PROTOTYPE of issue 71, throwaway: a Choreo of its own on port 4752, over a stand-in for T3 Code with a long run in it.
// `npm run prototype` builds the page and starts this. It reads and writes only a new temporary folder.
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPost, openStore } from "../../src/store.ts";
import { addItem, addThread, emptyT3, t3Command } from "../fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-timeline-"));
const db = emptyT3(join(root, "t3"));
const store = openStore(join(root, "store"));
const LENGTH = 11 * 60; // Minutes from the start of the run to now.
const start = Date.now() - LENGTH * 60_000;
const at = (minute: number) => new Date(start + Math.round(minute * 60_000)).toISOString();
const run = (id: string, workflow: string, input: object, from: number, to: number | null, status = to === null ? "running" : "completed", detail: string | null = null, result: object | null = null) =>
  void db.prepare("insert into workflow_runs values (?, ?, ?, ?, ?, ?, ?, ?, null, ?, ?)").run(id, workflow, id, status, detail, JSON.stringify(input), result && JSON.stringify(result), id === "spec" ? null : "spec", at(from), to === null ? null : at(to));
const step = (of: string, name: string, kind: string, from: number, to: number | null, { thread = null as string | null, result = null as unknown } = {}) =>
  void db.prepare("insert into workflow_steps values (?, ?, ?, ?, null, ?, ?, ?, ?)").run(of, name, kind, to === null ? "running" : "completed", thread, at(from), to === null ? null : at(to), result === null ? null : JSON.stringify(result));

const TITLES: Record<number, string> = {
  1201: "Keep the place in a note when it is opened again", 1202: "Search looks through the titles first", 1203: "Drag a page into another one",
  1204: "The menus of the iPhone, once more", 1205: "Undo goes back over a sync", 1206: "Tables can be wider than the page", 1207: "A page can have an icon",
  1208: "Pictures load only once they are seen", 1209: "Keyboard keys for the sidebar", 1210: "Links to a page keep its title up to date", 1211: "Export a page as Markdown",
  1212: "Tell why a sync failed", 1213: "Code blocks have a button that copies them", 1214: "Move the settings into one page", 1215: "Take out the old editor", 1216: "Closing checks of the whole spec",
};
const BLOCKED: Record<number, number[]> = { 1203: [1207], 1215: [1205, 1214], 1216: [1215, 1203] };

let threads = 0;
const agent = (of: string, name: string, from: number, to: number | null, model: string, result: unknown = null) => {
  const thread = `${of}-${(threads += 1)}`;
  addThread(db, thread, { title: `${of} ${name}`, updatedAt: at(to ?? LENGTH - 2), payload: { modelSelection: { model } } });
  addItem(db, thread, 1, { type: "user_message", text: `Do ${name} of this ticket.`, startedAt: at(from), updatedAt: at(from) });
  step(of, name, "agent", from, to, { thread, result });
};
const finding = (summary: string, blocking = false) => ({ summary, blocking });
const FOUND = ["The place is lost when the window is made smaller", "Two of these can be one function", "The test passes without the change", "A press on the edge does nothing", "The name does not say what it returns", "It reads the file on each key"];
const findings = (seed: number, count: number, blocking: number) => ({ findings: Array.from({ length: count }, (_, index) => finding(FOUND[(seed + index) % FOUND.length]!, index < blocking)) });
const answers = (count: number, refused = 0) => ({ answers: Array.from({ length: count }, (_, index) => ({ accepted: index >= refused, reason: index < refused ? "The spec asks for it this way" : "Done as said" })) });

type Way = { build: number; rounds?: { review: number; fix?: number }[]; checks?: number; failed?: boolean; merge?: number; cloud?: boolean; partial?: boolean; attempt?: number };
let pull = 300;
// One attempt at a ticket from `from`, each part as many minutes long as its number. The part that would end after now still goes on.
const attempt = (ticket: number, from: number, { build, rounds = [], checks = 12, failed = false, merge = 6, cloud = false, partial = false, attempt: nth = 1 }: Way) => {
  const id = `build-${ticket}-${nth}`;
  let now = from;
  const next = (length: number): [number, number | null] => { const began = now; now += length; return [began, now > LENGTH ? null : now]; };
  const goes = () => now < LENGTH;
  const work = () => {
    if (cloud) {
      step(id, "cloud-session", "step", now, now + 0.5, { result: `cse_standin${ticket}` });
      const [a, b] = next(build);
      step(id, "implement/cloud/wait/1", "step", a + 0.5, b, { result: b === null ? null : {} });
    } else agent(id, "implement", ...next(build), "claude-opus-5-6");
    rounds.forEach(({ review, fix }, index) => {
      if (!goes()) return;
      const round = index + 1, count = fix ? 3 - index : 0;
      const [a, b] = next(review);
      agent(id, `review-opus/${round}`, a, b, "claude-opus-5-6", findings(ticket + index, count, fix ? 1 : 0));
      agent(id, `review-sonnet/${round}`, a + 0.2, b === null ? null : b - review / 3, "claude-sonnet-5-6", findings(ticket + index + 2, fix ? 2 : 1, 0));
      if (fix && goes()) agent(id, `fix/${round}`, ...next(fix), "claude-opus-5-6", answers(count + 1, index));
    });
    if (!goes()) return;
    pull += 1;
    step(id, "open-pr", "step", now, now + 0.3, { result: `https://github.com/maoniva/notebook/pull/${pull}` });
    now += 0.3;
    if (failed) {
      const [a, b] = next(checks);
      step(id, "pr-checks/1", "step", a, b, { result: "### browser (https://example.com)" });
      if (goes()) agent(id, "checks-fix/1", ...next(9), "claude-opus-5-6", answers(1));
    }
    if (goes()) step(id, `pr-checks/${failed ? 2 : 1}`, "step", ...next(checks), { result: "" });
  };
  work();
  const done = goes();
  run(id, "implement-ticket", { ticket, base: "spec-native", cloud }, from, done ? now : null, undefined, null, done ? {} : null);
  if (!done) return;
  const landing = `merge-${ticket}-${nth}`;
  const [a, b] = next(merge);
  step(landing, "find-pr", "step", a, a + 0.1, { result: `https://github.com/maoniva/notebook/pull/${pull}` });
  step(landing, "merge-pr", "step", a + 0.1, b);
  run(landing, "merge-ticket", { ticket, base: "spec-native", partial }, a, b);
};
// One that its run gave up on after a while.
const stopped = (ticket: number, from: number, build: number, review: number, why: string) => {
  const id = `build-${ticket}-1`;
  agent(id, "implement", from, from + build, "claude-opus-5-6");
  agent(id, "review-opus/1", from + build, from + build + review, "claude-opus-5-6", findings(ticket, 4, 3));
  run(id, "implement-ticket", { ticket, base: "spec-native" }, from, from + build + review, "stopped", why, null);
};

step("spec", "graph/start", "step", 0, 1, { result: { tickets: Object.entries(TITLES).map(([number, title]) => ({ number: Number(number), title, blockedBy: BLOCKED[Number(number)] ?? [] })), landed: [] } });
run("spec", "implement-spec", { spec: 940, branch: "spec-native", notify: "lead" }, 0, null);
addThread(db, "lead", { title: "The native notebook", updatedAt: at(LENGTH - 1), payload: { modelSelection: { model: "claude-opus-5-6" } } });

// They start in another order than the tracker counts them.
attempt(1204, 2, { build: 38, rounds: [{ review: 14, fix: 16 }, { review: 9 }], failed: true });
attempt(1202, 3, { build: 24, rounds: [{ review: 11 }], checks: 10 });
attempt(1210, 5, { build: 55, rounds: [{ review: 16, fix: 21 }, { review: 12, fix: 8 }, { review: 7 }], cloud: true });
stopped(1206, 48, 62, 18, "Three findings that need another way of drawing tables");
attempt(1201, 61, { build: 33, rounds: [{ review: 12, fix: 11 }, { review: 8 }] });
attempt(1212, 120, { build: 41, rounds: [{ review: 10, fix: 14 }, { review: 9 }], partial: true });
attempt(1213, 142, { build: 17, rounds: [{ review: 8 }], cloud: true });
attempt(1208, 150, { build: 70, rounds: [{ review: 19, fix: 25 }, { review: 14, fix: 12 }, { review: 9 }], failed: true });
attempt(1206, 205, { build: 58, rounds: [{ review: 15, fix: 13 }, { review: 9 }], attempt: 2 });
attempt(1211, 262, { build: 35, rounds: [{ review: 12, fix: 9 }, { review: 6 }], cloud: true });
// Those that still go on.
attempt(1207, 505, { build: 74, rounds: [{ review: 21, fix: 24 }, { review: 14, fix: 60 }] });
attempt(1212, 530, { build: 62, rounds: [{ review: 17, fix: 20 }, { review: 60 }], attempt: 2 });
attempt(1205, 548, { build: 48, rounds: [{ review: 15, fix: 18 }, { review: 9 }], checks: 60, cloud: true });
attempt(1214, 575, { build: 52, rounds: [{ review: 50 }] });
attempt(1209, 636, { build: 90 });

const post = (key: string, title: string, text: string, ticket?: string) => store.post(checkPost({ key, workspace: "notebook", spec: "940", kind: "message", title, text, ...(ticket ? { ticket } : {}) }));
post("tables", "#1206 started again", "The first attempt at #1206 drew tables in a way that the review turned down. It is being built again, and #1203 waits for #1207.", "1206");
post("now", "Four go on", "#1207, #1212, #1205 and #1214 are in review or close to it. #1209 has only begun.");

const gh = join(root, "gh-cli");
writeFileSync(gh, `#!/bin/sh\ncase "$1 $2" in "issue view") echo '{"title":"A ticket","state":"OPEN","body":"What **this** ticket asks for.","createdAt":"2026-12-30T10:00:00Z"}';; *) echo '{"data":{"q0":{"issue":{"title":"The native notebook","state":"OPEN"}}}}';; esac\n`);
chmodSync(gh, 0o755);
const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../../src/server.ts")], {
  env: { HOME: root, PATH: "/usr/bin:/bin", PORT: "4752", T3_FOLDER: join(root, "t3"), CHOREO_FOLDER: store.folder, T3_CLI: t3Command(root), GH_CLI: gh }, stdio: "inherit" });
const end = () => { server.kill(); db.close(); rmSync(root, { recursive: true, force: true }); process.exit(); };
process.on("SIGINT", end); process.on("SIGTERM", end); server.on("exit", end);
// The run stays as old as it is, so that it looks the same whenever it is opened.
const EVERY = 300;
const later = (column: string) => `${column} = strftime('%Y-%m-%dT%H:%M:%fZ', ${column}, '+${EVERY} seconds')`;
setInterval(() => {
  for (const table of ["workflow_runs", "workflow_steps"]) db.exec(`update ${table} set ${later("started_at")}, ${later("ended_at")}`);
  db.exec(`update orchestration_v2_projection_threads set ${later("updated_at")}`);
}, EVERY * 1000);
console.log("Open http://127.0.0.1:4752/?variant=A#/notebook-940/timeline");
