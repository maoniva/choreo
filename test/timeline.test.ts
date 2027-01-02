import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunRow, StepRow } from "../src/model.ts";
import { layOut } from "../src/lanes.ts";
import { timeline } from "../src/timeline.ts";
import { barOf, STAGE_GROUPS, stageText, ticketsIn } from "../web/src/lib/words.ts";

const at = (minute: number) => `2026-12-30T11:${String(minute).padStart(2, "0")}:00.000Z`;
const run = (run_id: string, workflow: string, input: object, more: Partial<RunRow> = {}): RunRow => ({
  run_id, workflow, title: run_id, status: "waiting", detail: null, input_json: JSON.stringify(input), result_json: null,
  parent_run_id: null, parent_wait: null, started_at: at(0), ended_at: null, ...more,
});
const agent = (name: string, from: number, to: number | null, thread = name): StepRow => ({
  run_id: "t", name, kind: "agent", status: to === null ? "running" : "completed", detail: null, thread_id: thread, started_at: at(from), ended_at: to === null ? null : at(to), result_json: null,
});
const runs = [run("s", "implement-spec", { spec: 9, branch: "spec-x" }), run("t", "implement-ticket", { ticket: 1, base: "spec-x" }, { parent_run_id: "s", started_at: at(1) })];
const read = (steps: StepRow[], results: Record<string, unknown> = {}, limit = 100) =>
  timeline({ runs, stepsOf: (id) => (id === "t" ? steps : []), thread: () => undefined, result: (_, name) => results[name] ?? null, asked: () => "" }, "notebook-9", limit);
const lanes = (of: { lane: number }[]) => of.map(({ lane }) => lane).sort();
const drawn = (page: ReturnType<typeof read>) => page.rows.map((row) => [row.turn?.agent.role ?? row.event!.title, row.on?.lane ?? 0, lanes(row.passing), lanes(row.ending)]);

test("a ticket has one line, from its first agent on, for as long as it is worked on", () => {
  assert.deepEqual(drawn(read([agent("implement", 1, 5), agent("review-fable/1", 5, 9), agent("review-opus/1", 5, 8), agent("fix/1", 9, null, "implement")])), [
    ["Run started", 0, [], []], ["Build", 1, [], []],
    ["Review 1", 1, [], []], ["Review 1", 1, [], []],
    ["Fix 1", 1, [], []],
  ]);
});

test("a stage that starts with an agent is told once, by the agent, with the checks that had failed", () => {
  const check = { ...agent("pr-checks/1", 5, 6), kind: "step", thread_id: null };
  const page = read([agent("implement", 1, 5), check, agent("checks-fix/1", 6, 8)], { "pr-checks/1": "### test (https://x)" });
  assert.deepEqual(page.rows.map((row) => [row.turn?.agent.role ?? row.event!.title, (row.turn ?? row.event)!.notes]), [
    ["Run started", []], ["Build", []], ["Merge", []], ["Fix failed checks", [{ label: "Failed", text: "test" }]],
  ]);
});

test("a ticket's checks, merge and landing are one line, which goes on while failed checks are fixed", () => {
  const plain = (name: string, from: number, to: number) => ({ ...agent(name, from, to), kind: "step", thread_id: null });
  const building = [agent("implement", 1, 5), plain("pr-checks/1", 5, 7), agent("checks-fix/1", 7, 9), plain("pr-checks/2", 9, 12)];
  const built = { ...runs[1]!, status: "completed", ended_at: at(12) };
  const merge = run("m", "merge-ticket", { ticket: 1, base: "spec-x" }, { parent_run_id: "s", started_at: at(12), ended_at: at(13), status: "completed" });
  const read = (all: RunRow[]) => timeline({ runs: all, stepsOf: (id) => (id === "t" ? building : id === "m" ? [plain("merge-pr", 12, 13)] : []), thread: () => undefined, result: (_, name) => (name === "pr-checks/1" ? "### lint (https://x)" : null), asked: () => "" }, "notebook-9", 100);
  const page = read([runs[0]!, built, merge]);
  assert.deepEqual(drawn(page), [["Run started", 0, [], []], ["Build", 1, [], []], ["Merge", 1, [], []], ["Fix failed checks", 1, [], [1]]]);
  assert.deepEqual(page.rows.flatMap((row) => row.merge ?? []), [{ endedAt: at(13), outcome: "landed", checks: { startedAt: at(5), endedAt: at(12), passed: true, failed: ["lint"] } }]);
  const running = read(runs).rows.find((row) => row.merge)!;
  assert.deepEqual([running.event!.now, running.merge!.endedAt, running.merge!.checks!.endedAt], [true, null, null]);
});

