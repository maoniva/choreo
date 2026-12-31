import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openSocket } from "../src/runner/socket.ts";
import { sendNow } from "../src/runner/steer.ts";
import { SOCKET_DONE, t3Socket, type Dispatched } from "./fixture.ts";

const folder = mkdtempSync(join(tmpdir(), "choreo-steer-"));
let server: Server;
let asked: Dispatched[] = [];
let issued: string[][] = [];
let exits: (object | "nothing")[] = [];

before(async () => {
  server = await t3Socket(folder, (seen) => { asked.push(seen); return exits.shift()!; });
});
after(() => { server.closeAllConnections(); server.close(); rmSync(folder, { recursive: true, force: true }); });
beforeEach(() => { asked = []; issued = []; exits = []; });

const socket = () => openSocket(folder, async (args) => { issued.push(args); return "a-token\n"; }, "Choreo", 10_000);
const queued = JSON.stringify({ delivery: "queued", runId: "waiting" });
const refused = { _tag: "Failure", cause: [{ _tag: "Fail", error: { message: "stays queued" } }] };

test("a message that waits joins the turn that runs", async () => {
  exits = [SOCKET_DONE];
  assert.equal(await sendNow("a:thread", queued, { ask: socket(), turns: () => ({ running: "current", queued: ["waiting"] }) }), "this turn");
  const [{ url, token, message }] = asked as [(typeof asked)[0]];
  assert.deepEqual([url, token, message._tag, message.tag], ["/ws?orchestrationProtocol=2", "Bearer a-token", "Request", "orchestration.dispatchCommand"]);
  const { commandId, ...command } = message.payload;
  assert.deepEqual(command, { type: "queued-message.promote-to-steer", threadId: "a:thread", queuedRunId: "waiting", targetRunId: "current", unattended: true });
});

test("a message that began a turn itself needs nothing, and no token", async () => {
  const turns = () => ({ running: "waiting", queued: [] });
  assert.equal(await sendNow("a", JSON.stringify({ delivery: "started", runId: "waiting" }), { ask: socket(), turns }), "next turn");
  assert.equal(await sendNow("a", queued, { ask: socket(), turns }), "next turn");
  assert.deepEqual([issued, asked], [[], []]);
});

test("what is refused is tried again with the same token and as a new command, until its own turn begins", async () => {
  exits = [refused, refused];
  let looks = 0;
  assert.equal(await sendNow("a", queued, { ask: socket(), turns: () => ({ running: "current", queued: (looks += 1) < 3 ? ["waiting"] : [] }) }), "next turn");
  assert.deepEqual([issued.length, asked.length, new Set(asked.map(({ message }) => message.payload.commandId)).size], [1, 2, 2]);
});

test("nothing is tried again where no token can be made", async () => {
  let made = 0;
  const ask = openSocket(folder, async () => { made += 1; throw new Error("no session"); }, "Choreo", 10_000);
  await assert.rejects(sendNow("a", queued, { ask, turns: () => ({ running: "current", queued: ["waiting"] }) }), { message: "no session" });
  assert.deepEqual([made, asked], [1, []]);
});

test("a request that T3 Code does not answer in time may have arrived", async () => {
  exits = ["nothing"];
  const ask = openSocket(folder, async () => "a-token", "Choreo", 100);
  await assert.rejects(ask("workflows.answer", {}), { message: "T3 Code did not answer in time", cutOff: true });
});
