// PROTOTYPE, throwaway (issue #73). Serves the built page over a stand-in with some twenty projects of three workspaces, in every state.
// `npm run prototype` builds and starts it on port 4754. It touches nothing of the real T3 Code or Choreo, and forgets all as it stops.
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPost, openStore } from "../../src/store.ts";
import { addItem, emptyT3, t3Acts, t3Command, t3Socket } from "../fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-prototype-"));
const db = emptyT3(join(root, "t3"));
const store = openStore(join(root, "store"));
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const HOUR = 60, DAY = 24 * HOUR;

const run = db.prepare("insert into workflow_runs values (?, ?, ?, ?, ?, ?, ?, ?, null, ?, ?)");
const step = db.prepare("insert into workflow_steps values (?, ?, ?, ?, null, ?, ?, ?, ?)");
const thread = db.prepare("insert into orchestration_v2_projection_threads values (?, ?, ?, '{}', 'project')");
const turn = db.prepare("insert into orchestration_v2_projection_runs values (?, ?, ?, 1, ?, ?, '{}')");
const issues = new Map<string, { title: string; state: string }>();
const working: string[] = []; // Threads that never go quiet, or each would soon need a look.

db.exec("begin"); // At once, or each row waits for the disk.

// --- Specs with their runs

type Work = "landed" | "building" | "review" | "fixing" | "checks" | "merging" | "waiting" | "blocked";
type SpecIs = {
  workspace: "notebook" | "choreo" | "ecos"; id: string; title: string; from: number; tickets: [string, Work][];
  status?: string; detail?: string; ended?: number; at?: string; asks?: string; seen?: number; // `at`: the step the run is in. `seen`: minutes since anything happened.
};
const PREFIX = { notebook: "", choreo: "choreo-", ecos: "ecos-" };
const REPOSITORY = { notebook: "notebook", choreo: "choreo", ecos: "" };
const spec = ({ workspace, id, title, from, tickets, status = "running", detail, ended, at = "ticket/all", asks, seen = 3 }: SpecIs) => {
  const own = `${workspace}-${id}`, branch = title.toLowerCase().replaceAll(/[^a-z]+/g, "-");
  const flow = (kind: string) => `${PREFIX[workspace]}${kind}`;
  issues.set(`${REPOSITORY[workspace]}/${id}`, { title, state: status === "completed" ? "CLOSED" : "OPEN" });
  thread.run(`lead-${own}`, title, ago(seen));
  addItem(db, `lead-${own}`, 1, { type: "user_message", text: `Build ${title.toLowerCase()}.`, createdBy: "user", inputIntent: "turn_start", startedAt: ago(from), updatedAt: ago(from) });
  addItem(db, `lead-${own}`, 2, { type: "assistant_message", text: "The run has begun. I follow it, and ask when something is yours to decide.", startedAt: ago(from - 1), updatedAt: ago(from - 1) });
  run.run(own, flow("implement-spec"), title, status, detail ?? null, JSON.stringify({ spec: workspace === "ecos" ? id : Number(id), branch, notify: `lead-${own}` }), null, null, ago(from), ended === undefined ? null : ago(ended));
  const first = Number(id.replace(/\D/g, "")) * 10 + 1;
  const name = (index: number) => (workspace === "ecos" ? `AVH-${first + index}` : String(first + index));
  const landed = tickets.flatMap(([, work], index) => (work === "landed" ? [name(index)] : []));
  const open = tickets.findIndex(([, work]) => work !== "landed");
  step.run(own, "graph/start", "step", "completed", null, ago(from), ago(from), JSON.stringify({
    tickets: tickets.map(([title, work], index) => ({ number: name(index), title, blockedBy: work === "blocked" ? [name(open)] : [] })), landed }));
  if (status === "running" || status === "paused") {
    const agent = /^(final|coordinate|merge-into)/.test(at);
    if (agent) { thread.run(`agent-${own}`, at, ago(0)); working.push(`agent-${own}`); }
    step.run(own, at, agent ? "agent" : "step", "running", agent ? `agent-${own}` : null, ago(seen), null, null);
  }
  tickets.forEach(([title, work], index) => {
    if (work === "waiting" || work === "blocked") return;
    const ticket = name(index), key = `${own}-${ticket}`;
    const input = JSON.stringify({ ticket: workspace === "ecos" ? ticket : Number(ticket), base: branch });
    // Those that landed did so one after the other.
    const begun = work === "landed" ? from - ((from - (ended ?? seen)) * index) / tickets.length : Math.min(from, seen + 45 + index * 9);
    const built = work === "landed" ? begun - (from - (ended ?? seen)) / tickets.length : seen;
    const isDone = work === "landed" || work === "merging";
    const live = status === "stopped" ? "cancelled" : "running";
    run.run(key, flow("implement-ticket"), title, isDone ? "completed" : live, null, input, isDone ? JSON.stringify({ done: work === "landed" }) : null, own, ago(begun), isDone ? ago(built) : status === "stopped" ? ago(ended!) : null);
    const agent = (name: string, role: string, isOver: boolean, since: number) => {
      thread.run(`${key}-${name}`, `${ticket} ${role}`, ago(0));
      if (!isOver) working.push(`${key}-${name}`);
      addItem(db, `${key}-${name}`, 1, { type: "assistant_message", text: `Working on “${title}”.`, startedAt: ago(since), updatedAt: ago(since) });
      step.run(key, name, "agent", isOver ? "completed" : "running", `${key}-${name}`, ago(since), isOver ? ago(Math.max(seen, since - 12)) : null, null);
    };
    agent("implement", "implement", work !== "building", begun);
    if (work === "review" || work === "fixing" || work === "checks") agent("review-opus/1", "review", work !== "review", seen + 14);
    if (work === "fixing") agent("fix/1", "fix", false, seen);
    if (work === "checks") step.run(key, "pr-checks/1", "step", "running", null, ago(seen), null, null);
    if (work === "merging") {
      run.run(`${key}-merge`, flow("merge-ticket"), title, live, null, input, null, own, ago(seen), null);
      step.run(`${key}-merge`, "merge", "step", "running", null, ago(seen), null, null);
    }
    if (asks && work === "building") {
      const wait = `question/${ticket}/implement/1`;
      step.run(key, wait, "ask", "running", null, ago(40), null, null);
      db.prepare("insert into workflow_waits values (?, ?, ?, null, ?)").run(key, wait, JSON.stringify({ title: asks, choices: ["The first", "The second", "Something else"], choiceDetails: [{ value: "Something else", description: "In your own words", requireReason: true }] }), ago(40));
      asks = undefined; // Only the first one asks.
    }
  });
};
const all = (work: Work, ...titles: string[]): [string, Work][] => titles.map((title) => [title, work]);

