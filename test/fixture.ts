// Stand-ins for T3 Code: its database, with one spec whose ticket waits on a question, its command and its socket.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

// Starts a server on a free port of this machine, and gives the port.
export const listen = async (server: Server): Promise<number> => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return (server.address() as AddressInfo).port;
};

export const WAIT = "question/1200/implement/1";
export const emptyT3 = (folder: string) => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "environment-id"), "env");
  const db = new DatabaseSync(join(folder, "statev2.sqlite"), { timeout: 5000 });
  db.exec(`create table workflow_runs (run_id, workflow, title, status, detail, input_json, result_json, parent_run_id, parent_wait, started_at, ended_at);
    create table workflow_steps (run_id, name, kind, status, detail, thread_id, started_at, ended_at, result_json);
    create table workflow_waits (run_id, name, request_json, signalled_at, opened_at);
    create table orchestration_v2_projection_threads (thread_id, title, updated_at, payload_json, project_id);
    create table projection_projects (project_id, workspace_root);
    create table orchestration_v2_projection_runs (run_id, thread_id, status, ordinal, requested_at, completed_at, payload_json);
    create table orchestration_v2_projection_turn_items (turn_item_id, thread_id, ordinal, updated_at, payload_json);
    create table orchestration_v2_projection_messages (message_id, thread_id, run_id, role, created_at, updated_at, payload_json);
    create table orchestration_v2_projection_runtime_requests (thread_id, status, runtime_request_id, kind, created_at, payload_json);`);
  return db;
};
// One thing in a thread, with what T3 Code keeps of every one.
export const addItem = (db: DatabaseSync, thread: string, ordinal: number, item: Record<string, unknown>) => {
  const whole = { id: `${thread}-${ordinal}`, status: "completed", runId: null, startedAt: "2026-12-30T10:00:00.000Z", completedAt: null, updatedAt: "2026-12-30T10:00:00.000Z", title: null, ...item };
  db.prepare("insert into orchestration_v2_projection_turn_items values (?, ?, ?, ?, ?)").run(whole.id, thread, ordinal, whole.updatedAt, JSON.stringify(whole));
};
export const addThread = (db: DatabaseSync, id: string, { title = "x", updatedAt = "", payload = {}, project = "project" } = {}) =>
  void db.prepare("insert into orchestration_v2_projection_threads values (?, ?, ?, ?, ?)").run(id, title, updatedAt, JSON.stringify(payload), project);
export const addRun = (db: DatabaseSync, thread: string, id: string, status: string, ordinal = 1) =>
  void db.prepare("insert into orchestration_v2_projection_runs values (?, ?, ?, ?, '2026-12-30T10:00:00.000Z', null, '{}')").run(id, thread, status, ordinal);
