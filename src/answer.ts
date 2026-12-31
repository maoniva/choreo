// Sends the owner's answers to T3 Code through its own command: the only things this app writes there.
import { execFile } from "node:child_process";
import type { IncomingHttpHeaders } from "node:http";
import { homedir } from "node:os";
import { promisify } from "node:util";
import type { Question, RunRow, ThreadRow } from "./model.ts";
import { groupRuns, keyOf, leadNotifyOf, inheritedNotifyOf } from "./model.ts";
import { sendNow, type Turns } from "./steer.ts";
import { checkChoice, heardBy, MAX_REASON, type Answer, type Delivery, type Post, type PostName, type Reply, type Store } from "./store.ts";
import { workspaceNamed } from "./workspaces.ts";

const T3_CLI = process.env.T3_CLI ?? `${homedir()}/.local/bin/t3`;
const T3_FOLDER = process.env.T3_FOLDER ?? `${homedir()}/.t3/userdata`;
const run = promisify(execFile);
// Always ends within its time, since nothing can be sent again before.
const runT3 = async (args: string[], input = "") => {
  const command = run(T3_CLI, args, { timeout: 60_000, killSignal: "SIGKILL" });
  command.child.stdin?.on("error", () => {}).end(input); // One that ends without reading it says why by itself.
  return (await command).stdout;
};
// What this process is sending or is about to send: answers, replies, and answers to a run's own question. An answer or a reply that
// is stored as being sent and is not here was left by a restart.
const underway = new Set<string>();
const answerName = ({ workspace, key }: PostName) => `answer ${JSON.stringify([workspace, key])}`;
const replyName = (id: string) => `reply ${id}`;
const signalName = (run: string, wait: string) => `signal ${run} ${wait}`;

// Another website can make a browser send a request here, but not with this page's origin and a JSON body.
export const sameOrigin = (headers: IncomingHttpHeaders): boolean => {
  const { origin, host } = headers;
  const site = headers["sec-fetch-site"];
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) return false;
  return (site === undefined || site === "same-origin") && /^application\/json\s*(;|$)/i.test(headers["content-type"] ?? "");
};

// Not the error's own message, which for a command is all of its arguments, and so what was to be sent.
export const saidBy = (error: unknown): string => {
  const { stderr, killed, code, signal, cmd, message } = error as { stderr?: string; killed?: boolean; code?: unknown; signal?: string | null; cmd?: string; message?: string };
  if (stderr?.trim()) return stderr.trim().split("\n").at(-1)!.slice(0, 300);
  if (killed) return "T3 Code did not answer in time";
  if (signal) return `T3 Code's command was stopped (${signal})`;
  return cmd === undefined ? String(message).split("\n")[0]!.slice(0, 300) : `T3 Code's command failed (${code})`;
};

