import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunRow, StepRow } from "../src/model.ts";
import type { Round } from "../src/shared.ts";
import { ticketTimeline } from "../src/ticket-timeline.ts";
import { workIn } from "../web/src/lib/words.ts";

const at = (minute: number) => `2026-12-30T11:${String(minute).padStart(2, "0")}:00.000Z`;
const run = (run_id: string, workflow: string, input: object, more: Partial<RunRow> = {}): RunRow => ({
  run_id, workflow, title: run_id, status: "waiting", detail: null, input_json: JSON.stringify(input), result_json: null,
  parent_run_id: "s", parent_wait: null, started_at: at(0), ended_at: null, ...more,
});
const spec = run("s", "implement-spec", { spec: 9, branch: "spec-x" }, { parent_run_id: null });
const build = (run_id: string, more: Partial<RunRow> = {}, ticket = 1) => run(run_id, "implement-ticket", { ticket, base: "spec-x" }, more);
const step = (name: string, from: number, to: number | null, more: Partial<StepRow> = {}): StepRow => ({
  run_id: "", name, kind: "step", status: to === null ? "running" : "completed", detail: null, thread_id: null, started_at: at(from), ended_at: to === null ? null : at(to), result_json: null, ...more,
});
const agent = (name: string, from: number, to: number | null, more: Partial<StepRow> = {}) => step(name, from, to, { kind: "agent", thread_id: name, ...more });
const read = (runs: RunRow[], steps: Record<string, StepRow[]>, results: Record<string, unknown> = {}, ticket = "1") =>
  ticketTimeline({ runs: [spec, ...runs], stepsOf: (id) => steps[id] ?? [], thread: () => undefined, result: (id, name) => results[`${id} ${name}`] ?? null, asked: () => "Which one?" }, "notebook-9", ticket).rows;
const names = (rows: ReturnType<typeof read>) => rows.map(({ event, turn, round }) => (round ? round.title : turn ? turn.agent.role : event!.title));
const roundsIn = (rows: ReturnType<typeof read>) => rows.flatMap(({ round }) => round ?? []);

const FOUND = {
  "t review-fable/1": { findings: [{ summary: "A name", blocking: false }] }, "t review-opus/1": { findings: [{ summary: "A bug", blocking: true }] },
  "t fix/1": { answers: [{ accepted: true, reason: "Mended" }, { accepted: false, reason: "As the ticket says" }], left: "The Mac's part" },
};
const REVIEWS = [agent("review-fable/1", 5, 8), agent("review-opus/1", 5, 9)];
// As words: whether it blocks, its text, and its answer.
const saidOf = ({ findings }: Round) => findings.map(({ blocking, text, answer }) => [blocking ? "Blocking" : "Suggestion", text, ...(answer ? [answer.accepted ? "Fixed" : "Not changed", answer.reason] : [])].join(": "));
const notesOf = ({ notes }: Round) => notes.map(({ label, text }) => `${label}: ${text}`);

test("a review and its fixes are one step with all their agents, and the oldest step comes first", () => {
  const rows = read([build("t")], { t: [agent("implement", 1, 5), ...REVIEWS, agent("fix/1", 9, 12), agent("review-opus/2", 12, null)] }, FOUND);
  assert.deepEqual(names(rows), ["Build", "Review 1 and its fixes", "Review 2"]);
  const [first, second] = roundsIn(rows);
  assert.deepEqual(first!.agents.map(({ role, threadId }) => [role, threadId]), [["Review 1", "review-fable/1"], ["Review 1", "review-opus/1"], ["Fix 1", "fix/1"]]);
  assert.deepEqual([rows[1]!.at, first!.endedAt, first!.isSettled], [at(5), at(12), true]);
  assert.deepEqual([saidOf(first!), notesOf(first!)], [["Blocking: A bug: Fixed: Mended", "Suggestion: A name: Not changed: As the ticket says"], ["Left: The Mac's part"]]);
  assert.deepEqual([first!.stage, second!.stage], ["review", "review"]);
  assert.deepEqual([second!.endedAt, second!.isSettled, second!.findings, second!.notes], [null, false, [], []]);
});

