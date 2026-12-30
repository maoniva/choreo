import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { checkPost, openStore } from "../src/store.ts";
import { askingT3, WAIT } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-server-"));
const PORT = 47470 + (process.pid % 400);
const HOST = `127.0.0.1:${PORT}`;
const calls = join(root, "calls");
let server: ChildProcess;
let db: DatabaseSync;
const store = openStore(join(root, "store"));

const ask = (method: string, path: string, headers: Record<string, string> = {}, body = "") => new Promise<{ status: number; body: string; headers: any }>((done, failed) => {
  const sent = request({ host: "127.0.0.1", port: PORT, method, path, headers: { host: HOST, ...headers } }, (response) => {
    const chunks: Buffer[] = [];
    response.on("data", (chunk) => chunks.push(chunk)).on("end", () => done({ status: response.statusCode!, body: Buffer.concat(chunks).toString("latin1"), headers: response.headers }));
  });
  sent.on("error", failed).end(body);
});
const own = { origin: `http://${HOST}`, "content-type": "application/json", "sec-fetch-site": "same-origin" };
const answer = (value: object, headers: Record<string, string> = own) => ask("POST", "/api/answer", headers, JSON.stringify({ run: "ticket", wait: WAIT, choice: "Above the word", ...value }));
const state = async () => JSON.parse(Buffer.from((await ask("GET", "/api/state")).body, "latin1").toString("utf8"));

before(async () => {
  db = askingT3(join(root, "t3"));
  const t3 = join(root, "fake-t3");
  // Writes down each argument on its own line, so a split or run by a shell would show.
  writeFileSync(t3, `#!/bin/sh\nfor each in "$@"; do printf '%s\\n' "$each" >> ${calls}; done\n`);
  chmodSync(t3, 0o755);
  server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../src/server.ts")], {
    env: { HOME: root, PATH: "/usr/bin:/bin", PORT: String(PORT), T3_FOLDER: join(root, "t3"), CHOREO_FOLDER: store.folder, T3_CLI: t3, GH_CLI: "/nonexistent" }, stdio: "ignore" });
  for (let tries = 0; tries < 100; tries += 1) { try { await ask("GET", "/"); return; } catch { await new Promise((done) => setTimeout(done, 50)); } }
  throw new Error("the server did not start");
});
after(() => { server.kill(); rmSync(root, { recursive: true, force: true }); });
beforeEach(() => rmSync(calls, { force: true }));

test("a question comes with its options and the agent's recommendation", async () => {
  const [question] = (await state()).specs[0].tickets.find((each: any) => each.id === "1200").questions;
  assert.deepEqual([question.text, question.recommendation, question.why], ["The menu can open above or below the word. Which should it be?", "Above the word", "A finger covers what is below it."]);
  assert.deepEqual(question.choices.map((each: any) => [each.value, each.requireReason]), [["Above the word", false], ["Below the word", false], ["Something else", true]]);
});

test("an answer reaches t3 as it was written, whatever is in it", async () => {
  const reason = "It's $(touch /tmp/x) `id` \"fine\"";
  assert.equal((await answer({ choice: "Something else", reason })).status, 200);
  assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), ["workflow", "signal", "--run", "ticket", "--wait", WAIT, JSON.stringify({ choice: "Something else", reason })]);
});

test("only Choreo's own page can answer", async () => {
  const { origin, ...noOrigin } = own;
  for (const headers of [{ ...own, origin: "https://evil.test" }, noOrigin, { ...own, "content-type": "text/plain" }, { ...own, "sec-fetch-site": "cross-site" }, { ...own, host: "evil.test", origin: "http://evil.test" }])
    assert.equal((await answer({}, headers)).status, 403);
  assert.equal(existsSync(calls), false);
});

test("an answer must be one of the options, and in words where the option asks for them", async () => {
  assert.equal((await answer({ choice: "Sideways" })).status, 400);
  assert.equal((await answer({ choice: "Something else", reason: "  " })).status, 400);
  assert.equal((await answer({ choice: 5 })).status, 400);
  assert.equal((await answer({ wait: "implement" })).status, 409);
  assert.equal(existsSync(calls), false);
});

test("only a project's newest build keeps its links", async () => {
  const build = (key: string, project: string) => checkPost({ key, project, kind: "build", title: key, whatsNew: "n", whatToTry: ["t"], links: [{ label: "l", url: `https://x.test/${key}` }] });
  store.post(build("one", "notebook"), new Date("2026-12-30T01:00:00Z"));
  store.post(build("ecos", "ecos"), new Date("2026-12-30T02:00:00Z"));
  store.post(build("two", "notebook"), new Date("2026-12-30T03:00:00Z"));
  await new Promise((done) => setTimeout(done, 2100));
  assert.deepEqual((await state()).posts.map((post: any) => [post.title, post.replaced, post.links.length]), [["two", false, 1], ["ecos", false, 1], ["one", true, 0]]);
});

test("a picture is served by its id, whole or in part, and nothing else is", async () => {
  const path = join(root, "a.png");
  writeFileSync(path, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("0123456789")]));
  const { id } = store.post(checkPost({ key: "p", project: "notebook", kind: "pictures", title: "p", pictures: [{ path }] })).pictures[0]!;
  const whole = await ask("GET", `/media/${id}`);
  assert.deepEqual([whole.status, whole.headers["content-type"], whole.body.length], [200, "image/png", 18]);
  const part = await ask("GET", `/media/${id}`, { range: "bytes=8-11" });
  assert.deepEqual([part.status, part.body, part.headers["content-range"]], [206, "0123", "bytes 8-11/18"]);
  assert.equal((await ask("GET", `/media/${id}`, { range: "bytes=-2" })).body, "89");
  assert.equal((await ask("GET", `/media/${id}`, { range: "bytes=99-" })).status, 416);
  for (const other of ["/media/../threads.json", "/media/..%2fthreads.json", `/media/${"0".repeat(32)}`, "/posts"]) assert.equal((await ask("GET", other)).status, 404);
});

test("a question answered elsewhere can no longer be answered", async () => {
  db.exec("update workflow_waits set signalled_at = '2026-12-30T04:00:00Z'");
  const late = await answer({});
  assert.deepEqual([late.status, JSON.parse(late.body).error], [409, "This question is no longer open."]);
  assert.equal(existsSync(calls), false);
});