// `delivery` ends once T3 Code has the message or has refused it, which can take a minute. The page is answered before that.
type Outcome = { status: number; error?: string; delivery?: Promise<void> };
const STILL_UNDERWAY: Outcome = { status: 409, error: "This is still being sent." };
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
  const key = signalName(id, wait);
  if (underway.has(key)) return STILL_UNDERWAY;
  underway.add(key);
  try {
    const value = JSON.stringify({ choice, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    await run(T3_CLI, ["workflow", "signal", "--run", id, "--wait", wait, value], { timeout: 30_000 });
    return { status: 200 };
  } catch (error) {
    return { status: 502, error: `T3 Code did not take the answer: ${saidBy(error)}` };
  } finally { underway.delete(key); }
};

// --- What the owner answers and writes to the orchestrator thread ----------------------------------

type About = Pick<Post, "workspace" | "spec" | "run"> & Partial<Pick<Post, "waits">>;
type T3 = { runs: RunRow[]; thread: (id: string) => ThreadRow | undefined; turns: Turns };

// Finds, for any post, the thread that hears from its own run, which comes before the one that the page shows for its spec.
export const hearersIn = (runs: RunRow[], heard: (thread: string) => string) => {
  const groups = groupRuns(runs);
  return (post: About): string | null => {
    const run = post.run ?? post.waits?.run ?? null; // A question can name only the run that waits for it.
    const notify = (run === null ? null : inheritedNotifyOf(run, runs)) ?? leadNotifyOf(keyOf(post.workspace, post.spec ?? ""), groups, runs);
    return notify === null ? null : heard(notify);
  };
};

// The thread that a message goes to, or why there is none. It is found once, so that what is sent together has one thread.
type Hearer = { thread: string; problem?: undefined } | { thread: null; problem: string };
const findHearers = (store: Store, abouts: About[], t3: () => T3): Hearer[] => {
  try {
    const hearerOf = hearersIn(t3().runs, heardBy(store));
    return abouts.map((about) => {
      const thread = hearerOf(about);
      return thread === null ? { thread, problem: "no thread hears from this run" } : { thread };
    });
  } catch (error) {
    const problem = saidBy(error);
    return abouts.map(() => ({ thread: null, problem }));
  }
};

const whereOf = (at: { workspace: string; spec: string | null; ticket?: string | null }) =>
  [at.workspace, at.spec && `spec ${at.spec}`, at.ticket && `ticket ${at.ticket}`].filter(Boolean).join(", ");

const answerLines = (post: Post, { choice, reason }: Answer) => [
  `Question: ${post.title}`,
  `Where: ${whereOf(post)} (key ${post.key})`,
  `Default${post.waits ? "" : ", which the work went on with"}: ${post.recommendation}`,
  `The owner chose: ${choice}${choice === post.recommendation ? " (the default)" : ""}`,
  ...(reason ? [`In their words: ${reason}`] : []),
  ...(post.waits ? [`Run ${post.waits.run} waits for this at ${post.waits.wait}: signal it.`] : []),
];
// Several answered at once are one message, as far as T3 Code takes one of that length.
export const answerMessage = (posts: Post[]) => [
  posts.length === 1 ? "The owner answered a question in Choreo." : `The owner answered ${posts.length} questions in Choreo.`,
  ...posts.flatMap((post) => [...(posts.length === 1 ? [] : [""]), ...answerLines(post, post.answer!)]),
].join("\n");

// T3 Code refuses a message of more than 120,000 UTF-16 units, counted after it has written out what is quoted
// in it. The 20,000 below that are room for the writing out.
const MAX_MESSAGE = 100_000;
const inMessages = (posts: Post[]) => posts.reduce<Post[][]>((messages, post) => {
  const last = messages.at(-1);
  if (last && answerMessage([...last, post]).length <= MAX_MESSAGE) last.push(post); else messages.push([post]);
  return messages;
}, []);

// An agent that is not told where to answer does so in its own thread, where the owner does not look.
export const replyMessage = (reply: Reply, post: Post | null) => [
  "The owner wrote to you in Choreo.",
  post ? `On the message: ${post.title} (${whereOf(post)}, key ${post.key})` : `On: ${whereOf(reply)}`,
  `They say: ${reply.text}`,
  "",
  `They read your answer in Choreo, not in this thread: post it there with \`~/.local/bin/choreo post\`, as JSON on stdin: ${JSON.stringify({
    key: "<a new name>", workspace: reply.workspace, ...((post ? post.spec : reply.spec) ? { spec: post ? post.spec : reply.spec } : {}), kind: "message", title: "<your answer to what they say, in one line>", text: "<Markdown, if one line is not enough>",
  })}. Answer what they say, not with news that would make sense without it. An install link they are waiting for goes in its "links". Answer now, before you go on with other work, also when all you can say yet is that you are on it.`,
].join("\n");

// Tells the thread, and says how that went.
const tell = async ({ thread, problem = "" }: Hearer, message: string, t3: () => T3): Promise<Pick<Delivery, "delivery" | "thread" | "problem">> => {
  if (thread === null) return { thread, problem, delivery: "failed" };
  let delivery: Delivery["delivery"] = "failed";
  try {
    const { thread: read, turns } = t3();
    // T3 would take the message as the answer to that thread's own question.
    if (read(thread)?.asking) problem = "its thread is waiting for an answer to a question of its own; answer that first";
    else {
      const sent = await runT3(["thread", "send", "--json", thread, "-"], message);
      // It is delivered by now. What fails from here on only makes the agent read it later.
      sendNow(thread, sent, { run: (args) => runT3(args), turns, folder: T3_FOLDER }).catch((error) => console.error(`A message waits for the next turn: ${saidBy(error)}`));
      delivery = "sent";
    }
  } catch (error) {
    problem = saidBy(error);
    // Stopped on its way, it may have handed the message over.
    if ((error as { signal?: string | null }).signal) delivery = "unsure";
  }
  return { thread, problem, delivery };
};

const stamp = (): Delivery => ({ at: new Date().toISOString(), delivery: "sending", thread: null, problem: "" });
const deliveryNow = <A extends Delivery>(name: string, of: A): A =>
  (of.delivery === "sending" && !underway.has(name) ? { ...of, delivery: "unsure", problem: "Choreo stopped before T3 Code had answered" } : of);
export const postNow = (post: Post): Post => (post.answer?.by === "page" ? { ...post, answer: deliveryNow(answerName(post), post.answer) } : post);
export const replyNow = (reply: Reply): Reply => deliveryNow(replyName(reply.id), reply);

// One message after the other, each stamped when it is its turn. An answer that was changed while it waited is left out.
const deliverAnswers = async (store: Store, messages: { hearer: Hearer; posts: Post[] }[], t3: () => T3) => {
  const change = ({ answer, ...post }: Post, to: Partial<Delivery>) => store.answer(post, ({ answer: now }) => (now?.by === "page" && now.at === answer!.at ? { ...now, ...to } : null));
  for (const post of messages.flatMap(({ posts }) => posts)) underway.add(answerName(post));
  for (const { hearer, posts } of messages) {
    try {
      const now = new Map(posts.map((post) => [post.key, post]));
      let told: Partial<Delivery>;
      try {
        for (const post of posts) { const stamped = change(post, stamp()); if (stamped) now.set(post.key, stamped); else now.delete(post.key); }
        const started = [...now.values()];
        told = started.length === 0 ? {} : await tell(hearer, answerMessage(started), t3);
      } catch (error) { told = { delivery: "failed", problem: saidBy(error) }; } // Nothing was sent: `tell` does not throw.
      for (const post of now.values()) change(post, told);
    } catch (error) { console.error(error); } finally { for (const post of posts) underway.delete(answerName(post)); }
  }
};
const deliverReply = async (store: Store, reply: Reply, t3: () => T3) => {
  underway.add(replyName(reply.id));
  try {
    const post = reply.to === null ? null : store.find({ workspace: reply.workspace, key: reply.to });
    const [hearer] = findHearers(store, [post ?? { ...reply, run: null }], t3);
    const told = await tell(hearer!, replyMessage(reply, post), t3);
    store.changeReply(reply.id, (now) => (now.at === reply.at ? { ...now, ...told } : null));
  } finally { underway.delete(replyName(reply.id)); }
};

// The post that the page names. One opened before posts had a workspace gives only the key, which is enough while it is one post's.
const postNamed = (store: Store, kind: Post["kind"], key: string, workspace: unknown): Post | null => {
  const only = workspaceNamed(workspace);
  if (workspace !== undefined && !only) return null;
  const found = store.withKey(kind, key, only);
  return found.length === 1 ? found[0]! : null;
};

export const replyFromPage = async (body: string, store: Store, t3: () => T3): Promise<Outcome> => {
  let input: any;
  try { input = JSON.parse(body); } catch { return { status: 400, error: "The reply is not JSON." }; }
  const { to = null, project, workspace = project, spec, text, again, id } = input ?? {};
  let reply: Reply | null;
  if (typeof again === "string") {
    if (underway.has(replyName(again))) return STILL_UNDERWAY;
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
  return { status: 200, delivery: deliverReply(store, reply, t3) };
};

const MAX_ANSWERS = 100;
// The answers to one question or to several, or with `again` those that did not get through. One that was answered elsewhere
// in the meantime keeps that answer, and does not hold up the others.
export const answerPosts = async (body: string, store: Store, t3: () => T3): Promise<Outcome> => {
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
  const names = named.flatMap((post) => (post ? [answerName(post)] : []));
  if (new Set(names).size < names.length) return { status: 400, error: "A question can be answered only once." };
  let refused: Outcome = { status: 409, error: "This question is no longer there." };
  const taken = answers.flatMap(({ choice, reason = "", again = false }, at) => (named[at] && store.answer(named[at], (now) => {
    const { answer } = now;
    if (underway.has(answerName(now))) { refused = STILL_UNDERWAY; return null; }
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
  const hearers = findHearers(store, taken, t3);
  // Those on one spec with the same hearer are one message.
  const together = Map.groupBy(taken.map((post, at) => ({ post, hearer: hearers[at]! })), ({ post, hearer }) => JSON.stringify([post.workspace, post.spec, hearer.thread]));
  const messages = [...together.values()].flatMap((each) => inMessages(each.map(({ post }) => post)).map((posts) => ({ hearer: each[0]!.hearer, posts })));
  return { status: 200, delivery: deliverAnswers(store, messages, t3) };
};
