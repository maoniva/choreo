import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { RunnerProblem } from "../src/runner/runner.ts";
import { openT3 } from "../src/runner/t3.ts";
import { pictureById } from "../src/pictures.ts";
import { addItem, addWaiting, addThread, askingT3, emptyT3 } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-runner-"));
after(() => rmSync(root, { recursive: true, force: true }));
const at = (name: string) => { const folder = join(root, name); return { folder, file: join(folder, "statev2.sqlite") }; };
const cannot = (why: RegExp) => (error: unknown) => error instanceof RunnerProblem && why.test(error.message);

test("a database that is not there is said to be missing, and is read once it is", () => {
  const { folder } = at("missing");
  const runner = openT3(folder);
  assert.equal(runner.environmentId(), "");
  assert.throws(() => runner.runs(), cannot(/^T3 Code could not be read: its database is not there$/));
  assert.throws(() => runner.snapshot(), RunnerProblem);
  askingT3(folder).close();
  assert.deepEqual(runner.runs().map((each) => each.run_id), ["spec", "ticket"]);
  assert.equal(runner.environmentId(), "env");
});

test("runs that started at the same moment come in the order they were made", () => {
  const { folder } = at("tied");
  const db = emptyT3(folder);
  db.exec("create index workflow_runs_workflow_started on workflow_runs (workflow, started_at)"); // As T3 Code has it, which gives them by workflow.
  const run = db.prepare("insert into workflow_runs values (?, ?, null, 'completed', null, '{}', null, null, null, '2026-12-30T10:00:00.000Z', null)");
  for (const [id, workflow] of [["1", "implement-ticket"], ["2", "implement-spec"], ["3", "implement-ticket"]]) run.run(id!, workflow!);
  db.close();
  assert.deepEqual(openT3(folder).runs().map((each) => each.run_id), ["1", "2", "3"]);
});

test("a database that changed is told with what is wrong, and is read once that is right again", () => {
  const { folder } = at("changed");
  const db = askingT3(folder);
  const runner = openT3(folder);
  const agents = () => runner.snapshot().stepsOf("ticket").map((each) => each.name);
  const before = agents();
  db.exec("alter table workflow_steps rename column thread_id to thread");
  assert.throws(agents, cannot(/no such column: thread_id/));
  assert.equal(runner.runs().length, 2); // What has not changed is still read.
  db.exec("alter table workflow_steps rename column thread to thread_id");
  assert.deepEqual(agents(), before);
});

test("something that is no database is told, and the database that takes its place is read", () => {
  const { folder, file } = at("broken");
  mkdirSync(folder);
  writeFileSync(file, "not a database ".repeat(500));
  const runner = openT3(folder);
  assert.throws(() => runner.runs(), cannot(/file is not a database/));
  rmSync(file);
  askingT3(folder).close();
  assert.equal(runner.runs().length, 2);
});

test("another file in the database's place is read, with nothing kept of the one before, which is closed", { skip: process.platform !== "linux" }, () => {
  const { folder, file } = at("replaced");
  const db = askingT3(folder);
  db.exec("update workflow_runs set status = 'stopped', ended_at = 'then'; update workflow_steps set status = 'completed', result_json = '1'");
  db.close();
  const runner = openT3(folder);
  const seen = () => { const { stepsOf, result } = runner.snapshot(); return [stepsOf("ticket").find((each) => each.name === "implement")!.status, result("ticket", "implement")]; };
  assert.deepEqual(seen(), ["completed", 1]);
  const open = () => readdirSync("/proc/self/fd").length;
  const before = open();
  for (const [index, status] of ["failed", "cancelled"].entries()) {
    const other = at(`other-${index}`);
    const next = askingT3(other.folder);
    next.prepare("update workflow_runs set status = 'stopped', ended_at = 'then'").run();
    next.prepare("update workflow_steps set status = ?, result_json = '2'").run(status);
    next.close();
    renameSync(other.file, file);
    assert.deepEqual(seen(), [status, 2]);
  }
  assert.equal(open(), before);
});

