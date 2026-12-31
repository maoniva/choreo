import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { checkPost, openStore } from "../src/store.ts";
import { addItem, askingT3, WAIT } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-server-"));
const PORT = await new Promise<number>((done) => {
  const free = createServer().listen(0, "127.0.0.1", () => { const { port } = free.address() as AddressInfo; free.close(() => done(port)); });
});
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
  writeFileSync(t3, `#!/bin/sh\nfor each in "$@"; do printf '%s\\n' "$each" >> ${calls}; done\necho '{"delivery":"started","runId":"r"}'\n`);
  chmodSync(t3, 0o755);
  const gh = join(root, "fake-gh");
  writeFileSync(gh, `#!/bin/sh\ncase "$1 $2 $3 $5" in "issue view 1200 maoniva/notebook") echo '{"title":"The menus","state":"OPEN","body":"Do **this**","createdAt":"2026-12-30T10:00:00Z"}';; *) exit 1;; esac\n`);
  chmodSync(gh, 0o755);
  const tailscale = join(root, "fake-tailscale");
  writeFileSync(tailscale, `#!/bin/sh\necho '{"Self":{"DNSName":"machine.tail.ts.net.","UserID":1},"User":{"1":{"LoginName":"owner@example.com"}}}'\n`);
  chmodSync(tailscale, 0o755);
  mkdirSync(join(root, "page/assets"), { recursive: true });
  writeFileSync(join(root, "page/index.html"), "<!doctype html>page"); writeFileSync(join(root, "page/assets/index-Ab_1.js"), "1"); writeFileSync(join(root, "page/secret.json"), "{}");
  server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../src/server.ts")], {
    env: { HOME: root, PATH: "/usr/bin:/bin", PORT: String(PORT), T3_FOLDER: join(root, "t3"), CHOREO_FOLDER: store.folder, T3_CLI: t3, GH_CLI: gh, TAILSCALE_CLI: tailscale, PAGE_FOLDER: join(root, "page") }, stdio: "ignore" });
  for (let tries = 0; tries < 100; tries += 1) { try { await ask("GET", "/"); return; } catch { await new Promise((done) => setTimeout(done, 50)); } }
  throw new Error("the server did not start");
});
after(() => { server.kill(); rmSync(root, { recursive: true, force: true }); });
beforeEach(() => rmSync(calls, { force: true }));

const pageAnswer = (key: string) => { const { answer } = store.find({ workspace: "notebook", key })!; assert.ok(answer?.by === "page"); return answer; };
const later = () => new Promise((done) => setTimeout(done, 2050));
const askedAgo = (minutes: number) => db.prepare("update workflow_waits set opened_at = ?").run(new Date(Date.now() - minutes * 60_000).toISOString());
const rawQuestions = async () => (await state()).specs[0].tickets.find((each: any) => each.id === "1200").questions.length;

test("while GitHub is first read the page is served, and what it asks for waits", async () => {
  const gh = join(root, "slow-gh");
  writeFileSync(gh, `#!/bin/sh\nsleep 1\necho '{"data":{"q0":{"issue":{"title":"Read at last","state":"OPEN"}}}}'\n`);
  chmodSync(gh, 0o755);
  const slow = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../src/server.ts")], {
    env: { HOME: root, PATH: "/usr/bin:/bin", PORT: "0", T3_FOLDER: join(root, "t3"), CHOREO_FOLDER: store.folder, GH_CLI: gh, PAGE_FOLDER: join(root, "page") }, stdio: ["ignore", "pipe", "ignore"] });
  try {
    const said = await new Promise<string>((done) => slow.stdout!.once("data", (chunk) => done(String(chunk))));
    const at = said.trim().split(" ").at(-1)!;
    const asked = fetch(`${at}/api/state`).then((answer) => answer.text());
    const first = await Promise.race([asked.then(() => "state"), fetch(at).then(() => "page")]);
    assert.equal(first, "page");
    assert.match(await asked, /Read at last/);
  } finally { slow.kill(); }
});

