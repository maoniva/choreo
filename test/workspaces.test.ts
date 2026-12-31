import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { build } from "../src/model.ts";
import { checkPost, openStore } from "../src/store.ts";
import { openT3 } from "../src/t3.ts";
import { issueAt, shownWorkspaces, workspace, WORKSPACES } from "../src/workspaces.ts";
import { emptyT3 } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-workspaces-"));
after(() => rmSync(root, { recursive: true, force: true }));

test("a workspace added to the table has its spec on the board, and a run that none claims is not shown", () => {
  const db = emptyT3(join(root, "t3"));
  const run = db.prepare("insert into workflow_runs values (?, ?, ?, 'waiting', null, ?, null, ?, null, '2026-12-30T10:00:00Z', null)");
  run.run("g", "garden-implement-spec", "Spec #7", '{"spec":7,"branch":"beds"}', null);
  run.run("t", "garden-implement-ticket", "#8", '{"ticket":8,"base":"beds"}', "g");
  run.run("x", "other-implement-spec", "Spec #7", '{"spec":7,"branch":"beds"}', null);
  run.run("y", "ecos-something-else", "x", '{"spec":"AVH-7"}', null);
  db.close();
  const board = () => {
    const { runs, ...from } = openT3(join(root, "t3")).snapshot();
    return { read: runs.map((each) => each.run_id), ...build({ ...from, runs, heardBy: (thread) => thread, issue: (at, id) => ({ title: `${at.name} ${id}`, closed: false }), pr: () => undefined }, Date.parse("2026-12-30T11:00:00Z")) };
  };
  assert.deepEqual([board().read, board().specs], [[], []]);
  WORKSPACES.push(workspace({ id: "garden", name: "Garden", tracker: { kind: "GitHub", at: "someone/garden" }, folder: "code/garden", workflows: { "garden-implement-spec": "implement-spec", "garden-implement-ticket": "implement-ticket" } }));
  try {
    const { read, specs } = board();
    assert.deepEqual(read, ["g", "t"]);
    assert.deepEqual(specs.map((each) => [each.key, each.workspace, each.label, each.title, each.url]), [["garden-7", "garden", "#7", "Garden 7", "https://github.com/someone/garden/issues/7"]]);
    assert.deepEqual(specs[0]!.tickets.map((each) => each.url), ["https://github.com/someone/garden/issues/8"]);
    assert.equal(checkPost({ key: "k", workspace: "garden", spec: "#7", kind: "message", title: "T" }).spec, "7");
    assert.deepEqual(shownWorkspaces().at(-1), { id: "garden", name: "Garden", tracker: "GitHub", site: "https://github.com", prefix: "#" });
  } finally { WORKSPACES.pop(); }
});

test("every issue that a workspace links is found again by its address, and no workflow is claimed twice", () => {
  for (const each of WORKSPACES) assert.deepEqual(issueAt(each.url(each.example)), { tracker: each.tracker, id: each.example });
  const names = WORKSPACES.flatMap((each) => Object.keys(each.workflows));
  assert.equal(new Set(names).size, names.length);
});

test("nothing but the table names a workspace, a repository or a tracker's workspace", () => {
  const names = WORKSPACES.flatMap((each) => [each.id, each.tracker.at, ...(each.alsoCalled ?? [])]).filter((name) => name !== "choreo"); // Choreo is also this app's own name.
  const found = ["src", "web/src"].flatMap((folder) => readdirSync(join(import.meta.dirname, "..", folder), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && file !== "workspaces.ts")
    .flatMap((file) => { const text = readFileSync(join(import.meta.dirname, "..", folder, file), "utf8"); return names.filter((name) => new RegExp(`\\b${name}\\b`, "i").test(text)).map((name) => `${folder}/${file}: ${name}`); }));
  assert.deepEqual(found, []);
});

// --- Two workspaces, one key

const message = (workspace: string, more: object = {}) => checkPost({ key: "k", workspace, spec: workspace === "ecos" ? "AVH-1" : "12", kind: "message", title: workspace, ...more });

test("two workspaces use the same key, and each replaces only its own post", () => {
  const store = openStore(join(root, "same-key"));
  for (const each of ["notebook", "choreo", "ecos"]) store.post(message(each));
  store.post(message("choreo", { title: "Again" }));
  assert.deepEqual(store.posts().map((each) => each.title).sort(), ["Again", "ecos", "notebook"]);
  assert.deepEqual(["notebook", "choreo", "ecos"].map((workspace) => store.find({ workspace, key: "k" })?.title), ["notebook", "Again", "ecos"]);
  assert.equal(store.find({ workspace: "choreo", key: "other" }), null);
  assert.deepEqual(store.withKey("k").map((each) => each.workspace).sort(), ["choreo", "ecos", "notebook"]);
});
