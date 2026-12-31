// Choreo while T3 Code cannot be read: from the start, after an update that changed its database, and until it is back.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, before, test } from "node:test";
import { checkPost, openStore } from "../src/store.ts";
import { askingT3, t3Command, WAIT } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-away-"));
const folder = join(root, "t3");
const file = join(folder, "statev2.sqlite");
const store = openStore(join(root, "store"));
let server: ChildProcess;
let url = "";
let log = "";
const get = async (path: string) => { const response = await fetch(url + path); return { status: response.status, body: await response.json() as any }; };
const state = async (spec?: string) => (await get(`/api/state${spec ? `?spec=${spec}` : ""}`)).body;
const send = async (path: string, body: object) => {
  const response = await fetch(url + path, { method: "POST", headers: { origin: url, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any };
};
const later = () => new Promise((done) => setTimeout(done, 2050));
const change = (sql: string) => { const db = new DatabaseSync(file); db.exec(sql); db.close(); };
const keys = (specs: any[]) => specs.map((each) => each.key);
const question = { workspace: "notebook", spec: "940", kind: "question", title: "Above or below?", options: [{ label: "Above" }, { label: "Below" }], recommendation: "Above", why: "Fingers" };

before(async () => {
  store.post(checkPost({ key: "q", ...question, waits: { run: "ticket", wait: WAIT } }));
  store.post(checkPost({ key: "m", workspace: "ecos", spec: "AVH-26", kind: "message", title: "Said" }));
  const gh = join(root, "gh");
  writeFileSync(gh, `#!/bin/sh\necho '{"data":{}}'\n`);
  chmodSync(gh, 0o755);
  server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../src/server.ts")], {
    env: { HOME: root, PATH: "/usr/bin:/bin", PORT: "0", T3_FOLDER: folder, CHOREO_FOLDER: store.folder, T3_CLI: t3Command(root), GH_CLI: gh }, stdio: ["ignore", "pipe", "pipe"] });
  server.stderr!.on("data", (chunk) => { log += chunk; });
  url = await new Promise<string>((done, failed) => { server.stdout!.once("data", (chunk) => done(String(chunk).trim().split(" ").at(-1)!)); server.once("exit", () => failed(new Error("the server stopped"))); });
});
after(() => { server.kill(); rmSync(root, { recursive: true, force: true }); });

// A test that fails leaves nothing renamed for the next one.
afterEach(() => {
  if (!existsSync(file)) return;
  const db = new DatabaseSync(file);
  if (db.prepare("select 1 from pragma_table_info('workflow_runs') where name = 'more'").get()) db.exec("alter table workflow_runs rename column more to detail");
  db.close();
});

test("without T3 Code's database the server starts, and shows what was posted and what is wrong", async () => {
  const { runnerProblem, posts, specs, past } = await state();
  assert.equal(runnerProblem, "T3 Code could not be read: its database is not there");
  assert.deepEqual(posts.map((each: any) => [each.key, each.over]).sort(), [["m", false], ["q", false]]);
  assert.deepEqual([keys(specs), keys(past).sort()], [[], ["ecos-AVH-26", "notebook-940"]]);
  assert.deepEqual(keys((await state("notebook-940")).past), ["notebook-940"]);
  assert.deepEqual(keys((await state("notebook-1")).past), []);
  for (const path of ["/api/timeline?spec=notebook-940", "/api/activity?spec=notebook-940", "/api/thread?thread=agent-1", "/api/step?thread=agent-1&item=x"])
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
  await later();
  const { runnerProblem, specs, environmentId } = await state();
  assert.deepEqual([runnerProblem, keys(specs), environmentId], [null, ["notebook-940"], "env"]);
});

