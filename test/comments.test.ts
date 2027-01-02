import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import { openComments } from "../src/comments.ts";
import { openDetails } from "../src/details.ts";
import { kept } from "../src/reading.ts";

const folder = mkdtempSync(join(tmpdir(), "choreo-comments-"));
const KEY = "made-up-key";
mkdirSync(join(folder, "linear-keys"));
writeFileSync(join(folder, "linear-keys/one-team"), `${KEY}\n`);
writeFileSync(join(folder, "linear-keys/bad-team"), `${KEY}\nand-more\n`); // No header can have it.
const linearUrl = (id: string, workspace = "one-team") => `https://linear.app/${workspace}/issue/${id}`;
const ISSUE = "https://github.com/maoniva/notebook/issues/1200";
const minute = (at: number) => new Date(Date.UTC(2026, 11, 30, 10, at)).toISOString();

// Linear gives the newest first, in pages of as many as were asked for.
const MANY = Array.from({ length: 230 }, (_, at) => ({ body: `Comment ${at}`, createdAt: minute(at), user: { name: "Ada" }, externalUser: null, botActor: null })).reverse();
const asked: (string | undefined)[] = [];
const linear = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; }).on("end", () => {
    const { query, variables: { id, after } } = JSON.parse(body);
    asked.push(request.headers.authorization);
    if (id === "AVH-9" || (id === "AVH-8" && after)) return void response.writeHead(400).end(`{"errors":[{"message":"no ${KEY}"}]}`);
    if (id === "AVH-6" && after) return; // It never answers.
    const first = Number(/first: (\d+)/.exec(query)![1]);
    const from = Number(after ?? 0);
    const nodes = id === "AVH-7" ? [
      { body: "By a guest", createdAt: minute(2), user: null, externalUser: { name: "Guest" }, botActor: null },
      { body: "By a bot", createdAt: minute(1), user: null, externalUser: null, botActor: { name: "Robot" } },
      { body: "By nobody", createdAt: minute(0), user: null, externalUser: null, botActor: null },
    ] : MANY;
    const more = from + first < nodes.length;
    response.end(JSON.stringify({ data: { issue: { comments: { nodes: nodes.slice(from, from + first), pageInfo: { hasNextPage: more, endCursor: String(from + first) } } } } }));
  });
});
await new Promise<void>((done) => linear.listen(0, "127.0.0.1", done));
process.env.LINEAR_API = `http://127.0.0.1:${(linear.address() as AddressInfo).port}`;
after(() => { linear.closeAllConnections(); linear.close(); rmSync(folder, { recursive: true, force: true }); });

// What `gh` prints, once for each time that it is asked, and what it was asked.
const gh = (says: string) => {
  const cli = join(folder, "gh");
  writeFileSync(cli, `#!/bin/sh\nprintf '%s\\n' "$*" >>"${folder}/calls"\n${says}\n`);
  chmodSync(cli, 0o755);
  writeFileSync(join(folder, "calls"), "");
  return cli;
};
const calls = () => readFileSync(join(folder, "calls"), "utf8").trim().split("\n");

test("all comments of an issue on GitHub are read, the oldest first, also more than a hundred", async () => {
  const lines = Array.from({ length: 130 }, (_, at) => JSON.stringify({ author: at === 1 ? null : "ada", at: minute(at), text: `Comment ${at}\nof more` }));
  writeFileSync(join(folder, "said"), `${lines.join("\n")}\n`);
  const comments = await openComments(folder, gh(`cat "${folder}/said"`))(ISSUE);
  assert.equal(comments?.length, 130);
  assert.deepEqual(comments![0], { author: "ada", at: minute(0), text: "Comment 0\nof more" });
  assert.equal(comments![1]!.author, null);
  assert.equal(comments!.at(-1)!.text, "Comment 129\nof more");
  assert.match(calls()[0]!, /^api --paginate repos\/maoniva\/notebook\/issues\/1200\/comments\?per_page=100 --jq /);
});

test("an issue without comments has an empty list", async () => {
  assert.deepEqual(await openComments(folder, gh("true"))(ISSUE), []);
});

test("what gh says went wrong is said, and half of the comments are none", async () => {
  const fails = openComments(folder, gh(`echo '{"author":"ada","at":"${minute(0)}","text":"secret"}'; echo 'gh: Not Found (HTTP 404)' >&2; exit 1`));
  await assert.rejects(fails(ISSUE), (error: Error) => error.message === "GitHub could not be read: gh: Not Found (HTTP 404)");
  await assert.rejects(openComments(folder, gh("echo secret"))(ISSUE), (error: Error) => error.message === "GitHub could not be read: gh gave something else than comments");
});

test("all comments of a Linear ticket are read with its key, the oldest first, also more than a hundred", async () => {
  const comments = await openComments(folder)(linearUrl("AVH-27"));
  assert.deepEqual(comments!.map((each) => each.text), MANY.map((each) => each.body).reverse());
  assert.deepEqual(comments![0], { author: "Ada", at: minute(0), text: "Comment 0" });
  assert.deepEqual(asked, [KEY, KEY, KEY]);
});

test("a comment in Linear can be of someone outside, of an app or of nobody it names", async () => {
  assert.deepEqual((await openComments(folder)(linearUrl("AVH-7")))!.map((each) => each.author), [null, "Robot", "Guest"]);
});

test("without a key a Linear ticket has no comments to show, and Linear is not asked", async () => {
  asked.length = 0;
  assert.equal(await openComments(folder)(linearUrl("AVH-27", "other-team")), null);
  assert.deepEqual(asked, []);
});

test("no error names the key, also not of a key that cannot be sent", async () => {
  const comments = openComments(folder);
  for (const id of ["AVH-9", "AVH-8"]) await assert.rejects(comments(linearUrl(id)), (error: Error) => error.message === "Linear could not be read (400)");
  for (const read of [comments, openDetails(folder)]) await assert.rejects(read(linearUrl("AVH-27", "bad-team")), (error: Error) => {
    assert.equal(error.message, "Linear could not be read");
    assert.doesNotMatch(`${error.stack} ${String(error.cause)}`, new RegExp(KEY));
    return true;
  });
});

test("all pages from Linear have one time limit together, and one that was too slow says so", async () => {
  await assert.rejects(openComments(folder, "gh", 300)(linearUrl("AVH-6")), (error: Error) => error.message === "Linear could not be read: it took too long");
});

test("a read that fails late leaves a newer one as it is", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try {
    const reads: PromiseWithResolvers<string>[] = [];
    const read = kept(() => { const next = Promise.withResolvers<string>(); reads.push(next); return next.promise; });
    const first = read(ISSUE);
    mock.timers.tick(46_000);
    const second = read(ISSUE);
    reads[0]!.reject(new Error("late"));
    await assert.rejects(first);
    reads[1]!.resolve("newer");
    assert.equal(await read(ISSUE), await second);
    assert.equal(reads.length, 2);
  } finally { mock.timers.reset(); }
});

test("they are kept for a while, and then read again", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try {
    const comments = openComments(folder, gh("true"));
    await comments(ISSUE);
    mock.timers.tick(40_000);
    await comments(ISSUE);
    assert.equal(calls().length, 1);
    mock.timers.tick(10_000);
    await comments(ISSUE);
    assert.equal(calls().length, 2);
  } finally { mock.timers.reset(); }
});
