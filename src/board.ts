// What the page reads: the state of all or of one spec, its timeline and that of a ticket, one thread, and a description with its comments.
import type { Answering } from "./answer.ts";
import { newestBuilds } from "./apps.ts";
import { openComments } from "./comments.ts";
import { openDetails } from "./details.ts";
import { specFromRow, withQuestionsLeft } from "./feed.ts";
import type { GitHub } from "./github.ts";
import { keepRuns } from "./last-runs.ts";
import type { Messages } from "./messages.ts";
import { build, keyOf, newestOf, notifyOf } from "./model.ts";
import type { Page } from "./page.ts";
import type { Problems } from "./problems.ts";
import { keepsTitle, type Seen } from "./projects.ts";
import { RunnerProblem, type Runner } from "./runner/runner.ts";
import type { Comments, Post, Project, Reply, Row, ShownPost, ShownProject, ShownSpec, Spec, State, StepParts, Thread } from "./shared.ts";
import { heardBy, postName, type Store } from "./store.ts";
import { ticketTimeline } from "./ticket-timeline.ts";
import { timeline } from "./timeline.ts";
import { shownWorkspaces, workspaceNamed } from "./workspaces.ts";

const LANES = 4; // How many tickets the timeline draws beside each other, unless asked for another number.
const ROWS_SHOWN = 60;
const ROWS_LIMIT = 5000;

