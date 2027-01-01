// Puts what is posted beside what T3 Code says.
import { bareSpec, LEAD_THREAD, newestOf, type Sources } from "./model.ts";
import { workspaceNamed } from "./workspaces.ts";
import type { OpenQuestion, Post, Project, Question, ShownSpec, Spec } from "./shared.ts";

const UNANSWERED_MS = 15 * 60_000;

// `over`: its run goes on, since the question was answered elsewhere.
export const feed = (posts: Post[], stillOpen: (run: string, wait: string) => boolean) =>
  posts.map((post) => ({ ...post, over: post.waits !== null && !post.answer && !stillOpen(post.waits.run, post.waits.wait) }));

// The orchestrator puts a run's question to the owner in its own words. The run's own shows only when no
// thread hears it, or when the orchestrator has let it lie: not posted, or answered and not passed on.
export const isLeftToOwner = (question: Question, heard: boolean, posts: Post[], now: number): boolean => {
  if (!heard) return true;
  const post = posts.find((each) => each.waits?.run === question.run && each.waits.wait === question.wait);
  if (post && !post.answer) return false;
  return now - Date.parse(post?.answer?.at ?? question.askedAt) > UNANSWERED_MS;
};

export const withQuestionsLeft = (spec: Spec, posts: Post[], now: number): ShownSpec => {
  const left = (question: OpenQuestion) => isLeftToOwner(question, question.hearer !== null, posts, now);
  return { ...spec, questions: spec.questions.filter(left), tickets: spec.tickets.map((ticket) => ({ ...ticket, asks: ticket.questions.length > 0, questions: ticket.questions.filter(left) })) };
};

// A project as its own row has it, for when its runs cannot be read. How one that is not done stands is not known.
export const specFromRow = ({ workspace: name, spec, title, leadThread, madeAt, doneAt, ended, isGone }: Project, heard: (thread: string) => string, issue: Sources["issue"]): Spec[] => {
  const workspace = workspaceNamed(name);
  if (!workspace || spec === null || isGone) return [];
  const bare = bareSpec(workspace, spec, "", issue);
  return [{
    ...bare, title: title || bare.title, status: doneAt === null ? "unknown" : "past", ended: ended ?? "", startedAt: madeAt, endedAt: doneAt, activeAt: newestOf([madeAt, doneAt]),
    leadThread: leadThread === null ? null : { threadId: heard(leadThread), title: LEAD_THREAD },
  }];
};
