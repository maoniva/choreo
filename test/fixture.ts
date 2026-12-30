// A stand-in for T3 Code's database, with one spec whose ticket waits on a question.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const WAIT = "question/1200/implement/1";
export const emptyT3 = (folder: string) => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "environment-id"), "env");
  const db = new DatabaseSync(join(folder, "statev2.sqlite"));
  db.exec(`create table workflow_runs (run_id, workflow, title, status, detail, input_json, result_json, parent_run_id, parent_wait, started_at, ended_at);
    create table workflow_steps (run_id, name, kind, status, detail, thread_id, started_at, ended_at, result_json);
    create table workflow_waits (run_id, name, request_json, signalled_at, opened_at);
    create table orchestration_v2_projection_threads (thread_id, title, updated_at, payload_json);
    create table orchestration_v2_projection_runs (run_id, thread_id, status, ordinal, requested_at, completed_at, payload_json);
    create table orchestration_v2_projection_turn_items (turn_item_id, thread_id, ordinal, updated_at, payload_json);
    create table orchestration_v2_projection_runtime_requests (thread_id, status);`);
  return db;
};
// One thing in a thread, with what T3 Code keeps of every one.
export const addItem = (db: DatabaseSync, thread: string, ordinal: number, item: Record<string, unknown>) => {
  const whole = { id: `${thread}-${ordinal}`, status: "completed", runId: null, startedAt: "2026-12-30T10:00:00.000Z", completedAt: null, updatedAt: "2026-12-30T10:00:00.000Z", title: null, ...item };
  db.prepare("insert into orchestration_v2_projection_turn_items values (?, ?, ?, ?, ?)").run(whole.id, thread, ordinal, whole.updatedAt, JSON.stringify(whole));
};
export const askingT3 = (folder: string) => {
  const db = emptyT3(folder);
  const time = new Date(Date.now() - 12 * 60_000).toISOString();
  const run = db.prepare("insert into workflow_runs values (?, ?, ?, 'waiting', null, ?, null, ?, null, ?, null)");
  run.run("spec", "implement-spec", "Spec #940", '{"spec":940,"branch":"spec-native","notify":"first"}', null, time);
  run.run("ticket", "implement-ticket", "#1200", '{"ticket":1200,"base":"spec-native"}', "spec", time);
  const step = db.prepare("insert into workflow_steps values (?, ?, ?, ?, null, ?, ?, null, ?)");
  step.run("spec", "graph/start", "step", "completed", null, time, JSON.stringify({ tickets: [{ number: 1200, title: "The iPhone's menus once more", blockedBy: [] }, { number: 1201, title: "Closing checks", blockedBy: [1200] }], landed: [] }));
  step.run("ticket", "implement", "agent", "completed", "agent-1", time, JSON.stringify({ owner: { question: "The menu can open above or below the word. Which should it be?", options: [], recommendation: "Above the word", why: "A finger covers what is below it." } }));
  step.run("ticket", WAIT, "ask", "running", null, time, null);
  db.prepare("insert into workflow_waits values ('ticket', ?, ?, null, ?)").run(WAIT, JSON.stringify({ title: "For the owner: which?", choices: [
    { value: "Above the word", description: "As the iPhone's own menus do" }, { value: "Below the word", description: "Nearer the next line" },
    { value: "Something else", description: "Put the answer in your own words in the reason", requireReason: true }] }), time);
  for (const [id, title] of [["first", "Interface changes"], ["agent-1", "#1200 implement"]]) db.prepare("insert into orchestration_v2_projection_threads values (?, ?, ?, '{}')").run(id!, title!, time);
  return db;
};
