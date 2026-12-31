import assert from "node:assert/strict";
import { test } from "node:test";
import { activity } from "../src/activity.ts";
import { hearersIn } from "../src/delivery.ts";
import { withQuestionsLeft } from "../src/feed.ts";
import { build, stageOfStep, type RunRow, type Sources, type StepRow } from "../src/model.ts";
import type { Workspace } from "../src/workspaces.ts";
import { barOf } from "../web/src/lib/words.ts";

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
  assert.deepEqual(ticket.agents.filter((agent) => agent.running).map((agent) => [agent.role, agent.model]), [["Review 2", "opus"], ["Review 2", "fable"]]);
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
  const merge = (partial: boolean) => run("m", "merge-ticket", { ticket: 1, base: "spec-x", partial }, { parent_run_id: "s", started_at: at(5), ended_at: at(7), status: "completed" });
  const [landed, inPart] = [first(sources([spec, built, merge(false)])), first(sources([spec, built, merge(true)]))];
  assert.deepEqual([landed.stage, landed.took], ["landed", { from: at(1), to: at(7) }]);
  assert.deepEqual([inPart.stage, inPart.took], ["queued", null]);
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

test("Choreo's own spec of a number is not Notebook's", () => {
  const { specs } = build(sources([run("c", "choreo-implement-spec", { spec: 9, branch: "b" }), spec], { c: [graph(1, [one])], s: [graph(1, [one])] }), NOW);
  assert.deepEqual(specs.map((each) => each.key).sort(), ["choreo-9", "notebook-9"]);
  assert.equal(specs.find((each) => each.key === "choreo-9")!.tickets[0]!.url, "https://github.com/maoniva/choreo/issues/1");
});

test("the lead thread of a spec is the thread that follows it, and is called one where its title is not known", () => {
  const from = sources([spec], {}, { heardBy: (thread) => (thread === "thread-1" ? "thread-2" : thread) });
  assert.deepEqual(build(from, NOW).specs[0]!.leadThread, { threadId: "thread-2", title: "Lead thread" });
});

test("a chain lists the specs it has yet to start", () => {
  const chain = run("c", "implement-specs", { specs: [{ spec: 9, branch: "spec-x" }, { spec: 10, branch: "spec-y" }] });
  assert.deepEqual(build(sources([chain, { ...spec, parent_run_id: "c" }]), NOW).specs.map((each) => [each.label, each.status]), [["#9", "running"], ["#10", "next"]]);
});

const ASKED = { run: "c", wait: "question/start/1", text: "Which first?", choices: [], recommendation: "", why: "", askedAt: at(1) };
const askingChain = (specs: object[], more: Partial<Sources> = {}, runs: RunRow[] = []) => sources([run("c", "implement-specs", { specs, notify: "thread-1" }), ...runs],
  { c: [step(ASKED.wait, 1, { kind: "ask", status: "running" })] }, { question: () => ASKED, ...more });
const NINE_TEN = [{ spec: 9, branch: "spec-x" }, { spec: 10, branch: "spec-y" }];
// Spec 9's own run, and a chain that has yet to start it, with the thread that each tells.
const own = (status: string, notify?: string) => ({ ...spec, status, ended_at: status === "running" ? null : at(3), input_json: JSON.stringify({ spec: 9, branch: "spec-x", notify }) });
const chain = (notify?: string, status = "waiting") => run("c", "implement-specs", { specs: NINE_TEN, notify }, { status });
const ASKS = { c: [step(ASKED.wait, 1, { kind: "ask", status: "running" })] };

test("a chain's question before its first spec is on the spec that comes next, and heard by the chain's thread", () => {
  const from = askingChain(NINE_TEN);
  assert.deepEqual(build(from, NOW).specs.map((each) => [each.label, each.status, each.questions.length, each.leadThread?.threadId]), [["#9", "stopped", 1, "thread-1"], ["#10", "next", 0, undefined]]);
  assert.deepEqual(build(from, NOW, "notebook-9").specs.map((each) => [each.label, each.questions.length]), [["#9", 1]]);
});

