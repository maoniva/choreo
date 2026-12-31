import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { RunnerProblem } from "../src/runner/runner.ts";
import { openT3 } from "../src/runner/t3.ts";
import { pictureById } from "../src/pictures.ts";
import { addItem, askingT3, emptyT3 } from "./fixture.ts";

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
  assert.deepEqual(failed.map((each) => each.problem), ["no such column: w.signalled_at", ...Array(3).fill("no such table: orchestration_v2_projection_turn_items")]);
});

test("only the runner's folder names T3 Code's database, tables, folder, command, socket, tools or attachments", () => {
  // Not covered: the columns of the rows that src/model.ts reads, and tools/deploy.sh, which copies the workflow into T3 Code's folder.
  const NAMES = /T3_CLI|thread["', ]+send|workflows\.answer|new WebSocket|statev2|orchestration_v2|projection_projects|workflow_(runs|steps|waits)|\.t3\b|T3_FOLDER|environment-id["'`]|server-runtime|mcp__|t3-tools|["'`/]attachments["'`/]/;
  const src = join(import.meta.dirname, "..");
  const found = ["src", "web/src"].flatMap((folder) => readdirSync(join(src, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith("runner/"))
    .flatMap((file) => { const said = NAMES.exec(readFileSync(join(src, folder, file), "utf8")); return said ? [`${folder}/${file}: ${said[0]}`] : []; }));
  assert.deepEqual(found, []);
  assert.ok(existsSync(join(src, "src/runner/runner.ts")));
});
