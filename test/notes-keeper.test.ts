// How the page saves notes: while they are typed, without a connection, and with another device that saves in between.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import { openProjects } from "../src/projects.ts";
import type { SaveName } from "../src/shared.ts";
import { openKeeper, type Heard } from "../web/src/lib/notes-keeper.ts";

// The real rows of one project's notes, to which the connection can be cut on the way there or back.
const root = mkdtempSync(join(tmpdir(), "choreo-keeper-"));
after(() => rmSync(root, { recursive: true, force: true }));
const world = ({ kept = "", text = "" } = {}) => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
  const projects = openProjects(mkdtempSync(join(root, "store-")));
  const { id } = projects.add({ workspace: "choreo", title: "x" });
  const there = () => projects.notes(id)!;
  const elsewhere = (said: string) => { projects.saveNotes(id, said, there().version); };
  if (text) elsewhere(text);
  const box = { kept, cut: null as "there" | "back" | null, refuses: null as Heard | null, sent: [] as string[], slow: 0 };
  const save = async (said: string, from: number, name: SaveName): Promise<Heard> => {
    box.sent.push(said);
    const { cut } = box;
    if (box.slow) await new Promise((done) => setTimeout(done, box.slow));
    if (cut === "there") return { problem: "Out of reach." };
    if (box.refuses) return box.refuses;
    const heard = projects.saveNotes(id, said, from, name)!;
    return cut === "back" ? { problem: "Out of reach." } : heard;
  };
  const open = () => openKeeper({ save, read: () => box.kept, write: (value) => { box.kept = value; } });
  const opened = () => { const keeper = open(); keeper.receive(there()); return keeper; };
  const pass = async (ms: number) => { for (let at = 0; at < ms; at += 100) { mock.timers.tick(100); for (let turn = 0; turn < 10; turn += 1) await Promise.resolve(); } };
  return { there, box, open, opened, pass, elsewhere };
};
const shown = (keeper: ReturnType<typeof openKeeper>) => { const { text, status } = keeper.state(); return [text, status]; };

test("what is typed is saved within two seconds, also while more is typed", async () => {
  const { there, box, open, pass } = world();
  const keeper = open();
  assert.equal(keeper.state().text, null); // Not known yet.
  keeper.receive({ text: "", version: 0 });
  assert.deepEqual(shown(keeper), ["", "saved"]);
  keeper.write("a");
  assert.deepEqual(shown(keeper), ["a", "saving"]);
  for (let at = 0; at < 10; at += 1) { await pass(300); keeper.write(`a${at}`); }
  assert.ok(there().version >= 2, String(there().version));
  await pass(1500);
  assert.deepEqual([there().text, shown(keeper), box.kept], ["a9", ["a9", "saved"], ""]);
});

test("leaving saves at once", async () => {
  const { there, open, pass } = world();
  const keeper = open();
  keeper.receive({ text: "", version: 0 });
  keeper.write("a");
  keeper.flush();
  await pass(0.1);
  assert.equal(there().text, "a");
});

test("leaving while a save is on its way sends what was typed since, whichever arrives first", async () => {
  for (const slow of [600, 1500]) { // The second is overtaken by the one after it.
    const { there, box, open, pass } = world();
    const keeper = open();
    keeper.receive({ text: "", version: 0 });
    box.slow = slow;
    keeper.write("One");
    await pass(1100);
    keeper.write("One two");
    box.slow = 300;
    keeper.flush();
    keeper.flush(); // Browsers say it more than once.
    await pass(0.1);
    assert.deepEqual(box.sent, ["One", "One two"]);
    await pass(3000);
    assert.deepEqual([there().text, shown(keeper), box.kept], ["One two", ["One two", "saved"], ""]);
  }
});

test("leaving after a save whose answer was lost sends the newest text", async () => {
  const { there, box, open, pass } = world();
  const keeper = open();
  keeper.receive({ text: "", version: 0 });
  box.cut = "back";
  keeper.write("One");
  await pass(1200);
  keeper.write("One two");
  keeper.flush();
  await pass(0.1);
  assert.deepEqual([box.sent, there().text], [["One", "One two"], "One two"]);
  // Another page goes on from there, and still knows that it was this browser's.
  box.cut = null;
  const next = open();
  next.write("One two three");
  await pass(3000);
  assert.deepEqual([there().text, shown(next)], ["One two three", ["One two three", "saved"]]);
});

test("once a read shows that a save did arrive, nothing says that it did not", async () => {
  const { there, box, open, pass } = world();
  const keeper = open();
  keeper.receive({ text: "", version: 0 });
  box.cut = "back";
  keeper.write("One");
  await pass(1200);
  assert.equal(keeper.state().problem, "Out of reach.");
  keeper.receive(there());
  assert.deepEqual([shown(keeper), keeper.state().problem, box.kept], [["One", "saved"], null, ""]);
  await pass(5000);
  assert.deepEqual([shown(keeper), keeper.state().problem], [["One", "saved"], null]);
});

test("what is read while a save is on its way counts once that is answered", async () => {
  const { box, open, pass } = world();
  const keeper = open();
  keeper.receive({ text: "", version: 0 });
  box.slow = 500;
  keeper.write("One");
  await pass(1100);
  keeper.receive({ text: "Theirs", version: 2 }); // Another device's, made from that save.
  await pass(1000);
  assert.deepEqual(shown(keeper), ["Theirs", "saved"]);
});

