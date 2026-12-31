// What the owner writes in a project: the first message starts its lead thread, once, and those after it go into that.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, beforeEach, test } from "node:test";
import { firstMessage } from "../src/messages.ts";
import { openProjects } from "../src/projects.ts";
import { makeOld, serveOld } from "./old-choreo.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-messages-"));
makeOld(root);
const FLAGS = ["hold", "die", "refuse", "lost", "closed", "late"] as const;
const callsFile = join(root, "calls");
const calls = () => (existsSync(callsFile) ? readFileSync(callsFile, "utf8") : "");
const starts = () => calls().split("thread\nstart\n").length - 1;
const flag = (name: (typeof FLAGS)[number]) => writeFileSync(join(root, name), "");
const unflag = (name: (typeof FLAGS)[number]) => rmSync(join(root, name), { force: true });
let served: Awaited<ReturnType<typeof serveOld>>;
before(async () => { served = await serveOld(root); await served.state(); });
after(() => { served.close(); rmSync(root, { recursive: true, force: true }); });
beforeEach(() => { rmSync(callsFile, { force: true }); FLAGS.forEach(unflag); });

let made = 0;
const newId = () => (made += 1).toString(16).padStart(32, "0");
const project = (title = "") => served.store.projects.add({ workspace: "choreo", title }).id;
const now = (id: string) => served.store.projects.byId(id)!;
const ask = async (what: string, body: object, { url } = served) => {
  const answer = await fetch(`${url}/api/project/${what}`, { method: "POST", headers: { origin: url, "content-type": "application/json" }, body: JSON.stringify(body) });
  return [answer.status, ((await answer.json()) as { error?: string }).error];
};
const OK = [200, undefined];
const unsent = async (of: string, from = served): Promise<any[]> => (await from.state()).messages.filter((each: any) => each.project === of);
const until = async <A>(look: () => A | Promise<A>): Promise<NonNullable<A>> => {
  for (let tries = 0; tries < 200; tries += 1) { const found = await look(); if (found) return found; await new Promise((next) => setTimeout(next, 25)); }
  throw new Error("it did not come");
};
const begun = (id: string) => until(() => now(id).leadThread);
const ended = (id: string, delivery: string) => until(async () => (await unsent(id)).find((each) => each.delivery === delivery));
const sql = (work: (db: DatabaseSync) => void) => { const db = new DatabaseSync(join(root, "store/choreo.sqlite"), { timeout: 2000 }); work(db); db.close(); };

test("the first message starts a thread in the workspace's folder, with the owner's words first and then what the agent has to know", async () => {
  const id = project();
  const text = "/grill-with-docs A margin for notes\n\n  It's $(touch /tmp/x) `id` \"fine\"";
  assert.deepEqual(await ask("message", { id: newId(), project: id, text }), OK);
  const thread = await begun(id);
  const [args, message] = calls().split("\n-\n");
  assert.deepEqual(args!.split("\n"), ["thread", "start", "--json", join(homedir(), "code/choreo")]);
  assert.ok(message!.startsWith(`${text}\n\n`));
  const more = message!.slice(text.length);
  assert.match(more, new RegExp(`project ${id}`));
  assert.match(more, new RegExp(`choreo notes ${id}`));
  assert.match(more, /`choreo` skill/);
  assert.deepEqual(await unsent(id), []);
  assert.equal((await fetch(`${served.url}/api/thread?thread=${thread}`)).status, 200);
  assert.deepEqual([now(id).title, now(id).titleFrom], ["/grill-with-docs A margin for notes", "message"]);
});

test("a title that the owner gave stays, and one from the message is a single line of at most 200 characters", async () => {
  const [own, long, renamed] = [project(), project(), project()];
  await ask("rename", { id: own, title: "Mine" });
  for (const [id, text] of [[own, "Theirs"], [long, `${"😀".repeat(150)}\nmore`], [renamed, "A  first\tline"]] as const) { assert.deepEqual(await ask("message", { id: newId(), project: id, text }), OK); await begun(id); }
  assert.deepEqual([now(own).title, now(own).titleFrom], ["Mine", "owner"]);
  assert.equal(now(long).title, "😀".repeat(100));
  assert.equal(now(renamed).title, "A first line");
  await ask("rename", { id: renamed, title: "Mine too" });
  assert.deepEqual([now(renamed).title, now(renamed).titleFrom], ["Mine too", "owner"]);
});