test("a chain's question before its first spec shows also where that spec had a run before", () => {
  const before = { ...spec, status: "completed", ended_at: at(3), input_json: JSON.stringify({ spec: 9, branch: "spec-x" }) };
  const { specs, past } = build(askingChain(NINE_TEN, {}, [before]), NOW);
  assert.deepEqual(specs.map((each) => [each.label, each.status, each.questions.length, each.leadThread?.threadId]), [["#9", "stopped", 1, "thread-1"], ["#10", "next", 0, undefined]]);
  assert.equal(past.length, 0);
});

test("the thread that a spec shows is the one that hears what is written on it", () => {
  const cases: [string, RunRow[], string | null][] = [
    ["a chain before its first spec", [chain("chain")], "chain"],
    ["the spec's earlier run has ended", [own("completed", "own"), chain("chain")], "chain"],
    ["the spec has a live run of its own", [own("running", "own"), chain("chain")], "own"],
    ["the chain tells no thread", [own("completed", "own"), chain()], "own"],
    ["the live run tells no thread", [own("running"), chain("chain")], "chain"],
    ["only the second of two chains tells a thread", [chain(), { ...chain("chain"), run_id: "d" }], "chain"],
    ["nothing tells a thread", [own("running"), chain()], null],
    ["the chain has ended", [own("completed", "own"), chain("chain", "completed")], "own"],
    ["the chain runs it", [chain("chain"), { ...own("running", "own"), parent_run_id: "c" }], "own"],
  ];
  for (const [name, runs, expected] of cases) for (const asks of [false, true]) {
    const from = sources(runs, asks ? ASKS : {}, { question: () => ASKED });
    const shown = build(from, NOW, "notebook-9").specs.concat(build(from, NOW, "notebook-9").past)[0];
    const hears = hearersIn(runs, (thread) => thread)({ workspace: "notebook", spec: "9", run: null });
    assert.deepEqual([shown?.leadThread?.threadId ?? null, hears], [expected, expected], `${name}, ${asks ? "asking" : "quiet"}`);
  }
  assert.equal(hearersIn([chain("chain")], (thread) => thread)({ workspace: "notebook", spec: "10", run: null }), null);
});

test("an answer goes to the thread of the run that asks, before that of its spec", () => {
  const hears = (post: { run?: string; waits?: string }, runs: RunRow[]) =>
    hearersIn(runs, (thread) => thread)({ workspace: "notebook", spec: "9", run: post.run ?? null, waits: post.waits ? { run: post.waits, wait: ASKED.wait } : null });
  assert.equal(hears({ waits: "c" }, [own("running", "own"), chain("chain")]), "chain");
  assert.equal(hears({ waits: "c" }, [own("running"), chain("chain")]), "chain");
  assert.equal(hears({ waits: "t" }, [own("running", "own"), chain("chain"), ticketRun()]), "own");
  assert.equal(hears({ run: "s" }, [own("completed", "own"), chain("chain")]), "own");
});

test("a project hears by its lead thread where no run is of it, and a spec that has a run by what that says", () => {
  const project = (spec: string | null) => ({ id: "p", workspace: "notebook", title: "x", titleFrom: null, specTitle: null, spec, leadThread: "lead", madeAt: at(0), doneAt: null, ended: null, seenAt: null, isGone: false });
  const hears = (runs: RunRow[], spec: string | null) => hearersIn(runs, (thread) => `${thread} now`, () => project(spec))({ workspace: "notebook", spec, run: null, project: "p" });
  assert.deepEqual([hears([], null), hears([], "9"), hears([own("running", "own")], "9"), hears([own("running")], "9")], ["lead now", "lead now", "own now", null]);
});

test("a chain's question is left to the owner at once where the chain tells no thread, whoever hears from the spec", () => {
  const shown = (status: string, notify?: string) =>
    withQuestionsLeft(build(sources([own(status, "own"), chain(notify)], ASKS, { question: () => ASKED }), NOW, "notebook-9").specs[0]!, [], Date.parse(ASKED.askedAt) + 60_000).questions.map((each) => each.run);
  assert.deepEqual([shown("completed"), shown("running"), shown("completed", "chain"), shown("running", "chain")], [["c"], ["c"], [], []]);
});

test("a ticket's question is heard by the thread of the run that started it", () => {
  const from = sources([spec, ticketRun()], { t: [step(ASKED.wait, 1, { kind: "ask", status: "running" })] }, { question: () => ASKED, heardBy: (thread) => `${thread} now` });
  assert.equal(first(from).questions[0]!.hearer, "thread-1 now");
});

