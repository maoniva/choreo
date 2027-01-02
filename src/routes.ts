// All that the server answers. `server.ts` checks who asks before it looks here, and of a POST also that Choreo's own page sent it.
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import type { Answering, Outcome } from "./answer.ts";
import { sendApp } from "./apps.ts";
import type { Board } from "./board.ts";
import { sendMedia } from "./media.ts";
import type { LeadRequests } from "./lead-requests.ts";
import type { Messages } from "./messages.ts";
import type { Page } from "./page.ts";
import { pictureById } from "./pictures.ts";
import type { Problems } from "./problems.ts";
import { NO_PROJECT, type ProjectRequests } from "./project-requests.ts";
import { TrackerProblem } from "./reading.ts";
import { lineOf } from "./runner/runner.ts";
import type { Store } from "./store.ts";

export type Send = (status: number, type: string, body: string | Buffer, lasts?: string) => void;
// The page frames artifacts at an address of their own and nothing else, so that none can take its frame to a file by itself, which the apps open in a browser.
const framesOf = (host = "") => (/^[\w.-]+(:\d+)?$/.test(host) ? `${host}/framed/` : "'none'");
export const sender = (request: IncomingMessage, response: ServerResponse): Send => (status, type, body, lasts = "no-cache") => {
  const tag = `"${createHash("sha1").update(body).digest("base64url")}"`;
  const headers = {
    "content-type": type, etag: tag, "cache-control": lasts, "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer", "x-frame-options": "DENY",
    "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; manifest-src 'self'; " + `frame-src ${framesOf(request.headers.host)}`,
  };
  if (request.headers["if-none-match"] === tag || request.headers["if-none-match"] === `W/${tag}`) return void response.writeHead(304, headers).end();
  if (!String(request.headers["accept-encoding"]).includes("gzip")) return void response.writeHead(status, headers).end(body);
  response.writeHead(status, { ...headers, "content-encoding": "gzip" }).end(gzipSync(body));
};
export const sendError = (send: Send, status: number, error: string) => send(status, "application/json", JSON.stringify({ error }));

export type AnswersFrom = { board: Board; answering: Answering; messages: Messages; lead: LeadRequests; projects: ProjectRequests; store: Store; page: Page; problems: Problems };
type Asked = { request: IncomingMessage; response: ServerResponse; send: Send; path: string; query: URLSearchParams; body: string };
// A path that ends in * is all that begins as it does. HEAD is answered as GET.
export type Route = { method: "GET" | "POST"; path: string; answer: (asked: Asked, parts: AnswersFrom) => void | Promise<void> };

type Read<Found> = (board: Board, query: URLSearchParams) => Found;
const read = (path: string, of: Read<string>): Route => ({ method: "GET", path, answer: ({ send, query }, { board }) => send(200, "application/json", of(board, query)) });
// As `read`, for what may not be there. `failed` is said where something else than the runner is read, and fails without saying why in words for the page.
const find = (path: string, of: Read<string | null | Promise<string | null>>, gone: string, failed?: string): Route => ({
  method: "GET", path, answer: async ({ request, send, query }, { board, problems }) => {
    let found: string | null;
    try { found = await of(board, query); } catch (error) {
      if (failed === undefined) throw error;
      problems.logOnce(request.url!, lineOf(error)); // The rest of it can quote what was read.
      return sendError(send, 502, error instanceof TrackerProblem ? `${error.message}.` : failed);
    }
    return found === null ? sendError(send, 404, gone) : send(200, "application/json", found);
  },
});
const take = (path: string, of: (parts: AnswersFrom, body: string) => Outcome | Promise<Outcome>): Route => ({
  method: "POST", path, answer: async ({ send, body }, parts) => {
    const { board, problems } = parts;
    const { status, error, delivery } = await of(parts, body);
    board.refresh(); // It shows as being sent while it is on its way, and the page asks again.
    void delivery?.catch(problems.logEachTime).finally(board.refresh);
    return error ? sendError(send, status, error) : send(status, "application/json", "{}");
  },
});
const NO_THREAD = "There is no such thread here.";

