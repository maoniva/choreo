import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { openStore } from "../src/store.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-lock-"));
after(() => rmSync(root, { recursive: true, force: true }));
let folder = "";
let made = 0;
beforeEach(() => { folder = join(root, `store-${made += 1}`); });

// Each follows some threads one after the other, in a process of its own.
const writers = (names: string[], each: number) => Promise.all(names.map((name) => new Promise<number | null>((done) => spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "-e",
  `import(${JSON.stringify(join(import.meta.dirname, "../src/store.ts"))}).then((m) => { const store = m.openStore(${JSON.stringify(folder)}); for (let at = 0; at < ${each}; at += 1) store.follow("${name}" + at, "x"); })`]).on("exit", done))));
const followed = () => Object.keys(JSON.parse(readFileSync(join(folder, "threads.json"), "utf8"))).sort();
const NAMES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const all = (each: number) => NAMES.flatMap((name) => Array.from({ length: each }, (_, at) => name + at)).sort();
// A lock as Choreo makes it, or empty, as its earlier versions did.
const lockFrom = (msAgo: number, empty = false) => { const lock = join(folder, "lock"); mkdirSync(lock, { recursive: true }); if (!empty) writeFileSync(join(lock, "held"), ""); const at = new Date(Date.now() - msAgo); utimesSync(lock, at, at); };

test("follows at the same moment all land", async () => {
  assert.deepEqual([await writers(NAMES, 5), followed()], [NAMES.map(() => 0), all(5)]);
});

// Eight processes come upon the same left lock at the same instant, in one folder after the other.
test("a lock that a crash left is taken over by one writer, and no write is lost", async () => {
  const folders = Array.from({ length: 60 }, (_, at) => join(root, `left-${at}`));
  folders.forEach((each, at) => { folder = each; lockFrom(60_000, at % 2 === 0); });
  const start = Date.now() + 1000;
  const codes = await Promise.all(NAMES.map((name) => new Promise((done) => spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "-e",
    `import(${JSON.stringify(join(import.meta.dirname, "../src/store.ts"))}).then((m) => { ${JSON.stringify(folders)}.map((each) => m.openStore(each)).forEach((store, at) => {
      while (Date.now() < ${start} + at * 20); store.follow("${name}0", "x"); store.follow("${name}1", "x"); }); })`]).on("exit", done))));
  const lost = folders.filter((each) => { folder = each; return JSON.stringify(followed()) !== JSON.stringify(all(2)); });
  assert.deepEqual([codes, lost, folders.filter((each) => existsSync(join(each, "lock")))], [NAMES.map(() => 0), [], []]);
});

test("a writer waits until a lock counts as left, and does not give up before", async () => {
  lockFrom(4000);
  assert.deepEqual([await writers(["a", "b"], 1), followed()], [[0, 0], ["a0", "b0"]]);
});

// Runs `work` in this process with another writer in the middle of it: `first` just before the first rename that `when` picks, and
// `waits` in place of each wait for the lock.
const amid = (work: () => void, { when = () => false, first = () => {}, waits = () => {} }: { when?: (from: string, to: string) => boolean; first?: () => void; waits?: () => void }) => {
  const [rename, wait] = [fs.renameSync, Atomics.wait];
  let done = false;
  fs.renameSync = (from, to) => { if (!done && when(String(from), String(to))) { done = true; first(); } rename(from, to); };
  Atomics.wait = (() => { waits(); return "timed-out"; }) as typeof Atomics.wait;
  syncBuiltinESMExports();
  try { work(); } finally { fs.renameSync = rename; syncBuiltinESMExports(); Atomics.wait = wait; }
};
const mark = () => { const at = statSync(join(folder, "lock"), { throwIfNoEntry: false }); return at && `${at.ino} ${at.mtimeMs}`; };
// The one who held it is done, and another has it now. Some filesystems give the new folder the inode of the one before.
const passOn = (sameInode: boolean, at = new Date()) => {
  const lock = join(folder, "lock");
  if (!sameInode) { renameSync(lock, join(folder, "before")); mkdirSync(lock); writeFileSync(join(lock, "held"), ""); }
  utimesSync(lock, at, at);
  return mark();
};

for (const sameInode of [false, true]) {
  const which = sameInode ? ", also under the same inode" : "";
  test(`a lock that changed hands while it was judged as left stays with its new holder${which}`, () => {
    const store = openStore(folder);
    lockFrom(60_000);
    let theirs: string | undefined;
    const found: (string | undefined)[] = [];
    amid(() => store.follow("a", "x"), {
      when: (_, to) => to.includes("lock-left-"), first: () => { theirs = passOn(sameInode); },
      waits: () => { found.push(mark()); rmSync(join(folder, "lock"), { recursive: true, force: true }); },
    });
    assert.ok(theirs);
    assert.deepEqual([found, followed()], [[theirs], ["a"]]);
  });

  test(`a holder whose lock was taken over leaves the new one alone${which}`, () => {
    const store = openStore(folder);
    let theirs: string | undefined;
    amid(() => store.follow("a", "x"), { when: (from) => from === join(folder, "lock"), first: () => { theirs = passOn(sameInode, new Date(Date.now() + 5)); } });
    assert.ok(theirs);
    assert.equal(mark(), theirs);
  });

  test(`a writer that others were before waits as long for the last of them${which}`, () => {
    const store = openStore(folder);
    lockFrom(0);
    const start = Date.now();
    mock.timers.enable({ apis: ["Date"], now: start });
    let passed = false;
    try {
      amid(() => store.follow("a", "x"), { waits: () => {
        mock.timers.tick(500);
        // Its holder changes after 9 seconds, and this one crashes.
        if (!passed && Date.now() - start >= 9_000) { passed = true; passOn(sameInode, new Date(Date.now() + 9_000)); }
      } });
    } finally { mock.timers.reset(); }
    assert.deepEqual([passed, followed()], [true, ["a"]]);
  });
}
