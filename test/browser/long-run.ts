// A run of thirty tickets for the stand-in, in the place of its own: of some eleven hours, in which most landed, five are worked on and eight have not started.
import { addItem, addThread, type Choreo } from "./stand-in.ts";

const LENGTH = 11 * 60; // Minutes from the start of the run to now.
const FIRST = 1201;
const TITLES = [
  "Keep the place in a note when it is opened again", "Search looks through the titles first", "Drag a page into another one", "The menus of the iPhone, once more",
  "Undo goes back over a sync", "Tables can be wider than the page", "A page can have an icon", "Pictures load only once they are seen", "Keyboard keys for the sidebar",
  "Links to a page keep its title up to date", "Export a page as Markdown", "Tell why a sync failed", "Code blocks can be copied", "Move the settings into one page",
  "Take out the old editor", "Headings fold", "Tags of a page", "A page can be locked", "Find and replace in a page", "Show who wrote what", "Print a page", "Dates that can be picked",
  "Pages that were opened last", "Empty the trash", "Import from other apps", "Comments on a page", "Share a page by link", "Templates for a page", "Count the words", "Closing checks of the whole spec",
];
export const NOT_STARTED = 8;

type Way = { build: number; rounds?: { review: number; fix?: number }[]; checks?: number; failed?: boolean; merge?: number; cloud?: boolean; partial?: boolean; nth?: number };
const FOUND = ["The place is lost when the window is made smaller", "Two of these can be one function", "The test passes without the change"];

