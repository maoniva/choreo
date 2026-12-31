// Puts what is posted beside what T3 Code says.
import { keyOf, type OpenQuestion, type Question, type Sources, type Spec, type Ticket } from "./model.ts";
import type { Post, Reply } from "./store.ts";
import { workspaceNamed } from "./workspaces.ts";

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

// `asks`: a question of it is open, also one that shows only as its orchestrator put it.
export type ShownSpec = Omit<Spec, "tickets"> & { tickets: (Ticket & { asks: boolean })[] };
export const withQuestionsLeft = (spec: Spec, posts: Post[], now: number): ShownSpec => {
  const left = (question: OpenQuestion) => isLeftToOwner(question, question.hearer !== null, posts, now);
  return { ...spec, questions: spec.questions.filter(left), tickets: spec.tickets.map((ticket) => ({ ...ticket, asks: ticket.questions.length > 0, questions: ticket.questions.filter(left) })) };
};

// The specs that something was posted or written on, for when no run can be read. Nothing is known of how they stand.
export const specsSaidOn = (posts: Post[], replies: Reply[], issue: Sources["issue"]): Spec[] => {
  const said = [...posts.map((post) => ({ ...post, at: post.postedAt })), ...replies].filter((each) => each.spec !== null);
  return [...Map.groupBy(said, (each) => keyOf(each.workspace, each.spec!))].flatMap(([key, all]): Spec[] => {
    const id = all[0]!.spec!;
    const workspace = workspaceNamed(all[0]!.workspace);
    if (!workspace) return [];
    const times = all.map((each) => each.at).sort();
    const loose = id.startsWith("on:");
    const label = loose ? id.slice("on:".length) : workspace.label(id);
    return [{
      key, id, label, title: (loose ? undefined : issue(workspace, id)?.title) ?? label, url: loose ? null : workspace.url(id), branch: "", workspace: workspace.id,
      status: "past", ended: "state not known", phase: "", reason: null, startedAt: times[0]!, endedAt: times.at(-1)!, questions: [], paused: null,
      coordinator: null, pr: null, agents: [], tickets: [], waitsFor: [], offTrack: null,
    }];
  }).sort((a, b) => (a.endedAt! < b.endedAt! ? 1 : -1));
};