test("the same message twice at once and once more later starts one thread, and another one meanwhile is refused", async () => {
  const id = project();
  const message = { id: newId(), project: id, text: "Do it" };
  flag("hold");
  assert.deepEqual(await Promise.all([ask("message", message), ask("message", message)]), [OK, OK]);
  assert.deepEqual((await unsent(id)).map((each) => [each.text, each.delivery]), [["Do it", "sending"]]);
  assert.deepEqual(await ask("message", { ...message, id: newId() }), [409, "The first message is still on its way."]);
  assert.deepEqual(await ask("message-again", { id: message.id }), [409, "This is still being sent."]);
  assert.deepEqual(await ask("delete", { id }), [409, "The first message is on its way, so this project cannot be deleted."]);
  unflag("hold");
  await begun(id);
  assert.deepEqual(await ask("message", message), OK);
  assert.deepEqual(await ask("message-again", { id: message.id }), [409, "There is nothing to send again."]);
  assert.equal(starts(), 1);
  assert.equal(calls().split("Do it").length, 2);
});

test("when T3 Code refuses, the page is told why and has the text, and it can go again or be deleted", async () => {
  const id = project();
  flag("refuse");
  const message = { id: newId(), project: id, text: "Do it" };
  await ask("message", message);
  const failed = await ended(id, "failed");
  assert.deepEqual([failed.text, failed.problem], ["Do it", "T3 Code takes no work now"]);
  unflag("refuse");
  assert.deepEqual(await ask("message-again", { id: message.id }), OK);
  await begun(id);
  assert.deepEqual(await unsent(id), []);
  const other = project();
  flag("refuse");
  await ask("message", { id: newId(), project: other, text: "Never mind" });
  await ended(other, "failed");
  assert.deepEqual(await ask("delete", { id: other }), OK);
  assert.deepEqual(await unsent(other), []);
});

test("another first message after one that was refused starts the thread and gives the title", async () => {
  const id = project();
  flag("refuse");
  await ask("message", { id: newId(), project: id, text: "First try" });
  await ended(id, "failed");
  unflag("refuse");
  await ask("message", { id: newId(), project: id, text: "Second try" });
  await begun(id);
  assert.equal(now(id).title, "Second try");
  assert.deepEqual((await unsent(id)).map((each) => each.text), ["First try"]);
});

test("a command that was cut off after it had started the thread leaves that one thread", async () => {
  const id = project();
  flag("lost");
  const message = { id: newId(), project: id, text: "Do it" };
  await ask("message", message);
  await begun(id);
  assert.deepEqual(await unsent(id), []);
  assert.deepEqual(await ask("message", message), OK);
  assert.equal(starts(), 1);
});

test("a command that was cut off before it had started one may have, and sending again starts it", async () => {
  const id = project();
  flag("die");
  const message = { id: newId(), project: id, text: "Do it" };
  await ask("message", message);
  await ended(id, "unsure");
  assert.deepEqual(await ask("delete", { id }), [409, "The first message is on its way, so this project cannot be deleted."]);
  assert.deepEqual(await ask("message", { ...message, id: newId() }), [409, "The first message may have arrived. Send that again first."]);
  const t3 = join(root, "t3/statev2.sqlite");
  unflag("die");
  renameSync(t3, `${t3}-away`); // Then nobody can tell whether it was started, so it is not.
  try {
    await ask("message-again", { id: message.id });
    const unsure = await until(async () => (await unsent(id)).find((each) => each.delivery === "unsure"));
    assert.match(unsure.problem, /T3 Code could not be read/);
    assert.equal(starts(), 1);
  } finally { renameSync(`${t3}-away`, t3); }
  assert.deepEqual(await ask("message-again", { id: message.id }), OK);
  await begun(id);
  assert.equal(starts(), 2);
});

