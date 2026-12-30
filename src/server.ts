import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { gzipSync } from "node:zlib";
import { openGitHub } from "./github.ts";
import { build } from "./model.ts";
import { openT3 } from "./t3.ts";

const PORT = Number(process.env.PORT ?? 4747);
const T3_FOLDER = process.env.T3_FOLDER ?? `${homedir()}/.t3/userdata`;
const T3_PORT = Number(process.env.T3_PORT ?? 3773);
const SNAPSHOT_MS = 2000;

let t3 = openT3(T3_FOLDER);
let opened = statSync(`${T3_FOLDER}/statev2.sqlite`).ino;
const github = openGitHub();
const file = (name: string) => readFileSync(new URL(`../public/${name}`, import.meta.url));
const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  svg: "image/svg+xml", png: "image/png", webmanifest: "application/manifest+json",
};
const PAGES = ["index.html", "app.js", "style.css", "icon.svg", "icon.png", "app.webmanifest"];

const cache = new Map<string, { at: number; body: string }>();
const state = (only?: string) => {
  const key = only ?? "";
  const known = cache.get(key);
  if (known && Date.now() - known.at < SNAPSHOT_MS) return known.body;
  // An update of T3 Code can put another file in the database's place.
  const now = statSync(`${T3_FOLDER}/statev2.sqlite`).ino;
  if (now !== opened) { t3 = openT3(T3_FOLDER); opened = now; }
  const from = { ...t3.snapshot(), issue: github.issue, pr: github.pr };
  const body = JSON.stringify({ environmentId: t3.environmentId, t3Port: T3_PORT, problem: github.problem(), ...build(from, Date.now(), only) });
  if (cache.size > 50) cache.clear();
  cache.set(key, { at: Date.now(), body });
  return body;
};

// Only names this machine is served under, so another website cannot read the board through a browser.
const HOST = /^(localhost|127\.0\.0\.1|[\w-]+\.[\w-]+\.ts\.net)(:\d+)?$/;

// Without this, a spec whose issue is closed would show as stopped until GitHub is first read.
for (let pass = 0; pass < 2; pass += 1) {
  state();
  await Promise.race([github.settle(), new Promise((done) => setTimeout(done, 15_000))]);
  cache.clear();
}

createServer((request, response) => {
  const send = (status: number, type: string, body: string | Buffer) => {
    const tag = `"${createHash("sha1").update(body).digest("base64url")}"`;
    const headers = {
      "content-type": type, etag: tag, "cache-control": "no-cache", "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer", "x-frame-options": "DENY",
      "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'",
    };
    if (request.headers["if-none-match"] === tag || request.headers["if-none-match"] === `W/${tag}`) return void response.writeHead(304, headers).end();
    if (!String(request.headers["accept-encoding"]).includes("gzip")) return void response.writeHead(status, headers).end(body);
    response.writeHead(status, { ...headers, "content-encoding": "gzip" }).end(gzipSync(body));
  };
  try {
    if (!HOST.test(request.headers.host ?? "")) return send(403, "text/plain", "Unknown host");
    if (request.method !== "GET" && request.method !== "HEAD") return send(405, "text/plain", "Read only");
    const url = new URL(request.url ?? "/", "http://board");
    if (url.pathname === "/api/state") return send(200, "application/json", state(url.searchParams.get("spec") ?? undefined));
    const page = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    if (!PAGES.includes(page)) return send(404, "text/plain", "Not found");
    send(200, TYPES[page.split(".").at(-1)!]!, file(page));
  } catch (error) {
    console.error(error);
    send(500, "application/json", JSON.stringify({ error: String((error as Error).message) }));
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Workflow board on http://127.0.0.1:${PORT}`));