// The first that fits answers.
export const ROUTES: Route[] = [
  read("/api/state", (board, query) => board.state(query.get("spec") ?? undefined)),
  { method: "GET", path: "/api/usage", answer: async ({ send, query }, { board }) => send(200, "application/json", await board.usage(query.has("now"))) },
  read("/api/activity", (board, query) => board.activity(query)),
  read("/api/timeline", (board, query) => board.timeline(query)),
  find("/api/thread", (board, query) => board.thread(query), NO_THREAD),
  find("/api/step", (board, query) => board.step(query), NO_THREAD),
  find("/api/details", (board, query) => board.details(query), "There is no such thing here.", "Its description could not be read."),
  find("/api/comments", (board, query) => board.comments(query), "There is no such thing here.", "Its comments could not be read."),
  take("/api/answer", ({ answering }, body) => answering.answerRun(body)),
  take("/api/answer-posts", ({ answering }, body) => answering.answerPosts(body)),
  take("/api/reply", ({ answering }, body) => answering.reply(body)),
  take("/api/project/add", ({ projects }, body) => projects.add(body)),
  take("/api/project/rename", ({ projects }, body) => projects.rename(body)),
  take("/api/project/seen", ({ projects }, body) => projects.seen(body)),
  take("/api/project/done", ({ projects }, body) => projects.done(body)),
  take("/api/project/delete", ({ projects }, body) => projects.delete(body)),
  take("/api/project/message", ({ messages }, body) => messages.take(body)),
  take("/api/project/message-again", ({ messages }, body) => messages.again(body)),
  take("/api/project/message-drop", ({ messages }, body) => messages.drop(body)),
  take("/api/project/answer", ({ lead }, body) => lead.answer(body)),
  take("/api/project/stop", ({ lead }, body) => lead.stop(body)),
  { method: "GET", path: "/api/notes", answer: ({ send, query }, { store }) => {
    const notes = store.projects.notes(query.get("project") ?? "");
    return notes ? send(200, "application/json", JSON.stringify(notes)) : sendError(send, 404, NO_PROJECT);
  } },
  { method: "POST", path: "/api/notes/save", answer: ({ send, body }, { projects }) => {
    const done = projects.saveNotes(body);
    return "status" in done ? sendError(send, done.status, done.error!) : send(200, "application/json", JSON.stringify(done));
  } },
  ...(["media", "framed"] as const).map((place): Route => ({ method: "GET", path: `/${place}/*`, answer: ({ request, response, send, path }, { store }) => {
    const id = /^\/\w+\/([0-9a-f]{32})$/.exec(path)?.[1];
    const artifact = id ? store.artifact(id) ?? pictureById(id) : null;
    const framed = place === "framed";
    if (!artifact || (framed && request.headers["sec-fetch-dest"] === "document")) return send(404, "text/plain", "Not found");
    sendMedia(request, response, artifact, framed);
  } })),
  { method: "GET", path: "/app/*", answer: ({ request, response, send, path }, { store }) => {
    if (!sendApp(request, response, store.folder, path, `https://${request.headers.host}`)) send(404, "text/plain", "Not found");
  } },
  { method: "GET", path: "/*", answer: ({ send, path }, { page }) => {
    const file = page.file(path);
    if (!file) return send(404, "text/plain", ["/", "/index.html"].includes(path) ? "Run `npm run build` first" : "Not found");
    send(200, file.type, file.body, file.forGood ? "public, max-age=31536000, immutable" : "no-cache");
  } },
];
const fits = (route: Route, path: string) => (route.path.endsWith("*") ? path.startsWith(route.path.slice(0, -1)) : path === route.path);
export const routeFor = (method: string | undefined, path: string): Route | undefined =>
  ROUTES.find((each) => each.method === (method === "HEAD" ? "GET" : method) && fits(each, path));