test("two chains that ask before the same first spec both show their question on it", () => {
  const chains = ["c", "d"].map((id) => run(id, "implement-specs", { specs: NINE_TEN.slice(0, 1) }));
  const asks = [step(ASKED.wait, 1, { kind: "ask", status: "running" })];
  const { specs } = build(sources(chains, { c: asks, d: asks }, { question: (id) => ({ ...ASKED, run: id }) }), NOW);
  assert.deepEqual(specs.map((each) => [each.label, each.questions.map((question) => question.run)]), [["#9", ["c", "d"]]]);
});

test("a chain's question between specs stays on the spec it ran last", () => {
  const ran = { ...spec, parent_run_id: "c", status: "completed", ended_at: at(3) };
  assert.deepEqual(build(askingChain(NINE_TEN, {}, [ran]), NOW).specs.map((each) => [each.label, each.questions.length]), [["#9", 1], ["#10", 0]]);
});

test("Ecos's own gate is the checks stage", () => {
  assert.equal(stageOfStep(false, "gate/checks/1")!.stage, "checks");
  assert.equal(stageOfStep(false, "gate/fix/1")!.stage, "fixing");
});

// --- Activity

const happened = (runs: RunRow[], steps: Record<string, StepRow[]>, results: Record<string, unknown> = {}, ticket: string | null = null) =>
  activity({ ...sources(runs, steps), result: (id, name) => results[`${id} ${name}`] ?? null, asked: () => "Which one?" }, "notebook-9", ticket, 100).events.reverse();
const told = (events: ReturnType<typeof happened>) => events.map((each) => [each.ticket?.label ?? "", each.title, each.notes.map((note) => `${note.label}: ${note.text}`)]);
const agent = (name: string, minute: number, more: Partial<StepRow> = {}) => step(name, minute, { kind: "agent", thread_id: name, ...more });

test("a ticket's stage changes say what brought them about", () => {
  const steps = { t: [
    agent("implement", 1), step("implement/check/1", 4), agent("review-fable/1", 5), agent("review-opus/1", 5), step("review/1/moved", 6),
    step("@pool:heavy#2", 7, { kind: "queue" }), agent("fix/1", 7), step("fix/1/check/1", 9), agent("review-fable/2", 10),
    step("built-beyond-base", 12), step("open-pr", 13, { result_json: '"https://github.com/maoniva/notebook/pull/12"' }), step("pr-checks/1", 14),
    agent("checks-fix/1", 20), step("push/2", 24), step("pr-checks/2", 25)], m: [step("find-pr", 31, { result_json: '"https://github.com/maoniva/notebook/pull/12"' }), step("merge", 32)] };
  const results = {
    "t implement": { left: "The Mac's part" }, "t review-fable/1": { findings: [{ summary: "A name", blocking: false }] }, "t review-opus/1": { findings: [{ summary: "Blocking: A bug", blocking: true }] },
    "t fix/1": { answers: [{ accepted: true, reason: "Mended" }, { accepted: false, reason: "As the ticket says" }], left: "" },
    "t pr-checks/1": "### end-to-end (https://github.com/x)\nSECRET LOG\n### drive (https://github.com/x)",
  };
  const built = ticketRun({ status: "completed", result_json: "{}", ended_at: at(30) });
  const merge = run("m", "merge-ticket", { ticket: 1, base: "spec-x" }, { parent_run_id: "s", status: "completed", started_at: at(30), ended_at: at(33) });
  const events = happened([spec, built, merge], steps, results, "1");
  assert.deepEqual(told(events), [
    ["#1", "Building", []], ["#1", "Review 1", ["Left: The Mac's part"]],
    ["#1", "Fixes 1", ["Blocking: A bug", "Suggestion: A name"]],
    ["#1", "Review 2", ["Fixed: Mended", "Not changed: As the ticket says"]],
    ["#1", "Review passed, running checks", []], ["#1", "Fixing failed checks", ["Failed: end-to-end, drive"]], ["#1", "Running checks", []],
    ["#1", "Merging", []], ["#1", "Landed", []],
  ]);
  assert.equal(events.at(-1)!.link!.label, "PR #12");
  assert.ok(!events.some((each) => each.now));
});