test("findings are settled only once their fixes are reported, or another review went on from them", () => {
  const settled = (steps: StepRow[], results: Record<string, unknown> = FOUND) => roundsIn(read([build("t")], { t: [...REVIEWS, ...steps] }, results)).map(({ isSettled, endedAt }) => [isSettled, endedAt !== null]);
  const { "t fix/1": _, ...unanswered } = FOUND;
  assert.deepEqual(settled([]), [[false, true]]);
  assert.deepEqual(settled([agent("fix/1", 9, null)], unanswered), [[false, false]]);
  assert.deepEqual(settled([agent("fix/1", 9, 12)], unanswered), [[false, true]]);
  assert.deepEqual(settled([agent("fix/1", 9, 12)]), [[true, true]]);
  assert.deepEqual(settled([agent("fix/1", 9, 12), agent("review-opus/2", 12, null)], unanswered), [[true, true], [false, false]]);
  // Asked to go on, it is still at its fixes.
  assert.deepEqual(settled([agent("fix/1", 9, 12), agent("fix/1/continue/1", 13, null, { thread_id: "fix/1" })]), [[false, false]]);
});

test("the fixes of a cloud session are in the round with a link to it", () => {
  const rows = read([build("t")], { t: [step("cloud-session", 1, 1, { result_json: '"cse_abc"' }), step("implement/cloud/wait/1", 2, 5), ...REVIEWS, step("fix/1/cloud/send", 9, 10), step("fix/1/cloud/wait/1", 10, null)] }, FOUND);
  assert.deepEqual(names(rows), ["Build", "Review 1 and its fixes"]);
  assert.equal(roundsIn(rows)[0]!.stage, "fixing");
  assert.deepEqual(roundsIn(rows)[0]!.agents.map(({ url, running }) => [url, running]), [[null, false], [null, false], ["https://claude.ai/code/session_abc", true]]);
});

test("another attempt has rounds of its own, and says so", () => {
  const first = build("t", { status: "stopped", detail: "Three findings", ended_at: at(10) });
  const again = build("u", { started_at: at(20) });
  const rows = read([first, again], { t: [agent("implement", 1, 5), ...REVIEWS], u: [agent("implement", 20, 25, { thread_id: "b" }), agent("review-opus/1", 25, null, { thread_id: "c" })] }, FOUND);
  assert.deepEqual(names(rows), ["Build", "Review 1", "Stopped", "Build again", "Review 1"]);
  assert.deepEqual(rows[2]!.event!.notes, [{ label: "", text: "Three findings" }]);
  assert.deepEqual(roundsIn(rows).map(({ findings }) => findings.length), [2, 0]);
  // What was found in the first one is no longer open.
  assert.deepEqual(roundsIn(rows).map(({ isSettled }) => isSettled), [true, false]);
});

test("a turn that went on once the Mac was there is of its round, with what it found or answered", () => {
  const mac = (name: string, from: number, to: number) => agent(`${name}/mac/1`, from, to, { thread_id: name });
  const t = [agent("implement", 1, 2), mac("implement", 3, 5), agent("review-opus/1", 5, 7), mac("review-opus/1", 8, 9), agent("fix/1", 9, 11), mac("fix/1", 12, 13)];
  const rows = read([build("t")], { t }, { "t review-opus/1": { findings: [], needsMac: true }, "t review-opus/1/mac/1": { findings: [{ summary: "A bug", blocking: true }] }, "t fix/1": { answers: [], needsMac: true }, "t fix/1/mac/1": { answers: [{ finding: "A bug", accepted: true, reason: "Mended" }] } });
  assert.deepEqual(names(rows), ["Build", "Review 1 and its fixes"]);
  const [round] = roundsIn(rows);
  assert.deepEqual([round!.agents.length, round!.endedAt, round!.isSettled, saidOf(round!)], [2, at(13), true, ["Blocking: A bug: Fixed: Mended"]]);
  // In the cloud too.
  const cloud = [step("cloud-session", 1, 1, { result_json: '"cse_abc"' }), step("implement/cloud/wait/1", 1, 5), ...REVIEWS, step("fix/1/cloud/wait/1", 9, 11), step("fix/1/mac/1/cloud/send", 12, 12), step("fix/1/mac/1/cloud/wait/1", 12, 13), step("push", 13, 14)];
  const far = read([build("t")], { t: cloud }, { ...FOUND, "t fix/1": null, "t fix/1/mac/1/cloud/wait/1": FOUND["t fix/1"] });
  assert.deepEqual([names(far), roundsIn(far)[0]!.isSettled], [["Build", "Review 1 and its fixes", "Merge"], true]);
});