test("a thread that shows only later is found without being asked for, also after a restart, and none is started beside it", async () => {
  const id = project();
  flag("die");
  await ask("message", { id: newId(), project: id, text: "Do it" });
  await ended(id, "unsure");
  // As a restart in the middle leaves it, with T3 Code going on by itself.
  sql((db) => db.prepare("update messages set delivery = 'sending', at = ? where project = ?").run(new Date().toISOString(), id));
  const other = await serveOld(root);
  try {
    assert.deepEqual((await unsent(id, other)).map((each) => each.delivery), ["sending"]);
    sql((db) => db.prepare("update messages set at = '2026-12-30T10:00:00.000Z' where project = ?").run(id));
    assert.deepEqual((await unsent(id, other)).map((each) => [each.delivery, each.problem]), [["unsure", "Choreo stopped before T3 Code had answered"]]);
    const message = calls().split("\n-\n")[1]!;
    const db = new DatabaseSync(join(root, "t3/statev2.sqlite"));
    db.prepare("insert into orchestration_v2_projection_threads values ('late', 'x', ?, '{}', 'project')").run(new Date().toISOString());
    db.prepare("insert into orchestration_v2_projection_turn_items values ('late-1', 'late', 1, '', ?)").run(JSON.stringify({ type: "user_message", text: message }));
    db.close();
    assert.deepEqual(await unsent(id, other), []);
    assert.equal(now(id).leadThread, "late");
    assert.equal(starts(), 1);
  } finally { other.close(); }
});

test("a thread that was started by a command that then failed is found, and its project cannot be deleted", async () => {
  const id = project();
  flag("closed");
  await ask("message", { id: newId(), project: id, text: "Do it" });
  await begun(id);
  assert.deepEqual(await unsent(id), []);
  assert.deepEqual(await ask("delete", { id }), [409, "This project has a thread or a spec, so it cannot be deleted."]);
});

const addThread = (thread: string, text: string) => {
  const db = new DatabaseSync(join(root, "t3/statev2.sqlite"), { timeout: 2000 });
  db.prepare("insert into orchestration_v2_projection_threads values (?, 'x', ?, '{}', 'project')").run(thread, new Date().toISOString());
  db.prepare("insert into orchestration_v2_projection_turn_items values (?, ?, 1, '', ?)").run(`${thread}-1`, thread, JSON.stringify({ type: "user_message", text }));
  db.close();
};

for (const ends of ["die", "refuse"] as const) test(`a delete asked for while the first message is on its way changes nothing of it, also where its command then ends with ${ends}`, async () => {
  const id = project();
  flag("hold");
  await ask("message", { id: newId(), project: id, text: "Do it" });
  addThread(`during-${ends}`, firstMessage(id, "Do it"));
  assert.deepEqual(await ask("delete", { id }), [409, "The first message is on its way, so this project cannot be deleted."]);
  assert.deepEqual((await unsent(id)).map((each) => [each.text, each.delivery]), [["Do it", "sending"]]);
  flag(ends);
  unflag("hold");
  await begun(id);
  assert.deepEqual(await unsent(id), []);
  assert.equal(now(id).leadThread, `during-${ends}`);
});

test("a message that was sent stays so, whatever is said of it later", () => {
  const { projects } = served.store;
  const id = project();
  const message = { id: newId(), project: id, text: "Do it", at: new Date().toISOString(), thread: null, problem: "" };
  projects.take({ ...message, delivery: "sending" });
  projects.told(message.id, { delivery: "sent", thread: "x", problem: "" });
  projects.told(message.id, { delivery: "unsure", thread: null, problem: "cut off" });
  assert.deepEqual(projects.unsent().filter((each) => each.project === id), []);
});

test("a thread that an earlier Choreo started, with other words after the owner's, has the message", async () => {
  const id = project();
  flag("die");
  await ask("message", { id: newId(), project: id, text: "Do it" });
  await ended(id, "unsure");
  addThread("other-words", `${firstMessage(id, "Do it").split(" The owner reads it")[0]} Said otherwise.`);
  assert.deepEqual(await unsent(id), []);
  assert.equal(now(id).leadThread, "other-words");
});