test("a thread comes folded, with the pictures attached to it, and a step of it opens", () => {
  const { folder } = at("thread");
  const db = askingT3(folder);
  mkdirSync(join(folder, "attachments"));
  const picture = join(folder, "attachments/shot-1.png");
  writeFileSync(picture, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(20)]));
  addItem(db, "agent-1", 1, { type: "user_message", text: "See", inputIntent: "turn_start", attachments: [{ type: "image", id: "shot-1", name: "Shot" }, { type: "image", id: "../shot-1", name: "No" }] });
  addItem(db, "agent-1", 2, { type: "command_execution", input: "ls", output: "a.ts", exitCode: 0 });
  const runner = openT3(folder);
  const thread = runner.thread("agent-1")!;
  assert.deepEqual([thread.title, thread.running, thread.asking], ["#1200 implement", false, false]);
  const [said] = thread.rows();
  assert.ok(said?.kind === "message");
  assert.deepEqual(said.attached.map((each) => [each.name, pictureById(each.id)?.path]), [["Shot", picture]]);
  assert.deepEqual(thread.parts("agent-1-2")!.map((part) => part.text), ["ls", "a.ts"]);
  assert.deepEqual([thread.parts("other"), runner.thread("other")], [null, null]);
});

// T3 Code gives an item a new time with each change, so a change without one shows what was not read again.
const quietly = (db: DatabaseSync, item: string, text: string) =>
  db.prepare("update orchestration_v2_projection_turn_items set payload_json = json_set(payload_json, '$.text', ?) where turn_item_id = ?").run(text, item);
const itemAt = (second: number) => `2026-12-30T10:00:0${second}.000Z`;
const talking = (name: string) => {
  const { folder, file } = at(name);
  const db = askingT3(folder);
  db.prepare("insert into orchestration_v2_projection_runs values ('turn', 'agent-1', 'running', 1, ?, null, '{}')").run(itemAt(0));
  const say = (ordinal: number, text: string, second: number, id = `agent-1-${ordinal}`) => addItem(db, "agent-1", ordinal, { id, type: "user_message", text, inputIntent: "turn_start", updatedAt: itemAt(second) });
  const runner = openT3(folder);
  const said = () => runner.thread("agent-1")!.rows().flatMap((row) => (row.kind === "message" ? [row.text] : []));
  return { folder, file, db, say, said };
};

test("of a running thread that was read, only the items that changed are read again", () => {
  const { db, say, said } = talking("polled");
  say(1, "one", 1); say(2, "two", 2); say(4, "four", 3);
  assert.deepEqual(said(), ["one", "two", "four"]);
  quietly(db, "agent-1-1", "not read");
  db.prepare("delete from orchestration_v2_projection_turn_items where turn_item_id = 'agent-1-2'").run();
  say(3, "three", 4);
  assert.deepEqual(said(), ["one", "three", "four"]);
  quietly(db, "agent-1-1", "one again");
  db.prepare("update orchestration_v2_projection_turn_items set updated_at = ? where turn_item_id = 'agent-1-1'").run(itemAt(5));
  assert.deepEqual(said(), ["one again", "three", "four"]);
});

test("a message that is held back is shown while T3 Code has no item of it, and only once when it has", () => {
  const { db, say, said } = talking("held");
  say(1, "one", 1);
  addWaiting(db, "agent-1", "held", 2, "two");
  assert.deepEqual(said(), ["one"]);
  db.exec("update orchestration_v2_projection_runs set payload_json = '{\"queueHeld\":true}' where run_id = 'held'");
  assert.deepEqual(said(), ["one", "two"]);
  addItem(db, "agent-1", 2, { type: "user_message", runId: "held", text: "two", inputIntent: "queued_turn", status: "pending" });
  assert.deepEqual(said(), ["one", "two"]);
});

test("an item that changes twice at the same time is read again, since the first change may be all that was seen", () => {
  const { db, say, said } = talking("same-time");
  say(1, "one", 1); say(2, "tw", 2);
  assert.deepEqual(said(), ["one", "tw"]);
  quietly(db, "agent-1-2", "two");
  assert.deepEqual(said(), ["one", "two"]);
});

