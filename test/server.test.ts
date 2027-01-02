import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { openComments } from "../src/comments.ts";
import { openDetails } from "../src/details.ts";
import { openGitHub } from "../src/github.ts";
import { openGuard } from "../src/guard.ts";
import { ROUTES } from "../src/routes.ts";
import { openT3 } from "../src/runner/t3.ts";
import { makeServer } from "../src/server.ts";
import { checkPost, openStore } from "../src/store.ts";
import vite from "../vite.config.ts";
import { addItem, addThread, askingT3, listen, SOCKET_DONE, t3Command, t3Socket, WAIT, type Dispatched } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-server-"));
const calls = join(root, "calls");
const unnamed = join(root, "store/media", "f".repeat(32)); // A file in the media folder that no post names.
const store = openStore(join(root, "store"));

const command = (name: string, says: string) => { const path = join(root, name); writeFileSync(path, `#!/bin/sh\n${says}\n`); chmodSync(path, 0o755); return path; };
const db = askingT3(join(root, "t3"));
writeFileSync(unnamed, "x"); utimesSync(unnamed, new Date(0), new Date(0));
const gh = command("fake-gh", `case "$1 $2 $3 $5" in "issue view 1200 maoniva/notebook") echo '{"title":"The menus","state":"OPEN","body":"Do **this**","createdAt":"2026-12-30T10:00:00Z"}';; "api --paginate repos/maoniva/notebook/issues/1200/comments?per_page=100 "*) echo '{"author":"ada","at":"2026-12-30T11:00:00Z","text":"Is **this** it?"}';; *) echo "gh: Not Found (HTTP 404)" >&2; exit 1;; esac`);
const tailscale = command("fake-tailscale", `echo '{"Self":{"DNSName":"machine.tail.ts.net.","UserID":1},"User":{"1":{"LoginName":"owner@example.com"}}}'`);
for (const each of ["page/assets", "tmp"]) mkdirSync(join(root, each), { recursive: true });
writeFileSync(join(root, "page/index.html"), "<!doctype html>page"); writeFileSync(join(root, "page/assets/index-Ab_1.js"), "1"); writeFileSync(join(root, "page/secret.json"), "{}");
const made = (ghCli: string, freshMs = 0) => makeServer({
  runner: openT3(join(root, "t3"), t3Command(root), [join(root, "tmp")]), store, github: openGitHub(ghCli), allowed: openGuard(tailscale),
  details: openDetails(store.folder, ghCli), comments: openComments(store.folder, ghCli), pageFolder: join(root, "page"), freshMs,
});
const server = made(gh);
const PORT = await listen(server);
const HOST = `127.0.0.1:${PORT}`;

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

after(() => { server.closeAllConnections(); server.close(); db.close(); rmSync(root, { recursive: true, force: true }); });
beforeEach(() => rmSync(calls, { force: true }));

const pageAnswer = (key: string) => { const { answer } = store.find({ workspace: "notebook", key })!; assert.ok(answer?.by === "page"); return answer; };
const askedAgo = (minutes: number) => db.prepare("update workflow_waits set opened_at = ?").run(new Date(Date.now() - minutes * 60_000).toISOString());
const rawQuestions = async () => (await state()).specs[0].tickets.find((each: any) => each.id === "1200").questions.length;

test("while GitHub is first read the page is served, and what it asks for waits", async () => {
  const slow = made(command("slow-gh", `sleep 1; echo '{"data":{"q0":{"issue":{"title":"Read at last","state":"OPEN"}}}}'`));
  const at = `http://127.0.0.1:${await listen(slow)}`;
  try {
    const asked = fetch(`${at}/api/state`).then((answer) => answer.text());
    const first = await Promise.race([asked.then(() => "state"), fetch(at).then(() => "page")]);
    assert.equal(first, "page");
    assert.match(await asked, /Read at last/);
  } finally { slow.closeAllConnections(); slow.close(); }
});

