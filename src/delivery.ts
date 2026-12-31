// The messages to the agents: which thread hears one, what it says, and how far it is.
import { groupRuns, inheritedNotifyOf, keyOf, leadNotifyOf, type RunRow } from "./model.ts";
import { lineOf, type Runner } from "./runner/runner.ts";
import { heardBy, type PostName, type Store } from "./store.ts";
import type { Answer, Delivery, Post, Project, Reply } from "./shared.ts";

// --- Who hears

type About = Pick<Post, "workspace" | "spec" | "run"> & Partial<Pick<Post, "waits" | "project">>;
// Finds, for any post, the thread that hears from its own run, which comes before the lead thread of its project.
export const hearersIn = (runs: RunRow[], heard: (thread: string) => string, projectOf: (id: string) => Project | null = () => null) => {
  const groups = groupRuns(runs);
  return (post: About): string | null => {
    const run = post.run ?? post.waits?.run ?? null; // A question can name only the run that waits for it.
    const project = post.project ? projectOf(post.project) : null;
    const { workspace, spec } = project ?? post;
    const notify = (run === null ? null : inheritedNotifyOf(run, runs)) ?? leadNotifyOf(keyOf(workspace, spec ?? ""), groups, runs, project?.leadThread);
    return notify === null ? null : heard(notify);
  };
};

// The thread that a message goes to, or why there is none.
type Hearer = { thread: string; problem?: undefined } | { thread: null; problem: string };

// --- The wording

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

// --- How far it is

export const stamp = (): Delivery => ({ at: new Date().toISOString(), delivery: "sending", thread: null, problem: "" });
export const answerName = ({ workspace, key }: PostName) => `answer ${JSON.stringify([workspace, key])}`;
const replyName = (id: string) => `reply ${id}`;

export type Deliveries = ReturnType<typeof openDeliveries>;
export const openDeliveries = (store: Store, runner: Pick<Runner, "runs" | "send">) => {
  // What is being sent or is about to be. An answer or a reply that is stored as being sent and is not here was left by a restart.
  const underway = new Set<string>();
  const now = <A extends Delivery>(name: string, of: A): A =>
    (of.delivery === "sending" && !underway.has(name) ? { ...of, delivery: "unsure", problem: "Choreo stopped before T3 Code had answered" } : of);

  // Each is found once, so that what is sent together has one thread.
  const findHearers = (abouts: About[]): Hearer[] => {
    try {
      const hearerOf = hearersIn(runner.runs(), heardBy(store), store.projects.byId);
      return abouts.map((about) => {
        const thread = hearerOf(about);
        return thread === null ? { thread, problem: "no thread hears from this run" } : { thread };
      });
    } catch (error) {
      const problem = lineOf(error);
      return abouts.map(() => ({ thread: null, problem }));
    }
  };
  const tell = async ({ thread, problem = "" }: Hearer, message: string): Promise<Pick<Delivery, "delivery" | "thread" | "problem">> =>
    (thread === null ? { thread, problem, delivery: "failed" } : { thread, ...await runner.send(thread, message) });

  // One message after the other, each stamped when it is its turn. An answer that was changed while it waited is left out.
  const deliver = async (messages: { hearer: Hearer; posts: Post[] }[]) => {
    const change = ({ answer, ...post }: Post, to: Partial<Delivery>) => store.answer(post, ({ answer: now }) => (now?.by === "page" && now.at === answer!.at ? { ...now, ...to } : null));
    for (const post of messages.flatMap(({ posts }) => posts)) underway.add(answerName(post));
    for (const { hearer, posts } of messages) {
      try {
        const current = new Map(posts.map((post) => [post.key, post]));
        let told: Partial<Delivery>;
        try {
          for (const post of posts) { const stamped = change(post, stamp()); if (stamped) current.set(post.key, stamped); else current.delete(post.key); }
          const started = [...current.values()];
          told = started.length === 0 ? {} : await tell(hearer, answerMessage(started));
        } catch (error) { told = { delivery: "failed", problem: lineOf(error) }; } // Nothing was sent: the runner's `send` does not throw.
        for (const post of current.values()) change(post, told);
      } catch (error) { console.error(error); } finally { for (const post of posts) underway.delete(answerName(post)); }
    }
  };

  return {
    isAnswerUnderway: (post: PostName) => underway.has(answerName(post)),
    isReplyUnderway: (id: string) => underway.has(replyName(id)),
    postNow: (post: Post): Post => (post.answer?.by === "page" ? { ...post, answer: now(answerName(post), post.answer) } : post),
    replyNow: (reply: Reply): Reply => now(replyName(reply.id), reply),
    // Both end once the runner has the message or has refused it, which can take a minute. Those on one spec with the same hearer are one message.
    sendAnswers: (posts: Post[]): Promise<void> => {
      const hearers = findHearers(posts);
      const together = Map.groupBy(posts.map((post, at) => ({ post, hearer: hearers[at]! })), ({ post, hearer }) => JSON.stringify([post.workspace, post.spec, hearer.thread]));
      return deliver([...together.values()].flatMap((each) => inMessages(each.map(({ post }) => post)).map((some) => ({ hearer: each[0]!.hearer, posts: some }))));
    },
    sendReply: async (reply: Reply): Promise<void> => {
      underway.add(replyName(reply.id));
      try {
        const post = reply.to === null ? null : store.find({ workspace: reply.workspace, key: reply.to });
        const [hearer] = findHearers([post ?? { ...reply, run: null }]);
        const told = await tell(hearer!, replyMessage(reply, post));
        store.changeReply(reply.id, (current) => (current.at === reply.at ? { ...current, ...told } : null));
      } finally { underway.delete(replyName(reply.id)); }
    },
  };
};
