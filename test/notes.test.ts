// The notes of a project: how they are kept, what the page asks of them, and what `choreo notes` prints.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openProjects } from "../src/projects.ts";
import { makeOld, serveOld } from "./old-choreo.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-notes-"));
makeOld(root);
let served: Awaited<ReturnType<typeof serveOld>>;
before(async () => { served = await serveOld(root); await served.state(); });
after(() => { served.close(); rmSync(root, { recursive: true, force: true }); });

const add = (title: string, leadThread: string | null = null) => served.store.projects.add({ workspace: "choreo", title, leadThread }).id;
const read = async (project: string) => { const answer = await fetch(`${served.url}/api/notes?${new URLSearchParams({ project })}`); return [answer.status, await answer.json()]; };
const save = async (body: unknown) => {
  const answer = await fetch(`${served.url}/api/notes/save`, { method: "POST", headers: { origin: served.url, "content-type": "application/json" }, body: JSON.stringify(body) });
  return [answer.status, await answer.json()];
};
const choreo = (args: string[], thread = "") => {
  const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../src/cli.ts"), "notes", ...args], {
    encoding: "utf8", env: { ...process.env, CHOREO_FOLDER: join(root, "store"), T3_FOLDER: join(root, "t3"), T3CODE_THREAD_ID: thread } });
  return { code: done.status, out: done.stdout, error: done.stderr.trim() };
};

test("notes are empty at first, and each save is a version of its own", async () => {
  const project = add("An idea");
  assert.deepEqual(await read(project), [200, { text: "", version: 0 }]);
  assert.deepEqual(await save({ project, text: "# One", version: 0 }), [200, { saved: true, text: "# One", version: 1 }]);
  assert.deepEqual(await save({ project, text: "# Two", version: 1 }), [200, { saved: true, text: "# Two", version: 2 }]);
  assert.deepEqual(await read(project), [200, { text: "# Two", version: 2 }]);
});

test("a save made from an older version changes nothing and gives what is there, and counts as saved where that is the same text", async () => {
  const project = add("Two devices");
  await save({ project, text: "From the phone", version: 0 });
  assert.deepEqual(await save({ project, text: "From the desk", version: 0 }), [200, { saved: false, text: "From the phone", version: 1 }]);
  assert.deepEqual(await save({ project, text: "From the phone", version: 0 }), [200, { saved: true, text: "From the phone", version: 1 }]);
  assert.deepEqual(await read(project), [200, { text: "From the phone", version: 1 }]);
});

test("a save goes over an earlier one of the same draft, but not over another's or a later one", async () => {
  const project = add("In a hurry");
  const send = async (text: string, version: number, by: string, number: number) => { const [, answer] = await save({ project, text, version, save: { by, number } }); return answer; };
  await send("One", 0, "a", 1); // Its answer is not heard yet.
  assert.deepEqual(await send("Two", 0, "a", 3), { saved: true, text: "Two", version: 2 });
  assert.deepEqual(await send("Late", 0, "a", 2), { saved: false, text: "Two", version: 2 });
  assert.deepEqual(await send("Other", 0, "b", 1), { saved: false, text: "Two", version: 2 });
  assert.deepEqual(await send("Two", 2, "c", 2), { saved: true, text: "Two", version: 3 }); // The same text counts as a save too, when it is made from the newest version.
  assert.deepEqual(await send("Late", 2, "c", 1), { saved: false, text: "Two", version: 3 });
  assert.deepEqual(await send("Late", 3, "c", 1), { saved: false, text: "Two", version: 3 });
  assert.deepEqual(await send("Three", 2, "c", 3), { saved: true, text: "Three", version: 4 });
  assert.deepEqual(await send("Three", 0, "a", 4), { saved: true, text: "Three", version: 4 }); // An old one that says the same changes nothing,
  assert.deepEqual(await send("Four", 2, "c", 4), { saved: true, text: "Four", version: 5 }); // so the draft goes on.
  for (const wrong of [1, null, { by: "a" }, { by: "a", number: -1 }, { by: "x".repeat(65), number: 1 }]) assert.deepEqual(await save({ project, text: "x", version: 5, save: wrong }), [400, { error: "The save has no name." }]);
});

test("a spec has notes too, and a project that is not there has none", async () => {
  assert.deepEqual((await save({ project: "notebook-940", text: "On a spec", version: 0 }))[0], 200);
  assert.deepEqual(await read("notebook-940"), [200, { text: "On a spec", version: 1 }]);
  const gone = [404, { error: "There is no such project." }];
  assert.deepEqual(await read("nothing"), gone);
  assert.deepEqual(await save({ project: "nothing", text: "x", version: 0 }), gone);
});