export const fillLongRun = ({ db }: Choreo) => {
  const start = Date.now() - LENGTH * 60_000;
  const at = (minute: number) => new Date(start + Math.round(minute * 60_000)).toISOString();
  const addRun = db.prepare("insert into workflow_runs values (?, ?, ?, ?, ?, ?, null, ?, null, ?, ?)");
  const addStep = db.prepare("insert into workflow_steps values (?, ?, ?, ?, null, ?, ?, ?, ?)");
  const run = (id: string, workflow: string, input: object, from: number, to: number | null, { status = to === null ? "running" : "completed", detail = null as string | null } = {}) =>
    void addRun.run(id, workflow, id, status, detail, JSON.stringify(input), id === "spec" ? null : "spec", at(from), to === null ? null : at(to));
  const step = (of: string, name: string, kind: string, from: number, to: number | null, { thread = null as string | null, result = null as unknown } = {}) =>
    void addStep.run(of, name, kind, to === null ? "running" : "completed", thread, at(from), to === null ? null : at(to), result === null ? null : JSON.stringify(result));
  const agent = (of: string, name: string, from: number, to: number | null, result: unknown = null, model = "claude-opus-5-6") => {
    const thread = `${of} ${name}`.replaceAll(/\W/g, "-");
    addThread(db, thread, { title: `${of} ${name}`, updatedAt: at(to ?? LENGTH - 2), payload: { modelSelection: { model } } });
    addItem(db, thread, 1, { type: "assistant_message", text: `I do ${name}` });
    step(of, name, "agent", from, to, { thread, result });
  };
  const findings = (count: number, blocking: number) => ({ findings: FOUND.slice(0, count).map((summary, index) => ({ summary, blocking: index < blocking })) });
  const answers = (count: number) => ({ answers: Array.from({ length: count }, (_, index) => ({ accepted: index > 0 || count === 1, reason: "As said" })) });

  let pull = 300;
  // One attempt at a ticket, each part as many minutes long as its number. The part that would end after now still goes on.
  const attempt = (ticket: number, from: number, { build, rounds = [], checks = 12, failed = false, merge = 6, cloud = false, partial = false, nth = 1 }: Way) => {
    const id = `build-${ticket}-${nth}`;
    let now = from;
    const next = (length: number): [number, number | null] => { const began = now; now += length; return [began, now > LENGTH ? null : now]; };
    const goes = () => now < LENGTH;
    const work = () => {
      const [began, ended] = next(build);
      if (cloud) {
        step(id, "cloud-session", "step", began, began + 0.5, { result: `cse_standin${ticket}` });
        step(id, "implement/cloud/wait/1", "step", began + 0.5, ended, { result: ended === null ? null : {} });
      } else agent(id, "implement", began, ended);
      for (const [index, { review, fix }] of rounds.entries()) {
        if (!goes()) return;
        agent(id, `review-opus/${index + 1}`, ...next(review), findings(fix ? 3 - index : 0, fix ? 1 : 0));
        if (fix && goes()) agent(id, `fix/${index + 1}`, ...next(fix), answers(3 - index));
      }
      if (!goes()) return;
      pull += 1;
      step(id, "open-pr", "step", ...next(0.3), { result: `https://github.com/maoniva/notebook/pull/${pull}` });
      if (failed) {
        step(id, "pr-checks/1", "step", ...next(checks), { result: "### browser (https://example.com)" });
        if (goes()) agent(id, "checks-fix/1", ...next(9), answers(1));
      }
      if (goes()) step(id, `pr-checks/${failed ? 2 : 1}`, "step", ...next(checks), { result: "" });
    };
    work();
    run(id, "implement-ticket", { ticket, base: "spec-native", cloud }, from, goes() ? now : null);
    if (!goes()) return;
    const landing = `merge-${ticket}-${nth}`;
    const [began, ended] = next(merge);
    step(landing, "find-pr", "step", began, began + 0.1, { result: `https://github.com/maoniva/notebook/pull/${pull}` });
    step(landing, "merge-pr", "step", began + 0.1, ended);
    run(landing, "merge-ticket", { ticket, base: "spec-native", partial }, began, ended);
  };

  db.exec("begin; delete from workflow_runs; delete from workflow_steps; delete from workflow_waits");
  step("spec", "graph/start", "step", 0, 1, { result: { tickets: TITLES.map((title, index) => ({ number: FIRST + index, title, blockedBy: index === TITLES.length - 1 ? [FIRST + 2] : [] })), landed: [] } });
  run("spec", "implement-spec", { spec: 940, branch: "spec-native", notify: "first" }, 0, null);
  agent("spec", "coordinate/1", 200, 206, { healthy: false, concern: "Two tickets change the same file" });
  agent("spec", "coordinate/2", 420, 424, { healthy: true });
  // They start in another order than the tracker counts them.
  attempt(1204, 2, { build: 38, rounds: [{ review: 14, fix: 16 }, { review: 9 }], failed: true });
  attempt(1202, 3, { build: 24, rounds: [{ review: 11 }], checks: 10 });
  attempt(1210, 5, { build: 55, rounds: [{ review: 16, fix: 21 }, { review: 12, fix: 8 }, { review: 7 }], cloud: true });
  // Its run gave up on this one, which started again later.
  agent("build-1206-1", "implement", 48, 110);
  agent("build-1206-1", "review-opus/1", 110, 128, findings(3, 3));
  run("build-1206-1", "implement-ticket", { ticket: 1206, base: "spec-native" }, 48, 128, { status: "stopped", detail: "Three findings that need another way of drawing tables" });
  attempt(1201, 61, { build: 33, rounds: [{ review: 12, fix: 11 }, { review: 8 }] });
  attempt(1212, 120, { build: 41, rounds: [{ review: 10, fix: 14 }, { review: 9 }], partial: true });
  attempt(1213, 142, { build: 17, rounds: [{ review: 8 }], cloud: true });
  attempt(1208, 150, { build: 70, rounds: [{ review: 19, fix: 25 }, { review: 14, fix: 12 }, { review: 9 }], failed: true });
  attempt(1206, 205, { build: 58, rounds: [{ review: 15, fix: 13 }, { review: 9 }], nth: 2 });
  for (const [index, ticket] of [1211, 1216, 1217, 1218, 1219, 1220, 1221, 1222, 1223, 1224].entries())
    attempt(ticket, 215 + index * 24, { build: 22 + (index * 7) % 20, rounds: [{ review: 12, fix: 9 }, { review: 6 }], cloud: index % 4 === 0 });
  // Those that still go on.
  attempt(1207, 505, { build: 74, rounds: [{ review: 21, fix: 24 }, { review: 14, fix: 60 }] });
  attempt(1212, 530, { build: 62, rounds: [{ review: 17, fix: 20 }, { review: 60 }], nth: 2 });
  attempt(1205, 548, { build: 48, rounds: [{ review: 15, fix: 18 }, { review: 9 }], checks: 60, cloud: true });
  attempt(1214, 575, { build: 52, rounds: [{ review: 50 }] });
  attempt(1209, 648, { build: 90 });
  db.exec("commit");
};
