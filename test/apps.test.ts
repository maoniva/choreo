import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { newestBuilds, sendApp } from "../src/apps.ts";
import { pageFiles } from "../src/page.ts";

const folder = mkdtempSync(join(tmpdir(), "choreo-apps-"));
const publish = (platform: string, file: string, about: object) => {
  mkdirSync(join(folder, "app"), { recursive: true });
  writeFileSync(join(folder, "app", `${platform}.json`), JSON.stringify(about));
  writeFileSync(join(folder, "app", file), `the ${platform} app`);
};
let server: Server;
let at: string;
before(async () => {
  server = createServer((request, response) => { if (!sendApp(request, response, folder, request.url!, "https://machine.tail.ts.net:4747")) response.writeHead(404).end(); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server.close(); rmSync(folder, { recursive: true, force: true }); });

test("before an app is published there is nothing to get", async () => {
  assert.deepEqual(newestBuilds(folder), { mac: null, ios: null });
  for (const path of ["/app/mac.json", "/app/ios.plist", "/app/ios/Choreo.ipa", "/app/mac/Choreo.app.tar.gz"]) assert.equal((await fetch(at + path)).status, 404);
});

test("a published app comes with what its updater or the iPhone asks for", async () => {
  publish("mac", "Choreo.app.tar.gz", { build: 7, version: "1.0.7", signature: "signed" });
  publish("ios", "Choreo.ipa", { build: 8, version: "1.0.8" });
  assert.deepEqual(newestBuilds(folder), { mac: 7, ios: 8 });
  const update = await (await fetch(`${at}/app/mac.json`)).json();
  assert.deepEqual(update, { version: "1.0.7", platforms: { "darwin-aarch64": { url: "https://machine.tail.ts.net:4747/app/mac/Choreo.app.tar.gz", signature: "signed" } } });
  assert.equal(await (await fetch(at + new URL(update.platforms["darwin-aarch64"].url).pathname)).text(), "the mac app");
  const manifest = await (await fetch(`${at}/app/ios.plist`)).text();
  assert.match(manifest, /<string>https:\/\/machine\.tail\.ts\.net:4747\/app\/ios\/Choreo\.ipa<\/string>/);
  assert.match(manifest, /<string>1\.0\.8<\/string>/);
  assert.equal(await (await fetch(`${at}/app/ios/Choreo.ipa`)).text(), "the ios app");
});

test("nothing else in the folder is served", async () => {
  for (const path of ["/app/", "/app/ios.json", "/app/mac/mac.json", "/app/ios/..%2Fios.json", "/app/mac/Choreo.ipa"]) assert.equal((await fetch(at + path)).status, 404, path);
});

test("a page is known by the names of its files", () => {
  assert.deepEqual(pageFiles('<script type="module" crossorigin src="/assets/index-Ab_1.js"></script><link rel="stylesheet" href="/assets/index-C.css"><link rel="icon" href="/icon.svg">'), ["/assets/index-Ab_1.js", "/assets/index-C.css"]);
});
