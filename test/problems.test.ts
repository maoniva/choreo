import assert from "node:assert/strict";
import { test } from "node:test";
import { openProblems } from "../src/problems.ts";
import { RunnerProblem } from "../src/runner/runner.ts";

const open = () => { const lines: unknown[] = []; return { lines, ...openProblems((line) => lines.push(line)) }; };

test("what is wrong with one thing is logged once, until it is cleared or something else is wrong", () => {
  const { lines, logOnce, clear } = open();
  const own = new TypeError("own");
  for (const error of [new RunnerProblem("away"), new RunnerProblem("away"), own, new TypeError("own"), new RunnerProblem("away")]) logOnce("a", error);
  assert.deepEqual(lines, ["away", own, "away"]); // Of Choreo's own error the log has all, for where it was thrown.
  logOnce("b", new RunnerProblem("away"));
  clear("a");
  for (const asked of ["a", "b"]) logOnce(asked, new RunnerProblem("away"));
  assert.equal(lines.length, 5);
});

test("what is thrown and is no Error is logged too, also the first time", () => {
  const { lines, logOnce } = open();
  for (const thrown of [undefined, null, "a text", { some: "object" }]) for (let time = 0; time < 2; time += 1) logOnce(`of ${JSON.stringify(thrown)}`, thrown);
  assert.deepEqual(lines, [undefined, null, "a text", { some: "object" }]);
});

test("what is said without a name is always logged, and takes no place of what is remembered", () => {
  const { lines, logOnce, logEachTime } = open();
  logOnce("a", "x");
  for (let each = 0; each < 200; each += 1) logEachTime(new RunnerProblem("away"));
  logOnce("a", "x");
  assert.deepEqual(lines, ["x", ...Array(200).fill("away")]);
});

test("of too many, the one logged longest ago is forgotten first", () => {
  const { lines, logOnce } = open();
  for (let each = 0; each < 100; each += 1) logOnce(String(each), "x");
  logOnce("0", "y"); // The first that was seen, and now the last that was logged.
  logOnce("new", "x");
  const before = lines.length;
  logOnce("0", "y");
  assert.equal(lines.length, before);
  logOnce("1", "x");
  assert.equal(lines.length, before + 1);
});
