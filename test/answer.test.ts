import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { RunRow } from "../src/model.ts";
import { checkPost, openStore } from "../src/store.ts";
import { t3Command } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-answer-"));
process.env.T3_CLI = t3Command(root); // Read when the module loads, so that comes after.
const { answerPosts } = await import("../src/answer.ts");
const calls = join(root, "calls");
const store = openStore(join(root, "store"));
after(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => rmSync(calls, { force: true }));

const live = (run_id: string, workflow: string, input: object): RunRow => ({
  run_id, workflow, title: run_id, status: "waiting", detail: null, input_json: JSON.stringify(input), result_json: null,
  parent_run_id: null, parent_wait: null, started_at: "2026-12-30T10:00:00.000Z", ended_at: null,
});
const spec = live("spec", "implement-spec", { spec: 940, branch: "spec-native", notify: "of-spec" });
const chain = live("chain", "implement-specs", { specs: [{ spec: 940, branch: "spec-native" }], notify: "of-chain" });
const t3 = (...runs: RunRow[]) => ({ runs, thread: () => undefined, turns: () => ({ running: null, queued: [] }) });

// Two questions on one spec, one of the chain's and one of the spec run's, whose runs tell different threads.
const asked = (name: string) => ["chain", "spec"].map((run) => {
  const key = `${name}-${run}`;
  store.post(checkPost({ key, workspace: "notebook", spec: "940", kind: "question", title: `Of the ${run}?`, options: [{ label: "Above" }, { label: "Below" }],
    recommendation: "Above", why: "Fingers", waits: { run, wait: "question/x/1" } }));
  return key;
});
const send = async (answers: object[], read: Parameters<typeof answerPosts>[2]) => {
  const { status, delivery } = await answerPosts(JSON.stringify({ answers }), store, read);
  await delivery;
  return status;
};
const told = (key: string) => {
  const { answer } = store.find({ workspace: "notebook", key })!;
  assert.ok(answer?.by === "page");
  return [answer.delivery, answer.thread, answer.problem];
};

test("when T3 Code cannot be read as answers are sent, none is sent, and each can go to its own thread again", async () => {
  const keys = asked("locked");
  let reads = 0;
  const read = () => { if ((reads += 1) === 1) throw new Error("database is locked"); return t3(spec, chain); };
  assert.equal(await send(keys.map((post) => ({ post, choice: "Below" })), read), 200);
  assert.deepEqual(keys.map(told), keys.map(() => ["failed", null, "database is locked"]));
  assert.equal(existsSync(calls), false);
  assert.equal(await send(keys.map((post) => ({ post, again: true })), read), 200);
  assert.deepEqual(keys.map(told), [["sent", "of-chain", ""], ["sent", "of-spec", ""]]);
});

test("an answer goes to the thread that heard from its run when the owner answered, also when the runs change before it is sent", async () => {
  const keys = asked("changed");
  let reads = 0;
  assert.equal(await send(keys.map((post) => ({ post, choice: "Below" })), () => ((reads += 1) === 1 ? t3(spec, chain) : t3(spec))), 200);
  assert.deepEqual(keys.map(told), [["sent", "of-chain", ""], ["sent", "of-spec", ""]]);
  assert.equal(readFileSync(calls, "utf8").match(/The owner answered a question/g)!.length, 2);
});
