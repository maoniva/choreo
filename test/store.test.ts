// What the store reads of its folder, and how often.
import assert from "node:assert/strict";
import fs, { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, mock, test } from "node:test";
import { checkPost, openStore } from "../src/store.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-store-"));
after(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => { mock.restoreAll(); syncBuiltinESMExports(); });
writeFileSync(join(root, "a.log"), "x");
const withFile = (key: string) => checkPost({ key, workspace: "notebook", spec: "940", kind: "message", title: key, artifacts: [{ path: join(root, "a.log") }] });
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

test("a post stored without its lists of links and artifacts is read with empty ones, beside the others", () => {
  const store = openStore(join(root, "damaged"));
  const { id } = store.post(withFile("whole")).artifacts[0]!;
  writeFileSync(join(store.folder, "posts", "damaged.json"), JSON.stringify({ key: "damaged", workspace: "notebook", spec: "940", kind: "message", title: "damaged", postedAt: "2026-12-30T10:00:00.000Z" }));
  assert.deepEqual(store.posts().map((post) => [post.key, post.links.length, post.artifacts.length]).sort(), [["damaged", 0, 0], ["whole", 0, 1]]);
  assert.equal(store.artifact(id)?.name, "a.log");
});