test("without a connection the text is kept, says why, and is saved once there is one, also after the page was loaded again", async () => {
  const { there, box, open, pass } = world({ text: "Before" });
  let keeper = open();
  keeper.receive(there());
  box.cut = "there";
  keeper.write("After");
  await pass(2000);
  assert.deepEqual(shown(keeper), ["After", "waiting"]);
  assert.equal(keeper.state().problem, "Out of reach.");
  keeper.write("After all");
  keeper.close();
  keeper = open();
  assert.deepEqual(shown(keeper), ["After all", "saving"]); // Before anything is heard from the server.
  await pass(3000);
  assert.equal(there().text, "Before");
  box.cut = null;
  await pass(6000);
  assert.deepEqual([there(), shown(keeper), box.kept], [{ text: "After all", version: 2 }, ["After all", "saved"], ""]);
});

test("a save whose answer was lost is not taken for another device's", async () => {
  const { there, box, open, pass } = world();
  const keeper = open();
  keeper.receive({ text: "", version: 0 });
  box.cut = "back";
  keeper.write("One");
  await pass(1500);
  assert.equal(there().text, "One");
  keeper.write("One two");
  keeper.receive(there()); // Read meanwhile.
  assert.equal(keeper.state().text, "One two");
  box.cut = null;
  await pass(6000);
  assert.deepEqual([there(), shown(keeper)], [{ text: "One two", version: 2 }, ["One two", "saved"]]);
});

test("what another device saved shows here while nothing was typed", () => {
  const { there, open, elsewhere } = world({ text: "One" });
  const keeper = open();
  keeper.receive(there());
  const { given } = keeper.state();
  elsewhere("Two");
  keeper.receive(there());
  assert.deepEqual(shown(keeper), ["Two", "saved"]);
  assert.notEqual(keeper.state().given, given); // The editor has to take it.
  keeper.receive({ text: "One", version: 1 }); // An answer that was slow.
  assert.deepEqual(shown(keeper), ["Two", "saved"]);
});

for (const how of ["save", "read"] as const) test(`when another device saved in between, both texts are there, found by the ${how}`, async () => {
  const { there, box, opened, pass, elsewhere } = world({ text: "Top\n\nOne\n\nEnd" });
  const keeper = opened();
  const { given } = keeper.state();
  elsewhere("Top\n\nTheirs\n\nEnd");
  keeper.write("Top\n\nMine\n\nEnd");
  if (how === "read") keeper.receive(there());
  await pass(3000);
  const both = "Top\n\nTheirs\n\nMine\n\nEnd";
  assert.deepEqual([shown(keeper), there().text, box.kept], [[both, "saved"], both, ""]);
  assert.notEqual(keeper.state().given, given); // The editor has to take it.
});

test("what one browser sent is never taken for another device's, whatever of it arrived and was heard", async () => {
  for (const first of ["there", "back"] as const) for (const second of ["there", "back"] as const) {
    const { there, box, opened, open, pass } = world();
    let keeper = opened();
    box.cut = first;
    keeper.write("One");
    await pass(1200);
    keeper.close();
    keeper = open();
    box.cut = second;
    await pass(1000);
    keeper.receive(there());
    keeper.write("One two");
    box.cut = null;
    await pass(6000);
    assert.deepEqual([there().text, shown(keeper), box.kept], ["One two", ["One two", "saved"], ""], `${first} ${second}`);
  }
});

test("typed there and back again while the saves are slow, the last one stays", async () => {
  const { there, box, opened, pass } = world({ text: "a" });
  const keeper = opened();
  box.slow = 2000;
  keeper.write("ab");
  keeper.flush();
  box.slow = 100;
  keeper.write("a");
  keeper.flush();
  await pass(4000);
  assert.deepEqual([there().text, shown(keeper)], ["a", ["a", "saved"]]);
});

test("a late save that says what is there already is not taken for another device's", async () => {
  const { there, box, opened, pass } = world();
  const keeper = opened();
  box.slow = 5000;
  keeper.write("A");
  keeper.flush();
  box.slow = 100;
  keeper.write("AB");
  keeper.flush();
  await pass(500);
  keeper.write("A");
  await pass(5000); // The first arrives after this one.
  keeper.write("AC");
  await pass(2000);
  assert.deepEqual([there().text, shown(keeper)], ["AC", ["AC", "saved"]]);
});

test("typing back to what was saved leaves nothing to save", async () => {
  const { there, box, open, pass } = world({ text: "One" });
  const keeper = open();
  keeper.receive(there());
  keeper.write("One!");
  keeper.write("One");
  await pass(2000);
  assert.deepEqual([shown(keeper), box.sent, box.kept], [["One", "saved"], [], ""]);
});

test("notes that are refused stay and are tried again once they changed, and those of a project that is gone are let go", async () => {
  const { box, open, pass } = world();
  const keeper = open();
  keeper.receive({ text: "", version: 0 });
  box.refuses = { problem: "Too long.", status: 400 };
  keeper.write("Long");
  await pass(20_000);
  assert.deepEqual([shown(keeper), keeper.state().problem, box.sent.length], [["Long", "refused"], "Too long.", 1]);
  box.refuses = { problem: "There is no such project.", status: 404 };
  keeper.write("Short");
  await pass(2000);
  assert.equal(box.kept, "");
});

test("a draft that cannot be read is none", () => {
  for (const kept of ["{", "null", '{"text":1}']) assert.equal(world({ kept }).open().state().text, null);
});