// A message that failed, whose thread shows in T3 Code only now.
const failedYetBegun = async (id: string, text: string, thread: string) => {
  flag("refuse");
  await ask("message", { id: newId(), project: id, text });
  await ended(id, "failed");
  unflag("refuse");
  sql((db) => db.prepare("update messages set at = '2026-12-30T10:00:00.000Z' where project = ?").run(id)); // So long ago that only what needs to know looks.
  addThread(thread, firstMessage(id, text));
};

test("before a project whose first message failed is deleted, its thread is looked for, and without T3 Code nothing is deleted", async () => {
  const id = project();
  await failedYetBegun(id, "Do it", "found-by-delete");
  const t3 = join(root, "t3/statev2.sqlite");
  renameSync(t3, `${t3}-away`);
  try {
    const [status, error] = await ask("delete", { id });
    assert.equal(status, 409);
    assert.match(String(error), /^It is not sure that no thread was started: T3 Code could not be read/);
  } finally { renameSync(`${t3}-away`, t3); }
  assert.equal(now(id).leadThread, null);
  assert.deepEqual(await ask("delete", { id }), [409, "This project has a thread or a spec, so it cannot be deleted."]);
  assert.equal(now(id).leadThread, "found-by-delete");
});

test("a message that is only the beginning of the one that started the thread still goes into it", async () => {
  const id = project();
  await failedYetBegun(id, "Do it later, only plan", "begun-by-another");
  rmSync(callsFile);
  await ask("message", { id: newId(), project: id, text: "Do it" });
  await until(async () => now(id).leadThread && (await unsent(id)).length === 0);
  assert.equal(calls(), "thread\nsend\n--json\nbegun-by-another\n-\nDo it\n");
  assert.equal(now(id).title, "Do it later, only plan"); // As the thread begins.
});

test("the title is that of the message that starts the thread, also when an earlier one is sent again", async () => {
  const id = project();
  flag("refuse");
  const first = newId();
  await ask("message", { id: first, project: id, text: "Alpha" });
  await ended(id, "failed");
  await ask("message", { id: newId(), project: id, text: "Beta" });
  await until(async () => (await unsent(id)).filter((each) => each.delivery === "failed").length === 2);
  assert.equal(now(id).title, "Beta");
  unflag("refuse");
  await ask("message-again", { id: first });
  await begun(id);
  assert.equal(now(id).title, "Alpha");
});

test("a start that was cut off is waited for before it can go again, since T3 Code may only be slow", async () => {
  const patient = await serveOld(root, undefined, 5000);
  try {
    const id = project();
    flag("late");
    const message = { id: newId(), project: id, text: "Do it" };
    await ask("message", message, patient);
    await new Promise((next) => setTimeout(next, 100));
    assert.deepEqual(await ask("message-again", { id: message.id }, patient), [409, "This is still being sent."]);
    await begun(id);
    await until(async () => (await unsent(id, patient)).length === 0);
    assert.equal(starts(), 1);
  } finally { patient.close(); }
});

test("a message after the first goes into the thread as it was written, once, and one that is refused is kept", async () => {
  const id = project();
  await ask("message", { id: newId(), project: id, text: "Do it" });
  const thread = await begun(id);
  rmSync(callsFile);
  const message = { id: newId(), project: id, text: "And *this*" };
  for (let time = 0; time < 2; time += 1) assert.deepEqual(await ask("message", message), OK);
  await until(async () => (await unsent(id)).length === 0);
  assert.equal(calls(), `thread\nsend\n--json\n${thread}\n-\nAnd *this*\n`);
  flag("die");
  const next = { id: newId(), project: id, text: "More" };
  await ask("message", next);
  await ended(id, "unsure");
  unflag("die");
  assert.deepEqual(await ask("message-again", { id: next.id }), OK);
  await until(async () => (await unsent(id)).length === 0);
  assert.equal(starts(), 0);
  assert.equal(now(id).title, "Do it");
});

