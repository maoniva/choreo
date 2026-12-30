import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { sendNow } from "../src/steer.ts";

const folder = mkdtempSync(join(tmpdir(), "choreo-steer-"));
let server: Server;
let asked: { url: string; token: string; message: any }[] = [];
let issued: string[][] = [];
let exits: object[] = [];

// Just enough of T3's socket: it reads one short masked frame, and answers it.
before(async () => {
  server = createServer().on("upgrade", (request, socket) => {
    const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on("error", () => {}).once("data", (frame: Buffer) => {
      const long = (frame[1]! & 127) === 126;
      const length = long ? frame.readUInt16BE(2) : frame[1]! & 127;
      const start = long ? 4 : 2;
      const body = Buffer.from(frame.subarray(start + 4, start + 4 + length).map((byte, index) => byte ^ frame[start + (index % 4)]!));
      asked.push({ url: request.url!, token: request.headers.authorization!, message: JSON.parse(body.toString()) });
      const answer = Buffer.from(JSON.stringify({ _tag: "Exit", requestId: "1", exit: exits.shift() }));
      socket.write(Buffer.concat([Buffer.from([0x81, answer.length]), answer]));
      socket.once("data", () => socket.end(Buffer.from([0x88, 0]))); // It asks to close.
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  writeFileSync(join(folder, "server-runtime.json"), JSON.stringify({ origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }));
});
after(() => { server.closeAllConnections(); server.close(); rmSync(folder, { recursive: true, force: true }); });
beforeEach(() => { asked = []; issued = []; exits = []; });

const run = async (args: string[]) => { issued.push(args); return "a-token\n"; };
const queued = JSON.stringify({ delivery: "queued", runId: "waiting" });
const done = { _tag: "Success", value: { sequence: 1 } };
const refused = { _tag: "Failure", cause: [{ _tag: "Fail", error: { message: "stays queued" } }] };

test("a message that waits joins the turn that runs", async () => {
  exits = [done];
  assert.equal(await sendNow("a:thread", queued, { run, folder, turns: () => ({ running: "current", queued: ["waiting"] }) }), "this turn");
  const [{ url, token, message }] = asked as [(typeof asked)[0]];
  assert.deepEqual([url, token, message._tag, message.tag], ["/ws?orchestrationProtocol=2", "Bearer a-token", "Request", "orchestration.dispatchCommand"]);
  const { commandId, ...command } = message.payload;
  assert.deepEqual(command, { type: "queued-message.promote-to-steer", threadId: "a:thread", queuedRunId: "waiting", targetRunId: "current", unattended: true });
});

test("a message that began a turn itself needs nothing, and no token", async () => {
  const turns = () => ({ running: "waiting", queued: [] });
  assert.equal(await sendNow("a", JSON.stringify({ delivery: "started", runId: "waiting" }), { run, folder, turns }), "next turn");
  assert.equal(await sendNow("a", queued, { run, folder, turns }), "next turn");
  assert.deepEqual([issued, asked], [[], []]);
});

test("what is refused is tried again with the same token and as a new command, until its own turn begins", async () => {
  exits = [refused, refused];
  let looks = 0;
  assert.equal(await sendNow("a", queued, { run, folder, turns: () => ({ running: "current", queued: (looks += 1) < 3 ? ["waiting"] : [] }) }), "next turn");
  assert.deepEqual([issued.length, asked.length, new Set(asked.map(({ message }) => message.payload.commandId)).size], [1, 2, 2]);
});