spec({ workspace: "notebook", id: "940", title: "Menus on the iPhone", from: 26 * HOUR, seen: 4, asks: "The menu can open above or below the word. Which should it be?", tickets: [
  ...all("landed", "The menu's own window", "Place it by the caret", "Close it on scroll", "Keys for each entry", "Icons from the system"),
  ["Open above or below the word", "building"], ["Long press on a link", "building"], ["Submenus slide in", "review"], ["Haptics", "fixing"], ["Dark mode", "checks"], ["Voice Control names", "merging"],
  ["Paste without style", "waiting"], ["Look up a word", "blocked"], ["Closing checks", "blocked"]] });
spec({ workspace: "notebook", id: "1010", title: "Notes without a connection", from: 7 * HOUR, seen: 11, tickets: [
  ...all("landed", "Keep every change", "Read from the device first"), ["Send what was kept", "building"], ["Merge two versions", "building"], ["Say what is not saved", "review"],
  ...all("blocked", "Pictures too", "Retry after a failure", "Clear what is old", "Two windows at once", "A switch in the settings", "Closing checks", "Measure the start")] });
spec({ workspace: "notebook", id: "1032", title: "Search in all notebooks", from: 5 * DAY, status: "stopped", ended: 2 * DAY, seen: 2 * DAY, detail: "The index does not build on the test machine. It needs a look before the run can go on.", tickets: [
  ...all("landed", "The index", "Rank by recency", "Highlight what was found"), ...all("waiting", "Filters", "Search as you type", "Closing checks")] });
spec({ workspace: "notebook", id: "981", title: "Tables that can be sorted", from: 9 * DAY, ended: 6 * DAY, status: "completed", tickets: all("landed", "Sort by a column", "Keep the order", "Closing checks") });
spec({ workspace: "notebook", id: "902", title: "Print a notebook", from: 16 * DAY, ended: 13 * DAY, status: "cancelled", tickets: all("landed", "A page for print") });
spec({ workspace: "choreo", id: "6", title: "Projects of their own, with a thread and notes", from: 3 * DAY, seen: 22, at: "final-review/opus", tickets:
  all("landed", "Projects in a file", "The lead thread", "Write in it", "Notes", "Save as you type", "Tabs side by side", "Rename and mark as done", "Answer its questions", "Closing checks") });