test("after a change it cannot read, the runs stay as they were beside what is wrong, and another file in its place is read", async () => {
  const other = askingT3(join(root, "other"));
  other.exec("update workflow_runs set title = 'x'; delete from workflow_runs where run_id = 'ticket'");
  other.close();
  change("alter table workflow_steps rename column kind to sort");
  await later();
  const changed = await state();
  assert.match(changed.runnerProblem, /^T3 Code could not be read: no such column: kind/);
  assert.deepEqual([keys(changed.specs), changed.specs[0].tickets.map((each: any) => each.runs), changed.posts.length], [["notebook-940"], [1, 0], 2]);
  renameSync(join(root, "other/statev2.sqlite"), file);
  await later();
  const { runnerProblem, specs } = await state();
  assert.deepEqual([runnerProblem, specs[0].tickets.map((each: any) => each.runs)], [null, [0, 0]]);
});

test("after a good read, a failure keeps what was over, adds what is posted since, and shows no ended run as running", async () => {
  store.post(checkPost({ key: "over", ...question, waits: { run: "ticket", wait: "question/elsewhere/1" } }));
  const over = async () => (await state()).posts.filter((each: any) => each.over).map((each: any) => each.key);
  await later();
  assert.deepEqual(await over(), ["over"]);
  assert.equal((await state("notebook-940")).specs[0].status, "running"); // Its own copy, older than the list's below.
  change("update workflow_runs set status = 'completed', ended_at = '2026-12-30T11:00:00.000Z'");
  await later();
  assert.deepEqual(keys((await state()).past), ["notebook-940"]);
  change("alter table workflow_runs rename column detail to more");
  store.post(checkPost({ key: "new", ...question, spec: "941" }));
  await later();
  const away = await state();
  assert.match(away.runnerProblem, /no such column: detail/);
  assert.deepEqual([await over(), keys(away.specs), keys(away.past)], [["over"], [], ["notebook-941", "ecos-AVH-26", "notebook-940"]]);
  assert.deepEqual(keys((await state("notebook-941")).past), ["notebook-941"]);
  const own = await state("notebook-940");
  assert.deepEqual([own.specs, own.past.map((each: any) => each.status)], [[], ["past"]]);
});

test("a past run that was opened keeps its tickets", async () => {
  await later();
  const tickets = async () => (await state("notebook-940")).past[0].tickets.length;
  assert.deepEqual([await tickets(), (await state()).runnerProblem], [2, null]);
  change("alter table workflow_runs rename column detail to more");
  await later();
  await state();
  assert.equal(await tickets(), 2);
});

test("each time T3 Code cannot be read is logged once for what is asked, also when the same is wrong again", async () => {
  await later();
  assert.equal((await state()).runnerProblem, null);
  const before = log.length;
  for (let time = 0; time < 2; time += 1) {
    change("alter table workflow_runs rename column detail to more");
    await later(); await state(); await later(); await state();
    change("alter table workflow_runs rename column more to detail");
    await later();
    assert.equal((await state()).runnerProblem, null);
  }
  assert.deepEqual(log.slice(before).split("\n").filter(Boolean), Array(2).fill("T3 Code could not be read: no such column: detail"));
});

test("a spec without a name is none, and does not empty the list", async () => {
  await later();
  assert.deepEqual((await (await fetch(`${url}/api/state?spec=`)).json() as any).past, []);
  assert.deepEqual(keys((await state()).past), ["notebook-940"]);
});

test("an error of Choreo's own that takes the place of another is logged too, and the page's text quotes neither", async () => {
  const chain = (specs: string) => change(`delete from workflow_runs where run_id = 'chain'; insert into workflow_runs (run_id, workflow, title, status, input_json, started_at) values ('chain', 'implement-specs', 'Specs', 'waiting', '{"specs":${specs}}', '2026-12-30T10:00:00Z')`);
  const before = log.length;
  for (const specs of ["5", "[null]"]) {
    chain(specs);
    await later();
    assert.equal((await state()).runnerProblem, "What T3 Code says could not be understood, and Choreo's log says why");
  }
  change("delete from workflow_runs where run_id = 'chain'");
  assert.equal(log.slice(before).match(/^TypeError/gm)?.length, 2);
});
