// The owner answers a question of a lead thread's agent, and stops it.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, beforeEach, test } from "node:test";
import { answerTo, type AnswerDraft, type QuestionPart } from "../src/shared.ts";
import { addItem, addQuestion, addRun, addThread, addWaiting, SOCKET_DONE, t3Acts, t3Socket, type Dispatched } from "./fixture.ts";
import { makeOld, serveOld } from "./old-choreo.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-lead-"));
const { t3 } = makeOld(root);
const db = new DatabaseSync(join(t3, "statev2.sqlite"), { timeout: 2000 });
let served: Awaited<ReturnType<typeof serveOld>>;
let socket: Server;
let seen: Dispatched[] = [];
let acts: (each: Dispatched) => object | "hangs up" = (each) => t3Acts(db, each);
before(async () => { socket = await t3Socket(t3, (each) => { seen.push(each); return acts(each); }); served = await serveOld(root); await served.state(); });
after(() => { served.close(); socket.closeAllConnections(); socket.close(); db.close(); rmSync(root, { recursive: true, force: true }); });
beforeEach(() => { seen = []; acts = (each) => t3Acts(db, each); });

let made = 0;
const begun = (thread = `lead-${made += 1}`) => { addThread(db, thread, { title: thread }); return { thread, id: served.store.projects.add({ workspace: "choreo", title: "x", leadThread: thread }).id }; };
const ask = async (what: string, body: object) => {
  const answer = await fetch(`${served.url}/api/project/${what}`, { method: "POST", headers: { origin: served.url, "content-type": "application/json" }, body: JSON.stringify(body) });
  return [answer.status, ((await answer.json()) as { error?: string }).error];
};
const shown = async (thread: string) => (await fetch(`${served.url}/api/thread?thread=${thread}`)).json() as Promise<any>;
const given = () => seen.map(({ message }) => { const { commandId, ...command } = message.payload; assert.match(commandId, /^choreo:/); return command; });
const OK = [200, undefined];
const ANSWERED = [409, "This question was already answered, so this was not sent."];
const SIDE = { id: "side", header: "Margin", question: "Which side?", options: [{ label: "Left", description: "As in books" }, { label: "Right", description: "By the thumb", value: "right-side" }] };
const SHOWN = { id: "shown", header: "Shown", question: "Where does it show?", multiSelect: true, options: [{ label: "Phone", description: "x" }, { label: "Mac", description: "y" }, { label: "Web", description: "z" }] };
const NAME = { id: "name", header: "Name", question: "What is it called?", options: [] };
const pick = (...picked: string[]) => ({ picked, words: "" });
const say = (words: string) => ({ picked: [], words });

test("a thread says what its agent asks, and which run goes on", async () => {
  const { thread } = begun();
  assert.deepEqual([(await shown(thread)).question, (await shown(thread)).run], [null, null]);
  addRun(db, thread, "run-shown", "running");
  addQuestion(db, thread, "q-shown", 2, [SIDE, { ...SHOWN, minSelections: 2, required: true }, { ...NAME, required: false, initialAnswer: "Aside" }]);
  const now = await shown(thread);
  assert.deepEqual([now.asking, now.run], [true, "run-shown"]);
  assert.deepEqual(now.question, { id: "q-shown", parts: [
    { id: "side", header: "Margin", text: "Which side?", options: [{ value: "Left", label: "Left", description: "As in books" }, { value: "right-side", label: "Right", description: "By the thumb" }], several: false, least: 1, most: null, takesWords: true, required: null, initial: "" },
    { id: "shown", header: "Shown", text: "Where does it show?", options: ["Phone", "Mac", "Web"].map((label, at) => ({ value: label, label, description: "xyz"[at] })), several: true, least: 2, most: null, takesWords: false, required: true, initial: "" },
    { id: "name", header: "Name", text: "What is it called?", options: [], several: false, least: 1, most: null, takesWords: true, required: false, initial: "Aside" },
  ] });
});

test("an approval, and a question that can no longer be answered, are left to T3 Code", async () => {
  for (const [id, more] of [["approval", { kind: "command" }], ["late", { capability: "not_resumable" }]] as const) {
    const { thread } = begun();
    addQuestion(db, thread, id, 1, [SIDE], more);
    const now = await shown(thread);
    assert.deepEqual([now.asking, now.question], [true, null], id);
  }
});

test("an option, an option with a note and own words each answer a question", async () => {
  for (const [draft, answer] of [[pick("right-side"), "right-side"], [{ picked: ["right-side"], words: " but wide " }, "Right: but wide"], [say("It's $(touch /tmp/x)\nboth"), "It's $(touch /tmp/x)\nboth"]] as const) {
    seen = [];
    const { id, thread } = begun();
    addQuestion(db, thread, `q-${thread}`, 1, [SIDE]);
    assert.deepEqual(await ask("answer", { project: id, question: `q-${thread}`, answers: { side: draft } }), OK);
    assert.deepEqual(given(), [{ type: "runtime-request.respond", threadId: thread, requestId: `q-${thread}`, answers: { side: answer } }]);
    assert.equal((await shown(thread)).question, null);
  }
  assert.doesNotMatch(existsSync(join(root, "calls")) ? readFileSync(join(root, "calls"), "utf8") : "", /touch/);
});

