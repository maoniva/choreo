import assert from "node:assert/strict";
import { test } from "node:test";
import { build, stageOfStep, type RunRow, type Sources, type StepRow } from "../src/model.ts";

const NOW = Date.parse("2026-12-30T12:00:00.000Z");
const at = (minute: number) => `2026-12-30T11:${String(minute).padStart(2, "0")}:00.000Z`;
const run = (run_id: string, workflow: string, input: object, more: Partial<RunRow> = {}): RunRow => ({
  run_id, workflow, title: run_id, status: "waiting", detail: null, input_json: JSON.stringify(input), result_json: null,
  parent_run_id: null, parent_wait: null, started_at: at(0), ended_at: null, ...more,
});
const step = (name: string, minute: number, more: Partial<StepRow> = {}): StepRow => ({
  run_id: "", name, kind: "step", status: "completed", detail: null, thread_id: null, started_at: at(minute), ended_at: at(minute), result_json: null, ...more,
});
const sources = (runs: RunRow[], steps: Record<string, StepRow[]> = {}, more: Partial<Sources> = {}): Sources => ({
  runs, stepsOf: (id) => steps[id] ?? [], thread: () => undefined, question: () => null, heardBy: (thread) => thread, issue: () => undefined, pr: () => undefined, ...more,
});
const graph = (minute: number, tickets: object[], landed: (number | string)[] = []) => step("graph/start", minute, { result_json: JSON.stringify({ tickets, landed }) });
const spec = run("s", "implement-spec", { spec: 9, branch: "spec-x", notify: "thread-1" });
const ticketRun = (more: Partial<RunRow> = {}, input = {}) => run("t", "implement-ticket", { ticket: 1, base: "spec-x", ...input }, { parent_run_id: "s", started_at: at(1), ...more });
const one = { number: 1, title: "One", blockedBy: [] };
const first = (from: Sources) => build(from, NOW).specs[0]!.tickets[0]!;

test("a ticket waits on tickets that have not landed, and is queued once they have", () => {
  const two = { number: 2, title: "Two", blockedBy: [1, 7] };
  const tickets = build(sources([spec], { s: [graph(1, [one, two], [7])] }), NOW).specs[0]!.tickets;
  assert.deepEqual(tickets.map((each) => [each.label, each.stage, each.note]), [["#1", "queued", "Ready to start"], ["#2", "blocked", "Waits for #1"]]);
});

test("tickets an earlier spec landed on the branch are not this spec's", () => {
  assert.equal(build(sources([spec], { s: [graph(1, [one], [400, 401])] }), NOW).specs[0]!.tickets.length, 1);
});

test("a running step gives the stage, the round and since when", () => {
  const ticket = first(sources([spec, ticketRun()], { s: [graph(0, [one])], t: [
    step("implement", 2, { kind: "agent", thread_id: "a" }), step("review-fable/1", 5, { kind: "agent", thread_id: "b" }),
    step("fix/1", 9, { kind: "agent", thread_id: "a" }), step("review-fable/2", 12, { kind: "agent", thread_id: "c", status: "running" }),
    step("review-opus/2", 13, { kind: "agent", thread_id: "d", status: "running" })] }));
  assert.deepEqual([ticket.stage, ticket.round, ticket.since], ["review", 2, at(12)]);
  assert.deepEqual(ticket.agents.filter((agent) => agent.running).map((agent) => agent.role), ["Reviewer (Opus), round 2", "Reviewer (Fable), round 2"]);
  assert.equal(ticket.agents.length, 4);
});

test("a ticket without an agent slot is queued", () => {
  const ticket = first(sources([spec, ticketRun()], { t: [step("@pool:heavy", 2, { kind: "queue", status: "running" })] }));
  assert.deepEqual([ticket.stage, ticket.note], ["queued", "Waiting for an agent slot"]);
});

test("a cloud ticket links its Claude session", () => {
  const ticket = first(sources([spec, ticketRun({}, { cloud: true })], { t: [
    step("cloud-session", 2, { result_json: '"cse_abc"' }), step("implement/cloud/wait/1", 3, { status: "running" })] }));
  assert.equal(ticket.cloud, true);
  assert.equal(ticket.stage, "building");
  assert.deepEqual([ticket.agents[0]!.url, ticket.agents[0]!.running], ["https://claude.ai/code/session_abc", true]);
});

