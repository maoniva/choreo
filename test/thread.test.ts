import assert from "node:assert/strict";
import { test } from "node:test";
import { labelOf, lasted, partsOf, programOf, rowsOf, summaryOf, thoughtLine, type Item, type Run } from "../src/runner/thread.ts";
import type { Row } from "../src/shared.ts";

let count = 0;
const time = (seconds: number) => new Date(Date.parse("2026-12-30T10:00:00Z") + seconds * 1000).toISOString();
const item = (type: string, more: Record<string, unknown> = {}): Item => { count += 1; return { id: `i${count}`, type, status: "completed", runId: "r1", startedAt: time(count), completedAt: time(count), updatedAt: time(count), title: null, ...more }; };
const asks = (text = "Do it", more = {}) => item("user_message", { text, inputIntent: "turn_start", ...more });
const says = (text: string, more = {}) => item("assistant_message", { text, streaming: false, ...more });
const runs = (command: string, more = {}) => item("command_execution", { input: command, output: "", exitCode: 0, ...more });
const thinks = (text: string, more = {}) => item("reasoning", { text, ...more });
const tool = (toolName: string, input: object = {}, more = {}) => item("dynamic_tool", { toolName, input, output: "", ...more });
const run = (status: string, id = "r1"): Run => ({ id, status, startedAt: time(0), completedAt: status === "running" ? null : time(192) });
const rows = (items: Item[], of: Run[], held: Item[] = []) => rowsOf(items, { runs: of, held, folder: "/work", picture: () => null, attachment: () => null });
const inShort = (row: Row) => `${row.in ? "| " : ""}${row.kind === "message" ? `${row.from}: ${row.text}` : row.kind === "step" ? `step: ${row.step.label}` : "label" in row ? `${row.kind}: ${row.label}` : row.kind === "agents" ? `agents: ${row.agents.map((each) => each.title)}` : row.kind}`;

test("a finished run shows its last message, and folds what led to it", () => {
  const items = [asks(), thinks("Hm"), runs("ls"), runs("pwd"), says("Halfway"), tool("Read", { file_path: "/work/a.ts" }), says("Done")];
  assert.deepEqual(rows(items, [run("completed")]).map(inShort), ["user: Do it", "fold: Worked for 3m 12s", "| group: Ran 2 commands", "| agent: Halfway", "| step: Read a.ts", "agent: Done"]);
});

test("a run that goes on is not folded, and its last tools are one row that says the newest", () => {
  const items = [asks(), runs("ls"), says("Halfway"), thinks("I look at the tests first. Then more."), runs("npm test", { status: "running", exitCode: undefined })];
  const shown = rows(items, [run("running")]);
  assert.deepEqual(shown.map(inShort), ["user: Do it", "working", "step: ls", "agent: Halfway", "group: Running npm"]);
  const last = shown.at(-1)!;
  assert.ok(last.kind === "group" && last.live && last.thought === "I look at the tests first." && last.steps.length === 2);
});

test("while nothing runs yet, or the newest tool failed, the agent is thinking", () => {
  assert.deepEqual(rows([asks()], [run("running")]).map(inShort), ["user: Do it", "working", "thinking"]);
  assert.deepEqual(rows([asks(), runs("false", { exitCode: 1 })], [run("running")]).map(inShort), ["user: Do it", "working", "group: Ran 1 command", "thinking"]);
});

test("a run that failed or was stopped stays open, and says why", () => {
  const error = item("error", { status: "failed", failure: { class: "provider_error", message: "Overloaded" } });
  assert.deepEqual(rows([asks(), runs("ls"), error], [run("failed")]).map(inShort), ["user: Do it", "step: ls", "failure: Provider error"]);
  const limit = item("error", { status: "failed", failure: { class: "usage_limit", message: "Later" } });
  assert.deepEqual(rows([asks(), runs("ls"), limit], [run("failed")]).map(inShort).at(-1), "failure: Usage limit reached");
});

test("a message that steers a run parts its fold in two", () => {
  const items = [asks(), runs("ls"), says("One"), asks("Rather this", { inputIntent: "steer" }), runs("pwd"), says("Two")];
  assert.deepEqual(rows(items, [run("completed")]).map(inShort).map((each) => each.replace(/ for .*/, "")), ["user: Do it", "fold: Worked", "| step: ls", "| agent: One", "user: Rather this", "fold: Continued", "| step: pwd", "agent: Two"]);
});

test("what says nothing to the reader is left out", () => {
  const items = [asks(), item("checkpoint"), runs("Preparing workspace"), thinks("  "), asks("Later", { inputIntent: "queued_turn", status: "pending" }), says("Done")];
  assert.deepEqual(rows(items, [run("completed")]).map(inShort), ["user: Do it", "agent: Done"]);
  assert.deepEqual(rows([asks(), says("Gone")], [run("rolled_back")]), []);
});

