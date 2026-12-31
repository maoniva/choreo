// The runs as they last were, for while the runner cannot be read.
import { feed, specsSaidOn } from "./feed.ts";
import type { build, Sources, Spec } from "./model.ts";
import type { Post, Reply } from "./store.ts";

export type Runs = ReturnType<typeof build>;
const MOST = 20;
const waitOf = (run: string, wait: string) => JSON.stringify([run, wait]);

export const keepRuns = () => {
  let turn = 0;
  let list: { turn: number; all: Spec[] } = { turn: 0, all: [] };
  // Those that were read by themselves, which have what the list leaves out of a past one. The one read last is the last.
  const own = new Map<string, { turn: number; spec: Spec }>();
  let open = new Map<string, boolean>(); // Whether each wait that a post names was still open.

  return {
    // The posts as `isOpen` finds them now, which can throw: then what was known stays.
    fed: (posts: Post[], isOpen: (run: string, wait: string) => boolean) => {
      const found = new Map<string, boolean>();
      const shown = feed(posts, (run, wait) => { const is = isOpen(run, wait); found.set(waitOf(run, wait), is); return is; });
      open = found;
      return shown;
    },
    keep: ({ specs, past }: Runs, only?: string) => {
      const all = [...specs, ...past];
      turn += 1;
      if (only === undefined) { list = { turn, all }; return; }
      own.delete(only);
      if (all[0]) own.set(only, { turn, spec: all[0] });
      if (own.size > MOST) own.delete(own.keys().next().value!);
    },
    // With the specs that something was said on and that are in no run which was read.
    last: (posts: Post[], replies: Reply[], issue: Sources["issue"], only?: string) => {
      const known = new Map(list.all.map((spec) => [spec.key, spec]));
      for (const [key, { turn: at, spec }] of own) {
        const listed = known.get(key);
        // One older than the list still holds where it had ended by then, and has not gone on since.
        if (at > list.turn || (listed?.status === "past" && spec.status === "past" && listed.endedAt === spec.endedAt)) known.set(key, spec);
      }
      for (const spec of specsSaidOn(posts, replies, issue)) if (!known.has(spec.key)) known.set(spec.key, spec);
      const asked = [...known.values()].filter((spec) => only === undefined || spec.key === only);
      return {
        specs: asked.filter((spec) => spec.status !== "past"), past: asked.filter((spec) => spec.status === "past"),
        posts: feed(posts, (run, wait) => open.get(waitOf(run, wait)) ?? true),
      };
    },
  };
};
