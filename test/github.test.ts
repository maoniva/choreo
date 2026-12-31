import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { openGitHub } from "../src/github.ts";
import { workspaceNamed } from "../src/workspaces.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-github-"));
const CHOREO = workspaceNamed("choreo")!;
const PULL = "https://github.com/maoniva/choreo/pull/2";
const gh = process.env.GH_CLI = join(root, "gh");
const says = (output: string, code = 0) => { writeFileSync(gh, `#!/bin/sh\ncat <<'END'\n${output}\nEND\nexit ${code}\n`); chmodSync(gh, 0o755); };
const data = (value: object) => JSON.stringify({ data: value });
const issue = (state: string) => ({ issue: { title: "One", state } });
const pull = (state: string, commits: unknown = { nodes: [] }) => ({ pullRequest: { state, commits } });
const checks = (nodes: unknown[], oid = "1") => ({ nodes: [{ commit: { oid, statusCheckRollup: { contexts: { nodes } } } }] });
const none = { nodes: [{ commit: { oid: "1", statusCheckRollup: null } }] }; // A commit without checks.

let now = 0;
mock.method(Date, "now", () => now);
mock.method(console, "error", () => {});
beforeEach(() => { now = Date.parse("2026-12-30T12:00:00.000Z"); });
after(() => { mock.restoreAll(); rmSync(root, { recursive: true, force: true }); });

const MINUTE = 60_000;
// What is known once all that is due was read.
const open = () => {
  const github = openGitHub();
  const known = () => ({ closed: github.issue(CHOREO, "1")?.closed, pull: github.pr(PULL)?.state });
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
  github.issue(CHOREO, "1");
  // Not settle(), which stops while a problem stands.
  for (let tries = 0; tries < 100 && github.problem(); tries += 1) await new Promise((done) => setTimeout(done, 50));
  assert.equal(github.issue(CHOREO, "1")!.closed, false);
});

test("what gh gives before it exits with an error is used", async () => {
  // What may not be read is null, however deep it is.
  for (const [commits, passed] of [[checks([null, { conclusion: "SUCCESS" }]), 1], [null, 0], [{ nodes: [null] }, 0]] as const) {
    says(`\n${data({ q0: pull("OPEN", commits), q1: issue("OPEN") })}`, 1);
    const { github } = open();
    github.pr(PULL); github.issue(CHOREO, "1");
    await github.settle();
    assert.equal(github.problem(), null);
    assert.deepEqual([github.pr(PULL)?.passed, github.issue(CHOREO, "1")?.title], [passed, "One"]);
  }
});

test("checks that gh could not read this time stay as they were known", async () => {
  const [passed, failed] = [{ conclusion: "SUCCESS" }, { conclusion: "FAILURE" }];
  const { github, read } = open();
  const next = async (output: object, code = 0) => { says(JSON.stringify(output), code); now += MINUTE; await read(); const { state, ...counts } = github.pr(PULL)!; return [state, ...Object.values(counts)]; };
  const answer = (state: string, commits: unknown, errors?: unknown) => ({ data: { q0: issue("OPEN"), q1: pull(state, commits) }, errors });
  assert.deepEqual(await next(answer("OPEN", checks([passed, failed]))), ["OPEN", 1, 1, 0]);
  assert.deepEqual(await next(answer("OPEN", null), 1), ["OPEN", 1, 1, 0]);
  assert.deepEqual(await next(answer("OPEN", checks([passed, null])), 1), ["OPEN", 1, 1, 0]);
  const path = ["q1", "pullRequest", "commits", "nodes", 0, "commit", "statusCheckRollup"];
  assert.deepEqual(await next(answer("OPEN", none, [{ message: "x", path }]), 1), ["OPEN", 1, 1, 0]);
  // A commit without checks is no gap, and what is read whole counts again.
  assert.deepEqual(await next(answer("OPEN", none)), ["OPEN", 0, 0, 0]);
  assert.deepEqual(await next(answer("OPEN", checks([passed, passed]))), ["OPEN", 2, 0, 0]);
  assert.deepEqual(await next(answer("CLOSED", null), 1), ["CLOSED", 2, 0, 0]);
});

