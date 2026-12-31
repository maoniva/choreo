import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { activity } from "./activity.ts";
import { newestBuilds, pageFiles, sendApp } from "./apps.ts";
import { answer, answerPosts, postNow, replyFromPage, replyNow, sameOrigin } from "./answer.ts";
import { openDetails } from "./details.ts";
import { withQuestionsLeft } from "./feed.ts";
import { openGitHub } from "./github.ts";
import { openGuard } from "./guard.ts";
import { keepRuns } from "./last-runs.ts";
import { build } from "./model.ts";
import { sendMedia } from "./media.ts";
import { pictureById } from "./pictures.ts";
import { RunnerProblem } from "./runner/runner.ts";
import { heardBy, openStore, type Post, type Reply } from "./store.ts";
import { openT3 } from "./runner/t3.ts";
import type { Part, Row } from "./runner/thread.ts";
import { timeline } from "./timeline.ts";
import { shownWorkspaces } from "./workspaces.ts";

const PORT = Number(process.env.PORT ?? 4747);
const SNAPSHOT_MS = 2000;
const LANES = 4; // How many tickets the timeline draws beside each other, unless asked for another number.

const runner = openT3();
const github = openGitHub();
const store = openStore();
const details = openDetails(store.folder);
// The page as `npm run build` leaves it.
const PAGE = process.env.PAGE_FOLDER ?? new URL("../dist", import.meta.url).pathname;
const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  svg: "image/svg+xml", png: "image/png", webmanifest: "application/manifest+json", woff2: "font/woff2",
};
const PAGE_FILE = /^(index\.html|icon(-dark)?\.svg|icon\.png|app\.webmanifest|assets\/\w[\w.-]*\.(js|css|woff2))$/;
const ACTIVITY_SHOWN = 60;
const ACTIVITY_LIMIT = 5000;

const cache = new Map<string, { at: number; body: string }>();
const cached = (key: string, make: () => object) => {
  const known = cache.get(key);
  if (known && Date.now() - known.at < SNAPSHOT_MS) return known.body;
  const body = JSON.stringify(make());
  if (cache.size > 50) cache.clear();
  cache.set(key, { at: Date.now(), body });
  return body;
};
export type State = ReturnType<typeof stateNow>;
const lastRuns = keepRuns();
const stateKey = (only?: string) => JSON.stringify(["state", only]); // An empty name is a spec that is not there, and not all of them.
// Each thing is asked for every few seconds, so what is wrong with it is logged once, until it was read well or something else is wrong.
const LOGGED = 100;
const logged = new Map<string, string>();
const logProblem = (asked: string, error: Error) => {
  if (logged.get(asked) === error.message) return;
  logged.set(asked, error.message);
  if (logged.size > LOGGED) logged.delete(logged.keys().next().value!);
  console.error(error instanceof RunnerProblem ? error.message : error);
};
// The runs, beside the posts. Whatever goes wrong with reading the runs, what was posted still shows.
const runsWith = (posts: Post[], replies: Reply[], only?: string) => {
  const asked = stateKey(only);
  try {
    const runs = build({ ...runner.snapshot(), issue: github.issue, pr: github.pr, heardBy: heardBy(store) }, Date.now(), only);
    const fed = lastRuns.keep(runs, posts, (run, wait) => runner.question(run, wait) !== null, only);
    logged.delete(asked);
    return { ...runs, posts: fed, runnerProblem: null };
  } catch (error) {
    // Another message than the runner's could quote what a thread holds.
    const runnerProblem = error instanceof RunnerProblem ? error.message : "What T3 Code says could not be understood, and Choreo's log says why";
    logProblem(asked, error as Error);
    return { ...lastRuns.last(posts, replies, github.issue, only), runnerProblem };
  }
};
const stateNow = (only?: string) => {
  const posts = store.posts().map(postNow);
  const replies = store.replies().map(replyNow);
  const { specs, past, posts: fed, runnerProblem } = runsWith(posts, replies, only);
  const left = (each: (typeof specs)[number]) => withQuestionsLeft(each, posts, Date.now());
  // What the app needs to know that it, or the page it shows, is no longer the newest.
  const page = existsSync(`${PAGE}/index.html`) ? pageFiles(readFileSync(`${PAGE}/index.html`, "utf8")) : [];
  return { page, preview: process.env.CHOREO_PREVIEW === "1", apps: newestBuilds(store.folder), environmentId: runner.environmentId(), problem: github.problem(), runnerProblem, workspaces: shownWorkspaces(), posts: fed, replies, specs: specs.map(left), past: past.map(left) };
};
const state = (only?: string) => cached(stateKey(only), () => stateNow(only));
const limitIn = (query: URLSearchParams) => Math.min(ACTIVITY_LIMIT, Math.max(1, Math.trunc(Number(query.get("limit"))) || ACTIVITY_SHOWN));
const timelineOf = (query: URLSearchParams) => {
  const spec = query.get("spec") ?? "";
  const limit = limitIn(query);
  const lanes = Math.max(1, Math.trunc(Number(query.get("lanes"))) || LANES);
  return cached(JSON.stringify(["timeline", spec, limit, lanes]), () => timeline(runner.snapshot(), spec, limit, lanes));
};
const activityOf = (query: URLSearchParams) => {
  const spec = query.get("spec") ?? "";
  const ticket = query.get("ticket");
  const limit = limitIn(query);
  return cached(JSON.stringify(["activity", spec, ticket, limit]), () => activity(runner.snapshot(), spec, ticket, limit));
};

