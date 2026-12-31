// How the page saves notes: while they are typed, without a connection, and with another device that saves in between.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { openKeeper, type Heard } from "../web/src/lib/notes-keeper.ts";

// A server with one project's notes, to which the connection can be cut on the way there or back.
const world = ({ kept = "", text = "", version = 0 } = {}) => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
  const there = { text, version };
  const box = { kept, cut: null as "there" | "back" | null, refuses: null as Heard | null, sent: [] as string[] };
  const save = async (text: string, from: number): Promise<Heard> => {
    box.sent.push(text);
    if (box.cut === "there") return { problem: "Out of reach." };
    if (box.refuses) return box.refuses;
    const saved = there.text === text || there.version === from;
    if (saved && there.text !== text) Object.assign(there, { text, version: from + 1 });
    return box.cut === "back" ? { problem: "Out of reach." } : { saved, ...there };
  };
  const open = () => openKeeper({ save, read: () => box.kept, write: (value) => { box.kept = value; } });
  const pass = async (ms: number) => { for (let at = 0; at < ms; at += 100) { mock.timers.tick(100); for (let turn = 0; turn < 10; turn += 1) await Promise.resolve(); } };
  const elsewhere = (text: string) => { there.text = text; there.version += 1; };
  return { there, box, open, pass, elsewhere };
};
const shown = (keeper: ReturnType<typeof openKeeper>) => { const { text, status, other } = keeper.state(); return [text, status, other?.text ?? null]; };

test("what is typed is saved within two seconds, also while more is typed", async () => {
  const { there, box, open, pass } = world();
  const keeper = open();
  assert.equal(keeper.state().text, null); // Not known yet.
  keeper.receive({ text: "", version: 0 });
  assert.deepEqual(shown(keeper), ["", "saved", null]);
  keeper.write("a");
  assert.deepEqual(shown(keeper), ["a", "saving", null]);
  for (let at = 0; at < 10; at += 1) { await pass(300); keeper.write(`a${at}`); }
  assert.ok(there.version >= 2, String(there.version));
  await pass(1500);
  assert.deepEqual([there.text, shown(keeper), box.kept], ["a9", ["a9", "saved", null], ""]);
});

test("leaving saves at once", async () => {
  const { there, open, pass } = world();
  const keeper = open();
  keeper.receive({ text: "", version: 0 });
  keeper.write("a");
  keeper.flush();
  await pass(0.1);
  assert.equal(there.text, "a");
});

test("without a connection the text is kept, says why, and is saved once there is one, also after the page was loaded again", async () => {
  const { there, box, open, pass } = world({ text: "Before", version: 3 });
  let keeper = open();
  keeper.receive({ ...there });
  box.cut = "there";
  keeper.write("After");
  await pass(2000);
  assert.deepEqual(shown(keeper), ["After", "waiting", null]);
  assert.equal(keeper.state().problem, "Out of reach.");
  keeper.write("After all");
  keeper.close();
  keeper = open();
  assert.deepEqual(shown(keeper), ["After all", "saving", null]); // Before anything is heard from the server.
  await pass(3000);
  assert.equal(there.text, "Before");
  box.cut = null;
  await pass(6000);
  assert.deepEqual([there, shown(keeper), box.kept], [{ text: "After all", version: 5 }, ["After all", "saved", null], ""]);
});

test("a save whose answer was lost is not taken for another device's", async () => {
  const { there, box, open, pass } = world();
  const keeper = open();
  keeper.receive({ text: "", version: 0 });
  box.cut = "back";
  keeper.write("One");
  await pass(1500);
  assert.equal(there.text, "One");
  keeper.write("One two");
  keeper.receive({ ...there }); // Read meanwhile.
  box.cut = null;
  await pass(6000);
  assert.deepEqual([there, shown(keeper)], [{ text: "One two", version: 2 }, ["One two", "saved", null]]);
});

test("what another device saved shows here while nothing was typed", () => {
  const { there, open, elsewhere } = world({ text: "One", version: 1 });
  const keeper = open();
  keeper.receive({ ...there });
  const { given } = keeper.state();
  elsewhere("Two");
  keeper.receive({ ...there });
  assert.deepEqual(shown(keeper), ["Two", "saved", null]);
  assert.notEqual(keeper.state().given, given); // The editor has to take it.
  keeper.receive({ text: "One", version: 1 }); // An answer that was slow.
  assert.deepEqual(shown(keeper), ["Two", "saved", null]);
});

for (const how of ["save", "read"] as const) test(`when another device saved in between, neither text is lost (found by the ${how})`, async () => {
  const { there, box, open, pass, elsewhere } = world({ text: "One", version: 1 });
  let keeper = open();
  keeper.receive({ ...there });
  elsewhere("Theirs");
  keeper.write("Mine");
  if (how === "read") keeper.receive({ ...there });
  await pass(5000);
  assert.deepEqual([shown(keeper), there.text], [["Mine", "conflict", "Theirs"], "Theirs"]);
  keeper.write("Mine too"); // Going on does not decide it.
  await pass(5000);
  assert.deepEqual([shown(keeper), there.text], [["Mine too", "conflict", "Theirs"], "Theirs"]);
  keeper.close();
  keeper = open();
  await pass(2000);
  assert.deepEqual(shown(keeper), ["Mine too", "conflict", "Theirs"]);
  elsewhere("Theirs too");
  keeper.receive({ ...there });
  keeper.settle("both");
  await pass(2000);
  assert.deepEqual([shown(keeper), there.text, box.kept], [["Theirs too\n\n---\n\nMine too", "saved", null], "Theirs too\n\n---\n\nMine too", ""]);
});

test("of two texts either can be kept alone", async () => {
  for (const [which, left] of [["mine", "Mine"], ["other", "Theirs"]] as const) {
    const { there, open, pass, elsewhere } = world({ text: "One", version: 1 });
    const keeper = open();
    keeper.receive({ ...there });
    keeper.write("Mine");
    elsewhere("Theirs");
    await pass(2000);
    keeper.settle(which);
    await pass(2000);
    assert.deepEqual([shown(keeper), there.text], [[left, "saved", null], left]);
  }
});

test("typing back to what was saved leaves nothing to save", async () => {
  const { there, box, open, pass } = world({ text: "One", version: 1 });
  const keeper = open();
  keeper.receive({ ...there });
  keeper.write("One!");
  keeper.write("One");
  await pass(2000);
  assert.deepEqual([shown(keeper), box.sent, box.kept], [["One", "saved", null], [], ""]);
});

test("notes that are refused stay and are tried again once they changed, and those of a project that is gone are let go", async () => {
  const { box, open, pass } = world();
  const keeper = open();
  keeper.receive({ text: "", version: 0 });
  box.refuses = { problem: "Too long.", status: 400 };
  keeper.write("Long");
  await pass(20_000);
  assert.deepEqual([shown(keeper), keeper.state().problem, box.sent.length], [["Long", "refused", null], "Too long.", 1]);
  box.refuses = { problem: "There is no such project.", status: 404 };
  keeper.write("Short");
  await pass(2000);
  assert.equal(box.kept, "");
});

test("a draft that cannot be read is none", () => {
  for (const kept of ["{", "null", '{"text":1}']) assert.equal(world({ kept }).open().state().text, null);
});