test("a run's own question shows once the orchestrator has let it lie for 15 minutes", async () => {
  askedAgo(14); await later();
  assert.equal(await rawQuestions(), 0);
  askedAgo(16); await later();
  assert.equal(await rawQuestions(), 1);
});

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

const serveFile = async (name: string, content: Buffer | string) => {
  writeFileSync(join(root, name), content);
  const { id } = store.post(checkPost({ key: name, workspace: "notebook", kind: "message", title: name, artifacts: [{ path: join(root, name) }] })).artifacts[0]!;
  return `/media/${id}`;
};

test("an artifact is served by its id, whole or in part, and nothing else is", async () => {
  const path = await serveFile("a.png", Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("0123456789")]));
  const whole = await ask("GET", path);
  assert.deepEqual([whole.status, whole.headers["content-type"], whole.body.length], [200, "image/png", 18]);
  const part = await ask("GET", path, { range: "bytes=8-11" });
  assert.deepEqual([part.status, part.body, part.headers["content-range"]], [206, "0123", "bytes 8-11/18"]);
  assert.equal((await ask("GET", path, { range: "bytes=-2" })).body, "89");
  assert.equal((await ask("GET", path, { range: "bytes=99-" })).status, 416);
  for (const other of ["/media/../threads.json", "/media/..%2fthreads.json", `/media/${"0".repeat(32)}`, "/posts"]) assert.equal((await ask("GET", other)).status, 404);
});

test("html and svg are sandboxed without this page's origin, and other files download", async () => {
  for (const [name, content] of [["a.html", "<html><script>1</script>"], ["a.svg", "<svg><script>1</script></svg>"], ["a.log", "x"]] as const) {
    const { headers } = await ask("GET", await serveFile(name, content));
    const policy = headers["content-security-policy"];
    assert.match(policy, /sandbox/); assert.doesNotMatch(policy, /allow-same-origin/);
    assert.equal(headers["x-content-type-options"], "nosniff");
  }
  const zip = await ask("GET", await serveFile("it's é.zip", "PK\x03\x04"));
  assert.equal(zip.headers["content-disposition"], "attachment; filename*=UTF-8''it%27s%20%C3%A9.zip");
  assert.equal((await ask("GET", await serveFile("empty.txt", ""))).status, 200);
});

test("the built page is served, its assets for good, and nothing else beside it", async () => {
  const page = await ask("GET", "/");
  assert.deepEqual([page.status, page.body, page.headers["cache-control"]], [200, "<!doctype html>page", "no-cache"]);
  assert.match(page.headers["content-security-policy"], /script-src 'self'; style-src 'self';/);
  const asset = await ask("GET", "/assets/index-Ab_1.js");
  assert.deepEqual([asset.status, asset.headers["cache-control"]], [200, "public, max-age=31536000, immutable"]);
  for (const other of ["/secret.json", "/assets/../secret.json", "/assets/%2e%2e/secret.json", "/assets/gone.js"]) assert.equal((await ask("GET", other)).status, 404, other);
});

test("the activity of a spec or of one ticket comes by its key", async () => {
  const read = async (query: string) => JSON.parse(Buffer.from((await ask("GET", `/api/activity?${query}`)).body, "latin1").toString("utf8"));
  const all = await read("spec=notebook-940");
  assert.deepEqual(all.events.map((each: any) => each.title), ["Question asked", "Building", "Run started"]);
  assert.equal(all.events[0].notes[0].text, "The menu can open above or below the word. Which should it be?");
  assert.equal((await read("spec=notebook-940&ticket=1200&limit=1")).events.length, 1);
  assert.deepEqual(await read("spec=nope&limit=x"), { total: 0, events: [] });
});

test("the timeline of a spec comes by its key", async () => {
  const read = async (query: string) => JSON.parse(Buffer.from((await ask("GET", `/api/timeline?${query}`)).body, "latin1").toString("utf8"));
  const page = await read("spec=notebook-940");
  assert.equal(page.rows.length, page.total);
  assert.ok(page.rows.some((each: any) => each.event?.title === "Run started"));
  assert.deepEqual(await read("spec=nope"), { total: 0, width: 0, rows: [] });
});