spec({ workspace: "choreo", id: "88", title: "What reaches the owner", from: 5 * HOUR, seen: 5 * HOUR - 5, at: "waits-for/6/1", tickets: all("blocked", "Notifications", "Quiet hours", "What counts as new", "Closing checks") });
spec({ workspace: "choreo", id: "42", title: "Read a thread in the page", from: 8 * DAY, ended: 7 * DAY, status: "completed", tickets: all("landed", "Rows of a thread", "Fold what is long", "Pictures") });
spec({ workspace: "ecos", id: "AVH-26", title: "Sign up in two steps", from: 90, seen: 6, tickets: [["The first step", "building"], ["Check the address", "building"], ...all("blocked", "The second step", "A code by mail", "What went wrong", "Closing checks")] });
spec({ workspace: "ecos", id: "AVH-31", title: "Import of contacts", from: 11 * HOUR, seen: 1, tickets: [
  ...all("landed", "Read a file", "Match the columns", "Find doubles", "Undo an import", "Show how far it is", "Large files"), ["Errors for each row", "merging"], ["Say it is done", "merging"], ["Closing checks", "waiting"]] });
spec({ workspace: "ecos", id: "AVH-12", title: "Faster lists", from: 21 * DAY, ended: 19 * DAY, status: "completed", tickets: all("landed", "Load by page") });
spec({ workspace: "choreo", id: "95", title: "Stay in step with T3 Code", from: 9 * HOUR, seen: 2 * HOUR, status: "paused", detail: "The limit of the week is reached. It goes on by itself after that.", tickets: [["Follow one thread", "landed"], ["Follow the list", "merging"], ...all("blocked", "Catch up after a break", "Closing checks")] });
// Two that a chain has yet to start.
run.run("chain", "implement-specs", "Next", "running", null, JSON.stringify({ specs: [{ spec: 1051, branch: "share" }, { spec: 1060, branch: "themes" }], notify: "lead-notebook-1010" }), null, null, ago(6 * HOUR), null);
issues.set("notebook/1051", { title: "Share a notebook", state: "OPEN" });
issues.set("notebook/1060", { title: "Themes", state: "OPEN" });

// --- Projects that no workflow builds

type Alone = { workspace: string; title: string; made: number; is: "works" | "asks" | "finished" | "seen" | "empty" | "lost" | "done"; at?: number; said?: string };
const alone = ({ workspace, title, made, is, at = made, said = "Done. The checks pass." }: Alone, index: number) => {
  const id = `alone-${index}`, lead = is === "empty" ? null : `lead-${id}`;
  store.projects.add({ id, workspace, title, leadThread: lead }, new Date(ago(made)));
  if (lead === null || is === "lost") return;
  thread.run(lead, title, ago(at));
  turn.run(`${lead}-1`, lead, is === "works" || is === "asks" ? "running" : "completed", ago(at + 5), is === "works" || is === "asks" ? null : ago(at));
  addItem(db, lead, 1, { type: "user_message", text: `${title}, please.`, createdBy: "user", inputIntent: "turn_start", runId: `${lead}-1`, startedAt: ago(at + 5), updatedAt: ago(at + 5) });
  addItem(db, lead, 2, { type: "assistant_message", text: is === "works" || is === "asks" ? "I look at how it is now." : said, runId: `${lead}-1`, startedAt: ago(at + 1), updatedAt: ago(at) });
  if (is === "asks") {
    db.prepare("insert into orchestration_v2_projection_runtime_requests values (?, 'pending', ?, 'user_input', ?, ?)").run(lead, `${lead}-asks`, ago(at), JSON.stringify({ id: `${lead}-asks`, kind: "user_input", status: "pending", responseCapability: { type: "live" } }));
    addItem(db, lead, 3, { type: "user_input_request", requestId: `${lead}-asks`, status: "waiting", runId: `${lead}-1`, startedAt: ago(at), updatedAt: ago(at), questions: [{ id: "q", header: "Which", question: said, options: [{ label: "Yes", description: "As proposed" }, { label: "No", description: "Leave it" }] }] });
  }
  if (is === "seen" || is === "done") store.projects.see(id, ago(at));
  if (is === "done") store.projects.markDone(id, new Date(ago(at)));
};
([
  { workspace: "notebook", title: "Crash when a table is pasted", made: 3 * HOUR, is: "asks", at: 35, said: "The table has merged cells. Should I split them?" },
  { workspace: "notebook", title: "Start in under a second", made: DAY, is: "works", at: 8 },
  { workspace: "notebook", title: "A denser list of notes", made: 2 * DAY, is: "finished", at: 2 * HOUR },
  { workspace: "notebook", title: "Which editor to build on", made: 6 * DAY, is: "seen", at: 5 * DAY },
  { workspace: "notebook", title: "Smaller pictures", made: 5 * DAY, is: "done", at: 4 * DAY },
  { workspace: "choreo", title: "Usage beside the sidebar", made: 5 * HOUR, is: "works", at: 2 },
  { workspace: "choreo", title: "Why the first load is slow", made: 30 * HOUR, is: "finished", at: 28 * HOUR },
  { workspace: "choreo", title: "", made: 50, is: "empty" },
  { workspace: "choreo", title: "Names for the tabs", made: 9 * DAY, is: "seen", at: 8 * DAY },
  { workspace: "ecos", title: "The wrong time in invoices", made: 4 * HOUR, is: "asks", at: 3 * HOUR, said: "Should old invoices be put right too?" },
  { workspace: "ecos", title: "Move the mail to another server", made: 4 * DAY, is: "seen", at: 3 * DAY },
  { workspace: "ecos", title: "A thread that is gone", made: 12 * DAY, is: "lost" },
] satisfies Alone[]).forEach(alone);

