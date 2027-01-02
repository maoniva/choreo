// The server, made from its parts. It listens only when this file is run.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { openAnswering } from "./answer.ts";
import { openBoard } from "./board.ts";
import { openComments } from "./comments.ts";
import { openDetails } from "./details.ts";
import { openGitHub, type GitHub } from "./github.ts";
import { openGuard, readBody, sameOrigin, type Guard } from "./guard.ts";
import { openLeadRequests } from "./lead-requests.ts";
import { openMessages } from "./messages.ts";
import { openPage } from "./page.ts";
import { openProblems, type Problems } from "./problems.ts";
import { openProjectRequests } from "./project-requests.ts";
import { routeFor, sendError, sender, type AnswersFrom } from "./routes.ts";
import { RunnerProblem, type Runner } from "./runner/runner.ts";
import { openT3 } from "./runner/t3.ts";
import { openStore, type Store } from "./store.ts";

const FRESH_MS = 2000;
const SWEEP_MS = 3_600_000;
const FIRST_READ_MS = 10_000;
const KEEP_UP_MS = 60_000;

type Given = {
  runner: Runner; store: Store; github: GitHub;
  // What can be left out is as it is on the owner's machine.
  allowed?: Guard; details?: ReturnType<typeof openDetails>; comments?: ReturnType<typeof openComments>; pageFolder?: string; problems?: Problems; preview?: boolean; freshMs?: number;
  keepUpMs?: number; // How often the runs are read also while no page asks, so that the projects follow them.
  lateMs?: number; // How long a thread whose start was cut off is waited for.
};
export const makeServer = ({
  runner, store, github, allowed = openGuard(), details = openDetails(store.folder), comments = openComments(store.folder),
  pageFolder = new URL("../dist", import.meta.url).pathname,
  problems = openProblems(), preview = false, freshMs = FRESH_MS, keepUpMs = KEEP_UP_MS, lateMs,
}: Given): Server => {
  const page = openPage(pageFolder);
  const answering = openAnswering(store, runner);
  const messages = openMessages(store, runner, lateMs);
  const board = openBoard({ runner, store, github, page, problems, answering, messages, details, comments, preview, freshMs });
  const parts: AnswersFrom = { board, answering, messages, lead: openLeadRequests(store, runner), projects: openProjectRequests(store.projects, messages.adoptBeforeDelete), store, page, problems };

  // Without this, a spec whose issue is closed would show as stopped until GitHub is first read.
  // The page is served meanwhile, and what it asks for waits, so a restart looks like a slow answer and not a failure.
  const readFirst = async () => {
    for (let pass = 0; pass < 2; pass += 1) {
      board.state();
      await Promise.race([github.settle(), new Promise((done) => setTimeout(done, FIRST_READ_MS).unref())]);
      board.refresh();
    }
  };
  const sweep = () => { try { store.sweep(); problems.clear("the sweep"); } catch (error) { problems.logOnce("the sweep", error); } };
  sweep();
  const sweeping = setInterval(sweep, SWEEP_MS).unref();
  const ready = readFirst().catch((error) => problems.logOnce("the first read", error));

  const keepUp = () => { try { board.state(); problems.clear("keeping up"); } catch (error) { problems.logOnce("keeping up", error); } };
  const keepingUp = setInterval(keepUp, keepUpMs).unref();

  const serve = async (request: IncomingMessage, response: ServerResponse) => {
    const send = sender(request, response);
    const asked = request.url ?? "/";
    try {
      if (!await allowed(request.headers)) return send(403, "text/plain", "Only the owner can open Choreo.");
      const { pathname: path, searchParams: query } = new URL(asked, "http://board");
      if (path.startsWith("/api/")) await ready;
      const route = routeFor(request.method, path);
      if (!route) return send(405, "text/plain", "Not allowed");
      let body: string | null = "";
      if (route.method === "POST") {
        if (!sameOrigin(request.headers)) return sendError(send, 403, "Answers are taken only from Choreo's own page.");
        body = await readBody(request);
        if (body === null) return sendError(send, 413, "The answer is too long.");
      }
      await route.answer({ request, response, send, path, query, body }, parts);
      if (response.statusCode < 500) problems.clear(asked); // Whatever the answer was, nothing went wrong on the way to it.
    } catch (error) {
      problems.logOnce(asked, error);
      if (response.headersSent) return void response.destroy();
      if (error instanceof RunnerProblem) return sendError(send, 503, `${error.message}.`);
      sendError(send, 500, "Something went wrong in Choreo. Its log says what.");
    }
  };
  return createServer((request, response) => void serve(request, response)).on("close", () => { clearInterval(sweeping); clearInterval(keepingUp); });
};

if (import.meta.main) {
  const server = makeServer({ runner: openT3(), store: openStore(), github: openGitHub(), pageFolder: process.env.PAGE_FOLDER, preview: process.env.CHOREO_PREVIEW === "1" });
  server.listen(Number(process.env.PORT ?? 4747), "127.0.0.1", () => console.log(`Choreo on http://127.0.0.1:${(server.address() as AddressInfo).port}`));
}
