import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { openDetails } from "../src/details.ts";
import { TrackerProblem } from "../src/reading.ts";

const folder = mkdtempSync(join(tmpdir(), "choreo-details-"));
const asked: { key: string | undefined; id: string }[] = [];
const linear = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; }).on("end", () => {
    const { id } = JSON.parse(body).variables;
    asked.push({ key: request.headers.authorization, id });
    if (id === "AVH-9") return void response.writeHead(400).end('{"errors":[{"message":"no"}]}');
    response.end(JSON.stringify({ data: { issue: { title: "Photos", description: "Keep **each** one", createdAt: "2026-12-22T15:46:11.495Z", state: { name: "Todo" } } } }));
  });
});
await new Promise<void>((done) => linear.listen(0, "127.0.0.1", done));
process.env.LINEAR_API = `http://127.0.0.1:${(linear.address() as AddressInfo).port}`;
after(() => { linear.close(); rmSync(folder, { recursive: true, force: true }); });

test("a Linear ticket is read with the key of its own workspace, and errors do not name the key", async () => {
  const url = (id: string, workspace = "one-team") => `https://linear.app/${workspace}/issue/${id}`;
  assert.equal((await openDetails(folder)(url("AVH-27"))).body, null);
  assert.deepEqual(asked, []);
  mkdirSync(join(folder, "linear-keys"));
  writeFileSync(join(folder, "linear-keys/one-team"), "made-up-key\n");
  writeFileSync(join(folder, "linear-keys/other-team"), "another-key\n");
  const details = openDetails(folder);
  assert.deepEqual(await details(url("AVH-27")), { url: url("AVH-27"), title: "Photos", state: "Todo", body: "Keep **each** one", at: "2026-12-22T15:46:11.495Z", pull: null });
  assert.deepEqual(asked, [{ key: "made-up-key", id: "AVH-27" }]);
  await details(url("AVH-27", "other-team"));
  assert.deepEqual(asked.at(-1), { key: "another-key", id: "AVH-27" });
  assert.equal((await details(url("AVH-27", "third-team"))).body, null);
  await assert.rejects(details(url("AVH-9")), (error: Error) => error.message === "Linear could not be read (400)");
});

// A `gh` that says this of a pull request.
const PULL = "https://github.com/maoniva/notebook/pull/77";
const pullSaid = { title: "The menus", body: "Do it", state: "OPEN", createdAt: "2026-12-30T10:00:00Z", isDraft: false, additions: 12, deletions: 3, changedFiles: 2, headRefName: "menus", baseRefName: "main" };
const gh = (says: string) => {
  const cli = join(folder, "gh");
  writeFileSync(cli, `#!/bin/sh\n${says}\n`);
  chmodSync(cli, 0o755);
  return cli;
};
const checksOf = async (statusCheckRollup: unknown) => {
  writeFileSync(join(folder, "said"), JSON.stringify({ ...pullSaid, statusCheckRollup }));
  return (await openDetails(folder, gh(`cat "${folder}/said"`))(PULL)).pull!.checks;
};
const [BEGAN, ENDED, NEVER] = ["2026-12-30T10:00:00Z", "2026-12-30T10:04:00Z", "0001-01-01T00:00:00Z"];

test("a check has its link, when it began and when it ended, as far as GitHub says", async () => {
  const run = { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS", startedAt: BEGAN, completedAt: ENDED, detailsUrl: "https://github.com/run/1" };
  const status = { __typename: "StatusContext", state: "SUCCESS", startedAt: BEGAN, targetUrl: "https://ci.example/1" };
  const none = { url: null, from: null, to: null };
  assert.deepEqual(await checksOf([
    { ...run, name: "types" },
    { ...run, name: "browser", status: "IN_PROGRESS", conclusion: "", completedAt: NEVER },
    { ...run, name: "queued", status: "QUEUED", conclusion: "", completedAt: NEVER },
    { ...run, name: "skipped", conclusion: "SKIPPED", completedAt: BEGAN },
    { name: "bare", status: "COMPLETED", conclusion: "FAILURE", startedAt: NEVER, completedAt: NEVER, detailsUrl: "" },
    { ...status, context: "old", state: "PENDING" },
    { ...status, context: "done" }, // GitHub does not say when such a one ended.
    { context: "odd", state: "FAILURE", targetUrl: "javascript:alert(1)" },
  ]), [
    { name: "types", state: "passed", url: run.detailsUrl, from: BEGAN, to: ENDED },
    { name: "browser", state: "pending", url: run.detailsUrl, from: BEGAN, to: null },
    { name: "queued", state: "waiting", ...none, url: run.detailsUrl },
    { name: "skipped", state: "passed", ...none, url: run.detailsUrl },
    { name: "bare", state: "failed", ...none },
    { name: "old", state: "pending", url: status.targetUrl, from: BEGAN, to: null },
    { name: "done", state: "passed", ...none, url: status.targetUrl },
    { name: "odd", state: "failed", ...none },
  ]);
  assert.deepEqual((await checksOf([{ context: "due", state: "EXPECTED" }])).map((each) => each.state), ["waiting"]);
  assert.deepEqual(await checksOf([]), []);
  assert.deepEqual(await checksOf(null), []);
});

test("checks of the same name say of which workflow they are, where that tells them apart", async () => {
  const names = async (...checks: object[]) => (await checksOf(checks)).map((each) => each.name);
  assert.deepEqual(await names({ name: "test", workflowName: "Page" }, { name: "test", workflowName: "App" }, { context: "test" }, { name: "types", workflowName: "Page" }), ["Page / test", "App / test", "test", "types"]);
  // One workflow that ran for the push and for the pull request.
  assert.deepEqual(await names({ name: "test", workflowName: "Page" }, { name: "test", workflowName: "Page" }), ["test", "test"]);
});

test("what gh says went wrong with a description or a pull request is said", async () => {
  const says = (message: string) => (error: Error) => error instanceof TrackerProblem && error.message === message;
  await assert.rejects(openDetails(folder, gh("echo 'gh: Not Found (HTTP 404)' >&2; exit 1"))(PULL), says("GitHub could not be read: gh: Not Found (HTTP 404)"));
  await assert.rejects(openDetails(folder, gh("echo secret"))(PULL.replace("pull", "issues")), says("GitHub could not be read: gh gave something else than details"));
});
