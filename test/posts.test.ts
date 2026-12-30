import assert from "node:assert/strict";
import { test } from "node:test";
import { inSets, placed, type Said } from "../web/src/lib/posts.ts";

const at = (minute: number) => new Date(2026, 5, 1, 9, minute).toISOString();
const post = (minute: number, from: string, ticket: string | null = null) => ({ kind: "post", id: `p${minute}`, at: at(minute), post: { kind: "message", from, ticket, project: "notebook", spec: "9" } }) as Said;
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
  const ask = (minute: number, from = "Grilling") => ({ kind: "post", id: `q${minute}`, at: at(minute), post: { key: `q${minute}`, kind: "question", from, ticket: null, run: null, project: "notebook", spec: "9" } }) as Said;
  const sets = (all: Said[]) => inSets(all).map((row) => (row.kind === "set" ? row.posts.map(({ key }) => key) : row.id));
  assert.deepEqual(sets([]), []);
  assert.deepEqual(sets([ask(0), ask(1), post(2, "Grilling"), ask(3), ask(4), ask(5), ask(6, "Other"), reply(7)]), ["q0", "q1", "p2", ["q3", "q4", "q5"], "q6", "r7"]);
  assert.deepEqual(sets([ask(0), ask(1), ask(2), ask(90), ask(91)]), [["q0", "q1", "q2"], "q90", "q91"]);
});
