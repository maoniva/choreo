import assert from "node:assert/strict";
import { test } from "node:test";
import { keepRuns } from "../src/last-runs.ts";
import { checkPost } from "../src/store.ts";
import type { Spec } from "../src/shared.ts";

const spec = (id: string, more: Partial<Spec> = {}): Spec => ({
  key: `notebook-${id}`, id, label: `#${id}`, title: "Old title", url: null, branch: "b", workspace: "notebook", status: "past", ended: "failed", phase: "", finalStep: null, reason: null,
  startedAt: "2026-12-30T10:00:00Z", endedAt: "2026-12-30T11:00:00Z", activeAt: "2026-12-30T11:00:00Z", questions: [], paused: null, leadThread: null, pr: null, agents: [], tickets: [], waitsFor: [], offTrack: null, ...more,
});
const ticket = { id: "1200" } as Spec["tickets"][number];
const past = (...all: Spec[]) => ({ specs: [], past: all });

test("an older copy of a past run gives only its detail, and what the list read later stays", () => {
  const last = keepRuns();
  last.keep(past(spec("940", { tickets: [ticket] })), [], () => true, "notebook-940");
  last.keep(past(spec("940", { ended: "done", title: "New title" })), [], () => true);
  for (const only of [undefined, "notebook-940"]) {
    const [shown] = last.last([], [], only).past;
    assert.deepEqual([shown!.ended, shown!.title, shown!.tickets], ["done", "New title", [ticket]]);
  }
});

test("a copy from before the run went on and ended again gives nothing, and one read after the list replaces it", () => {
  const last = keepRuns();
  last.keep(past(spec("940", { tickets: [ticket] })), [], () => true, "notebook-940");
  last.keep(past(spec("940", { endedAt: "2026-12-30T12:00:00Z" })), [], () => true);
  assert.deepEqual(last.last([], []).past.map((each) => each.tickets), [[]]);
  last.keep(past(spec("940", { ended: "done", tickets: [ticket] })), [], () => true, "notebook-940");
  assert.deepEqual(last.last([], []).past.map((each) => [each.ended, each.tickets]), [["done", [ticket]]]);
});

test("a failed look at the waits leaves all as it was, and past runs are newest first with those that only have a row", () => {
  const last = keepRuns();
  const post = { ...checkPost({ key: "q", workspace: "notebook", spec: "941", kind: "question", title: "Which?", options: [{ label: "A" }, { label: "B" }], recommendation: "A", why: "x", waits: { run: "r", wait: "w" } }), project: null, artifacts: [], postedAt: "2026-12-30T11:30:00Z", answer: null };
  last.keep(past(spec("940"), spec("939", { endedAt: "2026-12-29T11:00:00Z" })), [post], () => false);
  assert.throws(() => last.keep(past(), [post], () => { throw new Error("away"); }));
  const shown = last.last([post], [spec("941", { endedAt: "2026-12-30T11:30:00Z" }), spec("940", { title: "Of its row" })]);
  assert.deepEqual([shown.past.map((each) => [each.id, each.title]), shown.posts.map((each) => each.over)], [[["941", "Old title"], ["940", "Old title"], ["939", "Old title"]], [true]]);
});

test("runs that go on come before those that stopped, also when one was read later by itself", () => {
  const last = keepRuns();
  last.keep({ specs: [spec("1", { status: "stopped" }), spec("3", { status: "next" })], past: [] }, [], () => true);
  last.keep({ specs: [spec("2", { status: "running" })], past: [] }, [], () => true, "notebook-2");
  assert.deepEqual(last.last([], []).specs.map((each) => each.id), ["2", "1", "3"]);
});
