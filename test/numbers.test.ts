// The numbers that tickets get by the order in which they started, and where the page puts them in what is written.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, beforeEach, test } from "node:test";
import { openProjects } from "../src/projects.ts";
import { emptyT3 } from "./fixture.ts";
import { serveOld } from "./old-choreo.ts";

const top = mkdtempSync(join(tmpdir(), "choreo-numbers-"));
after(() => rmSync(top, { recursive: true, force: true }));
let made = 0;
let root = "";
let db: DatabaseSync;
const at = (minute: number) => `2026-12-30T10:${String(minute).padStart(2, "0")}:00.000Z`;
const run = (id: string, workflow: string, input: object, minute: number, status = "waiting", parent: string | null = "spec") =>
  db.prepare("insert into workflow_runs values (?, ?, ?, ?, null, ?, null, ?, null, ?, ?)").run(id, workflow, id, status, JSON.stringify(input), parent, at(minute), status === "waiting" ? null : at(minute + 1));
const starts = (ticket: number, minute: number, status?: string, id = `t${ticket}-${minute}`) => run(id, "implement-ticket", { ticket, base: "native" }, minute, status);
beforeEach(() => {
  root = join(top, String(made += 1));
  db = emptyT3(join(root, "t3"));
  run("spec", "implement-spec", { spec: 940, branch: "native" }, 0, "waiting", null);
  const tickets = [1200, 1201, 1202, 1203].map((number) => ({ number, title: `Title ${number}`, blockedBy: [] }));
  db.prepare("insert into workflow_steps values ('spec', 'graph/start', 'step', 'completed', null, null, ?, null, ?)").run(at(0), JSON.stringify({ tickets, landed: [] }));
});
const SPEC = "notebook-940";
// What a Choreo that is started now says, of all specs or of one.
const reading = async <A>(work: (read: (spec?: string) => Promise<Record<string, number | null>>, store: Awaited<ReturnType<typeof serveOld>>["store"]) => Promise<A>) => {
  const { state, store, close } = await serveOld(root);
  try {
    return await work(async (only) => {
      const { specs, past } = await state(only);
      return Object.fromEntries([...specs, ...past].find((each: any) => each.key === SPEC).tickets.map((each: any) => [each.id, each.order]));
    }, store);
  } finally { close(); }
};
const numbers = (spec?: string) => reading((read) => read(spec));

test("the first ticket to start is 1, and of two that started together the one with the lower number in the tracker comes first", async () => {
  starts(1203, 1); starts(1202, 2); starts(1200, 2);
  assert.deepEqual(await numbers(), { 1200: 2, 1201: null, 1202: 3, 1203: 1 });
});

test("a ticket keeps its number when it starts again, when others start, after a restart and when its older runs are gone", async () => {
  starts(1203, 1, "failed"); starts(1202, 2, "completed");
  await reading(async (read) => {
    assert.deepEqual(await read(), { 1200: null, 1201: null, 1202: 2, 1203: 1 });
    starts(1203, 5); starts(1200, 4);
    assert.deepEqual(await read(), { 1200: 3, 1201: null, 1202: 2, 1203: 1 });
    db.exec("delete from workflow_runs where run_id in ('t1203-1', 't1202-2')");
    assert.deepEqual(await read(), { 1200: 3, 1201: null, 1202: 2, 1203: 1 });
  });
  starts(1201, 6);
  assert.deepEqual(await numbers(), { 1200: 3, 1201: 4, 1202: 2, 1203: 1 });
});

test("the tickets of a spec that is over have numbers before it is opened, and keep them", async () => {
  starts(1203, 1, "completed"); starts(1200, 2, "completed");
  db.exec("update workflow_runs set status = 'completed', ended_at = '2026-12-30T11:00:00.000Z' where run_id = 'spec'");
  await reading(async (_, store) => void assert.equal(store.projects.numbersOf().get(SPEC)?.get("1203"), 1));
  db.exec("delete from workflow_runs where run_id = 't1203-1'");
  assert.deepEqual(await numbers(SPEC), { 1200: 2, 1201: null, 1202: null, 1203: 1 });
});

test("while the numbers cannot be kept, those that are kept still show and no other is given", async () => {
  starts(1203, 1);
  await numbers();
  starts(1200, 2);
  const other = new DatabaseSync(join(root, "store/choreo.sqlite"));
  other.exec("begin immediate");
  try { assert.deepEqual(await numbers(SPEC), { 1200: null, 1201: null, 1202: null, 1203: 1 }); } finally { other.exec("rollback"); other.close(); }
});

test("two servers that read at once give no number twice", () => {
  const [one, other] = [openProjects(join(root, "t3")), openProjects(join(root, "t3"))];
  one.number(new Map([[SPEC, ["1203", "1200"]]]));
  other.number(new Map([[SPEC, ["1200", "1201"]]]));
  assert.deepEqual([...one.numbersOf().get(SPEC)!], [["1203", 1], ["1200", 2], ["1201", 3]]);
});
