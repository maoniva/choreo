// Sends the owner's answers to T3 Code through its own command: the only things this app writes there.
import { execFile } from "node:child_process";
import type { IncomingHttpHeaders } from "node:http";
import { homedir } from "node:os";
import { promisify } from "node:util";
import type { Question, RunRow, ThreadRow } from "./model.ts";
import { groupRuns } from "./model.ts";
import { checkChoice, heardBy, MAX_REASON, type Answer, type Post, type Store } from "./store.ts";

const T3_CLI = process.env.T3_CLI ?? `${homedir()}/.local/bin/t3`;
const run = promisify(execFile);
const sending = new Set<string>();

// Another website can make a browser send a request here, but not with this page's origin and a JSON body.
export const sameOrigin = (headers: IncomingHttpHeaders): boolean => {
  const { origin, host } = headers;
  const site = headers["sec-fetch-site"];
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) return false;
  return (site === undefined || site === "same-origin") && /^application\/json\s*(;|$)/i.test(headers["content-type"] ?? "");
};

const saidBy = (error: unknown) =>
  String((error as { stderr?: string }).stderr || (error as Error).message).trim().split("\n").at(-1)!.slice(0, 300);

type Outcome = { status: number; error?: string };
export const answer = async (body: string, question: (run: string, wait: string) => Question | null): Promise<Outcome> => {
  let input: any;
  try { input = JSON.parse(body); } catch { return { status: 400, error: "The answer is not JSON." }; }
  const { run: id, wait, choice, reason = "" } = input ?? {};
  if (![id, wait, choice, reason].every((each) => typeof each === "string")) return { status: 400, error: "The answer needs a run, a wait and a choice." };
  if (reason.length > MAX_REASON) return { status: 400, error: `Keep the text under ${MAX_REASON} characters.` };
  const asked = question(id, wait);
  if (!asked) return { status: 409, error: "This question is no longer open." };
  const chosen = asked.choices.find((each) => each.value === choice);
  if (!chosen) return { status: 400, error: "That is not one of the question's options." };
  if (chosen.requireReason && reason.trim() === "") return { status: 400, error: "Write your answer in the text field." };
  const key = `${id} ${wait}`;
  if (sending.has(key)) return { status: 409, error: "This answer is already being sent." };
  sending.add(key);
  try {
    const value = JSON.stringify({ choice, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    await run(T3_CLI, ["workflow", "signal", "--run", id, "--wait", wait, value], { timeout: 30_000 });
    return { status: 200 };
  } catch (error) {
    return { status: 502, error: `T3 Code did not take the answer: ${saidBy(error)}` };
  } finally { sending.delete(key); }
};

// --- Questions that agents post, which the work does not wait for ----------------------------------

type T3 = { runs: RunRow[]; thread: (id: string) => ThreadRow | undefined };

// The notify thread of the post's run, or of its spec's last run.
export const hearerOf = (post: Post, runs: RunRow[], heard: (thread: string) => string): string | null => {
  const notifyOf = (run: RunRow | undefined): string | null => {
    const notify = run && JSON.parse(run.input_json ?? "{}").notify;
    return typeof notify === "string" ? notify : null;
  };
  const byId = new Map(runs.map((run) => [run.run_id, run]));
  let run = post.run === null ? undefined : byId.get(post.run);
  while (run && notifyOf(run) === null && run.parent_run_id) run = byId.get(run.parent_run_id);
  const group = groupRuns(runs).find((each) => each.project.name.toLowerCase() === post.project && each.id === post.spec);
  const notify = notifyOf(run) ?? notifyOf(group?.specRuns.at(-1));
  return notify === null ? null : heard(notify);
};

export const answerMessage = (post: Post, { choice, reason }: Answer) => [
  "The owner answered a question in Choreo.",
  `Question: ${post.title}`,
  `Where: ${[post.project, post.spec && `spec ${post.spec}`, post.ticket && `ticket ${post.ticket}`].filter(Boolean).join(", ")} (key ${post.key})`,
  `Default, which the work went on with: ${post.recommendation}`,
  `The owner chose: ${choice}`,
  ...(reason ? [`In their words: ${reason}`] : []),
  choice === post.recommendation ? "The default stands; take their words into account." : "Change the tickets this affects.",
].join("\n");

const deliver = async (store: Store, post: Post, t3: () => T3) => {
  const answer = post.answer!;
  let thread: string | null = null;
  let problem = "";
  try {
    const { runs, thread: read } = t3();
    thread = hearerOf(post, runs, heardBy(store));
    if (thread === null) problem = "no thread hears from this run";
    // T3 would take the message as the answer to that thread's own question.
    else if (read(thread)?.asking) problem = "its thread is waiting for an answer to a question of its own; answer that first";
    else await run(T3_CLI, ["thread", "send", thread, answerMessage(post, answer)], { timeout: 60_000 });
  } catch (error) { problem = saidBy(error); }
  store.answer(post.key, (now) => (now.answer?.at === answer.at ? { ...answer, thread, problem, delivery: problem ? "failed" : "sent" } : null));
};

const STUCK_MS = 90_000;
export const answerPost = async (body: string, store: Store, t3: () => T3): Promise<Outcome> => {
  let input: any;
  try { input = JSON.parse(body); } catch { return { status: 400, error: "The answer is not JSON." }; }
  const { post: key, choice, reason = "", again = false } = input ?? {};
  if (typeof key !== "string" || typeof reason !== "string" || (again !== true && typeof choice !== "string")) return { status: 400, error: "The answer needs a post and a choice." };
  let refused: Outcome = { status: 409, error: "This question is no longer there." };
  const post = store.answer(key, (now) => {
    const { answer } = now;
    if (again) {
      const stuck = answer?.delivery === "sending" && Date.now() - Date.parse(answer.at) > STUCK_MS;
      if (answer?.delivery === "failed" || (stuck && answer)) return { ...answer!, at: new Date().toISOString(), delivery: "sending", problem: "" };
      refused = { status: 409, error: "There is nothing to send again." };
      return null;
    }
    if (answer) { refused = { status: 409, error: "This question is already answered." }; return null; }
    const wrong = checkChoice(now, choice, reason);
    if (wrong) { refused = { status: 400, error: wrong }; return null; }
    // The default with a note is sent too, or the note would reach nobody.
    const told = choice !== now.recommendation || reason.trim() !== "";
    return { choice, reason: reason.trim(), at: new Date().toISOString(), by: "page", delivery: told ? "sending" : "kept", thread: null, problem: "" };
  });
  if (!post) return refused;
  if (post.answer!.delivery === "sending") await deliver(store, post, t3);
  return { status: 200 };
};
