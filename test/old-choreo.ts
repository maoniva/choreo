// A made-up folder and T3 Code as they were before Choreo had projects of its own, and what the server says of them.
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openGitHub } from "../src/github.ts";
import { openGuard } from "../src/guard.ts";
import { openT3 } from "../src/runner/t3.ts";
import { makeServer } from "../src/server.ts";
import { openStore } from "../src/store.ts";
import { addThread, emptyT3, listen, t3Command } from "./fixture.ts";

const at = (hour: number) => `2026-12-29T${String(hour).padStart(2, "0")}:00:00.000Z`;

export const makeOld = (root: string) => {
  const folder = join(root, "store");
  for (const each of ["posts", "replies"]) mkdirSync(join(folder, each), { recursive: true });
  const post = (name: string, value: object) => writeFileSync(join(folder, "posts", `${createHash("sha256").update(name).digest("hex")}.json`), JSON.stringify({
    spec: null, ticket: null, run: null, kind: "message", text: "", from: "", options: [], recommendation: "", why: "", waits: null, links: [], artifacts: [], answer: null, ...value }));
  post("said", { key: "said", project: "notebook", spec: "940", title: "Said before workspaces", postedAt: at(5) });
  post('["ecos","","said"]', { key: "said", workspace: "ecos", spec: "AVH-26", title: "Said in Ecos", postedAt: at(6) });
  post('["notebook","","which"]', { key: "which", workspace: "notebook", spec: "939", kind: "question", title: "Above or below?", options: [{ label: "Above", description: "" }, { label: "Below", description: "" }],
    recommendation: "Above", why: "Fingers", postedAt: at(3), answer: { choice: "Below", reason: "", by: "page", delivery: "sent", at: at(4), thread: "first", problem: "" } });
  post('["notebook","attachment","file"]', { key: "file", workspace: "notebook", spec: "950", kind: "attachment", title: "Early", links: [{ label: "x", url: "https://x.test" }], postedAt: at(7) });
  post('["notebook","","nowhere"]', { key: "nowhere", workspace: "notebook", spec: "7", title: "On a spec with no run", postedAt: at(8) });
  const reply = (id: string, value: object) => writeFileSync(join(folder, "replies", `${id.repeat(32)}.json`), JSON.stringify({ id: id.repeat(32), delivery: "sent", thread: "first", problem: "", ...value }));
  reply("a", { to: "said", project: "notebook", spec: "940", text: "Larger", at: at(6) });
  reply("b", { to: null, workspace: "notebook", spec: "on:loose", text: "And these?", at: at(7) });
  writeFileSync(join(folder, "threads.json"), '{"first":"second"}');

  const db = emptyT3(join(root, "t3"));
  const run = (id: string, workflow: string, status: string, input: object, hour: number, ended: number | null = null, parent: string | null = null) =>
    db.prepare("insert into workflow_runs values (?, ?, ?, ?, null, ?, null, ?, null, ?, ?)").run(id, workflow, id, status, JSON.stringify(input), parent, at(hour), ended && at(ended));
  run("chain", "implement-specs", "waiting", { specs: [{ spec: 940, branch: "native" }, { spec: 950, branch: "next" }], notify: "first" }, 1);
  run("live", "implement-spec", "waiting", { spec: 940, branch: "native", notify: "first" }, 2, null, "chain");
  run("ticket", "implement-ticket", "waiting", { ticket: 1200, base: "native" }, 3, null, "live");
  run("tried", "implement-spec", "stopped", { spec: 939, branch: "menus", notify: "older" }, 1, 2);
  run("done", "implement-spec", "completed", { spec: 939, branch: "menus", notify: "other" }, 2, 3);
  run("ecos", "ecos-implement-spec", "cancelled", { spec: "AVH-26", branch: "beds" }, 1, 4);
  run("alone", "implement-ticket", "completed", { ticket: 5, base: "loose", notify: "first" }, 1, 5);
  db.prepare("insert into workflow_steps values ('ticket', 'implement', 'agent', 'running', null, 'agent-1', ?, null, null)").run(at(3));
  for (const id of ["first", "second", "older", "other", "agent-1", "stranger"]) addThread(db, id, { title: `Thread ${id}`, updatedAt: at(9) });
  db.close();
  return { folder, t3: join(root, "t3") };
};

// Serves it, with a GitHub that knows one of the issues, by the title `menus`.
export const serveOld = async (root: string, keepUpMs?: number, lateMs = 0, menus = "The menus") => {
  const gh = join(root, "gh");
  writeFileSync(gh, `#!/bin/sh\nn=0; out=\nfor each in $(printf '%s' "$*" | grep -o 'issue(number: [0-9]*' | grep -o '[0-9]*$'); do\n  [ "$each" = 939 ] && out="$out,\\"q$n\\":{\\"issue\\":{\\"title\\":\\"${menus}\\",\\"state\\":\\"CLOSED\\"}}"; n=$((n + 1))\ndone\necho "{\\"data\\":{\\"x\\":1$out}}"\n`);
  chmodSync(gh, 0o755);
  const store = openStore(join(root, "store"));
  const server = makeServer({ runner: openT3(join(root, "t3"), t3Command(root)), store, github: openGitHub(gh), allowed: openGuard(join(root, "no-tailscale")), pageFolder: join(root, "no-page"), freshMs: 0, keepUpMs, lateMs });
  const url = `http://127.0.0.1:${await listen(server)}`;
  return { store, url, close: () => { server.closeAllConnections(); server.close(); }, state: async (spec?: string) => (await fetch(`${url}/api/state${spec ? `?spec=${encodeURIComponent(spec)}` : ""}`)).json() as Promise<any> };
};
export const OLD_KEYS = ["notebook-940", "notebook-939", "notebook-950", "ecos-AVH-26", "notebook-on:loose"];
// What the last version without projects said. It called the lead thread of a spec its coordinator, and did not say
// apart from its phase whether a run was at its end, nor the order in which tickets started, but how many rounds of review each had. Each of the
// specs here has one ticket at most. `isNumbered`: whether the numbers can be kept.
export const oldState = (isNumbered = true) => JSON.parse(readFileSync(join(import.meta.dirname, "old-state.json"), "utf8").replaceAll('"coordinator":', '"leadThread":'),
  (key, value) => (key === "round" ? undefined : typeof value?.phase === "string" ? { ...value, finalStep: value.phase === "Starting" ? "before" : null }
    : typeof value?.stage === "string" && "blockedBy" in value ? { ...value, order: isNumbered ? 1 : null } : value));
