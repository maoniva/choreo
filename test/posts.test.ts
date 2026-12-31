import assert from "node:assert/strict";
import { test } from "node:test";
import type { Post, Spec, State } from "../web/src/lib/live.tsx";
import { conversation, draftOf, inSets, keepDrafts, placed, type Said } from "../web/src/lib/posts.ts";
import { store } from "../web/src/lib/stored.ts";

const at = (minute: number) => new Date(2026, 5, 1, 9, minute).toISOString();
const post = (minute: number, from: string, ticket: string | null = null) => ({ kind: "post", id: `p${minute}`, at: at(minute), post: { kind: "message", from, ticket, workspace: "notebook", spec: "9" } }) as Said;
const reply = (minute: number) => ({ kind: "reply", id: `r${minute}`, at: at(minute) }) as Said;
const shape = (all: Said[]) => placed(all).map(({ day, timed, starts, name }) => [day, timed, starts, name]);

test("what one says in a row stands together, a time shows last and before an hour of nothing, and a day where it starts", () => {
  assert.deepEqual(shape([post(0, ""), post(1, ""), reply(2), reply(3), post(4, ""), post(64, ""), post(15 * 60, "")]), [
    [true, false, true, null], [false, false, false, null], [false, false, true, null], [false, false, false, null], [false, true, true, null], [false, true, true, null], [true, true, true, null],
  ]);
});

test("the last thing an agent said keeps its time after the owner has answered it", () => {
  assert.deepEqual(placed([post(0, ""), post(1, ""), reply(2), reply(3)]).map(({ timed }) => timed), [false, true, false, true]);
});

test("a writer is named once, and the orchestrator is not", () => {
  assert.deepEqual(shape([post(0, "Orchestrator"), post(1, "Grilling"), post(2, "Grilling"), reply(3), post(4, "Grilling"), post(5, "Grilling", "7"), post(6, "Orchestrator")]).map(([, , starts, name]) => [starts, name]), [
    [true, null], [true, "Grilling"], [false, null], [true, null], [true, null], [true, null], [true, null],
  ]);
});

test("three or more questions in a row by one writer are a set, and a message or a pause ends it", () => {
  const ask = (minute: number, from = "Grilling") => ({ kind: "post", id: `q${minute}`, at: at(minute), post: { key: `q${minute}`, kind: "question", from, ticket: null, run: null, workspace: "notebook", spec: "9" } }) as Said;
  const sets = (all: Said[]) => inSets(all).map((row) => (row.kind === "set" ? row.posts.map(({ key }) => key) : row.id));
  assert.deepEqual(sets([]), []);
  assert.deepEqual(sets([ask(0), ask(1), post(2, "Grilling"), ask(3), ask(4), ask(5), ask(6, "Other"), reply(7)]), ["q0", "q1", "p2", ["q3", "q4", "q5"], "q6", "r7"]);
  assert.deepEqual(sets([ask(0), ask(1), ask(2), ask(90), ask(91)]), [["q0", "q1", "q2"], "q90", "q91"]);
});

test("a reply shows what it is on, also where another workspace or an attachment has the same key", () => {
  const of = (workspace: string, kind: string, title: string) => ({ key: "k", workspace, spec: "9", kind, title, postedAt: at(0) });
  const state = { posts: [of("notebook", "message", "Mine"), of("notebook", "attachment", "File"), of("choreo", "message", "Theirs"), { ...of("notebook", "message", "Moved"), key: "moved", spec: "10" }], replies: [{ id: "m", to: "moved", workspace: "notebook", spec: "9", at: at(1) }, { id: "r", to: "k", workspace: "notebook", spec: "9", at: at(1) }, { id: "s", to: "k", workspace: "choreo", spec: "9", at: at(1) }] } as unknown as State;
  const said = conversation(state, { key: "notebook-9", workspace: "notebook", questions: [], tickets: [] } as unknown as Spec);
  assert.deepEqual(said.flatMap((each) => (each.kind === "reply" ? [[each.id, each.to?.title]] : [])), [["m", "Moved"], ["r", "Mine"]]);
});

test("what was written for a question before keys had a workspace is kept", () => {
  const kept = new Map<string, string>([["draft post q", "Beside it"], ["choice post q", "Above"]]);
  Object.assign(globalThis, { localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key) } });
  const question = { key: "q", workspace: "notebook", kind: "question" } as Post;
  keepDrafts([question]);
  assert.deepEqual([...kept].sort(), [[`choice ${draftOf(question)}`, "Above"], [`draft ${draftOf(question)}`, "Beside it"]]);
  store(`draft ${draftOf(question)}`, "Newer"); store("draft post q", "Beside it");
  keepDrafts([question]);
  assert.equal(kept.get(`draft ${draftOf(question)}`), "Newer");
  // The older one is whose it was. Posts come newest first.
  const [newer, older] = ["choreo", "notebook"].map((workspace) => ({ key: "both", workspace, kind: "question" }) as Post);
  store("draft post both", "Mine");
  keepDrafts([newer!, older!]);
  assert.deepEqual([newer!, older!].map((each) => kept.get(`draft ${draftOf(each)}`)), [undefined, "Mine"]);
});
