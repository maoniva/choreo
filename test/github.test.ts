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

test("an answer of gh that holds nothing is a problem", async () => {
  for (const said of ['{"message":"Bad credentials"}', '{"data":null,"errors":[{"message":"down"}]}', '{"data":{"q0":']) {
    says(said, 1);
    const { github, read } = open();
    await read();
    assert.match(github.problem() ?? "", /GitHub could not be read/);
  }
});
