// A project of the owner's that becomes the run which its lead thread starts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { openProjects } from "../src/projects.ts";
import { checkPost } from "../src/store.ts";
import { addThread } from "./fixture.ts";
import { makeOld, serveOld } from "./old-choreo.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-becoming-"));
const closing: (() => void)[] = [];
after(() => { for (const close of closing) close(); rmSync(root, { recursive: true, force: true }); });
let made = 0;
const fresh = () => join(root, String(made += 1));
const folder = () => { const at = fresh(); mkdirSync(at); return at; };
const started = async () => {
  const at = fresh();
  const { t3, folder } = makeOld(at);
  const served = await serveOld(at);
  closing.push(served.close);
  const db = new DatabaseSync(join(t3, "statev2.sqlite"), { timeout: 5000 });
  closing.push(() => db.close());
  addThread(db, "planner", { title: "Plans" });
  const run = (id: string, input: object, hour: number, workflow = "implement-spec", parent: string | null = null) =>
    db.prepare("insert into workflow_runs values (?, ?, 'x', 'waiting', null, ?, null, ?, null, ?, null)").run(id, workflow, JSON.stringify(input), parent, `2026-12-29T${hour}:00:00.000Z`);
  const end = (id: string, status = "completed") => db.prepare("update workflow_runs set status = ?, ended_at = '2026-12-29T20:00:00.000Z' where run_id = ?").run(status, id);
  await served.state();
  return { at, t3, folder, db, run, end, ...served };
};
const seen = (more: object = {}) => ({ workspace: "notebook", spec: "960", title: "Margins", isTitleSure: true, leadThread: "planner", startedAt: "2026-12-29T10:00:00.000Z", doneAt: null, ended: null, isDoneSure: true, ...more });
const idea = { workspace: "notebook", title: "", leadThread: "planner" };
const specsOf = (projects: { id: string; spec: string | null }[], ...ids: string[]) => ids.map((id) => projects.find((each) => each.id === id)?.spec);

test("the project whose lead thread starts a run becomes its spec's, with its id, its notes and its thread", async () => {
  const { store, state, run } = await started();
  const { id } = store.projects.add(idea);
  store.projects.saveNotes(id, "Think first", 0);
  assert.deepEqual((await state()).projects.filter((each: any) => each.id === id).map((each: any) => [each.spec, each.agent]), [[null, "works"]]);
  run("begun", { spec: 960, branch: "margins", notify: "planner" }, 10);
  store.post(checkPost({ key: "hello", workspace: "notebook", spec: "960", kind: "message", title: "It runs" }));
  const { projects, posts, specs } = await state();
  assert.deepEqual(projects.filter((each: any) => each.spec === "960" || each.leadThread === "planner").map((each: any) => [each.id, each.spec, each.leadThread, each.agent, each.news]), [[id, "960", "planner", null, null]]);
  assert.equal(store.projects.notes(id)?.text, "Think first");
  assert.ok(specs.some((each: any) => each.key === "notebook-960"));
  await state();
  assert.deepEqual((await state("notebook-960")).posts.map((each: any) => [each.key, each.project]), [["hello", id]]);
  assert.equal(posts.find((each: any) => each.key === "hello").project, id);
});

test("a title of the owner's stays, also where the page shows the spec, and any other gives way to the spec's once that is known", async () => {
  const { store, state, run } = await started();
  const { id } = store.projects.add({ ...idea, title: "My margins" });
  run("begun", { spec: 960, branch: "margins", notify: "planner" }, 10);
  const titles = async (only?: string) => { const all = await state(only); return [all.projects.find((each: any) => each.id === id).title, all.specs.find((each: any) => each.key === "notebook-960").title]; };
  assert.deepEqual([await titles(), await titles("notebook-960")], [["My margins", "My margins"], ["My margins", "My margins"]]);
  const { projects } = store;
  const other = projects.add({ ...idea, leadThread: null });
  projects.begin(other.id, "stranger", "What about beds?");
  const title = () => projects.byId(other.id)!.title;
  projects.learn([seen({ spec: "961", leadThread: "stranger", title: "beds", isTitleSure: false })], true);
  assert.equal(title(), "What about beds?");
  projects.learn([seen({ spec: "961", leadThread: "stranger", title: "The beds" })], true);
  assert.equal(title(), "The beds");
});

