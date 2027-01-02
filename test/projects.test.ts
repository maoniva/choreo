// Projects as rows of Choreo's own: made from runs once, beside a folder and a state that stay as they were.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { openProjects } from "../src/projects.ts";
import { checkPost, openStore } from "../src/store.ts";
import { makeOld, OLD_KEYS, oldState, serveOld } from "./old-choreo.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-projects-"));
const closing: (() => void)[] = [];
after(() => { for (const close of closing) close(); rmSync(root, { recursive: true, force: true }); });
let made = 0;
const fresh = () => join(root, String(made += 1));
const serve = async (at: string, keepUpMs?: number, menus?: string) => { const served = await serveOld(at, keepUpMs, undefined, menus); closing.push(served.close); return served; };
const started = async () => { const at = fresh(); const old = makeOld(at); return { at, ...old, ...await serve(at) }; };
const away = (t3: string) => renameSync(t3, `${t3}-gone`);
const change = (t3: string, sql: string) => { const db = new DatabaseSync(join(t3, "statev2.sqlite")); db.exec(sql); db.close(); };
const seen = (more: object = {}) => ({ workspace: "notebook", spec: "940", title: "native", isTitleSure: true, leadThread: "first", startedAt: "2026-12-29T01:00:00.000Z", doneAt: null, ended: null, isDoneSure: true, ...more });

// Which the state did not have before.
const withoutActivity = (specs: any[]) => specs.map(({ activeAt, ...rest }) => { assert.match(activeAt, /^2026-12-29T/); return rest; });

