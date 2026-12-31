import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { openT3 } from "../src/runner/t3.ts";
import { askingT3 } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-t3-"));
after(() => rmSync(root, { recursive: true, force: true }));
const board = (name: string) => {
  const db = askingT3(join(root, name));
  const t3 = openT3(join(root, name));
  return { db, implement: () => t3.snapshot().stepsOf("ticket").find((each) => each.name === "implement")!.status };
};
const END = "update workflow_runs set status = 'stopped', ended_at = ? where run_id = 'ticket'";
const STEP = "update workflow_steps set status = ? where name = 'implement'";
const QUIET = "update workflow_steps set status = 'completed' where kind = 'ask'";

test("the steps of an ended run are read again until none of them is running", () => {
  const { db, implement } = board("ended");
  db.exec(QUIET);
  db.prepare(STEP).run("running");
  db.prepare(END).run("2026-12-30T11:00:00.000Z");
  assert.equal(implement(), "running");
  db.prepare(STEP).run("failed");
  assert.equal(implement(), "failed");
});

test("the steps of an ended run are read again when it was live since, seen or not", () => {
  const { db, implement } = board("again");
  db.exec(QUIET);
  db.prepare(END).run("2026-12-30T11:00:00.000Z");
  assert.equal(implement(), "completed");
  db.prepare(STEP).run("failed");
  db.prepare(END).run("2026-12-30T11:30:00.000Z");
  assert.equal(implement(), "failed");
  db.exec("update workflow_runs set status = 'running' where run_id = 'ticket'");
  implement();
  db.prepare(STEP).run("cancelled");
  db.prepare(END).run("2026-12-30T11:30:00.000Z");
  assert.equal(implement(), "cancelled");
});
