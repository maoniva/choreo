import assert from "node:assert/strict";
import { test } from "node:test";
import { placed, type Said } from "../web/src/lib/posts.ts";

const at = (minute: number) => new Date(2026, 5, 1, 9, minute).toISOString();
const post = (minute: number, from: string, ticket: string | null = null) => ({ kind: "post", id: `p${minute}`, at: at(minute), post: { kind: "message", from, ticket, project: "notebook", spec: "9" } }) as Said;
const reply = (minute: number) => ({ kind: "reply", id: `r${minute}`, at: at(minute) }) as Said;
const shape = (all: Said[]) => placed(all).map(({ pause, starts, name }) => [pause, starts, name]);

test("what one says in a row stands together, and a time shows first, after an hour and on a new day", () => {
  assert.deepEqual(shape([post(0, ""), post(1, ""), reply(2), reply(3), post(4, ""), post(64, ""), post(15 * 60, "")]), [
    [true, true, null], [false, false, null], [false, true, null], [false, false, null], [false, true, null], [true, true, null], [true, true, null],
  ]);
});

test("a writer is named once, and the orchestrator is not", () => {
  assert.deepEqual(shape([post(0, "Orchestrator"), post(1, "Grilling"), post(2, "Grilling"), reply(3), post(4, "Grilling"), post(5, "Grilling", "7"), post(6, "Orchestrator")]).map(([, starts, name]) => [starts, name]), [
    [true, null], [true, "Grilling"], [false, null], [true, null], [true, null], [true, null], [true, null],
  ]);
});