test("a folder of before gives the same state as before, and every spec that shows has one project", async () => {
  const { state } = await started();
  const before = oldState();
  const { projects, messages, projectsProblem, saidAt, ...all } = await state();
  for (const each of ["specs", "past"]) all[each] = withoutActivity(all[each]);
  assert.deepEqual([projectsProblem, messages], [null, []]);
  const without = (each: any[]) => each.map(({ project, ...rest }) => rest);
  const isIn = (specs: any[]) => ({ workspace, spec }: any) => specs.some((each) => each.key === `${workspace}-${spec}`);
  const goesOn = isIn(before.all.specs);
  assert.deepEqual({ ...all, posts: without(all.posts), replies: without(all.replies) }, { ...before.all, posts: before.all.posts.filter(goesOn), replies: before.all.replies.filter(goesOn) });
  assert.deepEqual(saidAt, { "ecos-AVH-26": ["2026-12-29T06:00:00.000Z"], "notebook-939": ["2026-12-29T03:00:00.000Z"], "notebook-on:loose": [] });
  // What is said on a spec that is over, or in no run, comes with that spec.
  const opened: { posts: any[]; replies: any[] } = { posts: [], replies: [] };
  for (const key of [...OLD_KEYS, "notebook-7"]) {
    const { specs, past, posts, replies } = await state(key);
    if (before[key]) assert.deepEqual({ specs: withoutActivity(specs), past: withoutActivity(past) }, before[key], key);
    const isOf = isIn([{ key }]);
    assert.deepEqual([without(posts), without(replies)], [before.all.posts.filter(isOf), before.all.replies.filter(isOf)], key);
    opened.posts.push(...posts); opened.replies.push(...replies);
  }
  assert.deepEqual(projects.map((each: any) => [each.id, each.workspace, each.spec, each.title, each.leadThread, each.doneAt, each.ended]).sort(), [
    ["ecos-AVH-26", "ecos", "AVH-26", "beds", null, "2026-12-29T04:00:00.000Z", "cancelled"],
    ["notebook-939", "notebook", "939", "The menus", "other", "2026-12-29T03:00:00.000Z", "done"],
    ["notebook-940", "notebook", "940", "native", "second", null, null],
    ["notebook-950", "notebook", "950", "next", null, null, null],
    ["notebook-on:loose", "notebook", "on:loose", "Tickets started on their own", "second", "2026-12-29T05:00:00.000Z", "done"],
  ]);
  const of = (each: any[]) => each.map((one) => [one.title ?? one.text, one.project]).sort();
  assert.deepEqual([of(opened.posts), of(opened.replies)], [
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

test("a project without a spec is stored and in the state, and its lead thread can be read", async () => {
  const { store, url, state } = await started();
  const thread = async (id: string) => (await fetch(`${url}/api/thread?thread=${id}`)).status;
  assert.equal(await thread("stranger"), 404);
  const project = store.projects.add({ workspace: "choreo", title: "An idea", leadThread: "stranger" });
  assert.notEqual(store.projects.add({ workspace: "choreo", title: "An idea" }).id, project.id);
  const { projects, specs, past } = await state();
  assert.deepEqual(projects.filter((each: any) => each.id === project.id), [{ ...project, spec: null, doneAt: null, ended: null, seenAt: null, isGone: false, agent: "works", news: null, activeAt: project.madeAt }]);
  assert.ok(![...specs, ...past].some((each: any) => each.workspace === "choreo"));
  for (const id of ["stranger", "agent-1", "second", "older"]) assert.equal(await thread(id), 200, id);
});

test("when T3 Code is away from the start, every project shows from its own row", async () => {
  const { at, t3, state, close } = await started();
  await state();
  close();
  away(t3);
  const again = await serve(at);
  const { runnerProblem, specs, past } = await again.state();
  assert.match(runnerProblem, /its database is not there/);
  const shown = (each: any) => [each.key, each.title, each.status, each.ended];
  assert.deepEqual([specs.map(shown).sort(), past.map(shown)], [
    [["notebook-940", "native", "unknown", ""], ["notebook-950", "next", "unknown", ""]],
    [["notebook-on:loose", "Tickets started on their own", "past", "done"], ["ecos-AVH-26", "beds", "past", "cancelled"], ["notebook-939", "The menus", "past", "done"]],
  ]);
  assert.deepEqual((await again.state("notebook-939")).past.map(shown), [["notebook-939", "The menus", "past", "done"]]);
  assert.deepEqual((await again.state("notebook-940")).specs.map((each: any) => each.leadThread?.threadId), ["second"]);
});

test("the owner's title of a spec shows also while T3 Code is away, and clearing it then brings back the issue's", async () => {
  const { at, t3, store, state, close } = await started();
  const titles = async ({ state }: { state: (only?: string) => Promise<any> }) => {
    const { specs, past } = await state();
    return ["notebook-940", "notebook-939"].map((key) => [...specs, ...past].find((each: any) => each.key === key).title);
  };
  await state();
  for (const id of ["notebook-940", "notebook-939"]) assert.equal(store.projects.rename(id, `Mine ${id}`), "done");
  close();
  away(t3);
  const again = await serve(at);
  assert.deepEqual(await titles(again), ["Mine notebook-940", "Mine notebook-939"]);
  await fetch(`${again.url}/api/project/rename`, { method: "POST", headers: { origin: again.url, "content-type": "application/json" }, body: JSON.stringify({ id: "notebook-939", title: "" }) });
  assert.deepEqual(await titles(again), ["Mine notebook-940", "The menus"]);
});

test("while T3 Code is away and GitHub is not, clearing a title brings back the issue's as GitHub now has it", async () => {
  const { at, t3, store, state, close } = await started();
  await state();
  for (const id of ["notebook-939", "notebook-940"]) store.projects.rename(id, "Mine");
  store.projects.learn([seen({ title: "Known before" })]);
  close();
  away(t3);
  const again = await serve(at, undefined, "Renamed issue"); // From the start, since the title of a closed issue is read once an hour.
  const titles = async (id: string) => {
    const { projects, specs, past } = await again.state();
    const row = projects.find((each: any) => each.id === id);
    return [[...specs, ...past].find((each: any) => each.key === id).title, row.title, row.specTitle];
  };
  for (let tries = 0; tries < 200 && (await titles("notebook-939"))[2] !== "Renamed issue"; tries += 1) await new Promise((next) => setTimeout(next, 50));
  assert.deepEqual([await titles("notebook-939"), await titles("notebook-940")], [["Mine", "Mine", "Renamed issue"], ["Mine", "Mine", "Known before"]]);
  for (const id of ["notebook-939", "notebook-940"]) again.store.projects.rename(id, "");
  assert.deepEqual([await titles("notebook-939"), await titles("notebook-940")], [Array(3).fill("Renamed issue"), Array(3).fill("Known before")]);
});

test("while GitHub says nothing, a spec keeps the title that its issue had, also once the owner's is cleared", async () => {
  const { store, state } = await started();
  await state();
  // As GitHub said it once, before a restart.
  store.projects.learn([seen({ title: "The margins" })]);
  store.projects.rename("notebook-940", "Mine");
  const title = async () => (await state("notebook-940")).specs[0].title;
  assert.equal(await title(), "Mine");
  store.projects.rename("notebook-940", "");
  assert.equal(await title(), "The margins");
});

test("a spec that has left the runs does not come back as one whose state is not known", async () => {
  const { at, t3, state, close } = await started();
  const run = (id: string, workflow: string, input: string, hour: number) => change(t3, `insert into workflow_runs values ('${id}', '${workflow}', 'x', 'waiting', null, '${input}', null, null, null, '2026-12-29T1${hour}:00:00.000Z', null)`);
  run("early", "implement-ticket", '{"ticket":6,"base":"later"}', 0);
  await state();
  change(t3, "update workflow_runs set status = 'cancelled', ended_at = '2026-12-29T09:00:00.000Z' where run_id = 'chain'");
  run("over", "implement-spec", '{"spec":960,"branch":"later"}', 1);
  await state("notebook-940"); // Of one spec only, which says nothing of the others.
  const goneIds = async () => (await state("notebook-940")).projects.filter((each: any) => each.isGone).map((each: any) => each.id).sort();
  assert.deepEqual(await goneIds(), []);
  const keys = ({ specs, past }: any) => [...specs, ...past].map((each: any) => each.key).sort();
  const before = keys(await state());
  assert.deepEqual([before.includes("notebook-950"), before.includes("notebook-on:later"), before.includes("notebook-960")], [false, false, true]);
  assert.deepEqual(await goneIds(), ["notebook-950", "notebook-on:later"]);
  away(t3);
  assert.deepEqual(keys(await state()), before);
  close();
  const again = await serve(at);
  assert.deepEqual(keys(await again.state()), before);
  renameSync(`${t3}-gone`, t3);
  run("at-last", "implement-spec", '{"spec":950,"branch":"next"}', 2);
  assert.deepEqual((await again.state()).projects.filter((each: any) => each.spec === "950").map((each: any) => each.isGone), [false]);
});

test("the projects follow the runs also while no page is open", async () => {
  const at = fresh();
  const { t3, folder } = makeOld(at);
  const { close } = await serve(at, 50);
  const rows = openProjects(folder);
  const until = async (is: () => boolean) => { for (let tries = 0; tries < 200 && !is(); tries += 1) await new Promise((next) => setTimeout(next, 20)); assert.ok(is()); };
  await until(() => rows.ofSpec("notebook", "940") !== null);
  change(t3, `insert into workflow_runs values ('new', 'implement-spec', 'x', 'completed', null, '{"spec":970,"branch":"b"}', null, null, null, '2026-12-29T10:00:00.000Z', '2026-12-29T11:00:00.000Z')`);
  change(t3, "update workflow_runs set status = 'completed', ended_at = '2026-12-29T12:00:00.000Z' where run_id in ('chain', 'live', 'ticket')");
  await until(() => rows.ofSpec("notebook", "970")?.ended === "done" && rows.ofSpec("notebook", "940")?.ended === "done");
  close();
  away(t3);
  const { specs, past } = await (await serve(at)).state();
  assert.deepEqual([specs, past.slice(0, 2).map((each: any) => [each.key, each.ended])], [[], [["notebook-940", "done"], ["notebook-970", "done"]]]);
});

test("while the projects' file cannot be read, all that needs only its own file goes on, and the state says what is wrong", async () => {
  const at = fresh();
  const { folder, t3 } = makeOld(at);
  writeFileSync(join(folder, "choreo.sqlite"), "no database at all, but text that is long enough to be looked at as one".repeat(20));
  const { store, url, state } = await serve(at);
  const before = oldState(false).all;
  const now = await state();
  assert.match(now.projectsProblem, /^The projects could not be read: .*not a database/);
  assert.deepEqual([now.runnerProblem, now.projects, withoutActivity(now.specs), withoutActivity(now.past)], [null, [], before.specs, before.past]);
  assert.deepEqual([now.posts, now.replies].map((all) => all.map((each: any) => [each.key ?? each.text, each.project])), [[["file", null], ["said", null]], [["Larger", null]]]);
  store.post(checkPost({ key: "new", workspace: "notebook", spec: "940", kind: "message", title: "New" }));
  assert.equal(store.find({ workspace: "notebook", key: "new" })!.project, null);
  assert.ok(store.answer({ workspace: "notebook", key: "which" }, () => ({ choice: "Above", reason: "", by: "chat", at: "2026-12-29T10:00:00.000Z" })));
  assert.equal(store.reply({ to: null, workspace: "notebook", spec: "940", text: "x" }).project, null);
  assert.equal((await fetch(`${url}/api/thread?thread=second`)).status, 200);
  away(t3);
  const last = await state();
  assert.match(last.runnerProblem, /its database is not there/);
  assert.deepEqual([last.posts.map((each: any) => each.key), last.specs.map((each: any) => each.key)], [["new", "file", "said"], before.specs.map((each: any) => each.key)]);
});

test("once the projects' file can be read again it is, without a restart", async () => {
  const folder = fresh();
  const { projects } = openStore(folder);
  const file = join(folder, "choreo.sqlite");
  writeFileSync(file, "no database at all".repeat(100));
  assert.deepEqual([projects.all(), projects.ofSpec("notebook", "940")], [[], null]);
  assert.match(projects.problem()!, /not a database/);
  rmSync(file);
  for (let tries = 0; tries < 200 && projects.problem() !== null; tries += 1) { await new Promise((next) => setTimeout(next, 50)); projects.all(); }
  projects.learn([seen()]);
  assert.deepEqual([projects.problem(), projects.all().length], [null, 1]);
});

test("a T3 Code without any run marks no project as gone, and they show once it is away", async () => {
  const { at, t3, state, close } = await started();
  await state();
  change(t3, "delete from workflow_runs");
  assert.ok((await state()).projects.every((each: any) => !each.isGone));
  close();
  away(t3);
  const { specs, past } = await (await serve(at)).state();
  assert.deepEqual([...specs, ...past].map((each: any) => each.key).sort(), [...OLD_KEYS].sort());
});

test("while another process keeps the file from being written, what is in it is still read", () => {
  const folder = fresh();
  const { projects } = openStore(folder);
  projects.learn([seen()]);
  const other = new DatabaseSync(join(folder, "choreo.sqlite"));
  other.exec("begin immediate");
  assert.throws(() => projects.learn([seen({ title: "New" })]), /locked/);
  assert.deepEqual([projects.all().map((each) => each.title), projects.ofSpec("notebook", "940")?.id], [["native"], "notebook-940"]);
  assert.match(projects.problem()!, /^The projects could not be kept up to date: .*locked/);
  other.exec("rollback"); // Now it keeps it from being read too, which is not waited for as long.
  other.exec("begin exclusive");
  const from = Date.now();
  assert.deepEqual(projects.all(), []);
  assert.ok(Date.now() - from < 900);
  other.close();
});

// --- The rows themselves

test("what GitHub has not said yet takes back neither a title nor that a project is done", () => {
  const projects = openProjects(join(root));
  const row = () => { const { title, doneAt, ended } = projects.ofSpec("notebook", "940")!; return [title, doneAt, ended]; };
  projects.learn([seen({ title: "native", isTitleSure: false, isDoneSure: false })]);
  assert.deepEqual(row(), ["native", null, null]);
  projects.learn([seen({ title: "The menus", doneAt: "2026-12-29T03:00:00.000Z", ended: "done" })]);
  projects.learn([seen({ title: "native", isTitleSure: false, isDoneSure: false })]);
  projects.learn([seen({ isTitleSure: false, isDoneSure: false, doneAt: "2026-12-29T03:00:00.000Z", ended: "stopped" })]);
  assert.deepEqual(row(), ["The menus", "2026-12-29T03:00:00.000Z", "done"]);
  projects.learn([seen({ isTitleSure: false, isDoneSure: false, doneAt: "2026-12-29T04:00:00.000Z", ended: "cancelled" })]);
  assert.deepEqual(row(), ["The menus", "2026-12-29T04:00:00.000Z", "cancelled"]); // A later run has ended since.
  projects.learn([seen({ title: "The menus again" })]);
  assert.deepEqual(row(), ["The menus again", null, null]);
});

test("what the runs say is kept as a whole or not at all", () => {
  const folder = fresh();
  const { projects } = openStore(folder);
  projects.learn([seen()]);
  const other = new DatabaseSync(join(folder, "choreo.sqlite"));
  other.exec("create trigger refuse before insert on projects when new.spec = '941' begin select raise(abort, 'refused'); end");
  const both = [seen({ title: "New" }), seen({ spec: "941" })];
  assert.throws(() => projects.learn(both), /refused/);
  other.exec("drop trigger refuse");
  other.close();
  assert.deepEqual(openProjects(folder).all().map((each) => each.title), ["native"]);
  openProjects(folder).learn(both);
  assert.deepEqual(openProjects(folder).all().map((each) => each.title), ["New", "native"]);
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
  const next = (db: DatabaseSync) => { db.exec("create table later (project text, text text); alter table projects add column more text"); };
  for (let time = 0; time < 2; time += 1) assert.deepEqual(openProjects(folder, [next]).all().map((each) => each.title), ["Kept"]);
  const old = openProjects(folder);
  old.add({ workspace: "choreo", title: "After" });
  assert.deepEqual(old.all().map((each) => each.title).sort(), ["After", "Kept"]);
  const failing = (db: DatabaseSync) => { db.exec("drop table projects"); throw new Error("half done"); };
  assert.throws(() => openProjects(folder, [next, failing]).add({ workspace: "choreo", title: "x" }), /half done/);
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

test("with the posts of a spec come the one that a reply on it names, and the older question that has the key of one of its own", async () => {
  const { store, state } = await started();
  const question = { key: "same", kind: "question", title: "Which?", options: [{ label: "A" }, { label: "B" }], recommendation: "A", why: "x" };
  store.post(checkPost({ ...question, workspace: "ecos", spec: "AVH-26" }), new Date("2026-12-29T10:00:00.000Z"));
  store.post(checkPost({ ...question, workspace: "notebook", spec: "940" }), new Date("2026-12-29T11:00:00.000Z"));
  store.post(checkPost({ key: "moved", workspace: "notebook", spec: "939", kind: "message", title: "Moved" }), new Date("2026-12-29T09:00:00.000Z"));
  store.reply({ to: "moved", workspace: "notebook", spec: "940", text: "Why?" });
  const named = async (spec?: string) => (await state(spec)).posts.map((each: any) => `${each.workspace} ${each.key}`);
  assert.deepEqual(await named("notebook-940"), ["notebook same", "ecos same", "notebook moved", "notebook said"]);
  assert.deepEqual(await named(), ["notebook same", "ecos same", "notebook moved", "notebook file", "notebook said"]);
});
