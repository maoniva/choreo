import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { openDetails } from "../src/details.ts";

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
