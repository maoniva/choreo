// The way of a ticket from its checks to its landing, as the one thing it is to who follows it.
import type { SpecActivity } from "./activity.ts";

export type Merge = {
  endedAt: string | null; // Null while it goes on.
  outcome: "landed" | "part" | "stopped" | "waiting" | "nothing" | null;
  // `failed` has the names of what failed, once for each time the checks did. `endedAt` is null while they run.
  checks: { startedAt: string; endedAt: string | null; passed: boolean; failed: string[] } | null;
};
export type MergeEvent = SpecActivity & { merge: Merge };

const FAILED = "Fixing failed checks";
const outcomeOf = ({ stage, title, kind }: SpecActivity): Merge["outcome"] =>
  kind === "stopped" ? (title === "Paused" ? null : "stopped")
    : title === "Landed" ? "landed" : title === "A part of it landed" ? "part" : stage === "landed" ? "nothing" : null;

// `events` are of one ticket, oldest first. Gives its merges, and which events they stand for.
export const mergesOf = (events: SpecActivity[]): { merges: MergeEvent[]; told: SpecActivity[] } => {
  const merges: MergeEvent[] = [];
  const told: SpecActivity[] = [];
  let open: MergeEvent | null = null;
  let last: SpecActivity | null = null;
  const close = (at: string | null, outcome: Merge["outcome"]) => {
    if (!open) return;
    const { checks } = open.merge;
    if (checks && checks.endedAt === null && at !== null) checks.endedAt = at;
    Object.assign(open.merge, { endedAt: at, outcome });
    open = null;
  };
  for (const event of events) {
    const outcome = outcomeOf(event);
    const step = event.kind === "stage" && (event.stage === "checks" || event.stage === "merging");
    if (step) {
      if (!open) {
        open = { ...event, id: `merge ${event.id}`, stage: "merging", title: "Merge", notes: [], merge: { endedAt: null, outcome: null, checks: null } };
        merges.push(open);
      }
      open.link = event.link ?? open.link;
      open.now = event.now;
      const { merge } = open;
      if (event.stage === "checks") merge.checks = { failed: [], startedAt: event.at, ...merge.checks, endedAt: null, passed: false };
      else if (merge.checks && merge.checks.endedAt === null) Object.assign(merge.checks, { endedAt: event.at, passed: true });
      told.push(event);
      last = event;
    } else if (open && outcome !== null) {
      const { checks } = open.merge;
      if (checks && checks.endedAt === null) checks.passed = outcome !== "stopped";
      open.link = event.link ?? open.link;
      open.now = false;
      close(event.at, outcome);
      // Why it stopped is told on its own.
      if (outcome !== "stopped") told.push(event);
    } else if (open && event.title === FAILED) {
      open.merge.checks?.failed.push(event.notes.map(({ text }) => text).join(", "));
      open.now = event.now;
    } else if (event.kind === "stage" && event.stage !== "queued") close(event.at, null);
  }
  if (open && !(open as MergeEvent).now) close(last!.at, last!.title.startsWith("Built") ? "waiting" : null);
  return { merges, told };
};