test("tickets at the same time have a line each, a line that landed frees its lane, and one that lands in parts starts again", () => {
  const all: RunRow[] = [runs[0]!];
  const steps: Record<string, StepRow[]> = {};
  const ticket = (id: number, from: number, to: number, partial = false) => {
    const [build, merge] = [`b${id}-${from}`, `m${id}-${from}`];
    all.push(run(build, "implement-ticket", { ticket: id, base: "spec-x" }, { parent_run_id: "s", started_at: at(from), ended_at: at(to - 1), status: "completed" }),
      run(merge, "merge-ticket", { ticket: id, base: "spec-x", partial }, { parent_run_id: "s", started_at: at(to - 1), ended_at: at(to), status: "completed" }));
    steps[build] = [agent("implement", from, to - 1, build)];
    steps[merge] = [{ ...agent("merge-pr", to - 1, to), kind: "step", thread_id: null }];
  };
  ticket(1, 1, 10, true); ticket(2, 2, 5); ticket(3, 6, 20); ticket(1, 12, 15);
  const page = timeline({ runs: all, stepsOf: (id) => steps[id] ?? [], thread: () => undefined, result: () => null, asked: () => "" }, "notebook-9", 100);
  const shown = page.rows.filter((row) => row.on).map((row) => [`${(row.turn ?? row.event)!.ticket!.label} ${row.turn ? "build" : "merge"}`, row.on!.lane, row.on!.before?.stage ?? null, lanes(row.ending)]);
  assert.deepEqual(shown, [
    ["#1 build", 1, null, []], ["#2 build", 2, null, []], ["#2 merge", 2, "building", [2]], ["#3 build", 2, null, []],
    ["#1 merge", 1, "building", [1]], ["#1 build", 1, null, []], ["#1 merge", 1, "building", [1]], ["#3 merge", 2, "building", [2]],
  ]);
  assert.equal(page.width, 2);
  // Each line says whose it is, where it only passes too.
  const whose = (of: string) => { const { passing, ending, on } = page.rows.find((row) => (row.turn ?? row.event)!.ticket?.id === of && row.turn)!; return [passing, ending, on ? [on] : []].map((each) => each.map(({ ticket }) => ticket)); };
  assert.deepEqual([whose("2"), whose("3")], [[["1"], [], ["2"]], [["1"], [], ["3"]]]);
  assert.ok(page.rows.every(({ on, event, turn }) => on === null || (on.ticket === (turn ?? event)!.ticket!.id && (on.before === null || on.before.ticket === on.ticket))));
});

test("the oldest row comes first, and a build that started again says so", () => {
  const attempt = (id: string, from: number, to: number | null) => run(id, "implement-ticket", { ticket: 1, base: "spec-x" }, { parent_run_id: "s", started_at: at(from), ...(to === null ? {} : { ended_at: at(to), status: "completed" }) });
  const steps: Record<string, StepRow[]> = { a: [agent("implement", 1, 5, "a")], b: [agent("implement", 7, 9, "b")], c: [agent("implement", 11, null, "c"), agent("review-opus/1", 12, 13)] };
  const page = timeline({ runs: [runs[0]!, attempt("a", 1, 5), attempt("b", 7, 9), attempt("c", 11, null)], stepsOf: (id) => steps[id] ?? [], thread: () => undefined, result: () => null, asked: () => "" }, "notebook-9", 100);
  assert.equal(page.rows[0]!.event!.title, "Run started");
  assert.deepEqual(page.rows.flatMap(({ turn }) => turn?.agent.role ?? []), ["Build", "Build again", "Build again", "Review 1"]);
});

