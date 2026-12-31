import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { openAnswering } from "../src/answer.ts";
import type { RunRow } from "../src/model.ts";
import type { Sent } from "../src/runner/runner.ts";
import { checkPost, openStore } from "../src/store.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-answer-"));
const store = openStore(join(root, "store"));
after(() => rmSync(root, { recursive: true, force: true }));

const live = (run_id: string, workflow: string, input: object): RunRow => ({
  run_id, workflow, title: run_id, status: "waiting", detail: null, input_json: JSON.stringify(input), result_json: null,
  parent_run_id: null, parent_wait: null, started_at: "2026-12-30T10:00:00.000Z", ended_at: null,
});
const spec = live("spec", "implement-spec", { spec: 940, branch: "spec-native", notify: "of-spec" });
const chain = live("chain", "implement-specs", { specs: [{ spec: 940, branch: "spec-native" }], notify: "of-chain" });
let told: { thread: string; message: string }[] = [];
let taken: unknown[][] = [];
const SENT: Sent = { delivery: "sent", problem: "" };
let ends = SENT;
beforeEach(() => { told = []; taken = []; ends = SENT; });
const choices = [{ value: "Above", description: "", requireReason: false }, { value: "Something else", description: "", requireReason: true }];
const answering = (runs: () => RunRow[], stored = store) => openAnswering(stored, {
  runs,
  question: (run, wait) => (wait === "open" ? { run, wait, choices, text: "Which?", recommendation: "Above", why: "", askedAt: "2026-12-30T10:00:00.000Z" } : null),
  send: async (thread, message) => { told.push({ thread, message }); return SENT; },
  answer: async (...given) => { taken.push(given); return ends; },
});

// Two questions on one spec, one of the chain's and one of the spec run's, whose runs tell different threads.
const asked = (name: string) => ["chain", "spec"].map((run) => {
  const key = `${name}-${run}`;
  store.post(checkPost({ key, workspace: "notebook", spec: "940", kind: "question", title: `Of the ${run}?`, options: [{ label: "Above" }, { label: "Below" }],
    recommendation: "Above", why: "Fingers", waits: { run, wait: "question/x/1" } }));
  return key;
});
const send = async (answers: object[], runs: () => RunRow[], stored = store) => {
  const { status, delivery } = await answering(runs, stored).answerPosts(JSON.stringify({ answers }));
  await delivery;
  return status;
};
const kept = (key: string) => {
  const { answer } = store.find({ workspace: "notebook", key })!;
  assert.ok(answer?.by === "page");
  return [answer.delivery, answer.thread, answer.problem];
};

test("when T3 Code cannot be read as answers are sent, none is sent, and each can go to its own thread again", async () => {
  const keys = asked("locked");
  let reads = 0;
  const runs = () => { if ((reads += 1) === 1) throw new Error("database is locked"); return [spec, chain]; };
  assert.equal(await send(keys.map((post) => ({ post, choice: "Below" })), runs), 200);
  assert.deepEqual(keys.map(kept), keys.map(() => ["failed", null, "database is locked"]));
  assert.deepEqual(told, []);
  assert.equal(await send(keys.map((post) => ({ post, again: true })), runs), 200);
  assert.deepEqual(keys.map(kept), [["sent", "of-chain", ""], ["sent", "of-spec", ""]]);
});

test("an answer goes to the thread that heard from its run when the owner answered, also when the runs change before it is sent", async () => {
  const keys = asked("changed");
  let reads = 0;
  assert.equal(await send(keys.map((post) => ({ post, choice: "Below" })), () => ((reads += 1) === 1 ? [spec, chain] : [spec])), 200);
  assert.deepEqual(keys.map(kept), [["sent", "of-chain", ""], ["sent", "of-spec", ""]]);
  assert.deepEqual(told.map(({ thread, message }) => [thread, message.split("\n")[0]]), [["of-chain", "The owner answered a question in Choreo."], ["of-spec", "The owner answered a question in Choreo."]]);
});

test("an answer that could not be stamped was not sent, and says why", async () => {
  const [key] = asked("unstamped") as [string];
  let changes = 0; // The first takes the answer, and the second stamps it as its sending starts.
  const failing = { ...store, answer: ((name, change) => { if ((changes += 1) === 2) throw new Error("the disk is full"); return store.answer(name, change); }) as typeof store.answer };
  assert.equal(await send([{ post: key, choice: "Below" }], () => [spec, chain], failing), 200);
  assert.deepEqual([kept(key), told], [["failed", null, "the disk is full"], []]);
});

// --- A run's own question

const toRun = (value: object, runs = [spec]) => answering(() => runs).answerRun(JSON.stringify({ run: "spec", wait: "open", choice: "Above", ...value }));

test("the answer to a run's own question goes to the runner, and why it was refused comes back", async () => {
  assert.deepEqual(await toRun({ choice: "Something else", reason: " Beside it " }), { status: 200 });
  assert.deepEqual(taken, [["spec", "open", { choice: "Something else", reason: "Beside it" }]]);
  ends = { delivery: "failed", problem: "It was answered." };
  assert.deepEqual(await toRun({}), { status: 502, error: "T3 Code did not take the answer: It was answered." });
  ends = { delivery: "unsure", problem: "T3 Code did not answer in time" };
  assert.deepEqual(await toRun({}), { status: 502, error: "The answer may have arrived: T3 Code did not answer in time" });
});

test("an answer is taken only for a run of a workspace's workflow", async () => {
  for (const runs of [[], [{ ...spec, workflow: "somebody-elses" }]]) assert.equal((await toRun({}, runs)).status, 409);
  assert.deepEqual(taken, []);
});

test("an answer to a run's own question is not taken again while it is on its way", async () => {
  const { answerRun } = answering(() => [spec]);
  const body = JSON.stringify({ run: "spec", wait: "open", choice: "Above" });
  assert.deepEqual((await Promise.all([answerRun(body), answerRun(body)])).map((each) => each.status), [200, 409]);
  assert.equal(taken.length, 1);
});