test("an answer brings a project back from Done once it was sent, and one that was refused does not", async () => {
  const { id, thread } = begun();
  addQuestion(db, thread, "q-done", 1, [SIDE]);
  served.store.projects.markDone(id);
  const end = () => { const { doneAt, ended } = served.store.projects.byId(id)!; return [doneAt !== null, ended]; };
  const answer = () => ask("answer", { project: id, question: "q-done", answers: { side: say("Neither") } });
  acts = () => ({ _tag: "Failure", cause: [{ _tag: "Fail", error: { message: "The provider is disabled." } }] });
  assert.equal((await answer())[0], 502);
  assert.deepEqual(end(), [true, "done"]);
  acts = (each) => t3Acts(db, each);
  assert.deepEqual(await answer(), OK);
  assert.deepEqual(end(), [false, null]);
});

test("a question with several parts is answered whole, or not at all", async () => {
  const { id, thread } = begun();
  addQuestion(db, thread, "q-parts", 1, [SIDE, SHOWN, { ...NAME, required: false }]);
  const answer = (answers: object) => ask("answer", { project: id, question: "q-parts", answers });
  const all = [400, "Answer each part of the question."];
  assert.deepEqual(await answer({ side: pick("Left") }), all);
  assert.deepEqual(await answer({ side: pick("Up"), shown: pick("Mac") }), [400, "That is not one of the question's options."]);
  assert.deepEqual(await answer({ side: pick("Left"), shown: pick("Mac"), other: say("x") }), [400, "The question has no such part."]);
  assert.deepEqual(await answer({ side: "Left", shown: pick("Mac") }), [400, "The answer is not as the page gives it."]);
  assert.deepEqual(await answer({ side: say("x".repeat(20_001)), shown: pick("Mac") }), [400, "Keep the text under 20000 characters."]);
  assert.deepEqual(seen, []);
  assert.deepEqual(await answer({ side: pick("Left"), shown: pick("Phone", "Web") }), OK);
  assert.deepEqual(given()[0].answers, { side: "Left", shown: ["Phone", "Web"], name: "" });
});

test("a question that was answered in T3 Code meanwhile says so, and nothing is sent", async () => {
  const { id, thread } = begun();
  addQuestion(db, thread, "q-late", 1, [SIDE]);
  const answer = () => ask("answer", { project: id, question: "q-late", answers: { side: pick("Left") } });
  db.exec("update orchestration_v2_projection_runtime_requests set status = 'resolved' where runtime_request_id = 'q-late'");
  assert.deepEqual(await answer(), ANSWERED);
  db.exec("update orchestration_v2_projection_runtime_requests set status = 'cancelled' where runtime_request_id = 'q-late'");
  assert.deepEqual(await answer(), [409, "This question is no longer open, so this was not sent."]);
  assert.deepEqual(seen, []);
  // Also where that happens between the look and the answer.
  db.exec("update orchestration_v2_projection_runtime_requests set status = 'pending' where runtime_request_id = 'q-late'");
  acts = (each) => { t3Acts(db, each); return t3Acts(db, each); };
  assert.deepEqual(await answer(), ANSWERED);
});

test("an answer that T3 Code refuses says why, one that was cut off may have arrived, and two at once are one", async () => {
  const { id, thread } = begun();
  addQuestion(db, thread, "q-refused", 1, [SIDE]);
  const answer = () => ask("answer", { project: id, question: "q-refused", answers: { side: pick("Left") } });
  acts = () => ({ _tag: "Failure", cause: [{ _tag: "Fail", error: { message: "The provider is disabled." } }] });
  assert.deepEqual(await answer(), [502, "T3 Code did not take the answer: The provider is disabled."]);
  acts = () => "hangs up";
  assert.match(String((await answer())[1]), /^The answer may have arrived: /);
  acts = (each) => t3Acts(db, each);
  seen = [];
  assert.deepEqual((await Promise.all([answer(), answer()])).map(([status]) => status).sort(), [200, 409]);
  assert.equal(seen.length, 1);
});

test("a stop interrupts the run that is shown, as T3 Code's own does, and the thread then shows it", async () => {
  const { id, thread } = begun();
  addRun(db, thread, "run-stop", "running");
  addItem(db, thread, 1, { type: "user_message", runId: "run-stop", text: "Do it", inputIntent: "turn_start" });
  assert.deepEqual(await ask("stop", { project: id, run: "run-stop" }), OK);
  assert.deepEqual(given(), [{ type: "run.interrupt", threadId: thread, runId: "run-stop", holdQueue: true }]);
  const now = await shown(thread);
  assert.deepEqual([now.run, now.rows.at(-1).kind, now.rows.at(-1).label], [null, "mark", "Stopped by user"]);
});

