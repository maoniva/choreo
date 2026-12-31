// Takes what the owner answers and writes on the page: checks it, stores it and has it delivered.
import type { IncomingHttpHeaders } from "node:http";
import { openDeliveries, stamp, type Deliveries } from "./delivery.ts";
import type { RunRow } from "./model.ts";
import type { Runner } from "./runner/runner.ts";
import { checkChoice, MAX_REASON, type Post, type Reply, type Store } from "./store.ts";
import { workspaceNamed, workspaceOf } from "./workspaces.ts";

// Another website can make a browser send a request here, but not with this page's origin and a JSON body.
export const sameOrigin = (headers: IncomingHttpHeaders): boolean => {
  const { origin, host } = headers;
  const site = headers["sec-fetch-site"];
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) return false;
  return (site === undefined || site === "same-origin") && /^application\/json\s*(;|$)/i.test(headers["content-type"] ?? "");
};

// `delivery` ends once the runner has the message or has refused it, which can take a minute. The page is answered before that.
type Outcome = { status: number; error?: string; delivery?: Promise<void> };
const STILL_UNDERWAY: Outcome = { status: 409, error: "This is still being sent." };

// The answer to a run's own question.
const openRunAnswers = (runner: Pick<Runner, "runs" | "question" | "answer">) => {
  const underway = new Set<string>();
  return async (body: string): Promise<Outcome> => {
    let input: any;
    try { input = JSON.parse(body); } catch { return { status: 400, error: "The answer is not JSON." }; }
    const { run: id, wait, choice, reason = "" } = input ?? {};
    if (![id, wait, choice, reason].every((each) => typeof each === "string")) return { status: 400, error: "The answer needs a run, a wait and a choice." };
    if (reason.length > MAX_REASON) return { status: 400, error: `Keep the text under ${MAX_REASON} characters.` };
    const asked = runner.runs().some((each) => each.run_id === id && workspaceOf(each)) ? runner.question(id, wait) : null;
    if (!asked) return { status: 409, error: "This question is no longer open." };
    const chosen = asked.choices.find((each) => each.value === choice);
    if (!chosen) return { status: 400, error: "That is not one of the question's options." };
    if (chosen.requireReason && reason.trim() === "") return { status: 400, error: "Write your answer in the text field." };
    const key = JSON.stringify([id, wait]);
    if (underway.has(key)) return STILL_UNDERWAY;
    underway.add(key);
    try {
      await runner.answer(id, wait, { choice, reason: reason.trim() });
      return { status: 200 };
    } catch (error) {
      return { status: 502, error: `T3 Code did not take the answer: ${(error as Error).message}` };
    } finally { underway.delete(key); }
  };
};

// The post that the page names. One opened before posts had a workspace gives only the key, which is enough while it is one post's.
const postNamed = (store: Store, kind: Post["kind"], key: string, workspace: unknown): Post | null => {
  const only = workspaceNamed(workspace);
  if (workspace !== undefined && !only) return null;
  const found = store.withKey(kind, key, only);
  return found.length === 1 ? found[0]! : null;
};

const replyFromPage = async (body: string, store: Store, deliveries: Deliveries): Promise<Outcome> => {
  let input: any;
  try { input = JSON.parse(body); } catch { return { status: 400, error: "The reply is not JSON." }; }
  const { to = null, project, workspace = project, spec, text, again, id } = input ?? {};
  let reply: Reply | null;
  if (typeof again === "string") {
    if (deliveries.isReplyUnderway(again)) return STILL_UNDERWAY;
    reply = store.changeReply(again, (now) => (now.delivery !== "sent" ? { ...now, ...stamp() } : null));
    if (!reply) return { status: 409, error: "There is nothing to send again." };
  } else {
    if (typeof text !== "string" || text.trim() === "") return { status: 400, error: "Write something first." };
    if (text.length > MAX_REASON) return { status: 400, error: `Keep the text under ${MAX_REASON} characters.` };
    if (id !== undefined && (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id))) return { status: 400, error: "The reply's id is not one." };
    // The page asks again with the same id when it did not hear whether the reply arrived.
    if (id !== undefined && store.hasReply(id)) return { status: 200 };
    const post = typeof to === "string" ? postNamed(store, "message", to, workspace) : null;
    if (to !== null && !post) return { status: 409, error: "This message is no longer there." };
    const of = workspaceNamed(workspace);
    const isSpec = typeof spec === "string" && (of?.valid(spec) || /^on:[\w./-]{1,200}$/.test(spec));
    const at = post ?? (of && isSpec ? { workspace: of.id, spec } : null);
    if (!at) return { status: 400, error: "The reply needs a message or a spec." };
    reply = store.reply({ to, workspace: at.workspace, spec: at.spec, text: text.trim() }, id);
  }
  return { status: 200, delivery: deliveries.sendReply(reply) };
};

const MAX_ANSWERS = 100;
// The answers to one question or to several, or with `again` those that did not get through. One that was answered elsewhere
// in the meantime keeps that answer, and does not hold up the others.
const answerPosts = async (body: string, store: Store, deliveries: Deliveries): Promise<Outcome> => {
  let input: any;
  try { input = JSON.parse(body); } catch { return { status: 400, error: "The answer is not JSON." }; }
  const answers: any[] = Array.isArray(input?.answers) ? input.answers : [];
  if (answers.length === 0 || answers.length > MAX_ANSWERS) return { status: 400, error: "The answer needs a post and a choice." };
  const named: (Post | null)[] = [];
  for (const each of answers) {
    const { post: key, workspace, choice, reason = "", again = false } = each ?? {};
    if (typeof key !== "string" || typeof reason !== "string" || (again !== true && typeof choice !== "string")) return { status: 400, error: "The answer needs a post and a choice." };
    const post = postNamed(store, "question", key, workspace);
    named.push(post);
    const wrong = post && !post.answer && again !== true ? checkChoice(post, choice, reason) : null;
    if (wrong) return { status: 400, error: wrong };
  }
  const names = named.flatMap((post) => (post ? [JSON.stringify([post.workspace, post.key])] : []));
  if (new Set(names).size < names.length) return { status: 400, error: "A question can be answered only once." };
  let refused: Outcome = { status: 409, error: "This question is no longer there." };
  const taken = answers.flatMap(({ choice, reason = "", again = false }, at) => (named[at] && store.answer(named[at], (now) => {
    const { answer } = now;
    if (deliveries.isAnswerUnderway(now)) { refused = STILL_UNDERWAY; return null; }
    if (again) {
      if (answer?.by === "page" && answer.delivery !== "sent") return { ...answer, ...stamp() };
      refused = { status: 409, error: "There is nothing to send again." };
      return null;
    }
    if (answer) { refused = { status: 409, error: "This question is already answered." }; return null; }
    const wrong = checkChoice(now, choice, reason);
    if (wrong) { refused = { status: 400, error: wrong }; return null; }
    return { choice, reason: reason.trim(), by: "page", ...stamp() };
  })) ?? []);
  if (taken.length === 0) return refused;
  return { status: 200, delivery: deliveries.sendAnswers(taken) };
};

export const openAnswering = (store: Store, runner: Pick<Runner, "runs" | "question" | "send" | "answer"> & { snapshot: () => { runs: RunRow[] } }) => {
  const deliveries = openDeliveries(store, runner);
  return {
    answerRun: openRunAnswers(runner),
    answerPosts: (body: string) => answerPosts(body, store, deliveries),
    reply: (body: string) => replyFromPage(body, store, deliveries),
    // As they stand now, for the page.
    postNow: deliveries.postNow,
    replyNow: deliveries.replyNow,
  };
};
