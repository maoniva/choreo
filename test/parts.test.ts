// How the server is put together: what importing it does, and what the page takes from it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = mkdtempSync(join(tmpdir(), "choreo-parts-"));
after(() => rmSync(root, { recursive: true, force: true }));
const top = join(import.meta.dirname, "..");

test("importing the server opens nothing and listens nowhere", () => {
  const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--input-type=module", "-e", `await import(${JSON.stringify(join(top, "src/server.ts"))}); console.log(process.getActiveResourcesInfo().filter((each) => !each.startsWith("Pipe") && !each.startsWith("TTY")).join())`],
    { env: { HOME: root, PATH: "/usr/bin:/bin", PORT: "0" }, encoding: "utf8", timeout: 10_000 });
  assert.deepEqual([done.status, done.stdout.trim(), done.stderr, readdirSync(root)], [0, "", "", []]);
});

test("the page imports no file of the server but the shared types, which import nothing", () => {
  const files = readdirSync(join(top, "web"), { recursive: true, encoding: "utf8" }).filter((file) => /\.(ts|tsx)$/.test(file));
  const imported = files.flatMap((file) => [...readFileSync(join(top, "web", file), "utf8").matchAll(/["'](?:\.\.\/)+src\/([^"']+)["']/g)].map((found) => found[1]!));
  assert.deepEqual([...new Set(imported)], ["shared.ts"]);
  assert.doesNotMatch(readFileSync(join(top, "src/shared.ts"), "utf8"), /\bfrom\s*["']|\bimport\b/);
});
