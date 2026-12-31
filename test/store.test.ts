// What the store reads of its folder, and how often.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs, { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, mock, test } from "node:test";
import { checkPost, openStore } from "../src/store.ts";
import type { Artifact, Post } from "../src/shared.ts";
import { png, track, video } from "./media.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-store-"));
after(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => { mock.restoreAll(); syncBuiltinESMExports(); });
writeFileSync(join(root, "a.log"), "x");
const withFile = (key: string) => checkPost({ key, workspace: "notebook", spec: "940", kind: "message", title: key, artifacts: [{ path: join(root, "a.log") }] });
// Writes the file of a post by hand. Each has a time of its own, since the store reads one again only once that changed, and some
// filesystems give two that are written at once the same.
let written = 0;
const damage = (folder: string, post: Partial<Record<keyof Post, unknown>>) => {
  const path = join(folder, "posts", `${createHash("sha256").update(JSON.stringify(["notebook", "", post.key])).digest("hex")}.json`);
  writeFileSync(path, JSON.stringify(post));
  fs.utimesSync(path, new Date(), new Date(Date.UTC(2026, 0, 1) + 1000 * (written += 1)));
  return path;
};
// Counts what is asked of the folder of posts from here on.
const counted = (posts: string) => {
  const reads = (["readdirSync", "statSync", "readFileSync"] as const).map((name) => mock.method(fs, name));
  syncBuiltinESMExports();
  return () => reads.flatMap(({ mock }) => mock.calls).filter((call) => String(call.arguments[0]).startsWith(posts)).length;
};

test("a file is found by its id without a look at the posts, and one that is not there too", () => {
  const store = openStore(join(root, "found"));
  const ids = ["one", "two"].map((key) => store.post(withFile(key)).artifacts[0]!.id);
  store.posts();
  const looks = counted(join(store.folder, "posts"));
  assert.deepEqual([...ids, "0".repeat(32)].map((id) => store.artifact(id)?.name), ["a.log", "a.log", undefined]);
  assert.equal(looks(), 0);
  store.posts();
  assert.ok(looks() > 0); // It does count them.
});

test("a file that another process posted is found, and one whose post was replaced or lost is not", () => {
  const store = openStore(join(root, "changes"));
  const other = openStore(join(root, "changes"));
  store.posts();
  const first = other.post(withFile("one")).artifacts[0]!.id;
  assert.equal(store.artifact(first)?.name, "a.log");
  const second = other.post(withFile("one")).artifacts[0]!.id;
  assert.deepEqual([store.artifact(first), store.artifact(second)?.name], [null, "a.log"]);
  rmSync(join(store.folder, "posts"), { recursive: true });
  fs.mkdirSync(join(store.folder, "posts"));
  store.posts();
  assert.equal(store.artifact(second), null);
});

test("a post stored without its lists or what waits for it, or with something else there, is read whole however it is found", () => {
  const store = openStore(join(root, "damaged"));
  const { id } = store.post(withFile("whole")).artifacts[0]!;
  const damaged = (key: string, more: object) => {
    const question = { key, workspace: "notebook", spec: "940", kind: "question", title: key, options: [{ label: "A", description: "" }], recommendation: "A", postedAt: "2026-12-30T10:00:00.000Z", answer: null };
    damage(store.folder, { ...question, ...more });
  };
  damaged("without", {});
  damaged("other", { links: "x", artifacts: {}, waits: "x" });
  const lists = ({ key, links, artifacts, waits }: Post) => [key, links, artifacts.length, waits];
  assert.deepEqual(store.posts().map(lists).sort(), [["other", [], 0, null], ["whole", [], 1, null], ["without", [], 0, null]]);
  assert.equal(store.artifact(id)?.name, "a.log");
  assert.deepEqual(lists(store.find({ workspace: "notebook", key: "without" })!), ["without", [], 0, null]);
  assert.deepEqual(lists(store.answer({ workspace: "notebook", key: "other" }, () => ({ choice: "A", reason: "", by: "chat", at: "2026-12-30T11:00:00.000Z" }))!), ["other", [], 0, null]);
  for (const waits of [[], {}, { run: 5, wait: "w" }, { run: "ticket" }]) {
    damaged("without", { waits });
    assert.equal(store.find({ workspace: "notebook", key: "without" })!.waits, null, JSON.stringify(waits));
  }
  damaged("without", { waits: { run: "ticket", wait: "w" }, options: "x", links: [null], artifacts: [null, "x", { caption: "no id" }] });
  const { waits, options, links, artifacts } = store.posts().find(({ key }) => key === "without")!;
  assert.deepEqual([waits, options, links, artifacts], [{ run: "ticket", wait: "w" }, [], [], []]);
  damaged("other", { artifacts: {} });
  assert.equal(store.post(withFile("other")).artifacts.length, 1); // Posted again, it takes the damaged one's place.
});