test("a description comes only for what the board shows", async () => {
  const read = async (query: string) => { const { status, body } = await ask("GET", `/api/details?${query}`); return [status, JSON.parse(body).body]; };
  assert.deepEqual(await read("spec=notebook-940&ticket=1200"), [200, "Do **this**"]);
  assert.deepEqual(await read("spec=notebook-940&ticket=1201"), [502, undefined]);
  for (const other of ["spec=notebook-940&ticket=7", "spec=notebook-940&ticket=1200&view=pull", "spec=nope", ""]) assert.equal((await read(other))[0], 404, other);
});

// --- Posted questions

const posted = (key: string, more: object = {}) => store.post(checkPost({ key, workspace: "notebook", spec: "940", ticket: "1200", run: "ticket", kind: "question", title: "Above or below?",
  options: [{ label: "Above" }, { label: "Below" }], recommendation: "Above", why: "Fingers", ...more }));
const sentOn = (key: string) => { const { answer } = store.find({ workspace: "notebook", key })!; return answer?.by === "page" ? answer.delivery : null; };
// The server answers before T3 Code has it.
const delivered = async <A>(sent: Promise<A>) => {
  const done = await sent;
  for (let tries = 0; tries < 100 && [...store.replies(), ...store.posts().map((each) => each.answer)].some((each) => each && "delivery" in each && each.delivery === "sending"); tries += 1) await new Promise((next) => setTimeout(next, 20));
  return done;
};
const reply = (value: object, headers: Record<string, string> = own) => delivered(ask("POST", "/api/answer-posts", headers, JSON.stringify({ answers: Array.isArray(value) ? value : [value] })));

test("the default is sent too", async () => {
  posted("p1");
  assert.equal((await reply({ post: "p1", choice: "Above" })).status, 200);
  assert.equal(sentOn("p1"), "sent");
  assert.match(readFileSync(calls, "utf8"), /The owner chose: Above \(the default\)/);
});

test("another choice goes to the thread that follows the run", async () => {
  posted("p2"); store.follow("first", "second");
  assert.equal((await reply({ post: "p2", choice: "Below", reason: "It's `easier` $(x)" })).status, 200);
  assert.deepEqual([pageAnswer("p2").delivery, pageAnswer("p2").thread], ["sent", "second"]);
  assert.equal(readFileSync(calls, "utf8"), `thread
send
--json
second
The owner answered a question in Choreo.
Question: Above or below?
Where: notebook, spec 940, ticket 1200 (key p2)
Default, which the work went on with: Above
The owner chose: Below
In their words: It's \`easier\` $(x)
`);
  assert.equal((await reply({ post: "p2", choice: "Above" })).status, 409);
  store.follow("first", "first");
});

test("a default with a note is sent, and own words need words", async () => {
  posted("p3");
  assert.equal((await reply({ post: "p3", choice: "Something else" })).status, 400);
  assert.equal((await reply({ post: "p3", choice: "Sideways" })).status, 400);
  assert.equal((await reply({ post: "p3", choice: "Above" }, { ...own, origin: "null" })).status, 403);
  assert.equal((await reply({ post: "p3", choice: "Above", reason: "But larger" })).status, 200);
  assert.match(readFileSync(calls, "utf8"), /In their words: But larger\n/);
});

test("an answer that cannot be delivered is kept, and can be sent again", async () => {
  posted("p4", { run: undefined, spec: "77", ticket: undefined });
  assert.equal((await reply({ post: "p4", choice: "Below" })).status, 200);
  assert.deepEqual([pageAnswer("p4").choice, pageAnswer("p4").delivery, pageAnswer("p4").problem], ["Below", "failed", "no thread hears from this run"]);

  posted("p5");
  db.exec("insert into orchestration_v2_projection_runtime_requests values ('first', 'pending')");
  await reply({ post: "p5", choice: "Below" });
  assert.match(pageAnswer("p5").problem, /waiting for an answer/);
  assert.equal(existsSync(calls), false);
  db.exec("delete from orchestration_v2_projection_runtime_requests");
  assert.equal((await reply({ post: "p5", again: true })).status, 200);
  assert.equal(pageAnswer("p5").delivery, "sent");
  assert.equal((await reply({ post: "p5", again: true })).status, 409);
});

