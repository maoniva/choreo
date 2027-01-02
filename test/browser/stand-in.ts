// Each test gets a Choreo of its own, over a stand-in for T3 Code, so one that answers a question does not change another's page.
import { test as base, expect, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPost, openStore } from "../../src/store.ts";
import { addItem, addQuestion, addRun, addThread, addWaiting, askingT3, t3Acts, t3Command, t3Socket } from "../fixture.ts";

export type Choreo = { url: string; store: ReturnType<typeof openStore>; db: ReturnType<typeof askingT3>; root: string; sent: () => string; asked: any[] }; // `asked`: the commands that T3 Code's socket was given, of which it does what it can.
export { addItem, addQuestion, addRun, addThread, addWaiting, checkPost, expect };
export const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
// What `gh` says of every pull request, until a test writes something else to the file `pull`.
export const PULL_SAID = { title: "The menus, natively", state: "OPEN", body: "Opens **above** the word", createdAt: "2026-12-30T10:00:00Z", isDraft: false, additions: 120, deletions: 34, changedFiles: 5, headRefName: "menus", baseRefName: "main", statusCheckRollup: [] as object[] };
// A panel of the dock, as the browser keeps it.
export const group = (id: string, ...tabs: string[]) => ({ type: "tabset", id, tabs: tabs.map((each) => ({ id: each, title: each, data: null, disableClose: true })) });
// For `route.fetch` of what only reads: the server may close a connection that was idle just as this takes it again.
export const AGAIN = { maxRetries: 3 };
// By how many pixels the page is wider than the screen.
export const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
export const test = base.extend<{ choreo: Choreo; quiet: void; tolerates: RegExp | null }>({
  tolerates: [null, { option: true }], // What a test expects the browser to log as an error.
  choreo: async ({}, use) => {
    const root = mkdtempSync(join(tmpdir(), "choreo-browser-"));
    const db = askingT3(join(root, "t3"));
    const store = openStore(join(root, "store"));
    const sent = join(root, "calls");
    const t3 = t3Command(root);
    const asked: any[] = [];
    const socket = await t3Socket(join(root, "t3"), (each) => { asked.push(each.message.payload); return t3Acts(db, each); });
    const gh = join(root, "gh-cli");
    writeFileSync(gh, `#!/bin/sh\ncase "$1 $2" in "issue view") echo '{"title":"The menus","state":"OPEN","body":"Do **this** first","createdAt":"2026-12-30T10:00:00Z"}';; "pr view") cat "${root}/pull";; "api --paginate") cat "${root}/comments" || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; };; *) echo '{"data":{}}';; esac\n`);
    chmodSync(gh, 0o755);
    writeFileSync(join(root, "pull"), JSON.stringify(PULL_SAID));
    writeFileSync(join(root, "comments"), ""); // Those of every issue, one on a line.
    const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "../../src/server.ts")], {
      env: { HOME: root, PATH: "/usr/bin:/bin", PORT: "0", T3_FOLDER: join(root, "t3"), CHOREO_FOLDER: store.folder, T3_CLI: t3, GH_CLI: gh }, stdio: ["ignore", "pipe", "inherit"] });
    try {
      const said = await new Promise<string>((done, failed) => { server.stdout.once("data", (chunk) => done(String(chunk))); server.once("exit", () => failed(new Error("the server stopped"))); });
      await use({ url: said.trim().split(" ").at(-1)!, store, db, root, sent: () => (existsSync(sent) ? readFileSync(sent, "utf8") : ""), asked });
    } finally {
      server.kill();
      socket.closeAllConnections();
      socket.close();
      db.close();
      rmSync(root, { recursive: true, force: true });
    }
  },
  // Nothing may go wrong unseen: no error in the page, and nothing that its own security policy stops.
  quiet: [async ({ page, tolerates }, use) => {
    const wrong: string[] = [];
    // As a page is left, by a reload too, WebKit calls each read of its own that this cuts off an error. At any other time it is one.
    let isLeaving = false;
    page.on("request", (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) isLeaving = true; });
    page.on("domcontentloaded", () => { isLeaving = false; });
    const isCutOff = (text: string) => isLeaving && /^\/127\.0\.0\.1:\d+\/api\/\S+ due to access control checks\.$/.test(text);
    const log = (text: string) => { if (!tolerates?.test(text) && !isCutOff(text)) wrong.push(text); };
    page.on("pageerror", (error) => log(error.message));
    page.on("console", (line) => { if (line.type() === "error") log(line.text()); });
    await use();
    expect(wrong).toEqual([]);
  }, { auto: true }],
});