test("no file is removed while a post lacks its list of files, though it is read with an empty one", () => {
  const store = openStore(join(root, "unswept"));
  const unnamed = join(store.folder, "media", "f".repeat(32));
  writeFileSync(unnamed, "x"); fs.utimesSync(unnamed, new Date(0), new Date(0));
  const said = mock.method(console, "error", () => {});
  const post = { key: "m", workspace: "notebook", spec: "940", kind: "message", title: "m", postedAt: "2026-12-30T10:00:00.000Z" };
  for (const more of [{}, { artifacts: {} }, { artifacts: [null] }, { artifacts: [{ caption: "no id" }] }]) {
    damage(store.folder, { ...post, ...more });
    assert.equal(store.posts()[0]!.artifacts.length, 0);
    assert.equal(store.sweep(), 0);
  }
  // An answer to it does not hide what it lacks.
  const path = damage(store.folder, { ...post, kind: "question" });
  assert.equal(store.answer({ workspace: "notebook", key: "m" }, () => ({ choice: "A", reason: "", by: "chat", at: "2026-12-30T11:00:00.000Z" }))!.answer!.choice, "A");
  assert.equal(store.find({ workspace: "notebook", key: "m" })!.answer!.choice, "A");
  assert.equal(store.sweep(), 0);
  assert.equal(said.mock.callCount(), 5);
  rmSync(path);
  assert.equal(store.sweep(), 1);
});

const shapes = (post: Post) => post.artifacts.map(({ name, width, height }) => [name, width, height]);
const withMedia = (key: string) => {
  const files: [string, string | Buffer][] = [["a.png", png(300, 200)], ["b.mp4", video([track(640, 360, { turn: 90 })])], ["cut.png", png(300, 200).subarray(0, 12)], ["c.txt", "x"]];
  return checkPost({ key, workspace: "notebook", spec: "940", kind: "message", title: key, artifacts: files.map(([name, content]) => { writeFileSync(join(root, name), content); return { path: join(root, name) }; }) });
};
const SHAPES = [["a.png", 300, 200], ["b.mp4", 360, 640], ["cut.png", null, null], ["c.txt", null, null]];

test("a picture and a video are kept with their width and height, and one that is damaged without", () => {
  const store = openStore(join(root, "shapes"));
  assert.deepEqual(shapes(store.post(withMedia("m"))), SHAPES);
  assert.deepEqual(shapes(JSON.parse(fs.readFileSync(join(store.folder, "posts", fs.readdirSync(join(store.folder, "posts"))[0]!), "utf8"))), SHAPES);
});

test("what was posted before has its width and height too, however it is found, and its post stays as it was written", () => {
  const store = openStore(join(root, "shapes-before"));
  const kept = store.post(withMedia("m"));
  const before = kept.artifacts.map(({ width, height, ...artifact }) => artifact);
  for (const more of [{}, { width: "300", height: 200 }, { width: 300 }, { width: -1, height: 5 }]) {
    const path = damage(store.folder, { ...kept, artifacts: before.map((each) => ({ ...each, ...more })) });
    const text = fs.readFileSync(path, "utf8");
    assert.deepEqual(shapes(store.posts()[0]!), SHAPES, JSON.stringify(more));
    assert.deepEqual(shapes(store.find(kept)!), SHAPES);
    assert.deepEqual([store.artifact(kept.artifacts[0]!.id)!.width, store.artifact(kept.artifacts[0]!.id)!.height], [300, 200]);
    assert.equal(fs.readFileSync(path, "utf8"), text);
  }
  // Its file is gone, and it still shows.
  rmSync(join(store.folder, "media", kept.artifacts[0]!.id));
  damage(store.folder, { ...kept, artifacts: before });
  assert.deepEqual(shapes(store.posts()[0]!)[0], ["a.png", null, null]);
});

test("the content of a file is not looked at again while its post stays as it is", () => {
  const store = openStore(join(root, "shapes-once"));
  const kept = store.post(withMedia("m"));
  damage(store.folder, { ...kept, artifacts: kept.artifacts.map(({ width, height, ...artifact }) => artifact as Artifact) });
  const opened = mock.method(fs, "openSync");
  syncBuiltinESMExports();
  store.posts();
  const first = opened.mock.callCount();
  assert.ok(first > 0);
  store.posts();
  assert.equal(opened.mock.callCount(), first);
});