// A thread's rows, without what its steps put out: `/api/step` gives that for one. Only of a thread that belongs to the board.
export type Thread = { title: string; model: string | null; running: boolean; asking: boolean; rows: Row[] };
export type StepParts = { parts: Part[] };
const derived = new Map<string, { version: string; rows: Row[] }>();
const threadIn = (query: URLSearchParams) => {
  const id = query.get("thread") ?? "";
  const heard = heardBy(store);
  const hearers = new Set(runner.runs().flatMap((run) => { try { const { notify } = JSON.parse(run.input_json ?? "{}"); return typeof notify === "string" ? [notify, heard(notify)] : []; } catch { return []; } }));
  return runner.isShown(id, hearers) ? runner.thread(id) : null;
};
const threadOf = (query: URLSearchParams) => JSON.parse(cached(JSON.stringify(["thread", query.get("thread")]), () => {
  const thread = threadIn(query);
  if (!thread) return { gone: true };
  const id = query.get("thread")!;
  const { version, title, model, running, asking } = thread;
  let known = derived.get(id);
  if (known?.version !== version) {
    known = { version, rows: thread.rows() };
    if (derived.size > 20) derived.clear();
    derived.set(id, known);
  }
  return { title, model, running, asking, rows: known.rows } satisfies Thread;
}));
const stepOf = (query: URLSearchParams): StepParts | null => {
  const parts = threadIn(query)?.parts(query.get("item") ?? "");
  return parts ? { parts } : null;
};

// Only of what the board itself shows: a spec or one of its tickets, or the pull request of either.
const detailsOf = async (query: URLSearchParams) => {
  const { specs, past } = JSON.parse(state(query.get("spec") ?? "")) as State;
  const spec = [...specs, ...past].find((each) => each.key === query.get("spec"));
  const ticket = query.get("ticket");
  const of = ticket === null ? spec : spec?.tickets.find((each) => each.id === ticket);
  const url = query.get("view") === "pull" ? of?.pr?.url : of?.url;
  return url ? details(url) : null;
};

const MAX_BODY = 3_000_000; // A hundred answers with the longest texts, where JSON writes one character as six.
const readBody = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > MAX_BODY) return null; chunks.push(chunk); }
  return Buffer.concat(chunks).toString("utf8");
};

const allowed = openGuard();

// Without this, a spec whose issue is closed would show as stopped until GitHub is first read.
// The page is served meanwhile, and what it asks for waits, so a restart looks like a slow answer and not a failure.
const readFirst = async () => {
  for (let pass = 0; pass < 2; pass += 1) {
    state();
    await Promise.race([github.settle(), new Promise((done) => setTimeout(done, 10_000))]);
    cache.clear();
  }
};

