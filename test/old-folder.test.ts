// A folder as Choreo left it when a post said "project" and its file was named by its key alone.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { checkAttachment, checkPost, openStore } from "../src/store.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-old-"));
after(() => rmSync(root, { recursive: true, force: true }));
let made = 0;
let folder = "";
const fileOf = (key: string) => join(folder, "posts", `${createHash("sha256").update(key).digest("hex")}.json`);
const old = { project: "notebook", spec: "940", ticket: null, run: null, text: "", from: "", options: [], recommendation: "", why: "", waits: null, links: [], artifacts: [], postedAt: "2026-12-30T10:00:00.000Z", answer: null };
const options = [{ label: "Above", description: "" }, { label: "Below", description: "" }];
const REPLY = "a".repeat(32);
beforeEach(() => {
  folder = join(root, String(made += 1));
  for (const each of ["posts", "replies"]) mkdirSync(join(folder, each), { recursive: true });
  const write = (path: string, value: object) => writeFileSync(path, JSON.stringify(value));
  write(fileOf("m"), { ...old, key: "m", kind: "message", title: "Said before" });
  write(fileOf("q"), { ...old, key: "q", kind: "question", title: "Above or below?", options, recommendation: "Above", why: "Fingers" });
  write(fileOf("attachment\nm"), { ...old, key: "m", kind: "attachment", title: "Files", links: [{ label: "x", url: "https://x.test" }] });
  write(join(folder, "replies", `${REPLY}.json`), { id: REPLY, to: "m", project: "notebook", spec: "940", text: "Larger", delivery: "failed", at: "2026-12-30T10:05:00.000Z", thread: null, problem: "x" });
});
const files = () => readdirSync(join(folder, "posts")).sort();

test("old posts and replies are read with their workspace, and reading rewrites nothing", () => {
  const before = files().map((name) => readFileSync(join(folder, "posts", name), "utf8"));
  const store = openStore(folder);
  assert.deepEqual(store.posts().map((each) => [each.kind, each.workspace, each.spec, "project" in each]).sort(), [["attachment", "notebook", "940", false], ["message", "notebook", "940", false], ["question", "notebook", "940", false]]);
  assert.deepEqual(store.replies().map((each) => [each.workspace, each.to, "project" in each]), [["notebook", "m", false]]);
  assert.equal(store.find({ workspace: "notebook", key: "m" })!.title, "Said before");
  assert.deepEqual(files().map((name) => readFileSync(join(folder, "posts", name), "utf8")), before);
});

test("an old question is answered, and an old post and attachment are replaced, in place", () => {
  const store = openStore(folder);
  const before = files();
  store.answer({ workspace: "notebook", key: "q" }, () => ({ choice: "Below", reason: "", by: "chat", at: "2026-12-30T11:00:00.000Z" }));
  const again = store.post(checkPost({ key: "q", workspace: "notebook", spec: "940", kind: "question", title: "Above or below?", options, recommendation: "Above", why: "Reworded" }));
  assert.ok(again.answer?.choice === "Below");
  store.post(checkPost({ key: "m", project: "notebook", spec: "940", kind: "message", title: "Said anew" }));
  store.post(checkAttachment({ key: "m", workspace: "notebook", spec: "940", title: "New files", links: [{ label: "y", url: "https://y.test" }] }));
  assert.deepEqual(store.posts().map((each) => each.title).sort(), ["Above or below?", "New files", "Said anew"]);
  assert.deepEqual(files(), before);
  assert.equal(store.changeReply(REPLY, (now) => ({ ...now, delivery: "sent" }))!.workspace, "notebook");
});

test("another workspace's post of an old key stands beside the old one", () => {
  const store = openStore(folder);
  assert.equal(store.find({ workspace: "choreo", key: "m" }), null);
  store.post(checkPost({ key: "m", workspace: "choreo", spec: "12", kind: "message", title: "Choreo's" }));
  assert.deepEqual(["notebook", "choreo"].map((workspace) => store.find({ workspace, key: "m" })!.title), ["Said before", "Choreo's"]);
});
