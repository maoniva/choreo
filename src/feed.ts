// Puts what is posted beside what T3 Code says.
import type { Question, Spec, Ticket } from "./model.ts";
import type { Post } from "./store.ts";

const UNANSWERED_MS = 15 * 60_000;

// Of a project's posts that replace each other, only the newest still has links that work.
export const feed = (posts: Post[], stillOpen: (run: string, wait: string) => boolean) => {
  const seen = new Set<string>();
  return posts.map((post) => {
    const name = post.replaces === null ? null : `${post.project} ${post.replaces}`;
    const replaced = name !== null && seen.has(name);
    if (name !== null) seen.add(name);
    // Its run goes on: the question was answered elsewhere.
    const over = post.waits !== null && !post.answer && !stillOpen(post.waits.run, post.waits.wait);
    return { ...post, replaced, over, links: post.links.map(({ label, url }): { label: string; url?: string } => (replaced ? { label } : { label, url })) };
  });
};

// The orchestrator puts a run's question to the owner in its own words. The run's own shows only when no
// thread hears it, or when the orchestrator has let it lie: not posted, or answered and not passed on.
export const isLeftToOwner = (question: Question, heard: boolean, posts: Post[], now: number): boolean => {
  if (!heard) return true;
  const post = posts.find((each) => each.waits?.run === question.run && each.waits.wait === question.wait);
  if (post && !post.answer) return false;
  return now - Date.parse(post?.answer?.at ?? question.askedAt) > UNANSWERED_MS;
};

// `asks`: a question of it is open, also one that shows only as its orchestrator put it.
export type ShownSpec = Omit<Spec, "tickets"> & { tickets: (Ticket & { asks: boolean })[] };
export const withQuestionsLeft = (spec: Spec, posts: Post[], now: number): ShownSpec => {
  const left = (question: Question) => isLeftToOwner(question, spec.coordinator !== null, posts, now);
  return { ...spec, questions: spec.questions.filter(left), tickets: spec.tickets.map((ticket) => ({ ...ticket, asks: ticket.questions.length > 0, questions: ticket.questions.filter(left) })) };
};
