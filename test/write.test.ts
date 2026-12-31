import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openT3 } from "../src/runner/t3.ts";
import { askingT3, SOCKET_DONE, t3Command, t3Socket, WAIT, type Dispatched } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-write-"));
const folder = join(root, "t3");
const db = askingT3(folder);
const runner = openT3(folder, t3Command(root));
const callsFile = join(root, "calls");
const calls = () => (existsSync(callsFile) ? readFileSync(callsFile, "utf8") : "");
const REASON = "It's $(touch /tmp/x) `id` \"fine\"";
let socket: Server;
let seen: Dispatched[] = [];
let exit: object | "hangs up" = SOCKET_DONE;

before(async () => { socket = await t3Socket(folder, (each) => { seen.push(each); return exit; }); });
after(() => { socket.closeAllConnections(); socket.close(); db.close(); rmSync(root, { recursive: true, force: true }); });
beforeEach(() => { seen = []; exit = SOCKET_DONE; rmSync(callsFile, { force: true }); });

test("a message that T3 Code begins a turn with is sent, over stdin and with no token", async () => {
  assert.deepEqual(await runner.send("first", "Hello"), { delivery: "sent", problem: "" });
  assert.equal(calls(), "thread\nsend\n--json\nfirst\n-\nHello\n");
  assert.deepEqual(seen, []);
});

test("a thread that T3 Code started without naming it may be there", async () => {
  const cli = join(root, "says-nothing");
  for (const said of ["", "started", "{}"]) {
    writeFileSync(cli, `#!/bin/sh\ncat > /dev/null\necho '${said}'\n`, { mode: 0o755 });
    assert.deepEqual(await openT3(folder, cli).start("/folder", "Hello"), { delivery: "unsure", problem: "T3 Code did not say which thread it started", thread: null }, said);
  }
});

test("a message that waits is moved into the turn that runs, without the caller's doing", async () => {
  const turn = db.prepare("insert into orchestration_v2_projection_runs values (?, 'first', ?, ?, '2026-12-30T10:00:00Z', null, '{}')");
  turn.run("current", "running", 1); turn.run("waiting", "queued", 2);
  writeFileSync(join(root, "queued"), "");
  try {
    assert.equal((await runner.send("first", "Hello")).delivery, "sent");
    for (let tries = 0; tries < 150 && seen.length === 0; tries += 1) await new Promise((next) => setTimeout(next, 20));
    assert.deepEqual([seen[0]?.message.payload.queuedRunId, seen[0]?.message.payload.targetRunId], ["waiting", "current"]);
  } finally { rmSync(join(root, "queued")); db.exec("delete from orchestration_v2_projection_runs"); }
});

test("a thread that asks something is sent no message", async () => {
  db.exec("insert into orchestration_v2_projection_runtime_requests (thread_id, status) values ('first', 'pending')");
  try {
    assert.deepEqual(await runner.send("first", "Hello"), { delivery: "failed", problem: "its thread is waiting for an answer to a question of its own; answer that first" });
    assert.equal(calls(), "");
  } finally { db.exec("delete from orchestration_v2_projection_runtime_requests"); }
});

test("a message that is refused says why, and one that was cut off may have arrived", async () => {
  assert.deepEqual(await runner.send("first", "x".repeat(120_001)), { delivery: "failed", problem: "Message exceeds 120,000 characters" });
  writeFileSync(join(root, "die"), "");
  try { assert.deepEqual(await runner.send("first", "Hello"), { delivery: "unsure", problem: "T3 Code's command was stopped (SIGKILL)" }); } finally { rmSync(join(root, "die")); }
});

test("an answer to a run's question reaches T3 Code as it was written, and is in no command's arguments", async () => {
  assert.deepEqual(await runner.answer("ticket", WAIT, { choice: "Something else", reason: REASON }), { delivery: "sent", problem: "" });
  const [{ url, token, message }] = seen as [Dispatched];
  assert.deepEqual([url, token, message._tag, message.tag], ["/ws?orchestrationProtocol=2", "Bearer a-token", "Request", "workflows.answer"]);
  assert.deepEqual(message.payload, { runId: "ticket", name: WAIT, choice: "Something else", reason: REASON });
  // All that was run is what makes the token, which is in no argument either.
  assert.deepEqual(calls().trim().split("\n"), ["auth", "session", "issue", "--scope", "orchestration:operate", "--ttl", "2m", "--label", "Choreo", "--token-only"]);
});

test("an answer without a reason has none", async () => {
  await runner.answer("ticket", WAIT, { choice: "Above the word", reason: "" });
  assert.deepEqual(seen[0]!.message.payload, { runId: "ticket", name: WAIT, choice: "Above the word" });
});

const refusal = (message: string) => ({ _tag: "Failure", cause: [{ _tag: "Fail", error: { _tag: "WorkflowRequestError", message } }] });
test("an answer that T3 Code refuses says why in its words, in one line", async () => {
  exit = refusal("The question was already answered.");
  const answer = () => runner.answer("ticket", WAIT, { choice: "Above the word", reason: "" });
  assert.deepEqual(await answer(), { delivery: "failed", problem: "The question was already answered." });
  exit = refusal(`${"x".repeat(400)}\nmore`);
  assert.deepEqual(await answer(), { delivery: "failed", problem: "x".repeat(300) });
});

test("an answer may have arrived when T3 Code hangs up on it", async () => {
  exit = "hangs up";
  assert.equal((await runner.answer("ticket", WAIT, { choice: "Above the word", reason: "" })).delivery, "unsure");
});

test("no token is made for an answer while T3 Code does not run", async () => {
  const other = join(root, "still");
  askingT3(other).close();
  assert.deepEqual(await openT3(other, join(root, "fake-t3")).answer("ticket", WAIT, { choice: "Above the word", reason: "" }), { delivery: "failed", problem: "T3 Code is not running" });
  assert.equal(calls(), "");
});

test("the token is in no problem, log or file, also when T3 Code refuses what it is for", async (context) => {
  const log = context.mock.method(console, "error", () => {});
  exit = "hangs up";
  const { problem } = await runner.answer("ticket", WAIT, { choice: "Above the word", reason: "" });
  // The second look at the turns fails, which ends the steering with a line in the log.
  db.exec("insert into orchestration_v2_projection_runs values ('current', 'first', 'running', 1, '', null, '{}'), ('waiting', 'first', 'queued', 2, '', null, '{}')");
  writeFileSync(join(root, "queued"), "");
  try {
    exit = refusal("stays queued");
    await runner.send("first", "Hello");
    for (let tries = 0; tries < 150 && seen.length < 2; tries += 1) await new Promise((next) => setTimeout(next, 20));
    db.exec("alter table orchestration_v2_projection_runs rename column status to state");
    for (let tries = 0; tries < 200 && log.mock.callCount() === 0; tries += 1) await new Promise((next) => setTimeout(next, 20));
  } finally { rmSync(join(root, "queued")); }
  assert.equal(seen[1]?.token, "Bearer a-token");
  const logged = log.mock.calls.map((each) => each.arguments.join(" "));
  assert.match(logged.join("\n"), /^A message waits for the next turn: /);
  assert.doesNotMatch([problem, ...logged].join("\n"), /a-token/);
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((each) => each.isFile() && each.name !== "fake-t3");
  assert.deepEqual(files.filter((each) => readFileSync(join(each.parentPath, each.name)).includes("a-token")), []);
});