test("a project of the owner's can be given a title also with a spec, and one that Choreo made for a spec cannot", () => {
  const projects = openProjects(folder());
  const { id } = projects.add(idea);
  projects.learn([seen(), seen({ spec: "961", startedAt: "2026-12-29T11:00:00.000Z" })], true);
  assert.deepEqual([projects.rename(id, "Mine"), projects.rename("notebook-961", "Mine"), projects.rename("nobody", "Mine")], ["done", "refused", "missing"]);
  projects.learn([seen({ title: "Theirs" })], true);
  assert.equal(projects.byId(id)!.title, "Mine");
});

test("a second spec from the same thread gets a project of its own, also where both began before anyone looked", async () => {
  const { store, state, run, end } = await started();
  const { id } = store.projects.add(idea);
  run("one", { spec: 960, branch: "margins", notify: "planner" }, 10);
  run("two", { spec: 961, branch: "beds", notify: "planner" }, 11);
  await state("notebook-961"); // Of the second only, before the first is known.
  const both = async () => (await state()).projects.filter((each: any) => each.leadThread === "planner").map((each: any) => [each.id, each.spec]).sort();
  const expected = [[id, "960"], ["notebook-961", "961"]].sort();
  assert.deepEqual(await both(), expected);
  end("one");
  run("three", { spec: 962, branch: "more", notify: "planner" }, 12);
  assert.deepEqual(await both(), [...expected, ["notebook-962", "962"]].sort());
});

test("a chain of specs gives each its own project, and the first is there before its run begins", async () => {
  const { store, state, run, end } = await started();
  const { id } = store.projects.add(idea);
  const specs = [{ spec: 960, branch: "a" }, { spec: 961, branch: "b" }];
  run("both", { specs, notify: "planner" }, 10, "implement-specs");
  const now = async () => specsOf((await state()).projects, id, "notebook-960", "notebook-961");
  assert.deepEqual(await now(), ["960", undefined, "961"]);
  run("a", { ...specs[0], notify: "planner" }, 11, "implement-spec", "both");
  assert.deepEqual(await now(), ["960", undefined, "961"]);
  end("a");
  run("b", { ...specs[1], notify: "planner" }, 12, "implement-spec", "both");
  assert.deepEqual(await now(), ["960", undefined, "961"]);
  assert.equal(store.projects.byId("notebook-961")!.leadThread, "planner");
});

test("a chain that begins with a spec that has a project already leaves both as they are, and the next one has its own", async () => {
  const { store, state, run, end } = await started();
  const { id } = store.projects.add(idea);
  const specs = [{ spec: 939, branch: "menus" }, { spec: 961, branch: "b" }];
  const now = async () => specsOf((await state()).projects, id, "notebook-939", "notebook-961");
  run("both", { specs, notify: "planner" }, 10, "implement-specs");
  run("a", { ...specs[0], notify: "planner" }, 11, "implement-spec", "both");
  assert.deepEqual(await now(), [null, "939", "961"]);
  end("a");
  run("b", { ...specs[1], notify: "planner" }, 12, "implement-spec", "both");
  assert.deepEqual(await now(), [null, "939", "961"]);
});

test("a run that another thread takes over changes no project", async () => {
  const { at, t3, folder, store, state, run } = await started();
  const { id } = store.projects.add(idea);
  const follow = (thread: string, spec: string) => {
    const { status, stderr } = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../src/cli.ts"), "follow", spec, "--thread", thread], { env: { HOME: at, PATH: "/usr/bin:/bin", T3_FOLDER: t3, CHOREO_FOLDER: folder }, encoding: "utf8" });
    assert.equal(status, 0, stderr);
  };
  const kept = () => store.projects.all();
  const before = kept();
  follow("planner", "940"); // Which another thread started, and which has its project.
  await state();
  assert.deepEqual(kept(), before);
  run("begun", { spec: 960, branch: "margins", notify: "planner" }, 10);
  await state();
  const after = kept();
  assert.deepEqual(specsOf(after, id), ["960"]);
  follow("other", "960"); // It leads no project of the owner's.
  const { projects } = await state();
  assert.deepEqual(kept(), after);
  assert.equal(projects.find((each: any) => each.id === id).leadThread, "other"); // Who hears it now.
});

