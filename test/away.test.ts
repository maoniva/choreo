// Choreo while T3 Code cannot be read: from the start, after an update that changed its database, and until it is back.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, mock, test } from "node:test";
import { inspect } from "node:util";
import { openDetails } from "../src/details.ts";
import { openGitHub } from "../src/github.ts";
import { openGuard } from "../src/guard.ts";
import { openProblems } from "../src/problems.ts";
import { openT3 } from "../src/runner/t3.ts";
import { makeServer } from "../src/server.ts";
import { checkPost, openStore } from "../src/store.ts";
import { askingT3, listen, t3Command, WAIT } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-away-"));
const folder = join(root, "t3");
const file = join(folder, "statev2.sqlite");
const store = openStore(join(root, "store"));
const get = async (path: string) => { const response = await fetch(url + path); return { status: response.status, body: await response.json() as any }; };
const state = async (spec?: string) => (await get(`/api/state${spec ? `?spec=${spec}` : ""}`)).body;
const send = async (path: string, body: object) => {
  const response = await fetch(url + path, { method: "POST", headers: { origin: url, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any };
};
const change = (sql: string) => { const db = new DatabaseSync(file); db.exec(sql); db.close(); };
const keys = (specs: any[]) => specs.map((each) => each.key);
const question = { workspace: "notebook", spec: "940", kind: "question", title: "Above or below?", options: [{ label: "Above" }, { label: "Below" }], recommendation: "Above", why: "Fingers" };

store.post(checkPost({ key: "q", ...question, waits: { run: "ticket", wait: WAIT } }));
store.post(checkPost({ key: "m", workspace: "ecos", spec: "AVH-26", kind: "message", title: "Said" }));
const gh = join(root, "gh");
writeFileSync(gh, `#!/bin/sh\necho '{"data":{}}'\n`);
chmodSync(gh, 0o755);
const log: string[] = [];
const server = makeServer({
  runner: openT3(folder, t3Command(root)), store, github: openGitHub(gh), allowed: openGuard(join(root, "no-tailscale")), details: openDetails(store.folder, gh), freshMs: 0,
  problems: openProblems((line) => log.push(typeof line === "string" ? line : inspect(line))),
});
const url = `http://127.0.0.1:${await listen(server)}`;
after(() => { server.closeAllConnections(); server.close(); rmSync(root, { recursive: true, force: true }); });

// What a test changes in the database is put back here, so that one that fails leaves nothing of it for the next.
const NO_DATABASE = 26;
afterEach(() => {
  if (!existsSync(file)) return;
  const db = new DatabaseSync(file);
  try {
    for (const [table, column, renamed] of [["workflow_runs", "detail", "more"], ["workflow_steps", "kind", "sort"]] as const)
      if (db.prepare(`select 1 from pragma_table_info('${table}') where name = ?`).get(renamed)) db.exec(`alter table ${table} rename column ${renamed} to ${column}`);
    db.exec("delete from workflow_runs where run_id = 'chain'");
  } catch (error) {
    if ((error as { errcode?: number }).errcode !== NO_DATABASE) throw error;
  } finally { db.close(); }
});

test("without T3 Code's database the server starts, and shows what was posted and what is wrong", async () => {
  const { runnerProblem, specs, past } = await state();
  assert.equal(runnerProblem, "T3 Code could not be read: its database is not there");
  for (const [spec, key] of [["ecos-AVH-26", "m"], ["notebook-940", "q"]]) assert.deepEqual((await state(spec)).posts.map((each: any) => [each.key, each.over]), [[key, false]]);
  assert.deepEqual([specs, past], [[], []]); // No run was ever read, so there is no project yet.
  assert.deepEqual(keys((await state("notebook-1")).past), []);
  for (const path of ["/api/timeline?spec=notebook-940", "/api/ticket?spec=notebook-940&ticket=1200", "/api/thread?thread=agent-1", "/api/step?thread=agent-1&item=x"])
    assert.deepEqual(await get(path), { status: 503, body: { error: "T3 Code could not be read: its database is not there." } }, path);
});

test("an answer meanwhile is not lost: it says why it did not arrive", async () => {
  assert.equal((await send("/api/answer-posts", { answers: [{ post: "q", choice: "Below" }] })).status, 200);
  const answer = () => { const found = store.find({ workspace: "notebook", key: "q" })!.answer; assert.ok(found?.by === "page"); return found; };
  for (let tries = 0; tries < 50 && answer().delivery === "sending"; tries += 1) await new Promise((next) => setTimeout(next, 20));
  assert.deepEqual([answer().delivery, answer().problem], ["failed", "T3 Code could not be read: its database is not there"]);
  assert.equal((await send("/api/answer", { run: "ticket", wait: WAIT, choice: "Above the word" })).status, 503);
});

test("once the database is there it is read, without a restart", async () => {
  askingT3(folder).close();
  const { runnerProblem, specs, environmentId } = await state();
  assert.deepEqual([runnerProblem, keys(specs), environmentId], [null, ["notebook-940"], "env"]);
});

test("after a change it cannot read, the runs stay as they were beside what is wrong, and another file in its place is read", async () => {
  const other = askingT3(join(root, "other"));
  other.exec("update workflow_runs set title = 'x'; delete from workflow_runs where run_id = 'ticket'");
  other.close();
  change("alter table workflow_steps rename column kind to sort");
  const changed = await state();
  assert.match(changed.runnerProblem, /^T3 Code could not be read: no such column: kind/);
  assert.deepEqual([keys(changed.specs), changed.specs[0].tickets.map((each: any) => each.runs), changed.posts.length], [["notebook-940"], [1, 0], 1]);
  renameSync(join(root, "other/statev2.sqlite"), file);
  const { runnerProblem, specs } = await state();
  assert.deepEqual([runnerProblem, specs[0].tickets.map((each: any) => each.runs)], [null, [0, 0]]);
});

test("after a good read, a failure keeps what was over, adds what is posted since, and shows no ended run as running", async () => {
  store.post(checkPost({ key: "over", ...question, waits: { run: "ticket", wait: "question/elsewhere/1" } }));
  const over = async () => (await state("notebook-940")).posts.filter((each: any) => each.over).map((each: any) => each.key);
  assert.deepEqual(await over(), ["over"]);
  assert.equal((await state("notebook-940")).specs[0].status, "running"); // Its own copy, older than the list's below.
  change("update workflow_runs set status = 'completed', ended_at = '2026-12-30T11:00:00.000Z'");
  assert.deepEqual(keys((await state()).past), ["notebook-940"]);
  change("alter table workflow_runs rename column detail to more");
  store.post(checkPost({ key: "new", ...question, spec: "941" }));
  const away = await state();
  assert.match(away.runnerProblem, /no such column: detail/);
  assert.deepEqual([await over(), keys(away.specs), keys(away.past)], [["over"], [], ["notebook-940"]]);
  const own = await state("notebook-940");
  assert.deepEqual([away.posts, Object.keys(away.saidAt), away.saidAt["notebook-940"].length], [[], ["notebook-940"], 2]); // It is over, so its posts come once it is open.
  assert.deepEqual([own.specs, own.past.map((each: any) => each.status)], [[], ["past"]]);
});

test("a past run that was opened keeps its tickets", async () => {
  const tickets = async () => (await state("notebook-940")).past[0].tickets.length;
  assert.deepEqual([await tickets(), (await state()).runnerProblem], [2, null]);
  change("alter table workflow_runs rename column detail to more");
  await state();
  assert.equal(await tickets(), 2);
});

test("each time T3 Code cannot be read is logged once for what is asked, also when the same is wrong again", async () => {
  assert.equal((await state()).runnerProblem, null);
  const before = log.length;
  for (let time = 0; time < 2; time += 1) {
    change("alter table workflow_runs rename column detail to more");
    await state(); await state();
    change("alter table workflow_runs rename column more to detail");
    assert.equal((await state()).runnerProblem, null);
  }
  assert.deepEqual(log.slice(before), Array(2).fill("T3 Code could not be read: no such column: detail"));
});

test("a spec without a name is none, and does not empty the list", async () => {
  assert.deepEqual((await (await fetch(`${url}/api/state?spec=`)).json() as any).past, []);
  assert.deepEqual(keys((await state()).past), ["notebook-940"]);
});

test("an error of Choreo's own that takes the place of another is logged too, and the page's text quotes neither", async () => {
  const chain = (specs: string) => change(`delete from workflow_runs where run_id = 'chain'; insert into workflow_runs (run_id, workflow, title, status, input_json, started_at) values ('chain', 'implement-specs', 'Specs', 'waiting', '{"specs":${specs}}', '2026-12-30T10:00:00Z')`);
  const before = log.length;
  for (const specs of ["5", "[null]"]) {
    chain(specs);
    assert.equal((await state()).runnerProblem, "What T3 Code says could not be understood, and Choreo's log says why");
  }
  assert.deepEqual(log.slice(before).map((each) => /^\w+/.exec(each)?.[0]), ["TypeError", "TypeError"]);
});

test("what is asked is logged again once it was answered in between, also when the answer was that it is gone", async () => {
  const thread = (id = "agent-1") => get(`/api/thread?thread=${id}`);
  const before = log.length;
  for (let time = 0; time < 2; time += 1) {
    change("alter table workflow_runs rename column detail to more");
    for (let again = 0; again < 2; again += 1) assert.equal((await thread("gone")).status, 503);
    change("alter table workflow_runs rename column more to detail");
    assert.equal((await thread("gone")).status, 404);
  }
  assert.equal(log.length - before, 2);
});

test("each delivery that fails in Choreo itself is logged, also with the same message", async () => {
  const before = log.length;
  mock.method(store, "changeReply", () => { throw new Error("no space left"); });
  try {
    for (const text of ["One", "Two"]) assert.equal((await send("/api/reply", { workspace: "notebook", spec: "940", text })).status, 200);
    for (let tries = 0; tries < 100 && log.length < before + 2; tries += 1) await new Promise((next) => setTimeout(next, 20));
  } finally { mock.restoreAll(); }
  assert.deepEqual(log.slice(before).map((each) => each.split("\n")[0]), Array(2).fill("Error: no space left"));
});

test("what goes wrong with a request in Choreo itself is logged once too, and is not told to the page", async () => {
  const before = log.length;
  mock.method(store, "artifact", () => { throw new TypeError("a secret"); });
  try {
    for (let time = 0; time < 2; time += 1) {
      const response = await fetch(`${url}/media/${"0".repeat(32)}`);
      assert.deepEqual([response.status, await response.json()], [500, { error: "Something went wrong in Choreo. Its log says what." }]);
    }
  } finally { mock.restoreAll(); }
  assert.deepEqual(log.slice(before).map((each) => each.split("\n")[0]), ["TypeError: a secret"]);
});