// A message that waits for the turn before it to end. T3 Code has it only as a message, and makes an item of it once its own turn begins.
export const addWaiting = (db: DatabaseSync, thread: string, run: string, text: string, ordinal: number) => {
  addRun(db, thread, run, "queued", ordinal);
  const at = "2026-12-30T10:00:00.000Z";
  db.prepare("insert into orchestration_v2_projection_messages values (?, ?, ?, 'user', ?, ?, ?)").run(`message-${run}`, thread, run, at, at,
    JSON.stringify({ id: `message-${run}`, threadId: thread, runId: run, role: "user", createdBy: "user", text, attachments: [], streaming: false, createdAt: at, updatedAt: at }));
};
// A question of a thread's agent, with its parts as T3 Code keeps them.
export const addQuestion = (db: DatabaseSync, thread: string, id: string, ordinal: number, questions: object[], { kind = "user_input", capability = "live", run = null as string | null } = {}) => {
  db.prepare("insert into orchestration_v2_projection_runtime_requests values (?, 'pending', ?, ?, ?, ?)").run(thread, id, kind, `2026-12-30T10:00:${String(ordinal).padStart(2, "0")}.000Z`, JSON.stringify({ id, kind, status: "pending", responseCapability: { type: capability } }));
  addItem(db, thread, ordinal, { type: kind === "user_input" ? "user_input_request" : "approval_request", requestId: id, status: "waiting", runId: run, ...(kind === "user_input" ? { questions } : { prompt: "May it?" }) });
};
export const clock = (minute: number) => `2026-12-30T10:${String(minute).padStart(2, "0")}:00.000Z`;
// A turn of a thread, in the place of the one that had its number.
export const setTurn = (db: DatabaseSync, thread: string, ordinal: number, status: string, completedAt: string | null = null) => {
  db.prepare("delete from orchestration_v2_projection_runs where thread_id = ? and ordinal = ?").run(thread, ordinal);
  db.prepare("insert into orchestration_v2_projection_runs values (?, ?, ?, ?, ?, ?, '{}')").run(`${thread}-turn-${ordinal}`, thread, status, ordinal, clock(0), completedAt);
};
// That the thread's own agent asked something in that minute and waits for the answer, without what it asks.
export const addOpenQuestion = (db: DatabaseSync, thread: string, minute: number) => {
  db.prepare("insert into orchestration_v2_projection_runtime_requests (thread_id, status) values (?, 'pending')").run(thread);
  addItem(db, thread, minute, { type: "user_input_request", status: "waiting", startedAt: clock(minute) });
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
  // As T3 Code keeps it: the names of the choices, and beside them only those with more to say.
  db.prepare("insert into workflow_waits values ('ticket', ?, ?, null, ?)").run(WAIT, JSON.stringify({ title: "For the owner: which?", choices: ["Above the word", "Below the word", "Neither", "Something else"], choiceDetails: [
    { value: "Above the word", description: "As the iPhone's own menus do" }, { value: "Below the word", description: "Nearer the next line" },
    { value: "Something else", description: "Put the answer in your own words in the reason", requireReason: true }] }), time);
  for (const [id, title] of [["first", "Interface changes"], ["agent-1", "#1200 implement"]]) addThread(db, id!, { title, updatedAt: time });
  return db;
};

// What T3's command says of the limits of the accounts, all made up. Of Claude's week 62% is left with three days to go, and of Fable's 29%.
const WEEK_MINUTES = 7 * 24 * 60;
export const EMAIL = "someone@example.com", PLAN = "made-up-plan", ACCOUNT = "made-up-account";
export const limitsWindow = (id: string, usedPercent: number, daysLeft: number) => ({
  id, label: id, usedPercent, remainingPercent: 100 - usedPercent, resetsAt: new Date(Date.now() + daysLeft * 86_400_000).toISOString(), windowDurationMins: id === "five_hour" ? 300 : WEEK_MINUTES,
});
export const madeUpLimits = (windows: object[] = [limitsWindow("five_hour", 12, 0.1), limitsWindow("seven_day", 38, 3), limitsWindow("seven_day_fable", 71, 3)], checkedAt = new Date().toISOString()) => {
  const account = (driver: string, windows: object[]) => ({ id: `${ACCOUNT}-${driver}`, driver, email: EMAIL, plan: PLAN, limits: { checkedAt, windows } });
  return { accounts: [account("codex", [limitsWindow("seven_day", 99, 1)]), account("claudeAgent", windows)] };
};
// Another answer of the stand-in in `folder` to `t3 usage limits`, or null for a T3 Code that has no such command.
export const setLimits = (folder: string, says: object | string | null) => {
  if (says === null) rmSync(join(folder, "limits.json"), { force: true });
  else writeFileSync(join(folder, "limits.json"), typeof says === "string" ? says : JSON.stringify(says));
};
// How often it was asked for them.
export const limitsAsked = (folder: string) => (existsSync(join(folder, "limits-asked")) ? readFileSync(join(folder, "limits-asked"), "utf8").trim().split("\n").length : 0);