test("a message brings a project back from Done, also one that goes again, and one that comes twice does not do so later", async () => {
  const id = project();
  const isDone = () => [now(id).doneAt !== null, now(id).ended];
  const message = { id: newId(), project: id, text: "Do it" };
  await ask("done", { id });
  assert.deepEqual(isDone(), [true, "done"]);
  await ask("message", message);
  assert.deepEqual(isDone(), [false, null]);
  await begun(id);
  await until(async () => (await unsent(id)).length === 0);
  await ask("done", { id });
  assert.deepEqual(await ask("message", message), OK);
  assert.deepEqual(isDone(), [true, "done"]);
  flag("die");
  const next = { id: newId(), project: id, text: "More" };
  await ask("message", next);
  assert.deepEqual(isDone(), [false, null]);
  await ended(id, "unsure");
  await ask("done", { id });
  unflag("die");
  await ask("message-again", { id: next.id });
  assert.deepEqual(isDone(), [false, null]);
});

test("a message that did not get into the thread can be removed, but not while it is sent, nor a first one", async () => {
  const id = project();
  flag("refuse");
  const first = { id: newId(), project: id, text: "Do it" };
  await ask("message", first);
  await ended(id, "failed");
  assert.deepEqual(await ask("message-drop", { id: first.id }), [409, "The first message of a project cannot be removed."]);
  unflag("refuse");
  await ask("message-again", { id: first.id });
  await begun(id);
  await until(async () => (await unsent(id)).length === 0);
  flag("die"); flag("hold");
  const next = { id: newId(), project: id, text: "Never mind" };
  await ask("message", next);
  assert.deepEqual(await ask("message-drop", { id: next.id }), [409, "This is still being sent."]);
  unflag("hold");
  await ended(id, "unsure");
  for (let time = 0; time < 2; time += 1) assert.deepEqual(await ask("message-drop", { id: next.id }), OK);
  assert.deepEqual(await unsent(id), []);
  assert.deepEqual(await ask("message-again", { id: next.id }), [409, "There is nothing to send again."]);
});

test("messages arrive in the order in which they were written", async () => {
  const id = project();
  await ask("message", { id: newId(), project: id, text: "Do it" });
  await begun(id);
  flag("hold");
  for (const text of ["one", "two", "three"]) await ask("message", { id: newId(), project: id, text });
  unflag("hold");
  await until(async () => (await unsent(id)).length === 0);
  assert.deepEqual(calls().split("\n").filter((line) => ["one", "two", "three"].includes(line)), ["one", "two", "three"]);
});

test("a message needs words, an id and a project, and nothing else is taken", async () => {
  const id = project();
  const good = { id: newId(), project: id, text: "Do it" };
  for (const more of ["folder", "path", "model", "flags", "thread", "workspace"]) assert.deepEqual(await ask("message", { ...good, [more]: "x" }), [400, "The request takes only id, project and text."]);
  assert.deepEqual(await ask("message", { ...good, id: "--model" }), [400, "The message's id is not one."]);
  assert.deepEqual(await ask("message", { ...good, text: " \n" }), [400, "Write something first."]);
  assert.deepEqual(await ask("message", { ...good, text: "x".repeat(20_001) }), [400, "Keep the text under 20000 characters."]);
  assert.deepEqual(await ask("message", { ...good, project: "../x" }), [404, "There is no such project."]);
  assert.deepEqual(await ask("message", { ...good, project: "notebook-950" }), [409, "No thread hears from this project."]);
  assert.equal(calls(), "");
});

test("a project that had a title before Choreo kept where it came from has it from the owner", () => {
  const folder = mkdtempSync(join(root, "before-"));
  const db = new DatabaseSync(join(folder, "choreo.sqlite"));
  db.exec(`create table projects (id text primary key, workspace text not null, title text not null, lead_thread text, spec text,
    made_at text not null, done_at text, ended text, is_gone integer not null default 0, unique (workspace, spec)) strict;
    insert into projects (id, workspace, title, spec, made_at) values ('a', 'choreo', 'Named', null, '1'), ('b', 'choreo', '', null, '2'), ('c', 'choreo', 'Of a spec', '12', '3'); pragma user_version = 1`);
  db.close();
  assert.deepEqual(openProjects(folder).all().map((each) => each.titleFrom), ["owner", null, null]);
});
