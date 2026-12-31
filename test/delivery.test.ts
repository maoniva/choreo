// Who hears a message, what it says and how far it is, with no server and no T3 Code.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { answerMessage, openDeliveries, replyMessage, stamp } from "../src/delivery.ts";
import type { RunRow } from "../src/model.ts";
import type { Sent } from "../src/runner/runner.ts";
import { checkPost, openStore } from "../src/store.ts";
import type { Post } from "../src/shared.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-delivery-"));
const store = openStore(join(root, "store"));
after(() => rmSync(root, { recursive: true, force: true }));

const spec: RunRow = {
  run_id: "spec", workflow: "implement-spec", title: "spec", status: "waiting", detail: null, input_json: '{"spec":940,"branch":"spec-native","notify":"of-spec"}', result_json: null,
  parent_run_id: null, parent_wait: null, started_at: "2026-12-30T10:00:00.000Z", ended_at: null,
};
// A runner that takes a message once it is let go.
const holding = () => {
  const told: { thread: string; message: string; end: (sent: Sent) => void }[] = [];
  const runner = { runs: () => [spec], send: (thread: string, message: string) => new Promise<Sent>((end) => { told.push({ thread, message, end }); }) };
  return { told, deliveries: openDeliveries(store, runner) };
};
const question = (key: string, more: object = {}): Post => store.post(checkPost({ key, workspace: "notebook", spec: "940", ticket: "1200", kind: "question", title: "Above or below?",
  options: [{ label: "Above" }, { label: "Below" }], recommendation: "Above", why: "Fingers", ...more }));
const answered = (key: string, choice = "Below", reason = "", more: object = {}) => { question(key, more); return store.answer({ workspace: "notebook", key }, () => ({ choice, reason, by: "page", ...stamp() }))!; };
const kept = (key: string) => { const { answer } = store.find({ workspace: "notebook", key })!; assert.ok(answer?.by === "page"); return answer; };
const SENT: Sent = { delivery: "sent", problem: "" };

test("an answer says what was asked, where, the default and what the owner chose", () => {
  assert.equal(answerMessage([answered("a1", "Below", "Easier")]), `The owner answered a question in Choreo.
Question: Above or below?
Where: notebook, spec 940, ticket 1200 (key a1)
Default, which the work went on with: Above
The owner chose: Below
In their words: Easier`);
  const waiting = answerMessage([answered("a2", "Above", "", { waits: { run: "ticket", wait: "question/1" } })]);
  assert.match(waiting, /\nDefault: Above\nThe owner chose: Above \(the default\)\nRun ticket waits for this at question\/1: signal it\.$/);
});

test("a reply says what it is about, and how to answer it", () => {
  const post = store.post(checkPost({ key: "said", workspace: "notebook", spec: "940", kind: "message", title: "Both menus" }));
  const reply = store.reply({ to: "said", workspace: "notebook", spec: "940", text: "Larger" });
  assert.ok(replyMessage(reply, post).startsWith("The owner wrote to you in Choreo.\nOn the message: Both menus (notebook, spec 940, key said)\nThey say: Larger\n\nThey read your answer in Choreo"));
  assert.match(replyMessage({ ...reply, to: null }, null), /\nOn: notebook, spec 940\nThey say: Larger\n/);
});

test("what is on its way shows as sending until the runner has said how it went", async () => {
  const { told, deliveries } = holding();
  const post = answered("way");
  const going = deliveries.sendAnswers([post]);
  assert.deepEqual([deliveries.isAnswerUnderway(post), deliveries.postNow(post).answer], [true, post.answer]);
  assert.deepEqual(told.map((each) => each.thread), ["of-spec"]);
  told[0]!.end({ delivery: "unsure", problem: "cut off" });
  await going;
  assert.deepEqual([kept("way").delivery, kept("way").problem, kept("way").thread, deliveries.isAnswerUnderway(post)], ["unsure", "cut off", "of-spec", false]);
});

test("a reply is on its way in the same manner, and is told to the thread of what it is on", async () => {
  const { told, deliveries } = holding();
  const reply = store.reply({ to: null, workspace: "notebook", spec: "940", text: "How long?" });
  const going = deliveries.sendReply(reply);
  assert.deepEqual([deliveries.isReplyUnderway(reply.id), deliveries.replyNow(reply).delivery, told[0]!.thread], [true, "sending", "of-spec"]);
  told[0]!.end(SENT);
  await going;
  assert.deepEqual([deliveries.isReplyUnderway(reply.id), store.replies().find((each) => each.id === reply.id)!.delivery], [false, "sent"]);
});

test("what another process left as being sent may have arrived", () => {
  const { deliveries } = holding();
  const post = answered("left");
  const reply = store.reply({ to: null, workspace: "notebook", spec: "940", text: "Left" });
  for (const now of [deliveries.postNow(post).answer, deliveries.replyNow(reply)]) {
    assert.ok(now && "delivery" in now);
    assert.deepEqual([now.delivery, now.problem], ["unsure", "Choreo stopped before T3 Code had answered"]);
  }
});

test("what no thread hears is not sent, and says so", async () => {
  const { told, deliveries } = holding();
  await deliveries.sendAnswers([answered("alone", "Below", "", { spec: "77", ticket: undefined })]);
  assert.deepEqual([kept("alone").delivery, kept("alone").problem, told], ["failed", "no thread hears from this run", []]);
});

test("answers with the same hearer are one message, and several where T3 Code would refuse the length of one", async () => {
  const { told, deliveries } = holding();
  const short = deliveries.sendAnswers([answered("b1"), answered("b2")]);
  assert.match(told[0]!.message, /^The owner answered 2 questions in Choreo\.\n\nQuestion/);
  told[0]!.end(SENT);
  await short;
  const long = deliveries.sendAnswers(Array.from({ length: 30 }, (_, at) => answered(`c${at}`, "Below", "x".repeat(4000))));
  for (let at = 1; at < 3; at += 1) {
    for (let tries = 0; tries < 1000 && !told[at]; tries += 1) await new Promise((next) => setImmediate(next));
    assert.ok(told[at]!.message.length <= 100_000);
    told[at]!.end(SENT);
  }
  await long;
  assert.deepEqual([told.length, new Set(Array.from({ length: 30 }, (_, at) => kept(`c${at}`).delivery))], [3, new Set(["sent"])]);
});