test("where too many tickets go on at once, the quietest are cut between their dots, and what is close together stays connected", () => {
  const lines = [{ dots: [0, 9], end: 9 }, { dots: [1, 8], end: 8 }, { dots: [2, 3, 4], end: 4 }, { dots: [5, 7], end: null }, { dots: [6], end: 6 }];
  const pieces = (most: number) => layOut(lines, 10, most).map(({ line, lane, from, to }) => [lines.indexOf(line), lane, from, to]);
  assert.deepEqual(pieces(Infinity), [[0, 1, 0, 9], [1, 2, 1, 8], [2, 3, 2, 4], [3, 3, 5, 9], [4, 4, 6, 6]]);
  assert.deepEqual(pieces(2), [[0, 1, 0, 0], [1, 1, 1, 1], [2, 1, 2, 4], [3, 1, 5, 9], [4, 2, 6, 6], [1, 2, 8, 8], [0, 2, 9, 9]]);
});

test("a cut line says so on both sides, keeps its stage, and still lands", () => {
  const all: RunRow[] = [runs[0]!];
  const steps: Record<string, StepRow[]> = {};
  for (const [id, from, to] of [[1, 1, 30], [2, 2, 8], [3, 3, 9]] as const) {
    all.push(run(`b${id}`, "implement-ticket", { ticket: id, base: "spec-x" }, { parent_run_id: "s", started_at: at(from), ended_at: at(to), status: "completed" }));
    steps[`b${id}`] = [agent("implement", from, from + 1, `b${id}`)];
    all.push(run(`m${id}`, "merge-ticket", { ticket: id, base: "spec-x" }, { parent_run_id: "s", started_at: at(to), ended_at: at(to + 1), status: "completed" }));
    steps[`m${id}`] = [{ ...agent("merge-pr", to, to + 1), kind: "step", thread_id: null }];
  }
  const page = timeline({ runs: all, stepsOf: (id) => steps[id] ?? [], thread: () => undefined, result: () => null, asked: () => "" }, "notebook-9", 100, 2);
  const first = page.rows.filter((row) => (row.turn ?? row.event)!.ticket?.label === "#1").map(({ on, ending }) => [on!.before?.stage ?? null, on!.cut, lanes(ending)]);
  assert.deepEqual(first, [[null, { before: false, after: true }, []], ["building", { before: true, after: false }, [1]]]);
  assert.ok(page.rows.every(({ passing, ending, on }) => new Set([...passing, ...ending, ...(on ? [on] : [])].map(({ lane }) => lane)).size <= 2));
});

test("a cloud session shows as the turns it took, and works on between the steps that wait for it", () => {
  const cloud = (name: string, from: number, to: number, result: string | null = null) => ({ ...agent(name, from, to), kind: "step", thread_id: null, result_json: result });
  const page = read([
    cloud("cloud-session", 1, 1, '"cse_abc"'), cloud("implement/cloud/send", 1, 2), cloud("implement/cloud/wait/1", 3, 5), agent("review-fable/1", 6, 8), cloud("fix/1/cloud/send", 8, 9),
  ], { "implement/cloud/wait/1": { left: "Nothing" } });
  assert.deepEqual(page.rows.map(({ turn, event }) => (turn ? [turn.agent.role, turn.agent.startedAt, turn.agent.endedAt, turn.agent.running, turn.notes.length] : event!.title)), [
    "Run started", ["Build", at(1), at(5), false, 1], ["Review 1", at(6), at(8), false, 0], ["Fix 1", at(8), null, true, 0],
  ]);
});

test("a review of the final fixes is a review, and a fix so that they can merge one of them", () => {
  const steps = ["final-review/spec", "final-fix", "final-fix/review/1", "final-fix/again/1", "final-land/1/fix", "final-land/1/review/2", "final-land/1/again/2"].map((name, index) => ({ ...agent(name, index + 1, index + 2), run_id: "s" }));
  const page = timeline({ runs, stepsOf: (id) => (id === "s" ? steps : []), thread: () => undefined, result: () => null, asked: () => "" }, "notebook-9", 100);
  assert.deepEqual(page.rows.flatMap(({ turn }) => (turn ? [[turn.agent.role, turn.stage]] : [])), [
    ["Final review: spec", "review"], ["Final fixes", "fixing"], ["Review of the final fixes 1", "review"], ["Final fixes", "fixing"], ["Final fixes", "fixing"], ["Review of the final fixes 2", "review"], ["Final fixes", "fixing"],
  ]);
});

