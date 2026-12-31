import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { openGitHub } from "../src/github.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-github-"));
const PULL = "https://github.com/maoniva/choreo/pull/2";
const gh = process.env.GH_CLI = join(root, "gh");
const says = (output: string, code = 0) => { writeFileSync(gh, `#!/bin/sh\ncat <<'END'\n${output}\nEND\nexit ${code}\n`); chmodSync(gh, 0o755); };
const data = (value: object) => JSON.stringify({ data: value });
const issue = (state: string) => ({ issue: { title: "One", state } });
const pull = (state: string, commits: unknown = { nodes: [] }) => ({ pullRequest: { state, commits } });
const checks = (nodes: unknown[]) => ({ nodes: [{ commit: { statusCheckRollup: { contexts: { nodes } } } }] });

let now = 0;
mock.method(Date, "now", () => now);
mock.method(console, "error", () => {});
beforeEach(() => { now = Date.parse("2026-12-30T12:00:00.000Z"); });
after(() => { mock.restoreAll(); rmSync(root, { recursive: true, force: true }); });

const MINUTE = 60_000;
// What is known once all that is due was read.
const open = () => {
  const github = openGitHub();
  const known = () => ({ closed: github.issue("Choreo/1")?.closed, pull: github.pr(PULL)?.state });
  return { github, read: async () => { known(); await github.settle(); return known(); } };
};

test("a closed issue or pull request is read again every hour, and a merged one is not", async () => {
  says(data({ q0: issue("CLOSED"), q1: pull("CLOSED") }));
  const { read } = open();
  assert.deepEqual(await read(), { closed: true, pull: "CLOSED" });
  says(data({ q0: issue("OPEN"), q1: pull("OPEN") }));
  now += 59 * MINUTE;
  assert.deepEqual(await read(), { closed: true, pull: "CLOSED" });
  now += 2 * MINUTE;
  assert.deepEqual(await read(), { closed: false, pull: "OPEN" });
  says(data({ q0: issue("OPEN"), q1: pull("MERGED") }));
  now += MINUTE;
  assert.deepEqual(await read(), { closed: false, pull: "MERGED" });
  says(data({ q0: issue("OPEN"), q1: pull("OPEN") }));
  now += 120 * MINUTE;
  assert.deepEqual(await read(), { closed: false, pull: "MERGED" });
});

test("a closed issue that could not be read again is tried again within a minute", async () => {
  says(data({ q0: issue("CLOSED"), q1: pull("MERGED") }));
  const { github, read } = open();
  await read();
  says("", 1);
  now += 61 * MINUTE;
  await read();
  assert.match(github.problem()!, /GitHub could not be read/);
  says(data({ q0: issue("OPEN") }));
  now += MINUTE;
  github.issue("Choreo/1");
  // Not settle(), which stops while a problem stands.
  for (let tries = 0; tries < 100 && github.problem(); tries += 1) await new Promise((done) => setTimeout(done, 50));
  assert.equal(github.issue("Choreo/1")!.closed, false);
});

test("what gh gives before it exits with an error is used", async () => {
  // What may not be read is null, however deep it is.
  for (const [commits, passed] of [[checks([null, { conclusion: "SUCCESS" }]), 1], [null, 0], [{ nodes: [null] }, 0]] as const) {
    says(`\n${data({ q0: pull("OPEN", commits), q1: issue("OPEN") })}`, 1);
    const { github } = open();
    github.pr(PULL); github.issue("Choreo/1");
    await github.settle();
    assert.equal(github.problem(), null);
    assert.deepEqual([github.pr(PULL)?.passed, github.issue("Choreo/1")?.title], [passed, "One"]);
  }
});

test("checks that gh could not read this time stay as they were known", async () => {
  const [passed, failed] = [{ conclusion: "SUCCESS" }, { conclusion: "FAILURE" }];
  const { github, read } = open();
  const next = async (output: object, code = 0) => { says(JSON.stringify(output), code); now += MINUTE; await read(); const { state, ...counts } = github.pr(PULL)!; return [state, ...Object.values(counts)]; };
  const answer = (state: string, commits: unknown, errors?: unknown) => ({ data: { q0: issue("OPEN"), q1: pull(state, commits) }, errors });
  const noRollup = { nodes: [{ commit: { statusCheckRollup: null } }] };
  assert.deepEqual(await next(answer("OPEN", checks([passed, failed]))), ["OPEN", 1, 1, 0]);
  assert.deepEqual(await next(answer("OPEN", null), 1), ["OPEN", 1, 1, 0]);
  assert.deepEqual(await next(answer("OPEN", checks([passed, null])), 1), ["OPEN", 1, 1, 0]);
  const path = ["q1", "pullRequest", "commits", "nodes", 0, "commit", "statusCheckRollup"];
  assert.deepEqual(await next(answer("OPEN", noRollup, [{ message: "x", path }]), 1), ["OPEN", 1, 1, 0]);
  // A commit without checks is no gap, and what is read whole counts again.
  assert.deepEqual(await next(answer("OPEN", noRollup)), ["OPEN", 0, 0, 0]);
  assert.deepEqual(await next(answer("OPEN", checks([passed, passed]))), ["OPEN", 2, 0, 0]);
  assert.deepEqual(await next(answer("CLOSED", null), 1), ["CLOSED", 2, 0, 0]);
});

test("where one check may never be read, the others still move on", async () => {
  const { github, read } = open();
  for (const [conclusion, counts] of [[null, [0, 1]], ["SUCCESS", [1, 0]]] as const) {
    says(data({ q0: issue("OPEN"), q1: pull("OPEN", checks([{ conclusion }, null])) }), 1);
    now += MINUTE; await read();
    assert.deepEqual([github.pr(PULL)!.passed, github.pr(PULL)!.pending], counts);
  }
});

test("an answer of gh that holds nothing is a problem", async () => {
  for (const said of ['{"message":"Bad credentials"}', '{"data":null,"errors":[{"message":"down"}]}', '{"data":{"q0":']) {
    says(said, 1);
    const { github, read } = open();
    await read();
    assert.match(github.problem() ?? "", /GitHub could not be read/);
  }
});
