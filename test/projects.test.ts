// Projects as rows of Choreo's own: made from runs once, beside a folder and a state that stay as they were.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { openProjects } from "../src/projects.ts";
import { checkPost, openStore } from "../src/store.ts";
import { makeOld, OLD_KEYS, serveOld } from "./old-choreo.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-projects-"));
const closing: (() => void)[] = [];
after(() => { for (const close of closing) close(); rmSync(root, { recursive: true, force: true }); });
let made = 0;
const fresh = () => join(root, String(made += 1));
const serve = async (at: string) => { const served = await serveOld(at); closing.push(served.close); return served; };
const started = async () => { const at = fresh(); const old = makeOld(at); return { at, ...old, ...await serve(at) }; };
const change = (t3: string, sql: string) => { const db = new DatabaseSync(join(t3, "statev2.sqlite")); db.exec(sql); db.close(); };
const seen = (more: object = {}) => ({ workspace: "notebook", spec: "940", title: "native", isTitleSure: true, leadThread: "first", startedAt: "2026-12-29T01:00:00.000Z", doneAt: null, ended: null, isDoneSure: true, ...more });

test("a folder of before gives the same state as before, and every spec that shows has one project", async () => {
  const { state } = await started();
  const before = JSON.parse(readFileSync(join(import.meta.dirname, "old-state.json"), "utf8"));
  const { projects, ...all } = await state();
  const without = (each: any[]) => each.map(({ project, ...rest }) => rest);
  assert.deepEqual({ ...all, posts: without(all.posts), replies: without(all.replies) }, before.all);
  for (const key of OLD_KEYS) { const { specs, past } = await state(key); assert.deepEqual({ specs, past }, before[key], key); }
  assert.deepEqual(projects.map((each: any) => [each.id, each.workspace, each.spec, each.title, each.leadThread, each.doneAt, each.ended]).sort(), [
    ["ecos-AVH-26", "ecos", "AVH-26", "beds", null, "2026-12-29T04:00:00.000Z", "cancelled"],
    ["notebook-939", "notebook", "939", "The menus", "other", "2026-12-29T03:00:00.000Z", "done"],
    ["notebook-940", "notebook", "940", "native", "second", null, null],
    ["notebook-950", "notebook", "950", "next", null, null, null],
    ["notebook-on:loose", "notebook", "on:loose", "Tickets started on their own", "second", "2026-12-29T05:00:00.000Z", "done"],
  ]);
  const of = (each: any[]) => each.map((one) => [one.title ?? one.text, one.project]).sort();
  assert.deepEqual([of(all.posts), of(all.replies)], [
    [["Above or below?", "notebook-939"], ["Early", "notebook-950"], ["On a spec with no run", null], ["Said before workspaces", "notebook-940"], ["Said in Ecos", "ecos-AVH-26"]],
    [["And these?", "notebook-on:loose"], ["Larger", "notebook-940"]],
  ]);
});

test("two servers over one folder make each project once, and a later run is the same project's", async () => {
  const { at, t3, state } = await started();
  const other = await serve(at);
  const ids = async () => (await Promise.all([state(), other.state()])).map(({ projects }) => projects.map((each: any) => each.id).sort());
  assert.deepEqual(await ids(), [[...OLD_KEYS].sort(), [...OLD_KEYS].sort()]);
  change(t3, `insert into workflow_runs values ('again', 'implement-spec', 'x', 'waiting', null, '{"spec":939,"branch":"menus","notify":"stranger"}', null, null, null, '2026-12-29T09:00:00.000Z', null)`);
  const { projects } = await state();
  const again = projects.filter((each: any) => each.spec === "939");
  assert.deepEqual(again.map((each: any) => [each.id, each.leadThread, each.doneAt, each.madeAt]), [["notebook-939", "stranger", null, "2026-12-29T01:00:00.000Z"]]);
});

test("what is posted, answered and replied keeps the project's id in its file, and an old file only once it changes", async () => {
  const { folder, store, url, state } = await started();
  const file = (key: string, workspace = "notebook") => { for (const name of readdirSync(join(folder, "posts"))) { const value = JSON.parse(readFileSync(join(folder, "posts", name), "utf8")); if (value.key === key && (value.workspace ?? value.project) === workspace) return value; } };
  await state();
  assert.equal(file("said").project, "notebook"); // What a workspace was called.
  store.post(checkPost({ key: "new", project: "notebook", spec: "940", kind: "message", title: "New" }));
  store.answer({ workspace: "notebook", key: "which" }, () => ({ choice: "Above", reason: "", by: "chat", at: "2026-12-29T10:00:00.000Z" }));
  assert.deepEqual(["new", "which"].map((key) => [file(key).workspace, file(key).project]), [["notebook", "notebook-940"], ["notebook", "notebook-939"]]);
  const send = (body: object) => fetch(`${url}/api/reply`, { method: "POST", headers: { origin: url, "content-type": "application/json" }, body: JSON.stringify({ id: "c".repeat(32), ...body }) });
  assert.equal((await send({ to: "said", workspace: "notebook", text: "Smaller" })).status, 200);
  const kept = () => JSON.parse(readFileSync(join(folder, "replies", `${"c".repeat(32)}.json`), "utf8"));
  for (let tries = 0; tries < 200 && kept().delivery === "sending"; tries += 1) await new Promise((next) => setTimeout(next, 20));
  assert.deepEqual([kept().workspace, kept().project, kept().delivery, kept().thread], ["notebook", "notebook-940", "sent", "second"]);
  assert.equal(store.find({ workspace: "notebook", key: "said" })!.workspace, "notebook");
});