test("a running stage is marked, and a stopped ticket says why", () => {
  const live = happened([spec, ticketRun()], { t: [agent("implement", 1), agent("review-fable/1", 5, { status: "running", ended_at: null })] }, {}, "1");
  assert.deepEqual(live.map((each) => [each.title, each.now]), [["Building", false], ["Review 1", true]]);
  const stopped = happened([spec, ticketRun({ status: "stopped", detail: "three rounds failed", ended_at: at(9) })], { t: [agent("implement", 1)] }, {}, "1").at(-1)!;
  assert.deepEqual([stopped.kind, stopped.title, stopped.notes[0]!.text], ["stopped", "Stopped", "three rounds failed"]);
});

test("a question's answer is part of the activity, and so is a warning of the coordinator step, but none of its notes", () => {
  const steps = { s: [step("turn/1", 3), agent("coordinate/1", 4)], t: [agent("implement", 1), step("question/1/implement/1", 5, { kind: "ask", ended_at: at(8) })] };
  const results = { "s turn/1": 1, "s coordinate/1": { healthy: false, actions: ["#2: body changed"], concern: "It drifts" }, "t question/1/implement/1": { choice: "The left one", reason: "Easier" } };
  assert.deepEqual(told(happened([spec, ticketRun()], steps, results)), [
    ["", "Run started", []], ["#1", "Building", []], ["#1", "Off track", [": It drifts"]],
    ["#1", "Question asked", [": Which one?"]], ["#1", "Question answered", [": The left one", ": Easier"]],
  ]);
});

test("a spec is off track until its coordinator step finds all well", () => {
  const turns = { "s coordinate/1": { healthy: false, concern: "It drifts" }, "s coordinate/2": { healthy: true, concern: "" } } as Record<string, unknown>;
  const after = (count: number) => build(sources([spec], { s: [agent("coordinate/1", 4), agent("coordinate/2", 6)].slice(0, count) }, { result: (id, name) => turns[`${id} ${name}`] ?? null }), NOW).specs[0]!.offTrack;
  assert.equal(after(1)!.text, "It drifts");
  assert.equal(after(2), null);
});

test("only the newest of the activity comes, with how much there is", () => {
  const from = { ...sources([spec, ticketRun()], { t: [agent("implement", 1), agent("review-fable/1", 5)] }), result: () => null, asked: () => "" };
  const page = activity(from, "notebook-9", null, 1);
  assert.deepEqual([page.total, page.events.map((each) => each.title)], [3, ["Review 1"]]);
  assert.deepEqual(activity(from, "notebook-404", null, 1), { total: 0, events: [] });
});

test("a run that waits for another spec says for which, and needs nobody", () => {
  const issue = (workspace: Workspace, id: string) => (workspace.id === "notebook" && id === "940" ? { title: "Native menus", closed: false } : undefined);
  const wait = (name: string) => build(sources([spec], { s: [step("waits-for/3", 1), step(name, 2, { kind: "wait", status: "running", ended_at: null })] }, { issue }), NOW).specs[0]!;
  assert.deepEqual([wait("waits-for/940/3").status, wait("waits-for/940/3").phase, wait("waits-for/940/3").waitsFor], ["running", "Waiting for #940", [{ label: "#940", title: "Native menus", url: "https://github.com/maoniva/notebook/issues/940" }]]);
  assert.equal(wait("waits-for/940-1052/end/2").phase, "Waiting for #940, #1052");
  // The step that looks only counts.
  assert.deepEqual([wait("waits-for/3").phase, wait("waits-for/3").waitsFor, wait("waits-for/end/3").phase], ["Starting", [], "Building tickets"]);
  const ecos = build(sources([run("e", "ecos-implement-spec", { spec: "AVH-26", branch: "b" })], { e: [step("waits-for/AVH-25-AVH-7/1", 1, { status: "running" })] }), NOW).specs[0]!;
  assert.deepEqual(ecos.waitsFor.map((each) => each.label), ["AVH-25", "AVH-7"]);
});

test("looking again for the same is one wait in the activity", () => {
  const steps = { s: [step("waits-for/1", 1), step("waits-for/940/1", 2), step("waits-for/2", 3), step("waits-for/940/2", 4, { status: "running", ended_at: null })] };
  assert.deepEqual(happened([spec], steps).map((each) => [each.title, each.now]), [["Run started", false], ["Waiting for #940", true]]);
});

