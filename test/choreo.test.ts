import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { typeOf } from "../src/store.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-test-"));
after(() => rmSync(root, { recursive: true, force: true }));
const cli = join(import.meta.dirname, "../src/cli.ts");
let folder = "";
let made = 0;
beforeEach(() => { folder = join(root, `store-${made += 1}`); });
const choreo = (args: string[], input = "") => {
  const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", cli, ...args], {
    input, encoding: "utf8", env: { ...process.env, CHOREO_FOLDER: folder, T3_FOLDER: join(root, "t3") } });
  return { code: done.status, out: done.stdout.trim(), error: done.stderr.trim() };
};
const post = (value: unknown) => choreo(["post"], JSON.stringify(value));
const posts = () => readdirSync(join(folder, "posts")).map((name) => JSON.parse(readFileSync(join(folder, "posts", name), "utf8")));
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(20)]);
const picture = (name: string, content: Buffer | string = PNG) => { const path = join(root, name); writeFileSync(path, content); return path; };
const note = { key: "k", project: "notebook", kind: "note", title: "T" };
const build = { key: "b", project: "notebook", spec: "940", kind: "build", title: "B", whatsNew: "New", whatToTry: ["Try"], links: [{ label: "iPhone", url: "https://x.test/SECRET" }] };

before(() => {
  mkdirSync(join(root, "t3"));
  writeFileSync(join(root, "t3/environment-id"), "env");
  const db = new DatabaseSync(join(root, "t3/statev2.sqlite"));
  db.exec(`create table workflow_runs (run_id, workflow, title, status, detail, input_json, result_json, parent_run_id, parent_wait, started_at, ended_at);
    create table workflow_steps (run_id, name, kind, status, detail, thread_id, started_at, ended_at, result_json);
    create table workflow_waits (run_id, name, request_json, signalled_at);
    create table orchestration_v2_projection_threads (thread_id, title, updated_at, payload_json);
    create table orchestration_v2_projection_runtime_requests (thread_id, status);`);
  const run = db.prepare("insert into workflow_runs values (?, ?, ?, ?, null, ?, null, ?, null, ?, null)");
  run.run("spec", "implement-spec", "Spec #940", "waiting", '{"spec":940,"branch":"spec-x","notify":"first"}', null, "2026-12-30T01:00:00Z");
  run.run("ticket", "implement-ticket", "#1200", "waiting", '{"ticket":1200,"base":"spec-x"}', "spec", "2026-12-30T01:01:00Z");
  run.run("old", "implement-spec", "Spec #939", "completed", '{"spec":939,"branch":"spec-y","notify":"first"}', null, "2026-12-29T01:00:00Z");
  for (const id of ["first", "second", "third"]) db.prepare("insert into orchestration_v2_projection_threads values (?, ?, '2026-12-30T01:00:00Z', '{}')").run(id, `Thread ${id}`);
  db.close();
});

test("a post keeps a copy of its pictures, in a folder only the owner can open", () => {
  const path = picture("a.png");
  assert.equal(post({ ...note, kind: "pictures", pictures: [{ path, caption: "C" }] }).code, 0);
  rmSync(path);
  const [kept] = posts();
  assert.equal(kept.pictures[0].caption, "C");
  assert.deepEqual(readFileSync(join(folder, "media", `${kept.pictures[0].id}.png`)), PNG);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
});

test("the same key replaces the earlier post and its pictures", () => {
  post({ ...note, pictures: [{ path: picture("a.png") }] });
  assert.equal(post({ ...note, title: "Second" }).code, 0);
  assert.deepEqual(posts().map((each) => each.title), ["Second"]);
  assert.deepEqual(readdirSync(join(folder, "media")), []);
});

test("with only a run, the spec and ticket come from its parents", () => {
  assert.equal(post({ ...note, run: "ticket" }).code, 0);
  assert.deepEqual([posts()[0].spec, posts()[0].ticket], ["940", "1200"]);
  assert.match(post({ ...note, run: "nope" }).error, /no workflow run nope/);
});