// A stand-in for T3's command. It adds to `<folder>/calls` each argument on a line of its own, so a split or a shell would show,
// and what it reads for a `-`. As T3 does, it refuses more than 120,000 characters. Files in the folder change what it does:
// `hold` makes it wait, `die` makes it end without a word once it has the message, and `queued` lets the message wait for a turn.
// `thread start` makes a thread in `<folder>/t3`. With `refuse` it makes none and says why, with `lost` it makes one and then ends without a word, and
// with `closed` it makes one and then says that it failed. With `late` it ends without a word and makes one a moment later.
// `usage limits` gives `limits.json`, which `setLimits` changes, and is in `limits-asked` instead of `calls`, since each open page asks. `hold-limits` makes it wait.
export const t3Command = (folder: string) => {
  const path = join(folder, "fake-t3");
  setLimits(folder, madeUpLimits());
  writeFileSync(join(folder, "fake-start.mjs"), `import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
const [database, id, said] = process.argv.slice(2);
const text = readFileSync(said, "utf8"), at = new Date().toISOString();
const db = new DatabaseSync(database, { timeout: 5000 });
db.prepare("insert into orchestration_v2_projection_threads values (?, ?, ?, '{}', 'project')").run(id, text.split("\\n")[0], at);
db.prepare("insert into orchestration_v2_projection_turn_items values (?, ?, 1, ?, ?)").run(id + "-1", id, at,
  JSON.stringify({ id: id + "-1", type: "user_message", status: "completed", runId: null, startedAt: at, completedAt: at, updatedAt: at, title: null, inputIntent: "turn_start", createdBy: "user", text }));
db.close();
`);
  writeFileSync(path, `#!/bin/sh
cd '${folder}'
if [ "$*" = "usage limits" ]; then
  echo asked >> limits-asked
  while [ -e hold-limits ]; do sleep 0.02; done
  [ -e limits.json ] || { echo 'Unknown subcommand "usage"' >&2; exit 1; }
  exec cat limits.json
fi
for each in "$@"; do printf '%s\\n' "$each" >> calls; last=$each; done
[ "$1" = auth ] && { echo a-token; exit; }
if [ "$last" = - ]; then
  cat > "message-$$"
  [ "$(LC_ALL=C.UTF-8 wc -m < "message-$$")" -le 120000 ] || { echo 'Message exceeds 120,000 characters' >&2; exit 1; }
  { cat "message-$$"; echo; } >> calls
fi
while [ -e hold ]; do sleep 0.02; done
[ -e die ] && kill -9 $$
if [ "$1 $2" = "thread start" ]; then
  [ -e refuse ] && { echo 'T3 Code takes no work now' >&2; exit 1; }
  [ -e late ] && { (sleep 0.4; '${process.execPath}' --disable-warning=ExperimentalWarning fake-start.mjs t3/statev2.sqlite "started-$$" "message-$$") > /dev/null 2>&1 & kill -9 $$; }
  '${process.execPath}' --disable-warning=ExperimentalWarning fake-start.mjs t3/statev2.sqlite "started-$$" "message-$$" || exit 1
  [ -e lost ] && kill -9 $$
  [ -e closed ] && { echo 'The connection was closed' >&2; exit 1; }
  echo "{\\"threadId\\":\\"started-$$\\"}"; exit
fi
if [ -e queued ]; then echo '{"delivery":"queued","runId":"waiting"}'; else echo '{"delivery":"started","runId":"r"}'; fi
`);
  chmodSync(path, 0o755);
  return path;
};