test("a spec that only waits comes after those at work", () => {
  const waiting = run("w", "implement-spec", { spec: 10, branch: "spec-y" }, { started_at: at(20) });
  assert.deepEqual(build(sources([spec, waiting], { w: [step("waits-for/9/1", 21, { status: "running" })] }), NOW).specs.map((each) => each.label), ["#9", "#10"]);
});

test("a stopped run keeps the phase it stopped in, and one that is over has none", () => {
  const phase = (more: Partial<RunRow>, steps = [step("final-review/spec", 3, { status: "failed" }), step("notify/final", 4)]) => build(sources([{ ...spec, ended_at: at(5), ...more }], { s: steps }), NOW);
  assert.equal(phase({ status: "stopped" }).specs[0]!.phase, "Final review");
  assert.equal(phase({ status: "completed" }).past[0]!.phase, "");
  assert.equal(phase({ status: "stopped" }, [step("waits-for/940/1", 3, { status: "running" })]).specs[0]!.phase, "Starting");
});

test("the bar names the end of a run by the step it is at", () => {
  const shown = (names: string[], more: Partial<RunRow> = {}, kind = "agent") => {
    const steps = names.map((name, index) => step(name, 2 + index, index === names.length - 1 ? { kind, status: "running", ended_at: null } : {}));
    const [found] = build(sources([{ ...spec, ...more }], { s: [graph(1, [one], [1]), ...steps] }), NOW).specs;
    return [found!.phase, barOf(found as any).map(({ text }) => text).join(", ")];
  };
  const review = "final-review/spec", fixed = [review, "final-fix"], shipped = [...fixed, "final-land/1/pr-checks", "ship"];
  assert.deepEqual(shown([review]), ["Final review", "1 landed, final review"]);
  assert.deepEqual(shown([`question/spec-9/${review}/1`]), ["Final review", "1 landed, final review"]);
  assert.deepEqual(shown(fixed), ["Final fixes", "1 landed, final fixes"]);
  assert.deepEqual(shown([...fixed, "final-land/1/pr-checks"]), ["Final checks", "1 landed, final checks"]);
  assert.deepEqual(shown(shipped), ["Opening the pull request", "1 landed, final checks"]);
  assert.deepEqual(shown([...shipped, "merge-into-main/1"]), ["Ready to merge into main", "1 landed, final checks"]);
  // What is said of what the merged fixes left over, before the next agent has its slot.
  assert.deepEqual(shown([...fixed, "final-land/catch-up", "final-fix/left", "@pool:heavy"], {}, "queue"), ["Final checks", "1 landed, final checks"]);
  // Also while the coordinator waits for an answer.
  assert.equal(shown(["coordinate/2"])[0], "Coordinating");
  assert.equal(shown(["coordinate/2", "question/spec-9/coordinate/2/1"], {}, "ask")[0], "Coordinating");
  // A step that this app has not met is a part of what came before it.
  assert.deepEqual(shown([...shipped, "pushed-head"]), ["pushed-head", "1 landed, final checks"]);
  assert.deepEqual(shown([review, "tidying"]), ["tidying", "1 landed, final review"]);
  // The wait for an agent's slot is not a step of its own.
  assert.deepEqual(shown([review, "@pool:heavy"], {}, "queue"), ["Final review", "1 landed, final review"]);
  // Before its end, which begins with the review.
  for (const first of ["blockers/1", "integration-branch"]) assert.deepEqual(shown([first]), ["Starting", "1 landed, final review"]);
  assert.deepEqual(shown(["graph/end"]), ["Building tickets", "1 landed, final review"]);
  for (const status of ["stopped", "paused"]) {
    assert.equal(shown(["graph/end"], { status })[1], "1 landed");
    assert.equal(shown([review], { status })[1], "1 landed, final review");
  }
  // The owner left the pull request open, so nothing went wrong.
  assert.equal(shown([...shipped, "merge-into-main/1"], { status: "stopped" })[1], "1 landed");
});