test("the checks stage shows the pull request, and failed checks count", () => {
  const ticket = first(sources([spec, ticketRun()], { t: [
    step("open-pr", 3, { result_json: '{"outcome":"done","value":"https://github.com/maoniva/notebook/pull/12"}' }),
    step("checks-fix/1", 4, { kind: "agent", thread_id: "a" }), step("checks-fix/1/check/1", 5), step("pr-checks/2", 6, { status: "running" })] }));
  assert.deepEqual([ticket.stage, ticket.pr!.label, ticket.failedChecks], ["checks", "PR #12", 1]);
});

test("a merged ticket has landed, but one merged in part has not", () => {
  const built = ticketRun({ status: "completed", result_json: "{}" });
  const merge = (partial: boolean) => run("m", "merge-ticket", { ticket: 1, base: "spec-x", partial }, { parent_run_id: "s", started_at: at(5), status: "completed" });
  assert.equal(first(sources([spec, built, merge(false)])).stage, "landed");
  assert.equal(first(sources([spec, built, merge(true)])).stage, "queued");
});

test("a stopped ticket keeps its stage and says why", () => {
  const ticket = first(sources([spec, ticketRun({ status: "stopped", detail: "three rounds failed", ended_at: at(9) })], { t: [step("fix/3", 4)] }));
  assert.deepEqual([ticket.stage, ticket.stopped], ["fixing", "three rounds failed"]);
});

test("a stopped spec shows until its issue closes or a newer run replaces it", () => {
  const stopped = { ...spec, status: "stopped", detail: "waits for review", ended_at: at(30) };
  assert.deepEqual(build(sources([stopped]), NOW).specs.map((each) => [each.status, each.reason]), [["stopped", "waits for review"]]);
  assert.equal(build(sources([stopped], {}, { issue: () => ({ title: "X", closed: true }) }), NOW).past.length, 1);
  assert.equal(build(sources([stopped, { ...spec, run_id: "s2", started_at: at(40) }]), NOW).specs[0]!.status, "running");
});

test("open questions and paused runs ask for the owner", () => {
  const asking = sources([spec, ticketRun()], { t: [step("implement", 1, { kind: "agent", thread_id: "a" }), step("question/1/implement/1", 2, { kind: "ask", status: "running" })] }, { question: (id, wait) => ({ run: id, wait, text: "Which one?", choices: [], recommendation: "", why: "", askedAt: "" }) });
  assert.deepEqual([first(asking).questions.map((each) => [each.run, each.wait]), first(asking).stage], [[["t", "question/1/implement/1"]], "building"]);
  assert.equal(first(sources([spec, ticketRun({ status: "paused", detail: "gh failed" })])).paused, "gh failed");
});

test("Ecos specs link to Linear, and runs without a real ticket are left out", () => {
  const ecos = run("e", "ecos-implement-spec", { spec: "AVH-26", branch: "b" });
  const check = run("x", "ecos-implement-spec", { spec: "not-a-ticket", branch: "b" });
  const { specs, past } = build(sources([ecos, check], { e: [graph(1, [{ ticket: "AVH-47", title: "T", blockedBy: [] }])] }), NOW);
  assert.equal(specs.length + past.length, 1);
  assert.equal(specs[0]!.tickets[0]!.url, "https://linear.app/avhenig-ecos/issue/AVH-47");
});

test("the coordinator is the thread that follows the spec", () => {
  const from = sources([spec], {}, { heardBy: (thread) => (thread === "thread-1" ? "thread-2" : thread) });
  assert.equal(build(from, NOW).specs[0]!.coordinator!.threadId, "thread-2");
});

test("a chain lists the specs it has yet to start", () => {
  const chain = run("c", "implement-specs", { specs: [{ spec: 9, branch: "spec-x" }, { spec: 10, branch: "spec-y" }] });
  assert.deepEqual(build(sources([chain, { ...spec, parent_run_id: "c" }]), NOW).specs.map((each) => [each.label, each.status]), [["#9", "running"], ["#10", "next"]]);
});

test("Ecos's own gate is the checks stage", () => {
  assert.equal(stageOfStep(false, "gate/checks/1")!.stage, "checks");
  assert.equal(stageOfStep(false, "gate/fix/1")!.stage, "fixing");
});