test("the items of a thread are read anew once it no longer runs, after a failure, and from another file", () => {
  const { folder, file, db, say, said } = talking("forgotten");
  say(1, "one", 1); say(2, "two", 2);
  said();
  quietly(db, "agent-1-1", "after a failure");
  db.exec("alter table orchestration_v2_projection_threads rename column title to name");
  assert.throws(said, RunnerProblem);
  db.exec("alter table orchestration_v2_projection_threads rename column name to title");
  assert.deepEqual(said(), ["after a failure", "two"]);
  const other = talking("forgotten-other");
  other.say(1, "from another file", 1); other.say(2, "two", 2);
  other.db.close();
  renameSync(other.file, file);
  assert.deepEqual(said(), ["from another file", "two"]);
  const now = new DatabaseSync(join(folder, "statev2.sqlite"));
  now.exec("update orchestration_v2_projection_runs set status = 'completed'");
  said();
  quietly(now, "agent-1-1", "once it was over");
  assert.deepEqual(said(), ["once it was over", "two"]);
});

test("that a thread is the board's is remembered, and that it is not is asked again, until another file is in its place", () => {
  const { folder, file } = at("shown");
  const db = askingT3(folder);
  addThread(db, "child", { payload: { lineage: { parentThreadId: "lead" } } });
  addThread(db, "lead");
  const runner = openT3(folder);
  let asked = 0;
  const isShown = (thread: string, ...hearers: string[]) => runner.isShown(thread, () => { asked += 1; return new Set(hearers); });
  assert.deepEqual([isShown("child"), isShown("child", "lead"), asked], [false, true, 2]);
  assert.deepEqual([isShown("child"), isShown("lead"), asked], [true, true, 2]);
  assert.deepEqual([isShown("agent-1"), isShown("agent-1")], [true, true]);
  const other = askingT3(at("shown-other").folder);
  other.close();
  renameSync(at("shown-other").file, file);
  assert.deepEqual([isShown("child"), isShown("lead"), isShown("agent-1")], [false, false, true]);
});

test("a thread that is not as expected is told without what is in it", () => {
  const { folder } = at("unexpected");
  const db = askingT3(folder);
  const runner = openT3(folder);
  db.exec("update orchestration_v2_projection_threads set payload_json = 'a secret'");
  assert.throws(() => runner.thread("agent-1"), (error) => error instanceof RunnerProblem && !error.message.includes("secret"));
});

test("a check prepares every query, and names those that fail", () => {
  const { folder } = at("check");
  const runner = openT3(folder);
  assert.deepEqual(runner.check().map((each) => each.problem), ["its database is not there"]);
  const db = emptyT3(folder);
  const all = runner.check();
  assert.ok(all.length > 10 && all.every((each) => each.problem === null));
  db.exec("alter table workflow_waits rename column signalled_at to answered; drop table orchestration_v2_projection_turn_items");
  const failed = runner.check().filter((each) => each.problem);
  assert.deepEqual(failed.map((each) => each.problem), ["no such column: w.signalled_at", ...Array(8).fill("no such table: orchestration_v2_projection_turn_items")]);
});

test("only the runner's folder names T3 Code's database, tables, folder, command, socket, tools or attachments", () => {
  // Not covered: the columns of the rows that src/model.ts reads, and tools/deploy.sh, which copies the workflow into T3 Code's folder.
  const NAMES = /T3_CLI|thread["', ]+(send|start)|workflows\.answer|new WebSocket|statev2|orchestration_v2|projection_projects|workflow_(runs|steps|waits)|\.t3\b|T3_FOLDER|environment-id["'`]|server-runtime|mcp__|t3-tools|["'`/]attachments["'`/]/;
  const src = join(import.meta.dirname, "..");
  const found = ["src", "web/src"].flatMap((folder) => readdirSync(join(src, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith("runner/"))
    .flatMap((file) => { const said = NAMES.exec(readFileSync(join(src, folder, file), "utf8")); return said ? [`${folder}/${file}: ${said[0]}`] : []; }));
  assert.deepEqual(found, []);
  assert.ok(existsSync(join(src, "src/runner/runner.ts")));
});
