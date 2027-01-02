import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, mock, test } from "node:test";
import { openGitHub } from "../src/github.ts";
import { openGuard } from "../src/guard.ts";
import { openProblems } from "../src/problems.ts";
import { openT3 } from "../src/runner/t3.ts";
import { makeServer } from "../src/server.ts";
import type { Usage } from "../src/shared.ts";
import { openStore } from "../src/store.ts";
import { leftIn } from "../web/src/lib/usage.ts";
import { ACCOUNT, askingT3, EMAIL, limitsAsked, limitsWindow, listen, madeUpLimits, PLAN, setLimits, SOCKET_DONE, t3Command, t3Socket, type Dispatched } from "./fixture.ts";

const MINUTE = 60_000;
const root = mkdtempSync(join(tmpdir(), "choreo-usage-"));
askingT3(join(root, "t3")).close();
const cli = t3Command(root);
after(() => { mock.timers.reset(); rmSync(root, { recursive: true, force: true }); });
beforeEach(() => { mock.timers.reset(); setLimits(root, madeUpLimits()); rmSync(join(root, "limits-asked"), { force: true }); });

const open = (command = cli) => openT3(join(root, "t3"), command);
const until = async (is: () => boolean | Promise<boolean>) => { for (let tries = 0; !(await is()); tries += 1) { assert.ok(tries < 200, "it never came"); await new Promise((next) => setTimeout(next, 10)); } };
const serving = async (command: string, work: (at: { get: (path: string) => Promise<string>; log: unknown[] }) => Promise<void>, keepUpMs?: number) => {
  const log: unknown[] = [];
  const server = makeServer({
    runner: open(command), store: openStore(join(root, "store")), github: openGitHub("no-gh"), allowed: openGuard("no-tailscale"), pageFolder: join(root, "no-page"),
    problems: openProblems((line) => log.push(line)), freshMs: 0, keepUpMs,
  });
  const url = `http://127.0.0.1:${await listen(server)}`;
  try {
    await work({ log, get: async (path) => { const answer = await fetch(url + path); assert.equal(answer.status, 200, path); return answer.text(); } });
  } finally { server.closeAllConnections(); server.close(); }
};

test("the runner gives Claude's week and Fable's, and no other window or account", async () => {
  const week = limitsWindow("seven_day", 38, 3), fable = limitsWindow("seven_day_fable", 71, 4);
  const checkedAt = "2026-12-30T10:00:00.000Z";
  setLimits(root, madeUpLimits([limitsWindow("five_hour", 12, 0.1), fable, week], checkedAt));
  assert.deepEqual(await open().usage(), {
    checkedAt, week: { used: 38, resetsAt: week.resetsAt, minutes: 10_080 }, fable: { used: 71, resetsAt: fable.resetsAt, minutes: 10_080 },
  } satisfies Usage);
});

test("a window that is missing or says nothing yet is null, and so is all where Claude has no limits", async () => {
  setLimits(root, madeUpLimits([{ ...limitsWindow("seven_day", 0, 3), resetsAt: null }]));
  const { week, fable } = (await open().usage())!;
  assert.deepEqual([week, fable], [null, null]);
  const { accounts } = madeUpLimits();
  for (const says of [{ accounts: [] }, { accounts: [accounts[0]] }, { accounts: [{ ...accounts[1], limits: null }] }]) {
    setLimits(root, says);
    assert.equal(await open().usage(), null, JSON.stringify(says));
  }
});

test("what cannot be understood is a problem that quotes nothing of it", async () => {
  const strange = [`Signed in as ${EMAIL}`, "", "null", {}, { accounts: {} }, madeUpLimits([{ ...limitsWindow("seven_day", 1, 1), usedPercent: EMAIL }]), madeUpLimits([{ ...limitsWindow("seven_day", 1, 1), resetsAt: EMAIL }]), madeUpLimits(undefined, EMAIL)];
  for (const says of strange) {
    setLimits(root, says);
    await assert.rejects(open().usage(), { message: "The Claude usage could not be read: what T3 Code says of it could not be understood" }, JSON.stringify(says));
  }
});

test("it is read at most every five minutes, only when asked, and the old one is given meanwhile", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const runner = open();
  const used = async () => (await runner.usage())!.week!.used;
  assert.equal(limitsAsked(root), 0);
  assert.deepEqual(await Promise.all([used(), used()]), [38, 38]);
  setLimits(root, madeUpLimits([limitsWindow("seven_day", 40, 3)]));
  mock.timers.tick(5 * MINUTE - 1);
  assert.equal(await used(), 38);
  assert.equal(limitsAsked(root), 1);
  mock.timers.tick(1);
  assert.equal(await used(), 38);
  await until(async () => (await used()) === 40);
  assert.equal(limitsAsked(root), 2);
});

test("asked for now, it is read again at once and waited for, once for all who ask meanwhile", async () => {
  const runner = open();
  const used = async (now?: boolean) => (await runner.usage(now))!.week!.used;
  assert.equal(await used(), 38);
  setLimits(root, madeUpLimits([limitsWindow("seven_day", 40, 3)]));
  assert.deepEqual(await Promise.all([used(true), used(true), used()]), [40, 40, 38]);
  assert.equal(await used(), 40);
  assert.equal(limitsAsked(root), 2);
});