test("fixes that are asked to go on keep the answers that they gave before", () => {
  const t = [...REVIEWS, agent("fix/1", 9, 10), agent("fix/1/continue/1", 11, 12, { thread_id: "fix/1" }), step("push", 12, 13)];
  const first = { answers: [{ finding: "A bug", accepted: false, reason: "No" }, { finding: "A name", accepted: true, reason: "Renamed" }], left: "More" };
  const answers = (more: object[]) => { const [round] = roundsIn(read([build("t")], { t }, { ...FOUND, "t fix/1": first, "t fix/1/continue/1": { answers: more, left: "" } })); return [round!.isSettled, saidOf(round!)]; };
  assert.deepEqual(answers([]), [true, ["Blocking: A bug: Not changed: No", "Suggestion: A name: Fixed: Renamed"]]);
  // What it says later of the same finding counts.
  assert.deepEqual(answers([{ finding: "A bug ", accepted: true, reason: "Mended" }]), [true, ["Blocking: A bug: Fixed: Mended", "Suggestion: A name: Fixed: Renamed"]]);
});

test("of two findings with the same words each keeps its answer", () => {
  const t = [...REVIEWS, agent("fix/1", 9, 10), agent("fix/1/continue/1", 11, 12, { thread_id: "fix/1" }), step("push", 12, 13)];
  const answer = (reason: string) => ({ finding: "A bug", accepted: true, reason });
  const twice = { "t review-fable/1": { findings: [] }, "t review-opus/1": { findings: [{ summary: "A bug", blocking: true }, { summary: "A bug", blocking: true }] } };
  const reasons = (more: object[]) => roundsIn(read([build("t")], { t }, { ...twice, "t fix/1": { answers: [answer("In a"), answer("In b")] }, "t fix/1/continue/1": { answers: more } }))[0]!.findings.map(({ answer }) => answer?.reason);
  assert.deepEqual(reasons([]), ["In a", "In b"]);
  assert.deepEqual(reasons([answer("In c"), answer("In d")]), ["In c", "In d"]);
});

test("a wait in the cloud that ended without a result hides nothing that was answered before", () => {
  const t = [step("cloud-session", 1, 1, { result_json: '"cse_abc"' }), ...REVIEWS, step("fix/1/cloud/wait/1", 9, 10), step("fix/1/continue/1/cloud/wait/1", 11, 12), step("fix/1/continue/1/cloud/wait/2", 12, null)];
  const [round] = roundsIn(read([build("t")], { t }, { ...FOUND, "t fix/1": null, "t fix/1/cloud/wait/1": FOUND["t fix/1"], "t fix/1/continue/1/cloud/wait/1": "" }));
  assert.deepEqual([round!.findings.map(({ answer }) => answer?.accepted), notesOf(round!)], [[true, false], ["Left: The Mac's part"]]);
});

test("fixes without an agent in the round still say that they began", () => {
  assert.deepEqual(names(read([build("t")], { t: [agent("implement", 1, 5), ...REVIEWS, step("fix/1", 9, null)] }, FOUND)), ["Build", "Review 1", "Fixes 1"]);
});

test("a step of a review before its agents is no row of its own", () => {
  const rows = read([build("t")], { t: [agent("implement", 1, 4), step("review/1/start", 4, 5), ...REVIEWS, step("fix/1/start", 9, 10), agent("fix/1", 10, null)] }, FOUND);
  assert.deepEqual(names(rows), ["Build", "Review 1 and its fixes"]);
});