test("wrong input exits 1 with a plain reason and keeps nothing", () => {
  const cases: [unknown, RegExp][] = [
    [{ ...note, title: undefined }, /"title" is missing/], [{ ...note, titel: "x" }, /unknown field "titel"/],
    [{ ...note, kind: "x" }, /"kind" must be/], [{ ...note, project: "constructor" }, /"project" must be/], [{ ...note, spec: 940 }, /"spec" must be a string/],
    [{ ...build, whatsNew: undefined }, /"whatsNew" is missing/], [{ ...build, whatToTry: [] }, /needs "whatToTry"/],
    [{ ...build, links: [{ label: "x", url: "javascript:alert(1)" }] }, /not a web address/],
    [{ ...note, pictures: [{ path: "a.png" }] }, /not an absolute path/], [{ ...note, pictures: [{ path: "/nowhere/a.png" }] }, /there is no file/],
    [{ ...note, pictures: [{ path: picture("a.svg", "<svg/>") }] }, /is not a png/],
    [{ ...note, pictures: [{ path: picture("good.png") }, { path: picture("fake.png", "<html>") }] }, /the content of .*fake\.png/],
  ];
  for (const [value, reason] of cases) {
    const done = post(value);
    assert.deepEqual([done.code, reason.test(done.error)], [1, true], done.error);
  }
  assert.equal(existsSync(join(folder, "posts")) ? posts().length : 0, 0);
  assert.deepEqual(existsSync(join(folder, "media")) ? readdirSync(join(folder, "media")) : [], []);
});

test("a secret link is never printed", () => {
  const good = post(build);
  const broken = choreo(["post"], '{"links":[{"url":"https://x.test/SECRET"}');
  const bad = post({ ...build, links: [{ label: "x", url: "SECRET not a url" }] });
  assert.deepEqual([good.code, broken.code, bad.code], [0, 1, 1]);
  assert.doesNotMatch([good, broken, bad].map((each) => each.out + each.error).join(), /SECRET/);
});

test("content decides a picture's type, and HEIC is not MP4", () => {
  const ftyp = (brand: string) => Buffer.from(`\0\0\0\x18ftyp${brand}`, "latin1");
  assert.deepEqual([typeOf(PNG), typeOf(ftyp("qt  ")), typeOf(ftyp("isom")), typeOf(ftyp("heic")), typeOf(Buffer.from("GIF89a"))], ["png", "mov", "mp4", null, "gif"]);
});

test("follow moves a live run's messages, merges, and going back removes the entry", () => {
  mkdirSync(folder); writeFileSync(join(folder, "threads.json"), '{"other":"kept"}');
  const threads = () => JSON.parse(readFileSync(join(folder, "threads.json"), "utf8"));
  const moved = choreo(["follow", "940", "--thread", "second"]);
  assert.equal(moved.code, 0, moved.error);
  assert.match(moved.out, /Run: spec .*\nState: waiting\nPrevious thread: first \(Thread first\)\nNow heard by: second/);
  assert.deepEqual(threads(), { other: "kept", first: "second" });
  assert.match(choreo(["follow", "#940", "--thread", "third"]).out, /Previous thread: second/);
  assert.equal(choreo(["follow", "940", "--thread", "first"]).code, 0);
  assert.deepEqual(threads(), { other: "kept" });
});

test("follow says when nothing is live, and refuses a thread T3 does not have", () => {
  const ended = choreo(["follow", "939", "--thread", "second"]);
  assert.deepEqual([ended.code, /no live run/.test(ended.error)], [3, true]);
  assert.deepEqual([choreo(["follow", "940", "--thread", "nope"]).code, existsSync(join(folder, "threads.json"))], [1, false]);
});

test("follows at the same moment all land", async () => {
  mkdirSync(folder);
  const { openStore } = await import("../src/store.ts");
  openStore(folder);
  await Promise.all(["a", "b", "c", "d"].map((id) => new Promise((done) => spawn(process.execPath,
    ["-e", `import(${JSON.stringify(join(import.meta.dirname, "../src/store.ts"))}).then((m) => m.openStore(${JSON.stringify(folder)}).follow("${id}", "x"))`]).on("exit", done))));
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(folder, "threads.json"), "utf8"))).sort(), ["a", "b", "c", "d"]);
});