test("tickets that were started without a spec do not take the project", async () => {
  const { store, state, run } = await started();
  const { id } = store.projects.add(idea);
  run("ticket-alone", { ticket: 7, base: "small", notify: "planner" }, 10, "implement-ticket");
  assert.deepEqual(specsOf((await state()).projects, id, "notebook-on:small"), [null, "on:small"]);
  run("begun", { spec: 960, branch: "margins", notify: "planner" }, 11);
  assert.deepEqual(specsOf((await state()).projects, id, "notebook-on:small"), ["960", "on:small"]);
});

test("a project that was marked done goes on once its run begins, and is done when that ends", () => {
  const projects = openProjects(folder());
  const { id } = projects.add(idea);
  projects.markDone(id);
  const end = () => { const { doneAt, ended } = projects.byId(id)!; return [doneAt, ended]; };
  projects.learn([seen({ isDoneSure: false })], true);
  assert.deepEqual(end(), [null, null]);
  projects.learn([seen({ doneAt: "2026-12-29T20:00:00.000Z", ended: "cancelled" })], true);
  assert.deepEqual(end(), ["2026-12-29T20:00:00.000Z", "cancelled"]);
});

test("a project of the owner's, or one with notes, stays when its runs are gone, and is the spec's again when they are back", () => {
  const projects = openProjects(folder());
  const { id } = projects.add(idea);
  const all = [seen(), seen({ spec: "961" }), seen({ spec: "962" })];
  const now = () => projects.all().map((each) => [each.id, each.spec, each.isGone, each.leadThread]).sort();
  projects.learn(all, true);
  projects.saveNotes("notebook-961", "Beds", 0);
  const before = now();
  for (const left of [[seen({ spec: "970", leadThread: null })], []]) {
    projects.learn(left, true);
    const gone = now();
    assert.deepEqual(gone.filter(([each]) => each === id || each === "notebook-961"), [[id, null, false, "planner"], ["notebook-961", null, false, "planner"]].sort());
    assert.deepEqual(gone.find(([each]) => each === "notebook-962")![2], left.length > 0);
    projects.learn(all, true);
    assert.deepEqual(now().filter(([each]) => each !== "notebook-970"), before);
  }
});

test("a project whose spec is gone takes the next one that its thread starts, also where both are seen at once", () => {
  const projects = openProjects(folder());
  const { id } = projects.add(idea);
  projects.learn([seen()], true);
  projects.learn([seen({ spec: "961" })], true);
  assert.deepEqual(projects.all().map((each) => [each.id, each.spec]), [[id, "961"]]);
});

test("where the runs name no thread any more, the owner's project keeps its own", () => {
  const projects = openProjects(folder());
  const { id } = projects.add(idea);
  projects.learn([seen()], true);
  projects.learn([seen({ leadThread: null })], true);
  assert.equal(projects.byId(id)!.leadThread, "planner");
});

test("a thread whose start nobody heard of has its project before its run is looked at", async () => {
  const { at, store, state, url, db } = await started();
  const { id } = store.projects.add({ ...idea, leadThread: null });
  writeFileSync(join(at, "late"), "");
  await fetch(`${url}/api/project/message`, { method: "POST", headers: { origin: url, "content-type": "application/json" }, body: JSON.stringify({ id: "a".repeat(32), project: id, text: "Margins" }) });
  const thread = () => (db.prepare("select thread_id from orchestration_v2_projection_threads where thread_id like 'started-%'").get() as any)?.thread_id;
  for (let tries = 0; tries < 200 && !thread(); tries += 1) await new Promise((next) => setTimeout(next, 20));
  db.prepare("insert into workflow_runs values ('begun', 'implement-spec', 'x', 'waiting', null, ?, null, null, null, '2026-12-29T10:00:00.000Z', null)").run(JSON.stringify({ spec: 960, branch: "margins", notify: thread() }));
  assert.deepEqual(specsOf((await state()).projects, id, "notebook-960"), ["960", undefined]);
});