test("a question a run waits for takes the place of the run's own, and its answer says what to signal", async () => {
  askedAgo(60);
  posted("p6", { waits: { run: "ticket", wait: WAIT } });
  await later();
  assert.equal(await rawQuestions(), 0);
  await reply({ post: "p6", choice: "Above" });
  const told = readFileSync(calls, "utf8");
  assert.match(told, /\nDefault: Above\nThe owner chose: Above \(the default\)\n/);
  assert.ok(told.endsWith(`Run ticket waits for this at ${WAIT}: signal it.\n`), told);
  assert.doesNotMatch(told, /workflow\nsignal/);
});

test("several answers go as one message, without those answered elsewhere, and nothing is kept if one is wrong", async () => {
  for (const key of ["s1", "s2", "s3"]) posted(key, { title: `Which, ${key}?`, ticket: undefined, run: undefined });
  assert.equal((await reply([{ post: "s1", choice: "Above" }, { post: "s2", choice: "Sideways" }])).status, 400);
  assert.equal((await reply([])).status, 400);
  assert.deepEqual([sentOn("s1"), existsSync(calls)], [null, false]);
  store.answer({ workspace: "notebook", key: "s2" }, () => ({ choice: "Below", reason: "", by: "chat", at: new Date().toISOString() }));
  assert.equal((await reply([{ post: "s1", choice: "Above" }, { post: "s2", choice: "Above" }, { post: "s3", choice: "Something else", reason: "Beside it" }])).status, 200);
  assert.deepEqual([sentOn("s1"), store.find({ workspace: "notebook", key: "s2" })!.answer!.choice, sentOn("s3")], ["sent", "Below", "sent"]);
  assert.equal(readFileSync(calls, "utf8"), `thread
send
--json
first
The owner answered 2 questions in Choreo.

Question: Which, s1?
Where: notebook, spec 940 (key s1)
Default, which the work went on with: Above
The owner chose: Above (the default)

Question: Which, s3?
Where: notebook, spec 940 (key s3)
Default, which the work went on with: Above
The owner chose: Something else
In their words: Beside it
`);
});

// --- What the owner writes back

const write = (value: object, headers: Record<string, string> = own) => delivered(ask("POST", "/api/reply", headers, JSON.stringify(value)));
const written = (text: string) => store.replies().find((each) => each.text === text)!;

test("a reply goes to the orchestrator with what it is about", async () => {
  store.post(checkPost({ key: "m1", workspace: "notebook", spec: "940", kind: "message", title: "Both menus" }));
  assert.equal((await write({ to: "m1", text: " Make it $(x) larger " })).status, 200);
  const told = readFileSync(calls, "utf8");
  assert.ok(told.startsWith("thread\nsend\n--json\nfirst\nThe owner wrote to you in Choreo.\nOn the message: Both menus (notebook, spec 940, key m1)\nThey say: Make it $(x) larger\n\nThey read your answer in Choreo"), told);
  // What it is told to post is a post that Choreo takes.
  const answer = checkPost(JSON.parse(/\{.*\}/.exec(told)![0]));
  assert.deepEqual([answer.kind, answer.workspace, answer.spec], ["message", "notebook", "940"]);
  rmSync(calls);
  assert.equal((await write({ workspace: "notebook", spec: "940", text: "How long still?" })).status, 200);
  assert.match(readFileSync(calls, "utf8"), /first\nThe owner wrote to you in Choreo.\nOn: notebook, spec 940\nThey say: How long still\?/);
  assert.deepEqual([written("Make it $(x) larger").delivery, written("How long still?").delivery], ["sent", "sent"]);
});