test("the last activity of a run is its last change of stage, or what an agent of it last began, did or ended", () => {
  const activeAt = (from: Sources) => build(from, NOW).specs[0]!.activeAt;
  const steps = (...own: StepRow[]) => ({ s: [graph(0, [one])], t: own });
  const agent = (name: string, from: number, more: Partial<StepRow> = {}) => step(name, from, { kind: "agent", thread_id: "a", ...more });
  assert.equal(activeAt(sources([spec, ticketRun()], steps())), at(1)); // The ticket's run began.
  const built = agent("implement", 2, { ended_at: at(6) });
  assert.equal(activeAt(sources([spec, ticketRun()], steps(built))), at(6));
  assert.equal(activeAt(sources([spec, ticketRun()], steps(built, step("pr-checks/1", 7, { status: "running", ended_at: null })))), at(7));
  // The same checks looked at once more are no change.
  assert.equal(activeAt(sources([spec, ticketRun()], steps(built, step("pr-checks/1", 7), step("pr-checks/2", 9)))), at(7));
  const works = agent("implement", 2, { status: "running", ended_at: null });
  const thread = (id: string) => (id === "a" ? { title: "", updatedAt: "2026-12-30T11:20:31.000Z", model: null, asking: false } : undefined);
  assert.equal(activeAt(sources([spec, ticketRun()], steps(works), { thread })), at(20));
  assert.equal(activeAt(sources([spec, ticketRun()], steps(built, step("question/1/implement/1", 8, { kind: "ask", status: "running", ended_at: null })))), at(8));
  // A run that only waits for another spec looks again and again, and nothing happens.
  assert.equal(activeAt(sources([spec], { s: [step("blockers", 1), step("waits-for/8/1", 2), step("waits-for/8/2", 30, { status: "running", ended_at: null })] })), at(1));
  assert.equal(activeAt(sources([spec], { s: [graph(1, [one], [1]), agent("final-review/spec", 40, { status: "running", ended_at: null })] })), at(40));
  // What the lead thread does counts while the run is not over.
  const lead = (id: string) => (id === "thread-1" ? { title: "", updatedAt: "2026-12-30T11:50:59.000Z", model: null, asking: false } : undefined);
  assert.equal(activeAt(sources([spec], {}, { thread: lead })), at(50));
  const over = build(sources([{ ...spec, status: "completed", ended_at: at(30) }], {}, { thread: lead }), NOW).past[0]!;
  assert.equal(over.activeAt, at(30));
});

test("a lead thread is activity only of the spec whose run goes on, and not of others that it leads", () => {
  const other = (id: string, number: number, more: Partial<RunRow>) => run(id, "implement-spec", { spec: number, branch: `spec-${number}`, notify: "thread-1" }, more);
  const thread = () => ({ title: "", updatedAt: "2026-12-30T11:50:00.000Z", model: null, asking: false });
  const chain = run("c", "implement-specs", { specs: [{ spec: 9, branch: "spec-x" }, { spec: 12, branch: "y" }], notify: "thread-1" });
  const { specs } = build(sources([chain, spec, other("o", 8, { status: "stopped", ended_at: at(10) })], {}, { thread }), NOW);
  assert.deepEqual(specs.map((each) => [each.id, each.status, each.activeAt]), [["9", "running", at(50)], ["8", "stopped", at(10)], ["12", "next", at(0)]]);
});

test("a question that a chain asks between specs is activity of the last one it ran, also once it is answered", () => {
  const chain = run("c", "implement-specs", { specs: [{ spec: 9, branch: "spec-x" }, { spec: 12, branch: "y" }] });
  const ran = { ...spec, parent_run_id: "c", status: "stopped", ended_at: at(5) };
  const activeAt = (ask: StepRow) => build(sources([chain, ran], { c: [ask] }), NOW).specs.map((each) => [each.id, each.activeAt]);
  assert.deepEqual(activeAt(step("question/9/next/1", 20, { kind: "ask", status: "running", ended_at: null })), [["9", at(20)], ["12", at(0)]]);
  assert.deepEqual(activeAt(step("question/9/next/1", 20, { kind: "ask", ended_at: at(30) })), [["9", at(30)], ["12", at(0)]]);
  // Before the first has begun it is of that one.
  const { specs } = build(sources([chain], { c: [step("question/9/start/1", 20, { kind: "ask", ended_at: at(30) })] }), NOW);
  assert.deepEqual(Object.fromEntries(specs.map((each) => [each.id, each.activeAt])), { 9: at(30), 12: at(0) });
});