// What the board shows after each answer, with exit 1 where a check could not be read.
const shownAfter = async (answers: ReturnType<typeof checks | (() => typeof none)>[]) => {
  const { github, read } = open();
  const shown = [];
  for (const commits of answers) {
    says(data({ q0: issue("OPEN"), q1: pull("OPEN", commits) }), commits.nodes[0]!.commit.statusCheckRollup?.contexts.nodes.includes(null) ? 1 : 0);
    now += MINUTE; await read();
    const { passed, failed, pending } = github.pr(PULL)!;
    shown.push([passed, failed, pending]);
  }
  return shown;
};
const [good, bad, running] = [{ conclusion: "SUCCESS" }, { conclusion: "FAILURE" }, { conclusion: null }];
const named = (name: string, node: object) => ({ name, ...node });

test("where one check may never be read, the others still move on", async () => {
  assert.deepEqual(await shownAfter([checks([running, null]), checks([good, null])]), [[0, 0, 1], [1, 0, 0]]);
  assert.deepEqual(await shownAfter([none, checks([bad, null]), checks([bad, good, null])]), [[0, 0, 0], [0, 1, 0], [1, 1, 0]]);
  assert.deepEqual(await shownAfter([checks([good, good]), checks([bad, null])]), [[2, 0, 0], [1, 1, 0]]);
  assert.deepEqual(await shownAfter([checks([good, bad]), checks([good, good, null])]), [[1, 1, 0], [2, 0, 0]]);
});

test("a check that could not be read is known by its name, and only on its own commit", async () => {
  const [a, b] = [named("a", good), named("b", bad)];
  assert.deepEqual(await shownAfter([checks([a, b]), checks([null, a]), checks([named("b", good), null]), checks([a, null], "2")]), [[1, 1, 0], [1, 1, 0], [2, 0, 0], [1, 0, 0]]);
});

test("of checks with one name, one that could not be read keeps its result beside the other", async () => {
  const [fine, broken] = [named("test", good), named("test", bad)];
  assert.deepEqual(await shownAfter([checks([broken, fine]), checks([null, fine]), checks([fine, fine])]), [[1, 1, 0], [1, 1, 0], [2, 0, 0]]);
  assert.deepEqual(await shownAfter([checks([fine, broken]), checks([null, broken])]), [[1, 1, 0], [1, 1, 0]]);
  // Their suites tell which of the two it is.
  const of = (id: string, node: object) => ({ ...node, checkSuite: { id } });
  assert.deepEqual(await shownAfter([checks([of("a", fine), of("b", broken)]), checks([null, of("b", broken)]), checks([null, of("b", fine)])]), [[1, 1, 0], [1, 1, 0], [2, 0, 0]]);
});

test("a check that is done without a conclusion is pending, or not read where gh gave an error for its pull request", async () => {
  const done = { name: "test", status: "COMPLETED", conclusion: null };
  // What has left the list no longer counts.
  assert.deepEqual(await shownAfter([checks([named("test", bad), named("gone", good)]), checks([done])]), [[1, 1, 0], [0, 0, 1]]);
  const { github } = open();
  const shown = [];
  for (const [node, errors] of [[named("test", bad), []], [done, [{ message: "x", path: ["q0", "pullRequest", "commits"] }]], [done, [{ message: "x", path: ["q1", "issue"] }]]]) {
    says(JSON.stringify({ data: { q0: pull("OPEN", checks([node])), q1: issue("OPEN") }, errors }));
    now += MINUTE; github.pr(PULL); github.issue(CHOREO, "1"); await github.settle();
    const { passed, failed, pending } = github.pr(PULL)!;
    shown.push([passed, failed, pending]);
  }
  assert.deepEqual(shown, [[0, 1, 0], [0, 1, 0], [0, 0, 1]]);
});

test("a commit that is not named is another", async () => {
  const unnamed = { nodes: [{ commit: { statusCheckRollup: checks([named("a", good), null]).nodes[0]!.commit.statusCheckRollup } }] };
  assert.deepEqual(await shownAfter([unnamed, { nodes: [{ commit: { ...unnamed.nodes[0]!.commit, statusCheckRollup: { contexts: { nodes: [named("b", good), null] } } } }] }] as any), [[1, 0, 0], [1, 0, 0]]);
});

test("an answer of gh that holds nothing is a problem", async () => {
  for (const said of ["null", '{"message":"Bad credentials"}', '{"data":null,"errors":[{"message":"down"}]}', '{"data":{"q0":']) {
    for (const code of [0, 1]) {
      says(said, code);
      const { github, read } = open();
      await read();
      assert.match(github.problem() ?? "", code === 0 ? /GitHub could not be read: gh gave no data/ : /GitHub could not be read/);
    }
  }
});