test("a key of two workspaces is answered and replied to in the one that is named, and in neither without a name", async () => {
  const both = (key: string, more: object) => { for (const [workspace, spec] of [["notebook", "940"], ["choreo", "12"]]) store.post(checkPost({ key, workspace, spec, title: `Of ${workspace}`, ...more })); };
  both("both", { kind: "question", options: [{ label: "Above" }, { label: "Below" }], recommendation: "Above", why: "Fingers" });
  both("said", { kind: "message" });
  assert.equal((await reply({ post: "both", choice: "Above" })).status, 409);
  assert.equal((await write({ to: "said", text: "Which?" })).status, 409);
  assert.equal(existsSync(calls), false);
  assert.equal((await reply({ workspace: "notebook", post: "both", choice: "Below" })).status, 200);
  assert.deepEqual(["notebook", "choreo"].map((workspace) => store.find({ workspace, key: "both" })!.answer?.choice), ["Below", undefined]);
  assert.equal((await write({ workspace: "notebook", to: "said", text: "This one" })).status, 200);
  assert.match(readFileSync(calls, "utf8"), /On the message: Of notebook \(notebook, spec 940, key said\)/);
  assert.equal(written("This one").workspace, "notebook");
});

test("a page from before posts had a workspace still writes on a spec", async () => {
  assert.equal((await write({ project: "notebook", spec: "940", text: "From an old page" })).status, 200);
  assert.deepEqual([written("From an old page").workspace, written("From an old page").delivery], ["notebook", "sent"]);
  assert.equal((await write({ workspace: "notebook", spec: "AVH-1", text: "x" })).status, 400);
  assert.equal((await write({ workspace: "nobody", spec: "940", text: "x" })).status, 400);
});

test("the state tells the page of the workspaces", async () => {
  const { workspaces, specs } = await state();
  assert.deepEqual(workspaces.map((each: any) => [each.id, each.name, each.tracker, each.prefix]), [["notebook", "Notebook", "GitHub", "#"], ["choreo", "Choreo", "GitHub", "#"], ["ecos", "Ecos", "Linear", ""]]);
  assert.equal(specs[0].workspace, "notebook");
});

test("a reply that cannot be delivered is kept, and can be sent again once", async () => {
  db.exec("insert into orchestration_v2_projection_runtime_requests values ('first', 'pending')");
  await write({ to: "m1", text: "Held back" });
  db.exec("delete from orchestration_v2_projection_runtime_requests");
  assert.deepEqual([written("Held back").delivery, existsSync(calls)], ["failed", false]);
  assert.equal((await write({ again: written("Held back").id })).status, 200);
  assert.equal(written("Held back").delivery, "sent");
  assert.equal((await write({ again: written("Held back").id })).status, 409);
});

test("a reply needs words, a message or a spec, and Choreo's own page", async () => {
  const before = store.replies().length;
  assert.equal((await write({ to: "m1", text: "  " })).status, 400);
  assert.equal((await write({ to: "gone", text: "x" })).status, 409);
  assert.equal((await write({ to: "p6", text: "x" })).status, 409);
  assert.equal((await write({ workspace: "notebook", spec: "../x", text: "x" })).status, 400);
  assert.equal((await write({ again: "../threads" })).status, 409);
  assert.equal((await write({ to: "m1", text: "x" }, { ...own, origin: "https://evil.test" })).status, 403);
  assert.deepEqual([store.replies().length, existsSync(calls)], [before, false]);
});

test("a reply that the page sends twice under one id arrives once", async () => {
  const id = "ab".repeat(16);
  for (let time = 0; time < 2; time += 1) assert.equal((await write({ id, to: "m1", text: "Only once" })).status, 200);
  assert.equal(readFileSync(calls, "utf8").match(/They say: Only once/g)!.length, 1);
  assert.equal(store.replies().filter((each) => each.text === "Only once").length, 1);
  assert.equal((await write({ id: "../x", to: "m1", text: "x" })).status, 400);
});

test("the owner is answered on the tailnet's name, and nobody else is", async () => {
  const tailnet = { host: "machine.tail.ts.net:4747", "tailscale-user-login": "owner@example.com" };
  assert.equal((await ask("GET", "/api/state", tailnet)).status, 200);
  for (const headers of [{ host: tailnet.host }, { ...tailnet, "tailscale-user-login": "other@example.com" }, { ...tailnet, host: "other.tail.ts.net" }, { ...tailnet, host: HOST }, { host: HOST, "x-forwarded-for": "100.0.0.1" }])
    for (const path of ["/", "/api/state", "/app/ios"]) assert.equal((await ask("GET", path, headers as any)).status, 403);
});