test("a damaged post, without its lists or what waits for it, does not keep the others from the page", async () => {
  const path = join(store.folder, "posts/damaged.json");
  try {
    for (const [index, waits] of [undefined, "x", [], {}, { run: 5 }, { run: "ticket" }].entries()) {
      writeFileSync(path, JSON.stringify({ key: "damaged", workspace: "notebook", spec: "940", kind: "message", title: "Damaged", postedAt: "2026-12-30T10:00:00.000Z", waits }));
      utimesSync(path, new Date(), new Date(Date.UTC(2026, 0, 1) + 1000 * index)); // The store reads it again only once its time changed.
      const { posts, runnerProblem } = await state();
      assert.deepEqual(posts.filter((each: any) => each.key === "damaged").map((each: any) => [each.links, each.artifacts, each.waits, each.over]), [[[], [], null, false]]);
      assert.equal(runnerProblem, null, JSON.stringify(waits));
    }
  } finally { rmSync(path); }
});

test("a run's own question shows once the orchestrator has let it lie for 15 minutes", async () => {
  askedAgo(14);
  assert.equal(await rawQuestions(), 0);
  askedAgo(16);
  assert.equal(await rawQuestions(), 1);
});

test("a question comes with its options and the agent's recommendation", async () => {
  const [question] = (await state()).specs[0].tickets.find((each: any) => each.id === "1200").questions;
  assert.deepEqual([question.text, question.recommendation, question.why], ["The menu can open above or below the word. Which should it be?", "Above the word", "A finger covers what is below it."]);
  assert.deepEqual(question.choices.map((each: any) => [each.value, each.description, each.requireReason]), [
    ["Above the word", "As the iPhone's own menus do", false], ["Below the word", "Nearer the next line", false], ["Neither", "", false], ["Something else", "Put the answer in your own words in the reason", true],
  ]);
});