test("lanes stay the same when only the newest rows are shown", () => {
  const steps = [agent("implement", 1, 20), agent("review-fable/1", 5, null)];
  const all = read(steps);
  const some = read(steps, {}, 1);
  assert.equal(some.total, all.total);
  assert.deepEqual(some.rows, all.rows.slice(-1));
});

test("an agent that is asked to go on stays one agent, and tells what it found", () => {
  const page = read([agent("review-fable/1", 1, 3, "a"), agent("review-fable/1/continue/1", 4, 6, "a")], { "review-fable/1/continue/1": { findings: [{ summary: "A bug", blocking: true }] } });
  const turns = page.rows.flatMap((row) => row.turn ?? []);
  assert.deepEqual(turns.map((turn) => [turn.agent.startedAt, turn.agent.endedAt, turn.notes]), [[at(1), at(6), [{ label: "Blocking", text: "A bug" }]]]);
});

test("every stage is in one group, blocked tickets come last, and a cell names the stage once", () => {
  assert.deepEqual(STAGE_GROUPS.flatMap((group) => group.stages).sort(), ["blocked", "building", "checks", "fixing", "landed", "merging", "queued", "review"]);
  const tickets = [{ id: "1", stage: "blocked", agents: [] }, { id: "2", stage: "queued", agents: [] }] as any;
  assert.deepEqual(ticketsIn({ tickets }, STAGE_GROUPS[0]!).map((each) => each.id), ["2", "1"]);
  assert.deepEqual([stageText({ stage: "blocked", note: "Waits for #1" }), stageText({ stage: "review", note: "Review 2" }), stageText({ stage: "fixing", note: "Fixes 2" }), stageText({ stage: "checks", note: "Running checks" })], ["Blocked · Waits for #1", "Review 2", "Fixes 2", "Running checks"]);
});

const barred = (stages: string[], more = {}) => barOf({ status: "running", finalStep: "before", paused: null, agents: [], tickets: stages.map((stage, id) => ({ id: String(id), stage, agents: [] })), ...more } as any);
const said = (parts: ReturnType<typeof barOf>) => parts.map(({ text }) => text).join(", ");

test("the bar goes from landed to waiting, and the list keeps its order", () => {
  assert.equal(said(barred(["blocked", "merging", "fixing", "building", "landed", "queued", "checks"])), "1 landed, 1 building, 1 review, 2 merging, 2 waiting");
  assert.deepEqual(STAGE_GROUPS.map(({ name }) => name), ["Waiting", "Building", "Review", "Merging", "Landed"]);
  assert.deepEqual(barred([]), []);
});

test("once every ticket has landed, the bar has the end of the run in its last quarter", () => {
  const all = ["landed", "landed", "landed"];
  const end = (at: string | null) => said(barred(all, { finalStep: at }));
  assert.deepEqual(["before", "review", "fixes", "checks", null].map(end), ["3 landed, final review", "3 landed, final review", "3 landed, final fixes", "3 landed, final checks", "3 landed"]);
  const [landed, last] = barred(all, { finalStep: "review" });
  assert.equal(last!.size / (landed!.size + last!.size), 0.25);
  assert.equal(said(barred(["landed", "building"], { finalStep: "review" })), "1 landed, 1 building");
});

test("the end of the run moves while an agent works, and is an error where the run stopped", () => {
  const last = (more: object) => { const { moves, failed } = barred(["landed"], { finalStep: "review", ...more }).at(-1)!; return { moves, failed }; };
  const agent = { running: true, asking: false };
  assert.deepEqual(last({ agents: [agent] }), { moves: true, failed: false });
  assert.deepEqual(last({ agents: [{ ...agent, asking: true }, { ...agent, running: false }] }), { moves: false, failed: false });
  assert.deepEqual(last({ agents: [agent], paused: "a step failed" }), { moves: false, failed: true });
  assert.deepEqual(last({ status: "stopped" }), { moves: false, failed: true });
  // It never came to its end.
  assert.equal(said(barred(["landed"], { status: "stopped" })), "1 landed");
});