test("a project without a run is stored and in the state, and its lead thread can be read", async () => {
  const { store, url, state } = await started();
  const thread = async (id: string) => (await fetch(`${url}/api/thread?thread=${id}`)).status;
  assert.equal(await thread("stranger"), 404);
  const project = store.projects.add({ workspace: "choreo", title: "An idea", leadThread: "stranger" });
  assert.notEqual(store.projects.add({ workspace: "choreo", title: "An idea" }).id, project.id);
  const { projects, specs, past } = await state();
  assert.deepEqual(projects.filter((each: any) => each.id === project.id), [{ ...project, spec: null, doneAt: null, ended: null }]);
  assert.ok(![...specs, ...past].some((each: any) => each.workspace === "choreo"));
  for (const id of ["stranger", "agent-1", "second", "older"]) assert.equal(await thread(id), 200, id);
});

test("when T3 Code is away from the start, every project shows from its own row", async () => {
  const { at, t3, state, close } = await started();
  await state();
  close();
  renameSync(t3, `${t3}-gone`);
  const again = await serve(at);
  const { runnerProblem, specs, past } = await again.state();
  assert.match(runnerProblem, /its database is not there/);
  const shown = (each: any) => [each.key, each.title, each.status, each.ended];
  assert.deepEqual([specs.map(shown).sort(), past.map(shown)], [
    [["notebook-940", "native", "unknown", ""], ["notebook-950", "next", "unknown", ""]],
    [["notebook-on:loose", "Tickets started on their own", "past", "done"], ["ecos-AVH-26", "beds", "past", "cancelled"], ["notebook-939", "The menus", "past", "done"]],
  ]);
  assert.deepEqual((await again.state("notebook-939")).past.map(shown), [["notebook-939", "The menus", "past", "done"]]);
  assert.deepEqual((await again.state("notebook-940")).specs.map((each: any) => each.coordinator?.threadId), ["second"]);
});

// --- The rows themselves

test("what GitHub has not said yet takes back neither a title nor that a project is done", () => {
  const projects = openProjects(join(root));
  const row = () => { const { title, doneAt, ended } = projects.ofSpec("notebook", "940")!; return [title, doneAt, ended]; };
  projects.learn([seen({ title: "native", isTitleSure: false, isDoneSure: false })]);
  assert.deepEqual(row(), ["native", null, null]);
  projects.learn([seen({ title: "The menus", doneAt: "2026-12-29T03:00:00.000Z", ended: "done" })]);
  projects.learn([seen({ title: "native", isTitleSure: false, isDoneSure: false })]);
  assert.deepEqual(row(), ["The menus", "2026-12-29T03:00:00.000Z", "done"]);
  projects.learn([seen({ title: "The menus again" })]);
  assert.deepEqual(row(), ["The menus again", null, null]);
});

test("the file is only the owner's, also one that was open to others", () => {
  const folder = fresh();
  const mode = () => statSync(join(folder, "choreo.sqlite")).mode & 0o777;
  openStore(folder).projects.add({ workspace: "choreo", title: "x" });
  assert.equal(mode(), 0o600);
  chmodSync(join(folder, "choreo.sqlite"), 0o644);
  assert.equal(openStore(folder).projects.all().length, 1);
  assert.equal(mode(), 0o600);
});

test("a newer Choreo adds to the tables and keeps the rows, and this one still reads them", () => {
  const folder = fresh();
  openStore(folder).projects.add({ workspace: "choreo", title: "Kept" });
  const next = (db: DatabaseSync) => { db.exec("create table notes (project text, text text); alter table projects add column more text"); };
  for (let time = 0; time < 2; time += 1) assert.deepEqual(openProjects(folder, [next]).all().map((each) => each.title), ["Kept"]);
  const old = openProjects(folder);
  old.add({ workspace: "choreo", title: "After" });
  assert.deepEqual(old.all().map((each) => each.title).sort(), ["After", "Kept"]);
  const failing = (db: DatabaseSync) => { db.exec("drop table projects"); throw new Error("half done"); };
  assert.throws(() => openProjects(folder, [next, failing]).all(), /half done/);
  assert.equal(openProjects(folder).all().length, 2);
});

test("many processes that open a new folder at once make its tables and a project once", async () => {
  const folder = fresh();
  openStore(folder);
  const code = `const { openStore } = await import(${JSON.stringify(join(import.meta.dirname, "../src/store.ts"))}); openStore(${JSON.stringify(folder)}).projects.learn([${JSON.stringify(seen())}]);`;
  const ended = await Promise.all(Array.from({ length: 8 }, () => new Promise<string>((done) => {
    let said = "";
    const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", code], { stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", (chunk) => { said += chunk; });
    child.once("close", (status) => done(`${status}${said}`));
  })));
  assert.deepEqual(ended, Array(8).fill("0"));
  assert.deepEqual(openStore(folder).projects.all().map((each) => each.id), ["notebook-940"]);
});