const serve = async (request: IncomingMessage, response: ServerResponse) => {
  const send = (status: number, type: string, body: string | Buffer, lasts = "no-cache") => {
    const tag = `"${createHash("sha1").update(body).digest("base64url")}"`;
    const headers = {
      "content-type": type, etag: tag, "cache-control": lasts, "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer", "x-frame-options": "DENY",
      "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; manifest-src 'self'",
    };
    if (request.headers["if-none-match"] === tag || request.headers["if-none-match"] === `W/${tag}`) return void response.writeHead(304, headers).end();
    if (!String(request.headers["accept-encoding"]).includes("gzip")) return void response.writeHead(status, headers).end(body);
    response.writeHead(status, { ...headers, "content-encoding": "gzip" }).end(gzipSync(body));
  };
  const asked = request.url ?? "";
  const sendRead = (body: string) => { logged.delete(asked); send(200, "application/json", body); };
  try {
    if (!await allowed(request.headers)) return send(403, "text/plain", "Only the owner can open Choreo.");
    const url = new URL(request.url ?? "/", "http://board");
    if (url.pathname.startsWith("/api/")) await ready;
    if (request.method === "POST" && ["/api/answer", "/api/answer-posts", "/api/reply"].includes(url.pathname)) {
      if (!sameOrigin(request.headers)) return send(403, "application/json", '{"error":"Answers are taken only from Choreo\'s own page."}');
      const body = await readBody(request);
      const going = body === null ? { status: 413, error: "The answer is too long." }
        : url.pathname === "/api/answer" ? answer(body, runner.question)
        : (url.pathname === "/api/reply" ? replyFromPage : answerPosts)(body, store, () => runner.snapshot());
      const done = await going;
      if (done.status === 200) logged.delete(asked);
      cache.clear(); // It shows as being sent while it is on its way, and the page asks again.
      if ("delivery" in done) void done.delivery?.catch((error) => console.error(error)).finally(() => cache.clear());
      return send(done.status, "application/json", JSON.stringify(done.error ? { error: done.error } : {}));
    }
    if (request.method !== "GET" && request.method !== "HEAD") return send(405, "text/plain", "Not allowed");
    if (url.pathname === "/api/state") return send(200, "application/json", state(url.searchParams.get("spec") ?? undefined));
    if (url.pathname === "/api/activity") return sendRead(activityOf(url.searchParams));
    if (url.pathname === "/api/timeline") return sendRead(timelineOf(url.searchParams));
    if (url.pathname === "/api/thread" || url.pathname === "/api/step") {
      const found = url.pathname === "/api/step" ? stepOf(url.searchParams) : threadOf(url.searchParams);
      return found && !found.gone ? sendRead(JSON.stringify(found)) : send(404, "application/json", '{"error":"There is no such thread here."}');
    }
    if (url.pathname === "/api/details") {
      const found = await detailsOf(url.searchParams).catch((error: Error) => { console.error(error.message.split("\n")[0]); return undefined; });
      return send(found ? 200 : found === null ? 404 : 502, "application/json", JSON.stringify(found ?? { error: found === null ? "There is no such thing here." : "Its description could not be read." }));
    }
    const media = /^\/media\/([0-9a-f]{32})$/.exec(url.pathname);
    if (media) {
      const artifact = store.artifact(media[1]!) ?? pictureById(media[1]!);
      return artifact ? sendMedia(request, response, artifact) : send(404, "text/plain", "Not found");
    }
    if (url.pathname.startsWith("/app/") && sendApp(request, response, store.folder, url.pathname, `https://${request.headers.host}`)) return;
    const page = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    if (!PAGE_FILE.test(page) || !existsSync(`${PAGE}/${page}`)) return send(404, "text/plain", page === "index.html" ? "Run `npm run build` first" : "Not found");
    // An asset's name holds a hash of what is in it.
    send(200, TYPES[page.split(".").at(-1)!]!, readFileSync(`${PAGE}/${page}`), page.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache");
  } catch (error) {
    const away = error instanceof RunnerProblem;
    if (away) logProblem(asked, error); else console.error(error);
    if (response.headersSent) return void response.destroy();
    if (away) return send(503, "application/json", JSON.stringify({ error: `${error.message}.` }));
    send(500, "application/json", '{"error":"Something went wrong in Choreo. Its log says what."}');
  }
};

const SWEEP_MS = 3_600_000;
const sweep = () => { try { store.sweep(); } catch (error) { console.error(error); } };
sweep();
setInterval(sweep, SWEEP_MS).unref();

const ready = readFirst().catch((error) => console.error(error));
createServer((request, response) => void serve(request, response)).listen(PORT, "127.0.0.1", function (this: Server) { console.log(`Choreo on http://127.0.0.1:${(this.address() as AddressInfo).port}`); });