test("a message that T3 Code holds back stands at the end and says so, and one that only waits its turn is left out", () => {
  const items = [asks(), asks("Next", { inputIntent: "queued_turn", status: "pending", runId: "r3" }), item("run_interrupt_result", { message: "Stopped by user" })];
  const shown = rows(items, [run("interrupted"), run("queued", "r2"), run("queued", "r3")], [asks("Held", { status: "pending", runId: "r2" })]);
  assert.deepEqual(shown.map(inShort), ["user: Do it", "mark: Stopped by user", "user: Held"]);
  assert.deepEqual(shown.map((row) => row.kind === "message" && row.held), [false, false, true]);
});

test("subagents started together are one group, and a compaction stays outside of a fold", () => {
  const child = (title: string) => item("subagent", { title, childThreadId: `t-${title}`, providerTurnId: "p", origin: "provider" });
  const items = [asks(), child("a"), child("b"), item("compaction", { beforeTokenCount: 180_000, afterTokenCount: 12_000 }), says("Done")];
  assert.deepEqual(rows(items, [run("completed")]).map(inShort).map((each) => each.replace(/ for .*/, "")), ["user: Do it", "fold: Worked", "| agents: a,b", "mark: Context compacted 180k → 12k tokens", "agent: Done"]);
});

test("a summary names the two kinds that say most", () => {
  const edit = (path: string) => item("file_change", { fileName: path });
  assert.equal(summaryOf([runs("a"), runs("b"), edit("x"), edit("x"), thinks("y")]), "Ran 2 commands and changed 1 file");
  assert.equal(summaryOf([tool("Read", { file_path: "a" }), tool("Grep", { pattern: "b" }), runs("c"), edit("d")]), "Ran 1 command, changed 1 file, and performed 2 other actions");
  assert.equal(summaryOf([thinks("a"), thinks("b")]), "Thought (×2)");
});

test("labels are T3 Code's", () => {
  assert.equal(labelOf(runs("/bin/bash -lc 'npm test'"), null), "npm test");
  assert.equal(labelOf(tool("Skill", { skill: "tdd" }), null), "Skill: tdd");
  assert.equal(labelOf(tool("mcp__t3-code__link_pull_request"), null), "Linked a pull request");
  assert.equal(labelOf(tool("mcp__t3-code__link_pull_request", {}, { status: "failed" }), null), "Failed to link a pull request");
  assert.deepEqual(["cd /a && FOO=1 timeout 5 cargo test", "cat <<E", "\"$X\" y"].map(programOf), ["cargo", "cat", null]);
  assert.equal(thoughtLine("**Reading the tests**\n\nLong."), "Reading the tests");
  assert.equal(thoughtLine("- I `read` [the **plan**.](https://x.test/a.b \"Plan\") Then more."), "I read [the plan.](https://x.test/a.b)");
  for (const [open, close] of [["(", ")"], ['"', '"'], ["", ""]]) assert.equal(thoughtLine(`${open}[See the plan.](https://x.test)${close} Then I go on.`), `${open}[See the plan.](https://x.test)${close}`);
  assert.equal(thoughtLine("see [a](https://x.test/a_(b)) and [b](<https://x.test/c>) and [c]()"), "see [a](https://x.test/a_(b)) and [b](https://x.test/c) and c");
  assert.equal(thoughtLine("see [a](https://x.test/<b>) and [b](https://x.test/<b> plan) and [c](< https://x.test/c >)"), "see [a](https://x.test/<b>) and [b](https://x.test/<b>) and [c](https://x.test/c)");
  assert.match(thoughtLine(`a [${"b".repeat(5000)}](https://x.test) c`), /^a \[b+\]\(https:\/\/x\.test\)$/);
  assert.deepEqual([lasted(time(0), time(0.85)), lasted(time(0), time(4.2)), lasted(time(0), time(3723)), lasted(null, time(1))], ["850ms", "4.2s", "1h 2m 3s", null]);
});

test("a step opens to what it put in and out, and very long output is cut", () => {
  const parts = partsOf(runs("ls", { output: "x".repeat(200_000), exitCode: 2 }), { folder: null, picture: () => null });
  assert.deepEqual(parts.map((part) => part.name), ["Command", "Output, exit code 2"]);
  assert.match(parts[1]!.text, /140000 more characters/);
  assert.deepEqual(partsOf(tool("Read", { file_path: "/a.png" }, { viewedImagePath: "/a.png" }), { folder: null, picture: () => "id" }).map((part) => [part.kind, part.text]), [["code", "/a.png"], ["picture", "id"]]);
});

test("a step says whether its label is words or what was run, read or searched for", () => {
  const isWords = (of: Item) => { const row = rows([asks(), of], [run("running")]).find((each) => each.kind === "step" || each.kind === "group")!; return row.kind === "step" ? row.step.isWords : [row.isWords, row.steps[0]!.isWords]; };
  for (const kind of ["command", "monitor", "system"]) assert.equal(isWords(item("notification", { source: { kind }, summary: "Check #1200 completed" })), true, kind);
  assert.equal(isWords(item("todo_list", { steps: [] })), true);
  assert.deepEqual(isWords(runs("echo #1200", { status: "running" })), [false, false]);
  assert.deepEqual(isWords(item("web_search", { patterns: ["#1200"], status: "running" })), [false, false]);
  assert.deepEqual(isWords(tool("mcp__x__ask", {}, { title: "Ask about #1200", status: "running" })), [true, true]);
});
