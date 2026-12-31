// The runs as they last were, for while the runner cannot be read.
import { feed, specsSaidOn } from "./feed.ts";
import { byEnd, type build, type Sources, type Spec } from "./model.ts";
import type { Post, Reply } from "./store.ts";

type Runs = ReturnType<typeof build>;
const MOST = 20;
// What the list leaves out of a past spec.
const detailOf = ({ questions, paused, pr, agents, tickets, waitsFor, offTrack }: Spec) => ({ questions, paused, pr, agents, tickets, waitsFor, offTrack });
const waitOf = (run: string, wait: string) => JSON.stringify([run, wait]);

export const keepRuns = () => {
  let reads = 0;
  let list: { read: number; all: Spec[] } = { read: 0, all: [] };
  // Those that were read by themselves, which have what the list leaves out of a past one. The one read last is the last.
  const own = new Map<string, { read: number; spec: Spec }>();
  let open = new Map<string, boolean>(); // Whether each wait that a post names was still open.

  return {
    // Keeps what was just read, of all specs or of `only` one, and gives it with the posts. `isOpen` can throw: then all stays as it was.
    keep: ({ specs, past }: Runs, posts: Post[], isOpen: (run: string, wait: string) => boolean, only?: string) => {
      const waits = new Map<string, boolean>();
      const shown = feed(posts, (run, wait) => { const is = isOpen(run, wait); waits.set(waitOf(run, wait), is); return is; });
      open = waits;
      const all = [...specs, ...past];
      reads += 1;
      if (only === undefined) list = { read: reads, all };
      else {
        own.delete(only);
        if (all[0]) own.set(only, { read: reads, spec: all[0] });
        if (own.size > MOST) own.delete(own.keys().next().value!);
      }
      return { specs, past, posts: shown };
    },
    // With the specs that something was said on and that are in no run which was read.
    last: (posts: Post[], replies: Reply[], issue: Sources["issue"], only?: string) => {
      const known = new Map(list.all.map((spec) => [spec.key, spec]));
      for (const [key, { read, spec }] of own) {
        const listed = known.get(key);
        if (read > list.read) known.set(key, spec);
        // An older one gives a run that had ended by then its detail, which may be old. The rest is as the list read it later.
        else if (listed?.status === "past" && spec.status === "past" && listed.endedAt === spec.endedAt) known.set(key, { ...listed, ...detailOf(spec) });
      }
      for (const spec of specsSaidOn(posts, replies, issue)) if (!known.has(spec.key)) known.set(spec.key, spec);
      const asked = [...known.values()].filter((spec) => only === undefined || spec.key === only);
      return {
        specs: asked.filter((spec) => spec.status !== "past"), past: asked.filter((spec) => spec.status === "past").sort(byEnd),
        posts: feed(posts, (run, wait) => open.get(waitOf(run, wait)) ?? true),
      };
    },
  };
};
