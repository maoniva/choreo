import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunRow, StepRow } from "../src/model.ts";
import { timeline } from "../src/timeline.ts";
import { STAGE_GROUPS, stageText, ticketsIn } from "../web/src/lib/words.ts";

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
const drawn = (page: ReturnType<typeof read>) => page.rows.toReversed().map((row) => [row.turn?.agent.role ?? row.event!.title, row.starting?.lane ?? 0, lanes(row.passing), lanes(row.ending)]);

test("an agent leaves the run's line where it starts, comes back where it ends, and its lane is used again", () => {
  assert.deepEqual(drawn(read([agent("implement", 1, 5), agent("review-fable/1", 5, 9), agent("review-opus/1", 5, 8), agent("fix/1", 9, null, "implement")])), [
    ["Run started", 0, [], []], ["Implementer", 1, [], [1]],
    ["Reviewer (Fable), round 1", 1, [], []], ["Reviewer (Opus), round 1", 2, [], [1, 2]],
    ["Fixer, round 1", 1, [], []],
  ]);
});

test("a stage that starts with an agent is told once, by the agent, with the checks that had failed", () => {
  const check = { ...agent("pr-checks/1", 5, 6), kind: "step", thread_id: null };
  const page = read([agent("implement", 1, 5), check, agent("checks-fix/1", 6, 8)], { "pr-checks/1": "### test (https://x)" });
  assert.deepEqual(page.rows.toReversed().map((row) => [row.turn?.agent.role ?? row.event!.title, (row.turn ?? row.event)!.notes]), [
    ["Run started", []], ["Implementer", []], ["Running checks", []], ["Fixer, failed checks", [{ label: "Failed", text: "test" }]],
  ]);
});

test("a cloud session shows as the turns it took, and works on between the steps that wait for it", () => {
  const cloud = (name: string, from: number, to: number, result: string | null = null) => ({ ...agent(name, from, to), kind: "step", thread_id: null, result_json: result });
  const page = read([
    cloud("cloud-session", 1, 1, '"cse_abc"'), cloud("implement/cloud/send", 1, 2), cloud("implement/cloud/wait/1", 3, 5), agent("review-fable/1", 6, 8), cloud("fix/1/cloud/send", 8, 9),
  ], { "implement/cloud/wait/1": { left: "Nothing" } });
  assert.deepEqual(page.rows.toReversed().map(({ turn, event }) => (turn ? [turn.agent.role, turn.agent.startedAt, turn.agent.endedAt, turn.agent.running, turn.notes.length] : event!.title)), [
    "Run started", ["Implementer", at(1), at(5), false, 1], ["Reviewer (Fable), round 1", at(6), at(8), false, 0], ["Fixer, round 1", at(8), null, true, 0],
  ]);
});

test("lanes stay the same when only the newest rows are shown", () => {
  const steps = [agent("implement", 1, 20), agent("review-fable/1", 5, null)];
  const all = read(steps);
  const some = read(steps, {}, 1);
  assert.equal(some.total, all.total);
  assert.deepEqual(some.rows, all.rows.slice(0, 1));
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