test("a pause comes after the step that it is in", () => {
  const rows = read([build("t", { status: "paused", detail: "The disk is full" })], { t: [agent("implement", 1, 5), agent("review-opus/1", 5, null)] });
  assert.deepEqual(names(rows), ["Build", "Review 1", "Paused"]);
});

test("failed checks, a merge that needed fixing, questions and warnings show too, and nothing of another ticket", () => {
  const ask = { kind: "ask" };
  const t = [agent("implement", 1, 5), step("question/1/implement/1", 2, 3, ask), step("pr-checks/1", 6, 8), agent("checks-fix/1", 8, 10), step("pr-checks/2", 10, 12)];
  const m = [step("find-pr", 12, 13, { result_json: '"https://github.com/maoniva/notebook/pull/12"' }), agent("merge-fix/1", 13, 15), step("merge-pr", 15, 16)];
  const merge = run("m", "merge-ticket", { ticket: 1, base: "spec-x" }, { status: "completed", started_at: at(12), ended_at: at(16) });
  const s = [step("turn/1", 3, 3), agent("coordinate/1", 4, 4)];
  const rows = read([build("t", { status: "completed", result_json: "{}", ended_at: at(12) }), merge, build("o", {}, 2)], { s, t, m, o: [agent("implement", 1, null, { thread_id: "other" })] },
    { "t pr-checks/1": "### lint (https://x)", "s turn/1": 1, "s coordinate/1": { healthy: false, concern: "It drifts" } });
  assert.deepEqual(names(rows), ["Build", "Question asked", "Question answered", "Off track", "Merge", "Fix failed checks", "Merge fix"]);
  assert.deepEqual([rows[4]!.merge!.outcome, rows[4]!.merge!.checks!.failed, rows[5]!.turn!.notes], ["landed", ["lint"], [{ label: "Failed", text: "lint" }]]);
});

test("a ticket that has not started, and one of no spec, have no rows", () => {
  assert.deepEqual(read([build("t")], { t: [agent("implement", 1, null)] }, {}, "2"), []);
  assert.deepEqual(ticketTimeline({ runs: [], stepsOf: () => [], thread: () => undefined, result: () => null, asked: () => "" }, "notebook-9", "1"), { rows: [] });
});

// A review and its fixes, as its one reviewer and its implementer reported them.
const roundOf = (findings: unknown, answers?: unknown) => roundsIn(read([build("t")], { t: [agent("review-opus/1", 5, 8), agent("fix/1", 9, 12)] }, { "t review-opus/1": { findings }, "t fix/1": { answers } }))[0]!;

test("a finding is whole, with whether it blocks and its place, and so is its answer", () => {
  const long = `It loses the place.\n\n${"Some words. ".repeat(400)}The end`;
  const round = roundOf([{ summary: "A name", place: " src/a.ts:12 ", blocking: false }, { summary: `Blocking: ${long}`, blocking: true }], [{ finding: `Blocking: ${long}`, accepted: false, reason: long }]);
  assert.deepEqual(round.findings.map(({ id: _, ...each }) => each), [
    { blocking: true, text: long, place: "", answer: { accepted: false, reason: long } },
    { blocking: false, text: "A name", place: "src/a.ts:12", answer: null },
  ]);
  assert.equal(new Set(round.findings.map(({ id }) => id)).size, 2);
  assert.deepEqual(notesOf(roundOf([], [{ accepted: true, reason: long }])), [`Fixed: ${long}`]);
});

test("only a label that says that it blocks is taken from the text of a finding", () => {
  const text = (summary: string, blocking?: boolean) => roundOf([{ summary, blocking }]).findings[0]!.text;
  for (const summary of ["Blocking I/O in the handler freezes the page", "Blocking: I am not sure"]) assert.equal(text(summary, false), summary);
  assert.equal(text("Blocking I/O in the handler freezes the page", true), "Blocking I/O in the handler freezes the page");
  assert.equal(text("Blocking: it loses data", true), "it loses data");
  for (const dash of ["—", "–", "-"]) assert.equal(text(`Blocking ${dash} it loses data`, true), "it loses data");
  assert.equal(text("Blocking-call in the handler", true), "Blocking-call in the handler");
  assert.equal(text("Blocking, criterion 2: it loses data", true), "criterion 2: it loses data");
  assert.equal(text("Blocking: it loses data"), "Blocking: it loses data");
});

