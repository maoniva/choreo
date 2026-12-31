// What the page asks of the projects that are not built by a workflow: to make, rename and delete them, and to mark them seen and done.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { addItem, addThread } from "./fixture.ts";
import { makeOld, serveOld } from "./old-choreo.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-project-requests-"));
makeOld(root);
let served: Awaited<ReturnType<typeof serveOld>>;
before(async () => { served = await serveOld(root); await served.state(); });
after(() => { served.close(); rmSync(root, { recursive: true, force: true }); });

const idOf = (letter: string) => letter.repeat(32);
const ask = async (what: string, body: unknown) => {
  const { url } = served;
  const answer = await fetch(`${url}/api/project/${what}`, { method: "POST", headers: { origin: url, "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return [answer.status, ((await answer.json()) as { error?: string }).error];
};
const added = async () => (await served.state()).projects.filter((each: any) => each.spec === null);
const make = async (letter: string) => { assert.deepEqual(await ask("add", { id: idOf(letter), workspace: "choreo" }), [200, undefined]); return idOf(letter); };

test("a project is made in a workspace, without a title or a thread, and asking twice makes one", async () => {
  const [first, second] = await Promise.all([0, 1].map(() => ask("add", { id: idOf("a"), workspace: "choreo" })));
  assert.deepEqual([first, second], [[200, undefined], [200, undefined]]);
  assert.deepEqual((await added()).map(({ madeAt, ...rest }: any) => rest), [{ id: idOf("a"), workspace: "choreo", title: "", titleFrom: null, spec: null, leadThread: null, doneAt: null, ended: null, seenAt: null, isGone: false, agent: null, news: null }]);
  assert.deepEqual(await ask("add", { id: idOf("a"), workspace: "notebook" }), [409, "This project is already in another workspace."]);
});

test("a project is made only with an id of its own and in a workspace by its id, and nothing else is taken", async () => {
  const known = (await added()).length;
  for (const [body, error] of [
    ["{", "The request is not JSON."], ["null", "The request is not an object."],
    [{ id: "short", workspace: "choreo" }, "The project's id is not one."], [{ workspace: "choreo" }, "The project's id is not one."],
    [{ id: idOf("b"), workspace: "elsewhere" }, "There is no such workspace."], [{ id: idOf("b"), workspace: "ecosconnect" }, "There is no such workspace."], [{ id: idOf("b") }, "There is no such workspace."],
    [{ id: idOf("b"), workspace: "choreo", folder: "/" }, "The request takes only id and workspace."],
  ] as const) assert.deepEqual(await ask("add", body), [400, error]);
  assert.equal((await added()).length, known);
});

test("a title is changed, kept on one line, and never empty", async () => {
  const id = await make("c");
  const title = async () => (await added()).find((each: any) => each.id === id).title;
  assert.deepEqual(await ask("rename", { id, title: "  Notes in\n the margin " }), [200, undefined]);
  assert.equal(await title(), "Notes in the margin");
  for (const empty of ["", " \n "]) assert.deepEqual(await ask("rename", { id, title: empty }), [400, "Give it a title."]);
  assert.deepEqual(await ask("rename", { id }), [400, "Give it a title."]);
  assert.deepEqual(await ask("rename", { id, title: "x".repeat(201) }), [400, "Keep the title to 200 characters."]);
  assert.equal(await title(), "Notes in the margin");
  assert.deepEqual(await ask("rename", { id: idOf("d"), title: "x" }), [404, "There is no such project."]);
  assert.deepEqual(await ask("rename", { id: "notebook-940", title: "x" }), [409, "This project has the title of its spec."]);
});

test("a project is deleted as long as it has neither a thread nor a spec", async () => {
  const id = await make("e");
  for (let time = 0; time < 2; time += 1) assert.deepEqual(await ask("delete", { id }), [200, undefined]); // The second is one that did not hear of the first.
  assert.ok(!(await added()).some((each: any) => each.id === id));
  const begun = served.store.projects.add({ workspace: "choreo", title: "Begun", leadThread: "stranger" });
  for (const each of [begun.id, "notebook-940", "notebook-950"]) assert.deepEqual(await ask("delete", { id: each }), [409, "This project has a thread or a spec, so it cannot be deleted."], each);
  const { projects } = await served.state();
  for (const each of [begun.id, "notebook-940", "notebook-950"]) assert.ok(projects.some((one: any) => one.id === each), each);
});

// --- What its agent does, and what is new of that

const clock = (minute: number) => `2026-12-30T10:${String(minute).padStart(2, "0")}:00.000Z`;
const inT3 = (work: (db: DatabaseSync) => void) => { const db = new DatabaseSync(join(root, "t3/statev2.sqlite"), { timeout: 2000 }); try { work(db); } finally { db.close(); } };
const withThread = (thread: string) => { inT3((db) => addThread(db, thread)); return served.store.projects.add({ workspace: "choreo", title: thread, leadThread: thread }).id; };
let turns = 0;
const turn = (thread: string, status: string, completedAt: string | null = null) => {
  turns += 1;
  inT3((db) => db.prepare("insert into orchestration_v2_projection_runs values (?, ?, ?, ?, ?, ?, '{}')").run(`turn-${turns}`, thread, status, turns, clock(0), completedAt));
  return (to: string, at: string | null = null) => inT3((db) => db.prepare("update orchestration_v2_projection_runs set status = ?, completed_at = ? where thread_id = ? and ordinal = (select max(ordinal) from orchestration_v2_projection_runs where thread_id = ?)").run(to, at, thread, thread));
};
const asks = (thread: string, ordinal: number, at: string) => inT3((db) => {
  db.prepare("insert into orchestration_v2_projection_runtime_requests values (?, 'pending')").run(thread);
  addItem(db, thread, ordinal, { type: "user_input_request", status: "waiting", startedAt: at });
});
const isAnswered = (thread: string) => inT3((db) => db.prepare("update orchestration_v2_projection_runtime_requests set status = 'resolved' where thread_id = ?").run(thread));
const shown = async (id: string, from = served) => { const { agent, news } = (await from.state()).projects.find((each: any) => each.id === id); return [agent, news]; };

test("a project says whether its agent works, waits for the owner or is finished, and since when there is news", async () => {
  const id = withThread("states");
  assert.deepEqual(await shown(id), ["works", null]); // Its first turn is not there yet.
  const now = turn("states", "queued");
  assert.deepEqual(await shown(id), ["works", null]);
  for (const status of ["preparing", "starting", "running", "waiting"]) { now(status); assert.deepEqual(await shown(id), ["works", null], status); }
  asks("states", 1, clock(1));
  assert.deepEqual(await shown(id), ["waits", clock(1)]);
  isAnswered("states");
  assert.deepEqual(await shown(id), ["works", null]);
  for (const [minute, status] of ["completed", "failed", "interrupted"].entries()) { now(status, clock(minute + 2)); assert.deepEqual(await shown(id), ["finished", clock(minute + 2)], status); }
  turn("states", "cancelled", clock(9)); // A message that was taken back before its turn.
  assert.deepEqual(await shown(id), ["finished", clock(4)]);
  turn("states", "running");
  assert.deepEqual(await shown(id), ["works", clock(4)]); // It finished meanwhile, which nobody has seen.
});

test("what was seen is news no more, for every page and after a restart, and what comes later is", async () => {
  const id = withThread("news");
  const now = turn("news", "completed", clock(2));
  assert.deepEqual(await ask("seen", { id, at: clock(2) }), [200, undefined]);
  assert.deepEqual(await shown(id), ["finished", null]);
  const again = await serveOld(root);
  try { assert.deepEqual(await shown(id, again), ["finished", null]); } finally { again.close(); }
  now("running");
  asks("news", 1, clock(3));
  assert.deepEqual(await shown(id), ["waits", clock(3)]);
  await ask("seen", { id, at: clock(3) });
  await ask("seen", { id, at: clock(2) }); // From a page that knew less.
  assert.deepEqual(await shown(id), ["waits", null]);
  asks("news", 2, clock(4)); // Another question of the same turn.
  assert.deepEqual(await shown(id), ["waits", clock(4)]);
  for (const at of [undefined, 7, "", "later"]) assert.deepEqual(await ask("seen", { id, at }), [400, "The time is not one."]);
  assert.deepEqual(await ask("seen", { id: idOf("d"), at: clock(4) }), [404, "There is no such project."]);
});

test("without T3 Code what an agent does is not known, and the projects still show", async () => {
  const id = withThread("away");
  turn("away", "completed", clock(2));
  const file = join(root, "t3/statev2.sqlite");
  renameSync(file, `${file}-away`);
  try { assert.deepEqual(await shown(id), [null, null]); } finally { renameSync(`${file}-away`, file); }
  inT3((db) => db.exec("alter table orchestration_v2_projection_runs rename column completed_at to ended"));
  try {
    assert.deepEqual(await shown(id), [null, null]);
    assert.match((await served.state()).runnerProblem, /no such column: completed_at/); // Though the runs can be read.
  } finally { inT3((db) => db.exec("alter table orchestration_v2_projection_runs rename column ended to completed_at")); }
  assert.deepEqual(await shown(id), ["finished", clock(2)]);
  assert.equal((await served.state()).runnerProblem, null);
});

// --- Done

test("a project is marked done, once, and its thread is not touched", async () => {
  const id = withThread("over");
  const { doneAt, ended } = await (async () => { assert.deepEqual(await ask("done", { id }), [200, undefined]); return served.store.projects.byId(id)!; })();
  assert.ok(Math.abs(Date.now() - Date.parse(doneAt!)) < 5000);
  assert.equal(ended, "done");
  assert.deepEqual(await ask("done", { id }), [200, undefined]);
  assert.equal(served.store.projects.byId(id)!.doneAt, doneAt);
  assert.equal(existsSync(join(root, "calls")), false);
  assert.deepEqual(await ask("done", { id: idOf("d") }), [404, "There is no such project."]);
  assert.deepEqual(await ask("done", { id: "notebook-940" }), [409, "This project is done once its run is."]);
  assert.equal(served.store.projects.byId("notebook-940")!.doneAt, null);
});