test("what a thread names as a picture, but is a pipe, does not hold the server up", async () => {
  const pipe = join(root, "pipe.png");
  assert.equal(spawnSync("mkfifo", [pipe]).status, 0);
  addItem(db, "agent-1", 3, { type: "assistant_message", text: `![it](${pipe})` });
  await later();
  assert.equal((await ask("GET", "/api/thread?thread=agent-1")).status, 200);
});

test("a file that the browser stops reading is closed", { skip: process.platform !== "linux" }, async () => {
  const path = await serveFile("long.bin", Buffer.alloc(20_000_000));
  const files = () => readdirSync(`/proc/${server.pid}/fd`).length;
  const before = files();
  await Promise.all(Array.from({ length: 10 }, () => new Promise<void>((done) => {
    const sent = request({ host: "127.0.0.1", port: PORT, path, headers: { host: HOST } }, (response) => { response.once("data", () => { sent.destroy(); done(); }); });
    sent.on("error", () => {}).end();
  })));
  for (let tries = 0; tries < 50 && files() > before; tries += 1) await new Promise((next) => setTimeout(next, 20));
  assert.ok(files() <= before);
});

test("a question answered elsewhere can no longer be answered", async () => {
  db.exec("update workflow_waits set signalled_at = '2026-12-30T04:00:00Z'");
  const late = await answer({});
  assert.deepEqual([late.status, JSON.parse(late.body).error], [409, "This question is no longer open."]);
  assert.equal(existsSync(calls), false);
});

test("a thread of the board's is read with its pictures, and what a step put out only when asked for", async () => {
  const picture = join(root, "seen.png");
  writeFileSync(picture, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("seen")]));
  writeFileSync(join(root, "secret.png"), "not a picture");
  addItem(db, "agent-1", 1, { type: "assistant_message", text: `Look: ![it](${picture}) and ![not](${join(root, "secret.png")})` });
  addItem(db, "agent-1", 2, { type: "command_execution", input: "ls", output: "a long list", exitCode: 0 });
  const { status, body } = await ask("GET", "/api/thread?thread=agent-1");
  assert.equal(status, 200);
  assert.doesNotMatch(body, /a long list/);
  const { rows, title } = JSON.parse(body);
  const { pictures } = rows.find((row: any) => row.kind === "message");
  assert.equal(title, "#1200 implement");
  assert.deepEqual(Object.keys(pictures), [picture]);
  const shown = await ask("GET", `/media/${pictures[picture]}`);
  assert.deepEqual([shown.status, shown.headers["content-type"]], [200, "image/png"]);
  assert.deepEqual(JSON.parse((await ask("GET", "/api/step?thread=agent-1&item=agent-1-2")).body).parts.map((part: any) => part.text), ["ls", "a long list"]);
  assert.equal((await ask("GET", "/api/step?thread=agent-1&item=other")).status, 404);
});

test("only threads that belong to the board are read: its agents, who hears from a run, and what those started", async () => {
  const add = db.prepare("insert into orchestration_v2_projection_threads values (?, 'x', '', ?)");
  add.run("private", "{}"); add.run("child", '{"lineage":{"parentThreadId":"agent-1"}}'); add.run("other-child", '{"lineage":{"parentThreadId":"private"}}');
  for (const [thread, status] of [["first", 200], ["child", 200], ["private", 404], ["other-child", 404], ["none", 404], ["", 404]] as const) assert.equal((await ask("GET", `/api/thread?thread=${thread}`)).status, status, thread);
  addItem(db, "private", 1, { type: "command_execution", input: "ls", output: "secret" });
  assert.equal((await ask("GET", "/api/step?thread=private&item=private-1")).status, 404);
  assert.equal((await ask("GET", "/api/step?thread=agent-1&item=private-1")).status, 404);
});