const say = (workspace: string, spec: string, key: string, title: string, text: string) => store.post(checkPost({ key, workspace, spec, kind: "message", title, text }));
say("notebook", "940", "menus-1", "Five of fourteen landed", "The menu opens and closes as it should. **Voice Control** is being merged.");
say("choreo", "6", "own-1", "All tickets landed", "The final review has begun.");
say("choreo", "6", "own-2", "Two small findings", "Neither holds it up. They are being fixed.");
say("ecos", "AVH-31", "import-1", "Nearly there", "Two tickets are being merged, and the closing checks are left.");
say("notebook", "981", "sorted-1", "It is in main", "Tables can be sorted.");

db.exec("commit");

// --- The server

const titles = join(root, "issues.json");
writeFileSync(titles, JSON.stringify(Object.fromEntries(issues)));
writeFileSync(join(root, "gh.mjs"), `import { readFileSync } from "node:fs";
const issues = JSON.parse(readFileSync(${JSON.stringify(titles)}, "utf8")), said = process.argv.slice(2).join(" ");
if (said.startsWith("issue view")) console.log(JSON.stringify({ title: "A stand-in", state: "OPEN", body: "What this is to do, in a few words.", createdAt: ${JSON.stringify(ago(DAY))} }));
else { const data = {}; for (const [, q, name, number] of said.matchAll(/(q\\d+): repository\\(owner: "[^"]+", name: "([^"]+)"\\) \\{ issue\\(number: (\\d+)/g)) { const issue = issues[name + "/" + number]; data[q] = issue ? { issue } : null; } console.log(JSON.stringify({ data })); }
`);
const gh = join(root, "gh-cli");
writeFileSync(gh, `#!/bin/sh\nexec '${process.execPath}' '${join(root, "gh.mjs")}' "$@"\n`);
chmodSync(gh, 0o755);
const socket = await t3Socket(join(root, "t3"), (each) => t3Acts(db, each));
setInterval(() => { for (const id of working) db.prepare("update orchestration_v2_projection_threads set updated_at = ? where thread_id = ?").run(ago(0), id); }, 60_000);
const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../../src/server.ts")], {
  env: { HOME: root, PATH: "/usr/local/bin:/usr/bin:/bin", PORT: process.env.PORT ?? "4754", T3_FOLDER: join(root, "t3"), CHOREO_FOLDER: store.folder, T3_CLI: t3Command(root), GH_CLI: gh }, stdio: "inherit" });
const end = () => { server.kill(); socket.closeAllConnections(); socket.close(); db.close(); rmSync(root, { recursive: true, force: true }); process.exit(); };
server.once("exit", end);
process.once("SIGINT", end);
process.once("SIGTERM", end);
