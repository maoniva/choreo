import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";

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
const lockFrom = (msAgo: number) => { const lock = join(folder, "lock"); mkdirSync(lock, { recursive: true }); const at = new Date(Date.now() - msAgo); utimesSync(lock, at, at); };

test("follows at the same moment all land", async () => {
  assert.deepEqual([await writers(NAMES, 5), followed()], [NAMES.map(() => 0), all(5)]);
});

// Eight processes come upon the same left lock at the same instant, in one folder after the other.
test("a lock that a crash left is taken over by one writer, and no write is lost", async () => {
  const folders = Array.from({ length: 60 }, (_, at) => join(root, `left-${at}`));
  for (folder of folders) lockFrom(60_000);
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