test("a message that a stop holds back is in the thread from then on, and one that only waits is not", async () => {
  const { id, thread } = begun();
  addRun(db, thread, "run-first", "running");
  addWaiting(db, thread, "run-waits", "Also the footer", 2);
  const said = async () => (await shown(thread)).rows.flatMap((row: any) => (row.kind === "message" ? [[row.text, row.from, row.held]] : []));
  assert.deepEqual(await said(), []);
  assert.deepEqual(await ask("stop", { project: id, run: "run-first" }), OK);
  assert.deepEqual(await said(), [["Also the footer", "user", true]]);
  t3Acts(db, { message: { payload: { type: "queue.resume", threadId: thread } } } as Dispatched);
  assert.deepEqual(await said(), [["Also the footer", "user", false]]);
});

test("a stop reaches no later run, and does nothing when nothing runs", async () => {
  const { id, thread } = begun();
  assert.deepEqual(await ask("stop", { project: id, run: "gone" }), OK);
  addRun(db, thread, "run-before", "completed", 1); addRun(db, thread, "run-later", "running", 2);
  assert.deepEqual(await ask("stop", { project: id, run: "run-before" }), OK);
  assert.deepEqual(seen, []);
  assert.equal((await shown(thread)).run, "run-later");
});

test("a stop that T3 Code refuses says why, unless the run has ended by then", async () => {
  const { id, thread } = begun();
  addRun(db, thread, "run-refused", "running");
  const refused = { _tag: "Failure", cause: [{ _tag: "Fail", error: { message: "Run is not interruptible." } }] };
  acts = () => refused;
  assert.deepEqual(await ask("stop", { project: id, run: "run-refused" }), [502, "T3 Code did not stop it: Run is not interruptible."]);
  acts = (each) => { t3Acts(db, each); return refused; };
  assert.deepEqual(await ask("stop", { project: id, run: "run-refused" }), OK);
});

test("after another thread was made to hear, the answer and the stop go to that one", async () => {
  const { id, thread } = begun();
  const next = `${thread}-next`;
  addThread(db, next, { title: next });
  const file = join(served.store.folder, "threads.json");
  const kept = readFileSync(file, "utf8");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(kept), [thread]: next }));
  try {
    for (const [each, run] of [[thread, "run-old"], [next, "run-next"]] as const) { addRun(db, each, run, "running"); addQuestion(db, each, `q-${run}`, 1, [SIDE]); }
    assert.equal((await ask("answer", { project: id, question: "q-run-old", answers: { side: pick("Left") } }))[0], 409);
    assert.deepEqual(await ask("answer", { project: id, question: "q-run-next", answers: { side: pick("Left") } }), OK);
    assert.deepEqual(await ask("stop", { project: id, run: "run-old" }), OK);
    assert.deepEqual(await ask("stop", { project: id, run: "run-next" }), OK);
    assert.deepEqual(given().map(({ type, threadId }) => [type, threadId]), [["runtime-request.respond", next], ["run.interrupt", next]]);
  } finally { writeFileSync(file, kept); }
});

test("only what the page gives is taken, and only for a project with a thread", async () => {
  const { id } = begun();
  const empty = served.store.projects.add({ workspace: "choreo", title: "" }).id;
  acts = () => SOCKET_DONE;
  assert.deepEqual(await ask("stop", { project: id, run: "x", thread: "stranger" }), [400, "The request takes only project and run."]);
  assert.deepEqual(await ask("answer", { project: id, question: "x", answers: {}, thread: "stranger" }), [400, "The request takes only project, question and answers."]);
  assert.deepEqual(await ask("stop", { project: "nothing", run: "x" }), [404, "There is no such project."]);
  assert.deepEqual(await ask("stop", { project: empty, run: "x" }), [409, "No thread hears from this project."]);
  assert.deepEqual(seen, []);
});

test("what is picked and written for a part comes to an answer only as T3 Code would take it", () => {
  const options = ["a", "b", "c"].map((value) => ({ value, label: value.toUpperCase(), description: "" }));
  const part = (more: Partial<QuestionPart>): QuestionPart => ({ id: "x", header: "", text: "", options, several: false, least: 1, most: null, takesWords: true, required: null, initial: "", ...more });
  const none = pick();
  const cases: [Partial<QuestionPart>, AnswerDraft, unknown][] = [
    [{}, none, null], [{}, say("  "), null], [{ required: false }, none, "skipped"], [{ required: false, options: [] }, none, { is: "" }],
    [{ several: true, most: 2 }, pick("c", "a"), { is: ["a", "c"] }], [{ several: true, most: 2 }, pick("a", "b", "c"), null], [{ several: true, least: 2 }, pick("a"), null],
    [{ several: true }, none, null], [{ several: true, takesWords: false }, none, { is: [] }], [{ several: true, takesWords: false, required: true }, none, null],
    [{ several: true }, { picked: ["a", "b"], words: "not both" }, { is: "A, B: not both" }], [{ takesWords: false }, { picked: ["a"], words: "x" }, { is: "a" }],
  ];
  for (const [more, draft, expected] of cases) assert.deepEqual(answerTo(part(more), draft), expected, JSON.stringify([more, draft]));
});