test("after a failure it is read again five minutes later, and not before", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  setLimits(root, null);
  const runner = open();
  for (let time = 0; time < 2; time += 1) await assert.rejects(runner.usage(), { message: 'The Claude usage could not be read: Unknown subcommand "usage"' });
  assert.equal(limitsAsked(root), 1);
  setLimits(root, madeUpLimits());
  mock.timers.tick(5 * MINUTE);
  await until(() => runner.usage().then(() => true, () => false));
  assert.equal(limitsAsked(root), 2);
});

test("numbers that are five minutes old are read again once T3 Code has asked Claude, and old ones stay where it cannot", async () => {
  const at = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();
  const seen: Dispatched[] = [];
  let exit: object | "hangs up" = SOCKET_DONE;
  const socket = await t3Socket(join(root, "t3"), (each) => {
    seen.push(each);
    if (exit === SOCKET_DONE) setLimits(root, madeUpLimits([limitsWindow("seven_day", 40, 3)]));
    return exit;
  });
  const used = async (minutes: number) => { setLimits(root, madeUpLimits(undefined, at(minutes))); return (await open().usage())!.week!.used; };
  try {
    assert.equal(await used(4), 38);
    assert.equal(seen.length, 0);
    rmSync(join(root, "calls"), { force: true });
    assert.equal(await used(6), 40);
    assert.deepEqual(seen.map(({ message }) => [message.tag, message.payload]), [["server.refreshProviders", { instanceId: "claudeAgent" }]]);
    assert.match(readFileSync(join(root, "calls"), "utf8"), /--scope\norchestration:read\n/);
    for (exit of [{ _tag: "Failure", cause: [] }, "hangs up"] as const) assert.equal(await used(6), 38);
    assert.equal(seen.length, 3);
  } finally { socket.closeAllConnections(); socket.close(); rmSync(join(root, "t3", "server-runtime.json")); }
  assert.equal(await used(6), 38);
});

test("the page gets it, and no answer has the email, the plan or the id of an account", async () => {
  await serving(cli, async ({ get }) => {
    const usage = JSON.parse(await get("/api/usage")) as Usage;
    assert.deepEqual([usage.week!.used, usage.fable!.used], [38, 71]);
    for (const path of ["/api/usage", "/api/state", "/api/state?spec=notebook-940", "/api/ticket?spec=notebook-940&ticket=1200", "/api/timeline?spec=notebook-940", "/api/thread?thread=agent-1"]) {
      const said = await get(path);
      for (const secret of [EMAIL, PLAN, ACCOUNT]) assert.ok(!said.includes(secret), `${path} has ${secret}`);
    }
  });
});

test("the state does not wait for it, and nobody asks T3 Code for it while no page does", async () => {
  writeFileSync(join(root, "hold-limits"), "");
  await serving(cli, async ({ get }) => {
    await new Promise((next) => setTimeout(next, 100)); // The state is read several times by itself.
    await get("/api/state");
    assert.equal(limitsAsked(root), 0);
    let isRead = false;
    const usage = get("/api/usage").then((said) => { isRead = true; return said; });
    await until(() => limitsAsked(root) === 1);
    assert.match(await get("/api/state"), /"specs"/);
    assert.equal(isRead, false);
    rmSync(join(root, "hold-limits"));
    assert.match(await usage, /"week"/);
  }, 20);
});

test("without T3 Code, or with one that has no such command, the page gets none and the log says why once", async () => {
  setLimits(root, null);
  for (const [command, why] of [[cli, 'Unknown subcommand "usage"'], [join(root, "no-t3"), "T3 Code's command failed (ENOENT)"]] as const) {
    await serving(command, async ({ get, log }) => {
      for (let time = 0; time < 3; time += 1) assert.equal(await get("/api/usage"), "null");
      assert.deepEqual(log, [`The Claude usage could not be read: ${why}`]);
    });
  }
});

test("what is left is ahead of the week, behind it or nearly empty, and after its reset it is not known", () => {
  const now = Date.now();
  const left = (used: number, days: number) => leftIn({ used, resetsAt: new Date(now + days * 24 * 60 * MINUTE).toISOString(), minutes: 7 * 24 * 60 }, now);
  assert.deepEqual(left(25, 3.5), { left: 75, percent: 75, time: 50, pace: "ahead" });
  assert.deepEqual(left(50, 3.5), { left: 50, percent: 50, time: 50, pace: "ahead" });
  assert.deepEqual(left(51, 3.5), { left: 49, percent: 49, time: 50, pace: "behind" });
  assert.deepEqual([left(90, 3.5)!.pace, left(90.75, 3.5), left(95, 0.07)!.pace], ["behind", { left: 9.25, percent: 9, time: 50, pace: "empty" }, "empty"]);
  assert.deepEqual(left(90.25, 3.5), { left: 9.75, percent: 10, time: 50, pace: "empty" }); // Below a tenth, though it is shown as 10%.
  assert.equal(left(0, 8)!.time, 100); // A clock that is a little off.
  assert.deepEqual([left(25, 0), left(25, -1), leftIn(null, now)], [null, null, null]);
});