test("places are counted with what blocks first, as the one who fixes is given them", () => {
  const round = roundOf([{ summary: "Rename x", blocking: false }, { summary: "Loses data", blocking: true }], [{ accepted: true, reason: "Data kept" }, { accepted: false, reason: "Glossary word" }]);
  assert.deepEqual(saidOf(round), ["Blocking: Loses data: Fixed: Data kept", "Suggestion: Rename x: Not changed: Glossary word"]);
});

test("an answer is with the finding whose words it names, or else in the same place of as many", () => {
  const [a, b] = [{ summary: "A bug", blocking: true }, { summary: "A name", blocking: true }];
  const said = (answers: object[]) => { const round = roundOf([a, b], answers); return [round.findings.map(({ answer }) => answer?.reason ?? null), notesOf(round)]; };
  const answer = (reason: string, finding?: string) => ({ finding, accepted: true, reason });
  assert.deepEqual(said([answer("Renamed", " A name "), answer("Mended", "A bug")]), [["Mended", "Renamed"], []]);
  assert.deepEqual(said([answer("Mended", "The bug"), answer("Renamed")]), [["Mended", "Renamed"], []]);
  assert.deepEqual(said([answer("Renamed", "The name"), answer("Renamed too", "A name")]), [["Renamed", "Renamed too"], []]);
  // One that names another finding is not for the one in its place, and that one is not guessed.
  assert.deepEqual(said([answer("Renamed", "A name"), answer("Something", "What")]), [[null, "Renamed"], ["Fixed: Something"]]);
  // Fewer or more than the findings.
  assert.deepEqual(said([answer("Something", "What")]), [[null, null], ["Fixed: Something"]]);
  assert.deepEqual(said([answer("Mended", "A bug"), answer("One"), answer("Two")]), [["Mended", null], ["Fixed: One", "Fixed: Two"]]);
});

test("findings and answers with parts missing can be read, and do not change which belong together", () => {
  const round = roundOf([{ blocking: true }, { place: "src/a.ts" }, "Only words", null, { summary: "A name" }], [{ reason: "One" }, { accepted: false }, { reason: "Three" }, {}, null]);
  assert.deepEqual(round.findings.map(({ blocking, text, place, answer }) => [blocking, text, place, answer && [answer.accepted, answer.reason]]), [
    [true, "", "", [true, "One"]], [false, "", "src/a.ts", [false, ""]], [false, "Only words", "", [true, "Three"]], [false, "A name", "", null],
  ]);
  assert.deepEqual(round.notes, []);
  for (const odd of [undefined, null, "None", {}]) assert.deepEqual([roundOf(odd, odd).findings, roundOf(odd, odd).notes], [[], []]);
});

test("a reviewer that was started anew is not counted twice", () => {
  const [round] = roundsIn(read([build("t")], { t: [agent("review-opus/1", 5, 6, { thread_id: "a" }), agent("review-opus/1", 7, 9, { thread_id: "b" })] }, FOUND));
  assert.deepEqual([round!.agents.length, saidOf(round!)], [2, ["Blocking: A bug"]]);
});

// What the header of a thread says of its work.
const workOf = (rows: ReturnType<typeof read>, thread: string) => { const work = workIn(rows, thread); return work && [work.agent.role, work.agent.running, work.findings]; };
test("a reviewer's count is of its own findings, and a fix's of all in its round that it answered", () => {
  const rows = read([build("t")], { t: [...REVIEWS, agent("fix/1", 9, 12)] }, FOUND);
  assert.deepEqual(workOf(rows, "review-opus/1"), ["Review 1", false, "1 finding"]);
  assert.deepEqual(workOf(rows, "fix/1"), ["Fix 1", false, "1 of 2 findings fixed"]);
  assert.equal(workOf(rows, "another"), null);
});