test("a request that is not one is refused", async () => {
  const project = add("Refusals");
  for (const [body, error] of [
    [{ project, text: 1, version: 0 }, "The notes are not text."], [{ project, version: 0 }, "The notes are not text."],
    [{ project, text: "x", version: -1 }, "The version is not one."], [{ project, text: "x" }, "The version is not one."],
    [{ project, text: "x".repeat(400_001), version: 0 }, "Keep the notes to 400000 characters."],
    [{ project, text: "x", version: 0, path: "/" }, "The request takes only project, text, version and save."],
  ] as const) assert.deepEqual(await save(body), [400, { error }]);
  assert.deepEqual(await read(project), [200, { text: "", version: 0 }]);
});

test("the notes go with a project that is deleted, and one made again with its id has none", () => {
  const projects = openProjects(mkdtempSync(join(root, "deleted-")));
  const { id } = projects.add({ workspace: "choreo", title: "A slip" });
  projects.saveNotes(id, "x", 0);
  assert.equal(projects.remove(id), "done");
  assert.equal(projects.notes(id), null);
  projects.add({ id, workspace: "choreo", title: "Again" });
  assert.deepEqual(projects.notes(id), { text: "", version: 0 });
});

test("notes that cannot be read are never said to be empty", () => {
  const folder = mkdtempSync(join(root, "broken-"));
  writeFileSync(join(folder, "choreo.sqlite"), "this is no database, and long enough to be seen as none ".repeat(20));
  assert.throws(() => openProjects(folder).notes("x"));
});

test("choreo notes prints the Markdown of a project by its id or its spec", async () => {
  const project = add("Printed");
  await save({ project, text: "# Plan\n\n- [ ] One", version: 0 });
  assert.deepEqual(choreo([project]), { code: 0, out: "# Plan\n\n- [ ] One\n", error: "" });
  served.store.projects.saveNotes("notebook-939", "On 939", 0);
  for (const name of ["notebook-939", "939", "notebook/939"]) assert.deepEqual(choreo([name]), { code: 0, out: "On 939\n", error: "" }, name);
  assert.deepEqual(choreo([add("Empty")]), { code: 0, out: "", error: "This project has no notes yet." });
  const wrong = choreo(["f".repeat(32)]);
  assert.deepEqual([wrong.code, wrong.error], [1, `there is no project "${"f".repeat(32)}"`]);
});

test("without a name, choreo notes takes the project whose lead thread it runs in", () => {
  const one = add("Of a thread", "of-one");
  served.store.projects.saveNotes(one, "Mine", 0);
  assert.deepEqual(choreo([], "of-one"), { code: 0, out: "Mine\n", error: "" });
  // Another thread took over from the one that the runs began with.
  served.store.projects.saveNotes("notebook-950", "Next", 0);
  served.store.projects.learn([{ workspace: "notebook", spec: "950", title: "next", leadThread: "gone-over", startedAt: "2026-12-29T01:00:00.000Z", doneAt: null, ended: null, isTitleSure: true, isDoneSure: true }]);
  served.store.follow("gone-over", "taken-over");
  assert.equal(choreo([], "taken-over").out, "Next\n");
  assert.match(choreo([], "stranger-to-all").error, /this thread leads no project/);
  assert.match(choreo([]).error, /name a project/);
});

test("a thread that leads several projects gets the one that goes on, or is asked which", () => {
  const first = add("First", "of-both");
  const second = add("Second", "of-both");
  served.store.projects.saveNotes(first, "1", 0);
  const { code, error } = choreo([], "of-both");
  assert.equal(code, 1);
  assert.ok(error.includes(`${first} (First)`) && error.includes(`${second} (Second)`), error);
  assert.equal(choreo([first], "of-both").out, "1\n");
  const ended = { workspace: "notebook", title: "x", leadThread: "of-ended", startedAt: "2026-12-29T01:00:00.000Z", isTitleSure: true, isDoneSure: true };
  served.store.projects.learn([{ ...ended, spec: "11", doneAt: "2026-12-29T02:00:00.000Z", ended: "done" }, { ...ended, spec: "12", doneAt: null, ended: null }]);
  served.store.projects.saveNotes("notebook-12", "Goes on", 0);
  assert.equal(choreo([], "of-ended").out, "Goes on\n");
});