type ReadsFrom = {
  runner: Runner; store: Store; github: GitHub; page: Page; problems: Problems; answering: Pick<Answering, "postNow" | "replyNow">; messages: Pick<Messages, "settle" | "unsent">;
  details: ReturnType<typeof openDetails>; comments: ReturnType<typeof openComments>; preview: boolean;
  freshMs: number; // For how long what was read is given again.
};
export type Board = ReturnType<typeof openBoard>;
export const openBoard = ({ runner, store, github, page, problems, answering, messages, details, comments, preview, freshMs }: ReadsFrom) => {
  const cache = new Map<string, { at: number; body: string }>();
  const cached = (key: string, make: () => object) => {
    const known = cache.get(key);
    if (known && Date.now() - known.at < freshMs) return known.body;
    const body = JSON.stringify(make());
    if (cache.size > 50) cache.clear();
    cache.set(key, { at: Date.now(), body });
    return body;
  };

  const lastRuns = keepRuns();
  const stateKey = (only?: string) => JSON.stringify(["state", only]); // An empty name is a spec that is not there, and not all of them.
  // Keeps the projects as their runs now are.
  const learn = ({ specs, past, leads }: ReturnType<typeof build>, isAll: boolean) => {
    const seen = [...specs, ...past].map((spec): Seen => {
      const workspace = workspaceNamed(spec.workspace)!;
      const isRead = workspace.tracker.kind !== "GitHub" || !workspace.valid(spec.id) || github.issue(workspace, spec.id) !== undefined;
      const isDone = spec.status === "past";
      return {
        workspace: spec.workspace, spec: spec.id, title: spec.title, leadThread: leads.get(spec.key) ?? null, startedAt: spec.startedAt,
        doneAt: isDone ? spec.endedAt ?? spec.startedAt : null, ended: isDone ? spec.ended : null,
        isTitleSure: isRead, isDoneSure: isRead || spec.status === "running" || spec.status === "next", // A closed issue ends only what has stopped.
      };
    });
    try { store.projects.learn(seen, isAll); } catch { /* The state says why, and so does the log. */ }
  };
  // Gives the tickets their numbers, also those of specs that are over, which the list does not have: their runs can be gone before they are opened.
  const number = ({ specs, past, started }: ReturnType<typeof build>) => {
    try { store.projects.number(started); } catch { /* As above. */ }
    const numbers = store.projects.numbersOf();
    for (const spec of [...specs, ...past]) for (const ticket of spec.tickets) ticket.order = numbers.get(spec.key)?.get(ticket.id) ?? null;
  };
  // Another message than the runner's could quote what a thread holds.
  const problemOf = (error: unknown) => (error instanceof RunnerProblem ? error.message : "What T3 Code says could not be understood, and Choreo's log says why");
  const said = () => store.posts().map(answering.postNow);
  // The runs, beside the posts, which are read once the projects are known. Whatever goes wrong with reading the runs, what was posted still shows.
  const runsWith = (only?: string) => {
    const asked = stateKey(only);
    let runnerProblem: string | null = null;
    const attempt = <A>(read: () => A): A | null => {
      try { return read(); } catch (error) {
        runnerProblem = problemOf(error);
        problems.logOnce(asked, error);
        return null;
      }
    };
    const heard = heardBy(store);
    const runs = attempt(() => build({ ...runner.snapshot(), issue: github.issue, pr: github.pr, heardBy: heard }, Date.now(), only));
    if (runs) { learn(runs, only === undefined); number(runs); }
    const posts = said();
    const fed = runs && attempt(() => lastRuns.keep(runs, posts, (run, wait) => runner.question(run, wait) !== null, only));
    if (runs && fed) {
      problems.clear(asked);
      return { specs: runs.specs, past: runs.past, posts, fed, runnerProblem: null };
    }
    const last = lastRuns.last(posts, store.projects.all().flatMap((each) => specFromRow(each, heard, github.issue)), only);
    return { specs: last.specs, past: last.past, posts, fed: last.posts, runnerProblem };
  };
  // The projects with what the agents of those without a spec do, which is not asked for where the runner has a problem already.
  const withAgents = (projects: Project[], known: string | null): { projects: ShownProject[]; runnerProblem: string | null } => {
    // Of one without a spec, with what its agent did.
    const activeAt = ({ spec, madeAt, doneAt }: Project, agentAt = "") => (spec === null ? newestOf([madeAt, doneAt, agentAt]) : null);
    const unknown = projects.map((each): ShownProject => ({ ...each, agent: null, news: null, activeAt: activeAt(each) }));
    if (known) return { projects: unknown, runnerProblem: known };
    try {
      const shown = projects.map((each): ShownProject => {
        const doing = each.spec === null && each.leadThread !== null ? runner.doing(each.leadThread) : null;
        const newsAt = doing?.newsAt ?? null;
        return { ...each, agent: doing?.state ?? null, news: newsAt !== null && newsAt > (each.seenAt ?? "") ? newsAt : null, activeAt: activeAt(each, doing?.activeAt) };
      });
      problems.clear("the agents of the projects");
      return { projects: shown, runnerProblem: null };
    } catch (error) {
      problems.logOnce("the agents of the projects", error);
      return { projects: unknown, runnerProblem: problemOf(error) };
    }
  };
  // Of the posts and replies, those of the specs that `isShown` names. With them come the posts that the page needs to tell what these
  // are about: the one that a reply names, and each question with the key of one of theirs, since the oldest has what was written under the key alone.
  const shownOf = (posts: ShownPost[], replies: Reply[], isShown: (spec: string) => boolean) => {
    const isOf = ({ workspace, spec }: Post | Reply) => spec !== null && isShown(keyOf(workspace, spec));
    const shown = replies.filter(isOf);
    const named = new Set(shown.flatMap((each) => (each.to === null ? [] : [postName({ workspace: each.workspace, key: each.to })])));
    const asked = new Set(posts.filter((post) => post.kind === "question" && isOf(post)).map((post) => post.key));
    const isNeeded = (post: Post) => (post.kind === "question" && asked.has(post.key)) || (post.kind !== "attachment" && named.has(postName(post)));
    return { posts: posts.filter((post) => isOf(post) || isNeeded(post)), replies: shown };
  };
  // When something was last posted, answered or written in each project, by its id and by the key of its spec.
  const lastSaid = (posts: Post[], replies: Reply[]) => {
    const last = store.projects.writtenAt();
    const add = ({ workspace, spec, project }: Post | Reply, at: string) => {
      for (const name of new Set([project, spec && keyOf(workspace, spec)])) if (name && at > (last.get(name) ?? "")) last.set(name, at);
    };
    for (const post of posts) add(post, newestOf([post.postedAt, post.answer?.at]));
    for (const reply of replies) add(reply, reply.at);
    return last;
  };
  // A project with the title that shows: the owner's, or else its spec's. That is what GitHub says of the issue now, which the row does not have while the runs cannot be read.
  // Until GitHub has said it, the title of the row stays.
  const titled = (project: Project): Project => {
    if (project.spec === null || project.isGone) return project;
    const workspace = workspaceNamed(project.workspace);
    const issueTitle = (workspace && github.issue(workspace, project.spec)?.title) ?? null;
    const specTitle = issueTitle ?? project.specTitle;
    if (keepsTitle(project, issueTitle !== null)) return { ...project, specTitle };
    return { ...project, specTitle, title: specTitle ?? project.title, titleFrom: null };
  };
  const stateNow = (only?: string): State => {
    messages.settle(); // First, so that a run finds the project of the thread that started it.
    const { specs, past, posts, fed, runnerProblem: runsProblem } = runsWith(only);
    const replies = store.replies().map(answering.replyNow);
    const heard = heardBy(store);
    const { projects, runnerProblem } = withAgents(store.projects.all().map((each) => ({ ...titled(each), leadThread: each.leadThread && heard(each.leadThread) })), runsProblem);
    const projectsProblem = store.projects.problem();
    if (projectsProblem) problems.logOnce("the projects", projectsProblem); else problems.clear("the projects");
    // The sidebar still counts what is new on those that are over, by when it was said.
    const saidAt: State["saidAt"] = Object.fromEntries(past.map((spec) => [spec.key, []]));
    for (const { workspace, spec, postedAt } of posts) if (spec !== null) saidAt[keyOf(workspace, spec)]?.push(postedAt);
    const goingOn = new Set(specs.map((spec) => spec.key));
    const named = new Map(projects.flatMap((each) => (each.spec === null ? [] : [[keyOf(each.workspace, each.spec), each.title]])));
    const idOf = new Map(projects.flatMap((each) => (each.spec === null ? [] : [[keyOf(each.workspace, each.spec), each.id]])));
    const lastIn = lastSaid(posts, replies);
    const left = (each: Spec): ShownSpec => ({
      ...withQuestionsLeft(each, posts, Date.now()), title: named.get(each.key) || each.title, activeAt: newestOf([each.activeAt, lastIn.get(each.key), lastIn.get(idOf.get(each.key) ?? "")]),
    });
    return {
      page: page.files(), preview, apps: newestBuilds(store.folder), environmentId: runner.environmentId(), problem: github.problem(), runnerProblem, projectsProblem,
      workspaces: shownWorkspaces(), ...shownOf(fed, replies, (spec) => (only === undefined ? goingOn.has(spec) : spec === only)), saidAt, specs: specs.map(left), past: past.map(left), messages: messages.unsent(),
      projects: projects.map((each) => (each.activeAt === null ? each : { ...each, activeAt: newestOf([each.activeAt, lastIn.get(each.id)]) })),
    };
  };
  const state = (only?: string) => cached(stateKey(only), () => stateNow(only));


  const derived = new Map<string, { version: string; rows: Row[] }>();
  const threadIn = (query: URLSearchParams) => {
    const id = query.get("thread") ?? "";
    // The lead threads of the projects, and what else a run of theirs told, such as one before the last.
    const hearers = () => {
      const heard = heardBy(store);
      const told = [...store.projects.all().map((each) => each.leadThread), ...runner.runs().map(notifyOf)];
      return new Set(told.flatMap((thread) => (thread === null ? [] : [thread, heard(thread)])));
    };
    return runner.isShown(id, hearers) ? runner.thread(id) : null;
  };
  const threadNow = (query: URLSearchParams): Thread | null => {
    const thread = threadIn(query);
    if (!thread) return null;
    const id = query.get("thread")!;
    const { version, title, model, running, asking, run, question } = thread;
    let known = derived.get(id);
    if (known?.version !== version) {
      known = { version, rows: thread.rows() };
      if (derived.size > 20) derived.clear();
      derived.set(id, known);
    }
    return { title, model, running, asking, run, question, rows: known.rows };
  };

  // A spec or one of its tickets, of those that the board itself shows.
  const shownIn = (query: URLSearchParams) => {
    const { specs, past } = JSON.parse(state(query.get("spec") ?? "")) as State;
    const spec = [...specs, ...past].find((each) => each.key === query.get("spec"));
    const ticket = query.get("ticket");
    return ticket === null ? spec : spec?.tickets.find((each) => each.id === ticket);
  };
  // The page can know of one, such as a new pull request, before the state that is kept here does, so what is not in that is looked for once more.
  const urlEvenIfNew = (query: URLSearchParams, urlOf: (of: NonNullable<ReturnType<typeof shownIn>>) => string | null | undefined) => {
    const look = () => { const of = shownIn(query); return of && urlOf(of); };
    const url = look();
    if (url) return url;
    cache.delete(stateKey(query.get("spec") ?? ""));
    return look();
  };

  // Each gives JSON, or null for what is not there.
  return {
    state,
    // Null also while it cannot be read, which only the log says.
    usage: async (now: boolean): Promise<string> => {
      try {
        const usage = await runner.usage(now);
        problems.clear("the usage");
        return JSON.stringify(usage);
      } catch (error) {
        problems.logOnce("the usage", error);
        return "null";
      }
    },
    timeline: (query: URLSearchParams) => {
      const spec = query.get("spec") ?? "";
      const limit = Math.min(ROWS_LIMIT, Math.max(1, Math.trunc(Number(query.get("limit"))) || ROWS_SHOWN));
      const lanes = Math.max(1, Math.trunc(Number(query.get("lanes"))) || LANES);
      return cached(JSON.stringify(["timeline", spec, limit, lanes]), () => timeline(runner.snapshot(), spec, limit, lanes));
    },
    ticket: (query: URLSearchParams) => {
      const spec = query.get("spec") ?? "";
      const ticket = query.get("ticket") ?? "";
      return cached(JSON.stringify(["ticket", spec, ticket]), () => ticketTimeline(runner.snapshot(), spec, ticket));
    },
    thread: (query: URLSearchParams): string | null => {
      const { thread } = JSON.parse(cached(JSON.stringify(["thread", query.get("thread")]), () => ({ thread: threadNow(query) })));
      return thread && JSON.stringify(thread);
    },
    step: (query: URLSearchParams): string | null => {
      const parts = threadIn(query)?.parts(query.get("item") ?? "");
      return parts ? JSON.stringify({ parts } satisfies StepParts) : null;
    },
    details: async (query: URLSearchParams): Promise<string | null> => {
      const url = urlEvenIfNew(query, (of) => (query.get("view") === "pull" ? of.pr?.url : of.url));
      return url ? JSON.stringify(await details(url)) : null;
    },
    comments: async (query: URLSearchParams): Promise<string | null> => {
      const url = urlEvenIfNew(query, (of) => of.url);
      return url ? JSON.stringify({ comments: await comments(url) } satisfies Comments) : null;
    },
    // What was read is read again the next time.
    refresh: () => cache.clear(),
  };
};