// Just enough of T3's socket: it reads one short masked frame, and answers it, or says nothing or hangs up. T3's folder then says where it is.
export type Dispatched = { url: string; token: string; message: any };
export const SOCKET_DONE = { _tag: "Success", value: { sequence: 1 } };
export const t3Socket = async (folder: string, exit: (seen: Dispatched) => object | "nothing" | "hangs up"): Promise<Server> => {
  const server = createServer().on("upgrade", (request, socket) => {
    const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on("error", () => {}).once("data", (frame: Buffer) => {
      const long = (frame[1]! & 127) === 126;
      const length = long ? frame.readUInt16BE(2) : frame[1]! & 127;
      const start = long ? 4 : 2;
      const body = Buffer.from(frame.subarray(start + 4, start + 4 + length).map((byte, index) => byte ^ frame[start + (index % 4)]!));
      const ends = exit({ url: request.url!, token: request.headers.authorization!, message: JSON.parse(body.toString()) });
      socket.once("data", () => socket.end(Buffer.from([0x88, 0]))); // It asks to close.
      if (ends === "nothing") return;
      if (ends === "hangs up") return void socket.destroy();
      const answer = Buffer.from(JSON.stringify({ _tag: "Exit", requestId: "1", exit: ends }));
      const size = answer.length < 126 ? [answer.length] : [126, answer.length >> 8, answer.length & 255];
      socket.write(Buffer.concat([Buffer.from([0x81, ...size]), answer]));
    });
  });
  writeFileSync(join(folder, "server-runtime.json"), JSON.stringify({ origin: `http://127.0.0.1:${await listen(server)}` }));
  return server;
};

// What T3 Code does with an answer to a thread's question, a stop and what goes on after one, as its Orchestrator.ts has it. It refuses an answer to a question that
// is no longer open. A stop with `holdQueue` holds the messages that wait, until `queue.resume` lets them go.
export const t3Acts = (db: DatabaseSync, { message: { payload } }: Dispatched): object => {
  const { type, threadId, requestId, runId, holdQueue } = payload;
  if (type === "runtime-request.respond") {
    const { changes } = db.prepare("update orchestration_v2_projection_runtime_requests set status = 'resolved' where runtime_request_id = ? and thread_id = ? and status = 'pending'").run(requestId, threadId);
    return changes === 1 ? SOCKET_DONE : { _tag: "Failure", cause: [{ _tag: "Fail", error: { message: `Runtime request ${requestId} is resolved.` } }] };
  }
  if (type === "run.interrupt") {
    db.prepare("update orchestration_v2_projection_runs set status = 'interrupted', completed_at = '2026-12-30T10:05:00.000Z' where run_id = ? and thread_id = ?").run(runId, threadId);
    db.prepare("update orchestration_v2_projection_runtime_requests set status = 'cancelled' where thread_id = ? and status = 'pending'").run(threadId);
    if (holdQueue) db.prepare("update orchestration_v2_projection_runs set payload_json = json_set(payload_json, '$.queueHeld', json('true')) where thread_id = ? and status = 'queued'").run(threadId);
    addItem(db, threadId, 98, { type: "run_interrupt_result", status: "interrupted", runId, message: "Stopped by user" });
  }
  if (type === "queue.resume") {
    db.prepare("update orchestration_v2_projection_runs set payload_json = json_set(payload_json, '$.queueHeld', json('false')) where thread_id = ? and status = 'queued'").run(threadId);
    const next = db.prepare(`update orchestration_v2_projection_runs set status = 'running' where run_id = (select run_id from orchestration_v2_projection_runs where thread_id = ?1 and status = 'queued' order by ordinal limit 1)
      and not exists (select 1 from orchestration_v2_projection_runs where thread_id = ?1 and status = 'running') returning run_id`).get(threadId);
    const message = next && db.prepare("select message_id, payload_json from orchestration_v2_projection_messages where run_id = ?").get(next.run_id!);
    if (message) addItem(db, threadId, 99, { type: "user_message", runId: next.run_id, messageId: message.message_id, inputIntent: "queued_turn", createdBy: "user", text: JSON.parse(String(message.payload_json)).text });
  }
  return SOCKET_DONE;
};