test("a thread says what it did last, of the rounds and the other steps it worked in", () => {
  const same = { thread_id: "builder" };
  const steps = [agent("implement", 1, 4, same), agent("review-opus/1", 5, 8), agent("fix/1", 9, 12, same), agent("review-opus/2", 13, 14), agent("fix/2", 15, null, same)];
  const results = { ...FOUND, "t review-opus/2": { findings: [{ summary: "Two" }, { summary: "Three" }, { summary: "Four" }] } };
  assert.deepEqual(workOf(read([build("t")], { t: steps.slice(0, 2) }, results), "builder"), ["Build", false, ""]);
  assert.deepEqual(workOf(read([build("t")], { t: steps }, results), "builder"), ["Fix 2", true, "3 findings"]);
  assert.deepEqual(workOf(read([build("t")], { t: [...steps.slice(0, 4), agent("checks-fix/1", 16, null, same)] }, results), "builder"), ["Fix failed checks", true, ""]);
});

test("a count that is not known is left out, which none found is not", () => {
  const review = (result: unknown, to: number | null = 8) => workOf(read([build("t")], { t: [agent("review-opus/1", 5, to)] }, { "t review-opus/1": result }), "review-opus/1")![2];
  assert.equal(review({ findings: [] }), "no findings");
  for (const odd of [null, {}, { findings: "None" }, { findings: [{}] }, { findings: [{ summary: "A bug" }, {}] }]) assert.equal(review(odd), "");
  const t = [agent("review-opus/1", 5, 8), agent("fix/1", 9, 12)];
  const found = { "t review-opus/1": { findings: [{ summary: "A bug" }, { summary: "A name" }] } };
  const fix = (answers: unknown, steps = t) => workOf(read([build("t")], { t: steps }, { ...found, "t fix/1": { answers } }), "fix/1")![2];
  const mended = { finding: "A bug", accepted: true, reason: "Mended" };
  assert.equal(fix([mended, { finding: "A name", accepted: true, reason: "Named" }]), "2 of 2 findings fixed");
  // One without an answer may be fixed or not.
  assert.equal(fix([mended]), "2 findings");
  assert.equal(fix(undefined), "2 findings");
  // It is still at it, though it reported once.
  const goesOn = [...t, agent("fix/1/continue/1", 13, null, { thread_id: "fix/1" })];
  assert.equal(fix([mended, { finding: "A name", accepted: true, reason: "Named" }], goesOn), "2 findings");
  const reads = read([build("t")], { t: [agent("review-opus/1", 5, 8), agent("review-opus/1/mac/1", 9, null, { thread_id: "review-opus/1" })] }, { "t review-opus/1": { findings: [] } });
  assert.deepEqual(workOf(reads, "review-opus/1"), ["Review 1", true, ""]);
});

test("where the findings of one reviewer are not known, neither is how many a fix was given", () => {
  const t = [agent("review-opus/1", 5, 8), agent("review-sonnet/1", 5, 8), agent("fix/1", 9, 12)];
  const answers = ["A", "B", "C"].map((finding) => ({ finding, accepted: true, reason: "Mended" }));
  for (const odd of [null, { findings: [{}] }]) {
    const rows = read([build("t")], { t }, { "t review-opus/1": { findings: [{ summary: "A" }, { summary: "B" }] }, "t review-sonnet/1": odd, "t fix/1": { answers } });
    assert.deepEqual(["review-opus/1", "review-sonnet/1", "fix/1"].map((thread) => workOf(rows, thread)![2]), ["2 findings", "", ""]);
  }
});

test("of an agent that was started anew, what was reported is the last one's", () => {
  const t = [agent("review-opus/1", 5, 6, { thread_id: "gone" }), agent("review-opus/1", 7, 8), agent("fix/1", 9, 10, { thread_id: "fix gone" }), agent("fix/1", 11, 12)];
  const rows = read([build("t")], { t }, { "t review-opus/1": { findings: [{ summary: "A bug" }] }, "t fix/1": { answers: [{ finding: "A bug", accepted: true, reason: "Mended" }] } });
  assert.deepEqual(["gone", "review-opus/1", "fix gone", "fix/1"].map((thread) => workOf(rows, thread)![2]), ["", "1 finding", "1 finding", "1 of 1 finding fixed"]);
});
