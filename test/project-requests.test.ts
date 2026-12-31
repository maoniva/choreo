// What the page asks of the projects that are not built by a workflow: to make, rename and delete them.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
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
  assert.deepEqual((await added()).map(({ madeAt, ...rest }: any) => rest), [{ id: idOf("a"), workspace: "choreo", title: "", titleFrom: null, spec: null, leadThread: null, doneAt: null, ended: null, isGone: false }]);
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