test("an answer to a run's own question reaches T3 Code as it was written, whatever is in it, and no command's arguments", async () => {
  const reason = "It's $(touch /tmp/x) `id` \"fine\"";
  const seen: Dispatched[] = [];
  const socket = await t3Socket(join(root, "t3"), (each) => { seen.push(each); return SOCKET_DONE; });
  try {
    assert.equal((await answer({ choice: "Something else", reason })).status, 200);
    assert.deepEqual(seen.map(({ message }) => [message.tag, message.payload]), [["workflows.answer", { runId: "ticket", name: WAIT, choice: "Something else", reason }]]);
    assert.doesNotMatch(readFileSync(calls, "utf8"), /touch|Something else/);
  } finally { socket.closeAllConnections(); socket.close(); }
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

const inFrame = (path: string) => path.replace("/media/", "/framed/");
test("media may be framed only by the page, which may frame only media", async () => {
  for (const [name, content] of [["f.html", "<html>"], ["f.svg", "<svg></svg>"], ["f.txt", "x"], ["f.pdf", "%PDF-1.4"]] as const)
    assert.match((await ask("GET", await serveFile(name, content))).headers["content-security-policy"], /frame-ancestors 'self'(;|$)/, name);
  const { headers } = await ask("GET", "/");
  assert.match(headers["content-security-policy"], new RegExp(`frame-src ${HOST}/framed/$`)); // Narrower than all that is its own.
  assert.equal(headers["x-frame-options"], "DENY");
});

test("the sandbox of a web page is as narrow as it was, also in a frame", async () => {
  const path = await serveFile("s.html", "<html><p>A page");
  const policy = "default-src 'none'; frame-ancestors 'self'; sandbox allow-scripts; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'";
  for (const each of [path, inFrame(path)]) assert.equal((await ask("GET", each)).headers["content-security-policy"], policy);
});

test("a web page in a frame also passes on Escape, and what is for a frame opens nowhere else", async () => {
  const path = await serveFile("e.html", "<html><p>A page");
  const framed = await ask("GET", inFrame(path), { "sec-fetch-dest": "iframe" });
  assert.match(framed.body, /^<script>[^<]*Escape[^<]*<\/script><html><p>A page$/);
  // Right after the doctype, without which the page would look otherwise.
  for (const [index, start] of ["<!doctype html>", "\ufeff<!DOCTYPE html>", "<!-- a --> <!-- b -->\n<!doctype html>"].entries())
    assert.match(Buffer.from((await ask("GET", inFrame(await serveFile(`d${index}.html`, `${start}<p>A page<!-- cut`)))).body, "latin1").toString("utf8"), new RegExp(`^${start}<script>[^<]*</script><p>A page<!-- cut$`));
  assert.equal((await ask("GET", inFrame(await serveFile("many.html", `${"<!-- a -->".repeat(3000)}<p>`)))).status, 200); // Without an end to reading it.
  assert.equal(framed.headers["content-length"], String(framed.body.length));
  assert.equal((await ask("GET", path)).body, "<html><p>A page");
  assert.equal((await ask("GET", inFrame(await serveFile("e.txt", "x")))).body, "x");
  assert.equal((await ask("GET", inFrame(path), { "sec-fetch-dest": "document" })).status, 404);
});

test("`npm run dev` passes on all that the page asks the server for", () => {
  const places = new Set(ROUTES.map(({ path }) => `/${path.split("/")[1]}`).filter((place) => !["/*", "/app"].includes(place))); // The page itself, and what the page does not fetch itself.
  assert.deepEqual(Object.keys(vite.server!.proxy!).toSorted(), [...places].toSorted());
});

test("the built page is served, its assets for good, and nothing else beside it", async () => {
  const page = await ask("GET", "/");
  assert.deepEqual([page.status, page.body, page.headers["cache-control"]], [200, "<!doctype html>page", "no-cache"]);
  assert.match(page.headers["content-security-policy"], /script-src 'self'; style-src 'self';/);
  const asset = await ask("GET", "/assets/index-Ab_1.js");
  assert.deepEqual([asset.status, asset.headers["cache-control"]], [200, "public, max-age=31536000, immutable"]);
  for (const other of ["/secret.json", "/assets/../secret.json", "/assets/%2e%2e/secret.json", "/assets/gone.js"]) assert.equal((await ask("GET", other)).status, 404, other);
});

test("the timeline of one ticket comes by its spec and its own number", async () => {
  const read = async (query: string) => JSON.parse(Buffer.from((await ask("GET", `/api/ticket?${query}`)).body, "latin1").toString("utf8"));
  const { rows } = await read("spec=notebook-940&ticket=1200");
  assert.deepEqual(rows.map((each: any) => each.turn?.agent.role ?? each.event.title), ["Question asked", "Build"]);
  assert.equal(rows[0].event.notes[0].text, "The menu can open above or below the word. Which should it be?");
  for (const other of ["spec=notebook-940&ticket=1201", "spec=notebook-940", "spec=nope&ticket=1200"]) assert.deepEqual(await read(other), { rows: [] }, other);
});

test("what a review found comes whole with its ticket, and not with the state", async () => {
  const text = `It loses the place. ${"Some words. ".repeat(400)}The end`;
  const add = db.prepare("insert into workflow_steps values ('ticket', ?, 'agent', 'completed', null, ?, ?, ?, ?)");
  add.run("review-opus/1", "a-reviewer", "2026-12-30T10:20:00.000Z", "2026-12-30T10:25:00.000Z", JSON.stringify({ findings: [{ summary: text, place: "src/place.ts:40", blocking: true }] }));
  const { rows } = JSON.parse(Buffer.from((await ask("GET", "/api/ticket?spec=notebook-940&ticket=1200")).body, "latin1").toString("utf8"));
  assert.deepEqual(rows.find((each: any) => each.round).round.findings, [{ id: "review-opus/1 0", blocking: true, text, place: "src/place.ts:40", answer: null }]);
  for (const path of ["/api/state", "/api/state?spec=notebook-940"]) assert.ok(!(await ask("GET", path)).body.includes("It loses the place"), path);
  db.prepare("delete from workflow_steps where name = 'review-opus/1'").run();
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

test("a pull request that came since the spec was last read is there at once", async () => {
  const late = made(gh, 60_000);
  const at = `http://127.0.0.1:${await listen(late)}/api/details?spec=notebook-940&ticket=1200&view=pull`;
  try {
    assert.equal((await fetch(at)).status, 404);
    db.prepare("insert into workflow_steps values ('ticket', 'open-pr', 'step', 'completed', null, null, ?, ?, ?)").run(new Date().toISOString(), new Date().toISOString(), JSON.stringify("https://github.com/maoniva/notebook/pull/77"));
    const response = await fetch(at);
    assert.equal(response.status, 502); // It was looked for, and this `gh` knows none.
    assert.match((await response.json() as any).error, /^GitHub could not be read/);
  } finally {
    db.exec("delete from workflow_steps where name = 'open-pr'");
    late.closeAllConnections(); late.close();
  }
});

test("comments come only for what the board shows, and what went wrong with them is said", async () => {
  const read = async (query: string) => { const { status, body } = await ask("GET", `/api/comments?${query}`); return [status, JSON.parse(body)]; };
  assert.deepEqual(await read("spec=notebook-940&ticket=1200"), [200, { comments: [{ author: "ada", at: "2026-12-30T11:00:00Z", text: "Is **this** it?" }] }]);
  assert.deepEqual(await read("spec=notebook-940&ticket=1201"), [502, { error: "GitHub could not be read: gh: Not Found (HTTP 404)." }]);
  for (const other of ["spec=notebook-940&ticket=7", "spec=nope", ""]) assert.equal((await read(other))[0], 404, other);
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
-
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
  db.exec("insert into orchestration_v2_projection_runtime_requests (thread_id, status) values ('first', 'pending')");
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
-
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

// A run that tells another thread than the spec's own.
const startChain = () => db.prepare("insert into workflow_runs values ('chain', 'implement-specs', 'Specs', 'waiting', null, ?, null, null, null, ?, null)")
  .run(JSON.stringify({ specs: [{ spec: 940, branch: "spec-native" }], notify: "agent-1" }), new Date().toISOString());
const endChain = () => db.exec("delete from workflow_runs where run_id = 'chain'");
test("answers at once to questions of two runs go to the thread of the run that waits, as one message where that is the same", async () => {
  startChain();
  try {
    posted("w1", { title: "Of the chain?", ticket: undefined, run: undefined, waits: { run: "chain", wait: "question/start/1" } });
    posted("w2", { title: "Of the spec?", ticket: undefined, run: undefined, waits: { run: "spec", wait: "question/spec/1" } });
    assert.equal((await reply([{ post: "w1", choice: "Above" }, { post: "w2", choice: "Above" }])).status, 200);
    assert.deepEqual([pageAnswer("w1").thread, pageAnswer("w2").thread], ["agent-1", "first"]);
    rmSync(calls);
    for (const run of ["spec", "ticket"]) posted(`w-${run}`, { title: `Of the ${run}?`, ticket: undefined, run: undefined, waits: { run, wait: "question/x/1" } });
    assert.equal((await reply([{ post: "w-spec", choice: "Above" }, { post: "w-ticket", choice: "Above" }])).status, 200);
    assert.match(readFileSync(calls, "utf8"), /^thread\nsend\n--json\nfirst\n-\nThe owner answered 2 questions/);
  } finally { endChain(); }
});

// --- What the owner writes back

const write = (value: object, headers: Record<string, string> = own) => delivered(ask("POST", "/api/reply", headers, JSON.stringify(value)));
const written = (text: string) => store.replies().find((each) => each.text === text)!;

test("a reply goes to the orchestrator with what it is about", async () => {
  store.post(checkPost({ key: "m1", workspace: "notebook", spec: "940", kind: "message", title: "Both menus" }));
  assert.equal((await write({ to: "m1", text: " Make it $(x) larger " })).status, 200);
  const told = readFileSync(calls, "utf8");
  assert.ok(told.startsWith("thread\nsend\n--json\nfirst\n-\nThe owner wrote to you in Choreo.\nOn the message: Both menus (notebook, spec 940, key m1)\nThey say: Make it $(x) larger\n\nThey read your answer in Choreo"), told);
  // What it is told to post is a post that Choreo takes.
  const answer = checkPost(JSON.parse(/\{.*\}/.exec(told)![0]));
  assert.deepEqual([answer.kind, answer.workspace, answer.spec], ["message", "notebook", "940"]);
  rmSync(calls);
  assert.equal((await write({ workspace: "notebook", spec: "940", text: "How long still?" })).status, 200);
  assert.match(readFileSync(calls, "utf8"), /first\n-\nThe owner wrote to you in Choreo.\nOn: notebook, spec 940\nThey say: How long still\?/);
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
  db.exec("insert into orchestration_v2_projection_runtime_requests (thread_id, status) values ('first', 'pending')");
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

// --- What is on its way

const flag = (name: "hold" | "die" | "queued", on: boolean) => (on ? writeFileSync(join(root, name), "") : rmSync(join(root, name), { force: true }));
const until = async (holds: () => boolean) => { for (let tries = 0; tries < 150 && !holds(); tries += 1) await new Promise((next) => setTimeout(next, 20)); assert.ok(holds()); };
const again = (key: string) => ask("POST", "/api/answer-posts", own, JSON.stringify({ answers: [{ post: key, again: true }] }));
const shownAnswer = async (key: string) => (await state()).posts.find((each: any) => each.key === key).answer;
const LONG_AGO = new Date(Date.now() - 10 * 60_000).toISOString();

test("a hundred answers with the longest texts arrive", async () => {
  const name = (at: number) => `long-${String(at).padStart(3, "0")}`;
  const all = Array.from({ length: 100 }, (_, at) => name(at));
  for (const each of all) posted(each.padEnd(300, "k"), { title: `${each} `.padEnd(1000, "é") });
  const done = await reply(all.map((each) => ({ post: each.padEnd(300, "k"), choice: "Something else", reason: `${each} `.padEnd(4000, "\u0001") })));
  assert.equal(done.status, 200, done.body);
  await until(() => all.every((each) => sentOn(each.padEnd(300, "k")) !== "sending"));
  const told = readFileSync(calls, "utf8");
  assert.deepEqual(all.filter((each) => sentOn(each.padEnd(300, "k")) !== "sent" || !told.includes(`In their words: ${each} `.padEnd(4016, "\u0001"))), []);
});

test("a body over the limit is refused with why, and nothing is sent", async () => {
  const { status, body } = await answer({ choice: "Something else", reason: "x".repeat(3_000_001) });
  assert.deepEqual([status, JSON.parse(body).error], [413, "The answer is too long."]);
  assert.equal(existsSync(calls), false);
});

test("each reader's delivery is stamped when its own sending starts, and none goes again while it is on its way", async () => {
  startChain(); posted("way-1"); posted("way-2", { run: "chain" });
  flag("hold", true);
  try {
    assert.equal((await ask("POST", "/api/answer-posts", own, JSON.stringify({ answers: ["way-1", "way-2"].map((post) => ({ post, choice: "Below" })) }))).status, 200);
    await until(() => existsSync(calls) && /key way-1/.test(readFileSync(calls, "utf8")));
    const asked = pageAnswer("way-2").at;
    // However long it takes.
    const { at } = pageAnswer("way-1");
    const stamp = (at: string) => store.answer({ workspace: "notebook", key: "way-1" }, ({ answer }) => ({ ...answer!, at }));
    stamp(LONG_AGO);
    for (const key of ["way-1", "way-2"]) {
      const { status, body } = await again(key);
      assert.deepEqual([status, JSON.parse(body).error], [409, "This is still being sent."]);
      assert.equal((await shownAnswer(key)).delivery, "sending");
    }
    stamp(at);
    await new Promise((next) => setTimeout(next, 50));
    const released = new Date().toISOString();
    flag("hold", false);
    await until(() => sentOn("way-1") === "sent" && sentOn("way-2") === "sent");
    assert.ok(asked < released && pageAnswer("way-2").at >= released);
    assert.equal(readFileSync(calls, "utf8").match(/key way-/g)!.length, 2);
  } finally { flag("hold", false); endChain(); }
});

test("the same key in another workspace is another answer, also while the first is on its way", async () => {
  for (const [workspace, spec] of [["notebook", "940"], ["choreo", "12"]]) posted("twin", { workspace, spec, ticket: undefined, run: undefined });
  const send = (...answers: object[]) => ask("POST", "/api/answer-posts", own, JSON.stringify({ answers: answers.map((each) => ({ post: "twin", choice: "Below", ...each })) }));
  assert.equal((await send({ workspace: "notebook" }, { workspace: "notebook" })).status, 400);
  flag("hold", true);
  try {
    assert.equal((await send({ workspace: "notebook" })).status, 200);
    assert.equal((await send({ workspace: "choreo" })).status, 200);
    assert.equal((await send({ workspace: "notebook", again: true })).status, 409);
  } finally { flag("hold", false); }
  await until(() => sentOn("twin") === "sent");
  const other = store.find({ workspace: "choreo", key: "twin" })!.answer;
  assert.equal(other?.by === "page" && other.problem, "no thread hears from this run");
});

test("what a restart left as being sent may have arrived, and can be sent again", async () => {
  posted("left");
  const at = new Date().toISOString();
  const sending = { delivery: "sending", at, thread: null, problem: "" } as const;
  store.answer({ workspace: "notebook", key: "left" }, () => ({ choice: "Below", reason: "", by: "page", ...sending }));
  const { id } = store.reply({ to: null, workspace: "notebook", spec: "940", text: "Left behind" });
  const { replies } = await state();
  for (const shown of [await shownAnswer("left"), replies.find((each: any) => each.id === id)]) assert.deepEqual([shown.delivery, shown.problem], ["unsure", "Choreo stopped before T3 Code had answered"]);
  assert.equal((await reply([{ post: "left", again: true }, { post: "left", again: true }])).status, 400);
  assert.equal((await reply({ post: "left", again: true })).status, 200);
  assert.equal((await write({ again: id })).status, 200);
  assert.deepEqual([sentOn("left"), written("Left behind").delivery], ["sent", "sent"]);
  assert.equal(readFileSync(calls, "utf8").match(/key left|Left behind/g)!.length, 2);
});

test("a message that T3's command was stopped with may have arrived too", async () => {
  flag("die", true);
  try { await write({ workspace: "notebook", spec: "940", text: "Cut off" }); } finally { flag("die", false); }
  assert.deepEqual([written("Cut off").delivery, written("Cut off").problem], ["unsure", "T3 Code's command was stopped (SIGKILL)"]);
  assert.equal((await write({ again: written("Cut off").id })).status, 200);
  assert.equal(written("Cut off").delivery, "sent");
});

test("a message goes from the page's request into the turn that runs", async () => {
  const seen: Dispatched[] = [];
  const socket = await t3Socket(join(root, "t3"), (each) => { seen.push(each); return SOCKET_DONE; });
  const turn = db.prepare("insert into orchestration_v2_projection_runs values (?, 'first', ?, ?, '2026-12-30T10:00:00Z', null, '{}')");
  turn.run("current", "running", 1); turn.run("waiting", "queued", 2);
  flag("queued", true);
  try {
    assert.equal((await write({ workspace: "notebook", spec: "940", text: "Read this now" })).status, 200);
    await until(() => seen.length > 0);
    const { commandId, ...command } = seen[0]!.message.payload;
    assert.deepEqual([seen[0]!.token, command], ["Bearer a-token", { type: "queued-message.promote-to-steer", threadId: "first", queuedRunId: "waiting", targetRunId: "current", unattended: true }]);
    assert.equal(written("Read this now").delivery, "sent");
    assert.match(readFileSync(calls, "utf8"), /They say: Read this now[^]*\nauth\nsession\nissue\n/);
  } finally {
    flag("queued", false);
    db.exec("delete from orchestration_v2_projection_runs");
    socket.closeAllConnections(); socket.close();
  }
});

test("a file in the media folder that no post names is gone once the server runs", () => until(() => !existsSync(unnamed)));

test("the owner is answered on the tailnet's name, and nobody else is", async () => {
  const tailnet = { host: "machine.tail.ts.net:4747", "tailscale-user-login": "owner@example.com" };
  assert.equal((await ask("GET", "/api/state", tailnet)).status, 200);
  for (const headers of [{ host: tailnet.host }, { ...tailnet, "tailscale-user-login": "other@example.com" }, { ...tailnet, host: "other.tail.ts.net" }, { ...tailnet, host: HOST }, { host: HOST, "x-forwarded-for": "100.0.0.1" }])
    for (const path of ["/", "/api/state", "/app/ios"]) assert.equal((await ask("GET", path, headers as any)).status, 403);
});

test("every route goes through the one check of who asks, and what is posted through that of who sent it", async () => {
  const strangers: Record<string, string>[] = [{ host: "machine.tail.ts.net:4747", "tailscale-user-login": "other@example.com" }, { host: "evil.test" }, { host: HOST, "x-forwarded-for": "100.0.0.1" }];
  assert.ok(ROUTES.length > 10);
  for (const { method, path } of ROUTES) {
    const at = path.replace("*", "x");
    for (const headers of strangers) {
      const { status, body } = await ask(method, at, { ...own, ...headers }, method === "POST" ? "{}" : "");
      assert.deepEqual([status, body], [403, "Only the owner can open Choreo."], at);
    }
    assert.equal((await ask(method, at, {}, method === "POST" ? "{}" : "")).status === 403, method === "POST", at);
  }
});

test("what was read is given again for a while, but not once something was posted", async () => {
  const kept = made(gh, 60_000);
  const at = `http://127.0.0.1:${await listen(kept)}`;
  const texts = async () => (await (await fetch(`${at}/api/state`)).json() as any).replies.map((each: any) => each.text);
  const has = async (text: string) => (await texts()).includes(text);
  try {
    assert.equal(await has("Beside the page"), false);
    store.reply({ to: null, workspace: "notebook", spec: "940", text: "Beside the page" });
    assert.equal(await has("Beside the page"), false);
    const posted = await fetch(`${at}/api/reply`, { method: "POST", headers: { origin: at, "content-type": "application/json" }, body: JSON.stringify({ workspace: "notebook", spec: "940", text: "From the page" }) });
    assert.equal(posted.status, 200);
    assert.deepEqual([await has("Beside the page"), await has("From the page")], [true, true]);
    await until(() => written("From the page").delivery === "sent");
  } finally { kept.closeAllConnections(); kept.close(); }
});

test("what a thread names as a picture, but is a pipe, does not hold the server up", async () => {
  const since = Date.now();
  const pipe = join(root, "tmp/pipe.png");
  assert.equal(spawnSync("mkfifo", [pipe]).status, 0);
  addItem(db, "agent-1", 3, { type: "assistant_message", text: `![it](${pipe})` });
  // Who opened it would wait for this, and the test with it.
  const other = spawn("sh", ["-c", 'sleep 5; [ -p "$0" ] && : > "$0"', pipe], { stdio: "ignore" });
  try {
    const { status } = await ask("GET", "/api/thread?thread=agent-1");
    assert.deepEqual([status, other.exitCode, Date.now() - since < 4000], [200, null, true]);
  } finally { other.kill(); }
});

test("a file that the browser stops reading is closed", { skip: process.platform !== "linux" }, async () => {
  const path = await serveFile("long.bin", Buffer.alloc(20_000_000));
  const served = join(store.folder, path);
  const files = () => readdirSync("/proc/self/fd").filter((each) => { try { return readlinkSync(`/proc/self/fd/${each}`) === served; } catch { return false; } }).length;
  let most = 0;
  await Promise.all(Array.from({ length: 10 }, () => new Promise<void>((done) => {
    const sent = request({ host: "127.0.0.1", port: PORT, path, headers: { host: HOST } }, (response) => { response.once("data", () => { most = Math.max(most, files()); sent.destroy(); done(); }); });
    sent.on("error", () => {}).end();
  })));
  for (let tries = 0; tries < 50 && files() > 0; tries += 1) await new Promise((next) => setTimeout(next, 20));
  assert.ok(most > 0);
  assert.equal(files(), 0);
});

test("a question answered elsewhere can no longer be answered", async () => {
  db.exec("update workflow_waits set signalled_at = '2026-12-30T04:00:00Z'");
  const late = await answer({});
  assert.deepEqual([late.status, JSON.parse(late.body).error], [409, "This question is no longer open."]);
  assert.equal(existsSync(calls), false);
});

test("a thread of the board's is read with its pictures, and what a step put out only when asked for", async () => {
  const picture = join(root, "tmp/seen.png");
  writeFileSync(picture, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("seen")]));
  writeFileSync(join(root, "tmp/secret.png"), "not a picture");
  addItem(db, "agent-1", 1, { type: "assistant_message", text: `Look: ![it](${picture}) and ![not](${join(root, "tmp/secret.png")})` });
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
  addThread(db, "private");
  for (const [id, parentThreadId] of [["child", "agent-1"], ["other-child", "private"]] as const) addThread(db, id, { payload: { lineage: { parentThreadId } } });
  for (const [thread, status] of [["first", 200], ["child", 200], ["private", 404], ["other-child", 404], ["none", 404], ["", 404]] as const) assert.equal((await ask("GET", `/api/thread?thread=${thread}`)).status, status, thread);
  addItem(db, "private", 1, { type: "command_execution", input: "ls", output: "secret" });
  assert.equal((await ask("GET", "/api/step?thread=private&item=private-1")).status, 404);
  assert.equal((await ask("GET", "/api/step?thread=agent-1&item=private-1")).status, 404);
});
