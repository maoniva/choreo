// Each test gets a Choreo of its own, over a stand-in for T3 Code, so one that answers a question does not change another's page.
import { test as base, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPost, openStore } from "../../src/store.ts";
import { addItem, askingT3 } from "../fixture.ts";

type Choreo = { url: string; store: ReturnType<typeof openStore>; db: ReturnType<typeof askingT3>; root: string; sent: () => string };
export { addItem, checkPost, expect };
export const test = base.extend<{ choreo: Choreo; quiet: void }>({
  choreo: async ({}, use) => {
    const root = mkdtempSync(join(tmpdir(), "choreo-browser-"));
    const db = askingT3(join(root, "t3"));
    const store = openStore(join(root, "store"));
    const sent = join(root, "sent");
    const t3 = join(root, "t3-cli");
    writeFileSync(t3, `#!/bin/sh\nfor each in "$@"; do printf '%s\\n' "$each" >> ${sent}; done\necho '{"delivery":"started","runId":"r"}'\n`);
    const gh = join(root, "gh-cli");
    writeFileSync(gh, `#!/bin/sh\ncase "$1 $2" in "issue view") echo '{"title":"The menus","state":"OPEN","body":"Do **this** first","createdAt":"2026-12-30T10:00:00Z"}';; *) echo '{"data":{}}';; esac\n`);
    for (const each of [t3, gh]) chmodSync(each, 0o755);
    const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../../src/server.ts")], {
      env: { HOME: root, PATH: "/usr/bin:/bin", PORT: "0", T3_FOLDER: join(root, "t3"), CHOREO_FOLDER: store.folder, T3_CLI: t3, GH_CLI: gh }, stdio: ["ignore", "pipe", "inherit"] });
    try {
      const said = await new Promise<string>((done, failed) => { server.stdout.once("data", (chunk) => done(String(chunk))); server.once("exit", () => failed(new Error("the server stopped"))); });
      await use({ url: said.trim().split(" ").at(-1)!, store, db, root, sent: () => (existsSync(sent) ? readFileSync(sent, "utf8") : "") });
    } finally {
      server.kill();
      db.close();
      rmSync(root, { recursive: true, force: true });
    }
  },
  // Nothing may go wrong unseen: no error in the page, and nothing that its own security policy stops.
  quiet: [async ({ page }, use) => {
    const wrong: string[] = [];
    page.on("pageerror", (error) => wrong.push(error.message));
    page.on("console", (line) => { if (line.type() === "error") wrong.push(line.text()); });
    await use();
    expect(wrong).toEqual([]);
  }, { auto: true }],
});
