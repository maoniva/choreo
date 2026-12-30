// What happened on a spec, newest first: each change of a ticket's stage with what brought it about.
// All of it is read back from the steps T3 Code keeps.
import {
  groupRuns, isLive, kindOf, offTrackIn, parse, pullRequestIn, slicesOf, stageOfStep, waitedFor, type Project, type RunRow, type Sources, type Stage, type StepRow,
} from "./model.ts";

export type Note = { text: string; label: string };
export type Activity = {
  id: string; at: string; ticket: { id: string; label: string } | null; stage: Stage | null;
  kind: "stage" | "stopped" | "question" | "warning" | "run"; title: string; notes: Note[];
  link: { label: string; url: string } | null; now: boolean;
};
// Of every spec at once, each event says which one it is of.
export type SpecActivity = Activity & { spec: string };
export type ActivityPage = { total: number; events: SpecActivity[] };
export type From = Pick<Sources, "runs" | "stepsOf"> & {
  // What a step returned, or null: a text, or an object that some agents hand back as text.
  result: (run: string, step: string) => any;
  asked: (run: string, wait: string) => string;
};

const NOTE_LENGTH = 1200;
const SOON_MS = 60_000;
export const note = (text: unknown, label = ""): Note[] => {
  const said = typeof text === "string" ? text.trim() : "";
  return said === "" ? [] : [{ label, text: said.length > NOTE_LENGTH ? `${said.slice(0, NOTE_LENGTH).trimEnd()}…` : said }];
};
const passed = (from: string, to: string) => Date.parse(to) - Date.parse(from);

// The last result of an agent's turn, wherever it ran and however often it was asked on.
export const agentResult = (run: RunRow, steps: StepRow[], turn: string, from: From) => {
  const last = steps.filter((step) => step.status === "completed" && step.name.startsWith(turn)
    && /^(\/(continue|answer)\/\d+)*(\/cloud\/wait\/\d+)?$/.test(step.name.slice(turn.length))
    && (step.kind === "agent" || step.name.includes("/cloud/wait/"))).at(-1);
  return last ? from.result(run.run_id, last.name) : null;
};
const findingsOf = (run: RunRow, steps: StepRow[], turns: string[], from: From): Note[] =>
  findingNotes(turns.flatMap((turn) => (agentResult(run, steps, turn, from)?.findings ?? []) as any[]));
export const findingNotes = (findings: any[]): Note[] =>
  findings.toSorted((a, b) => Number(b?.blocking === true) - Number(a?.blocking === true))
    .flatMap((each) => note(String(each?.summary ?? "").replace(/^blocking\b[,.:;]?\s*/i, ""), each?.blocking === true ? "Blocking" : "Suggestion"));
const reviewersOf = (steps: StepRow[], round: number) =>
  [...new Set(steps.flatMap((step) => (step.kind === "agent" ? /^review(?:-\w+)?\/(\d+)/.exec(step.name) ?? [] : []).slice(0, 1)))].filter((name) => name.endsWith(`/${round}`));
export const answerNotes = (answers: any[]): Note[] => answers.flatMap((each) => note(each?.reason, each?.accepted === false ? "Not changed" : "Fixed"));
const answersOf = (run: RunRow, steps: StepRow[], round: number, from: From): Note[] => {
  const result = agentResult(run, steps, `fix/${round}`, from);
  return [...answerNotes(result?.answers ?? []), ...note(result?.left, "Left")];
};
// Only the names: what follows them is the log of the checks.
const failedChecks = (run: RunRow, steps: StepRow[], before: StepRow, from: From): Note[] => {
  const checks = steps.slice(0, steps.indexOf(before)).filter((step) => /^(pr-checks|checks|gate\/checks)\/\d+$/.test(step.name)).at(-1);
  const said = checks ? String(from.result(run.run_id, checks.name) ?? "") : "";
  return note([...new Set([...said.matchAll(/### ([\w ./-]{1,60}) \(http/g)].map((found) => found[1]))].join(", "), "Failed");
};

const questionsOf = (run: RunRow, steps: StepRow[], from: From, base: Pick<Activity, "ticket" | "link">): Activity[] =>
  steps.filter((step) => step.kind === "ask").flatMap((step) => {
    const about = { ...base, stage: null, kind: "question" as const, now: false };
    const asked: Activity = { ...about, id: `${run.run_id} ${step.name}`, at: step.started_at, title: "Question asked", notes: note(from.asked(run.run_id, step.name)), now: isLive(run) && step.status === "running" };
    if (step.status !== "completed" || step.ended_at === null) return [asked];
    const answer = from.result(run.run_id, step.name);
    return [asked, { ...about, id: `${run.run_id} ${step.name} answer`, at: step.ended_at, title: "Question answered", notes: [...note(answer?.choice), ...note(answer?.reason)] }];
  });

const ticketActivity = (run: RunRow, attempt: number, runs: RunRow[], project: Project, from: From): Activity[] => {
  const id = String(parse(run.input_json).ticket);
  const steps = from.stepsOf(run.run_id);
  const merging = kindOf(run) === "merge-ticket";
  const pull = steps.map((step) => (/^(open-pr|find-pr)/.test(step.name) ? pullRequestIn(step.result_json) : null)).filter((each) => each !== null).at(-1) ?? null;
  const about = { ticket: { id, label: project.label(id) }, now: false };
  const events: Activity[] = [];
  const push = (key: string, at: string, stage: Stage, title: string, notes: Note[] = [], more: Partial<Activity> = {}) =>
    events.push({ ...about, id: `${run.run_id} ${key}`, at, stage, kind: "stage", title, notes, link: null, ...more });

  const began = steps.find((step) => step.kind !== "queue" && stageOfStep(merging, step.name) !== null && step.name !== "follow-up");
  if (!merging && passed(run.started_at, began?.started_at ?? new Date().toISOString()) > SOON_MS) push("queued", run.started_at, "queued", "Waiting for an agent slot");
  let before: { stage: Stage; round: number; note: string } | null = null;
  for (const step of steps) {
    const at = step.name === "follow-up" || step.name.startsWith("split/") ? null : stageOfStep(merging, step.name);
    if (at === null || step.kind === "ask") continue;
    // The checks of a merge come and go between its steps, so a merge shows as one stage until it needs fixing.
    if (merging && before !== null && !(at.note === "Fixing the merge" && before.note !== at.note)) continue;
    if (before && before.stage === at.stage && before.round === at.round && before.note === at.note) continue;
    const reviewed = before?.stage === "review" ? findingsOf(run, steps, reviewersOf(steps, before.round), from) : [];
    const notes = at.stage === "fixing" && at.round === 0 ? failedChecks(run, steps, step, from)
      : before?.stage === "review" ? reviewed
      : before?.stage === "fixing" && before.round > 0 ? answersOf(run, steps, before.round, from)
      : before?.stage === "building" ? note(agentResult(run, steps, "implement", from)?.left, "Left") : [];
    const title = at.stage === "building" && attempt > 1 ? `Building, attempt ${attempt}`
      : at.stage === "checks" && before?.stage === "review" ? "Review passed, running checks" : at.note;
    push(step.name, step.started_at, at.stage, title, notes, { link: ["checks", "merging"].includes(at.stage) ? pull : null });
    before = at;
  }
  if (merging && before === null) push("start", run.started_at, "merging", "Merging");

  if (isLive(run)) {
    const last = events.at(-1);
    if (last) last.now = true;
    if (run.status === "paused") push("paused", steps.at(-1)?.started_at ?? run.started_at, last?.stage ?? "queued", "Paused", note(run.detail ?? "a step failed"), { kind: "stopped" });
  } else if (run.ended_at !== null) {
    const result = parse(run.result_json);
    const stage = events.at(-1)?.stage ?? (merging ? "merging" : "queued");
    if (run.status !== "completed") push("end", run.ended_at, stage, run.status === "cancelled" ? "Cancelled" : "Stopped", note(run.detail), { kind: "stopped" });
    else if (merging) {
      const partial = parse(run.input_json).partial === true;
      push("end", run.ended_at, partial ? "queued" : "landed", partial ? "A part of it landed" : "Landed", [], { link: pull });
    } else if (result?.done === true) push("end", run.ended_at, "landed", "Done, nothing to merge");
    else if (result?.split) push("end", run.ended_at, "queued", "Split into smaller tickets", note(slicesOf(run, from.stepsOf, from.result).map(project.label).join(", ")));
    else if (!runs.some((each) => kindOf(each) === "merge-ticket" && String(parse(each.input_json).ticket) === id && each.started_at >= run.ended_at! && passed(run.ended_at!, each.started_at) < SOON_MS))
      push("end", run.ended_at, "merging", "Built, waiting to merge", [], { link: pull });
  }
  return [...events, ...questionsOf(run, steps, from, { ticket: about.ticket, link: null })];
};

const specActivity = (run: RunRow, attempt: number, project: Project, from: From): Activity[] => {
  const steps = from.stepsOf(run.run_id);
  const events: Activity[] = [];
  const push = (key: string, at: string, title: string, notes: Note[] = [], more: Partial<Activity> = {}) =>
    events.push({ id: `${run.run_id} ${key}`, at, ticket: null, stage: null, kind: "run", title, notes, link: null, now: false, ...more });
  push("start", run.started_at, attempt > 1 ? `Run started again (${attempt})` : "Run started");
  for (const warned of offTrackIn(run, from)) {
    if (warned === null) continue;
    const id = String(from.result(run.run_id, `turn/${warned.turn}`) ?? "");
    push(`off track ${warned.turn}`, warned.at, "Off track", note(warned.text), { kind: "warning", ticket: project.valid(id) ? { id, label: project.label(id) } : null });
  }
  // It looks again and again, which is one wait for as long as it waits for the same.
  let waiting = "";
  for (const step of steps) {
    const waited = waitedFor(step.name).map(project.label).join(", ");
    if (waited === "" || waited === waiting) continue;
    waiting = waited;
    push(step.name, step.started_at, `Waiting for ${waited}`, [], { now: isLive(run) && steps.some((each) => each.status === "running" && waitedFor(each.name).map(project.label).join(", ") === waited) });
  }
  const first = (name: RegExp) => steps.find((step) => name.test(step.name));
  const review = first(/^final-review\//);
  if (review) push(review.name, review.started_at, "Final review", [], { now: review.status === "running" });
  const fix = first(/^final-fix$/);
  if (fix) push(fix.name, fix.started_at, "Final fixes", findingsOf(run, steps, [...new Set(steps.filter((step) => step.kind === "agent" && /^final-review\/\w+$/.test(step.name)).map((step) => step.name))], from), { now: fix.status === "running" });
  const ship = steps.filter((step) => /^ship/.test(step.name) && step.status === "completed" && step.ended_at).at(-1);
  if (ship) push(ship.name, ship.ended_at!, "Pull request opened", [], { link: pullRequestIn(ship.result_json) });
  if (!isLive(run) && run.ended_at) push("end", run.ended_at, run.status === "completed" ? "Run finished" : run.status === "cancelled" ? "Run cancelled" : "Run stopped", note(run.detail), { kind: run.status === "completed" ? "run" : "stopped" });
  else if (run.status === "paused") push("paused", steps.at(-1)?.started_at ?? run.started_at, "Run paused", note(run.detail ?? "a step failed"), { kind: "stopped" });
  return [...events, ...questionsOf(run, steps, from, { ticket: null, link: null })];
};

type Group = ReturnType<typeof groupRuns>[number];
const newestFirst = <Of extends Activity>(events: Of[], limit: number) => {
  // Of two at the same moment, the later one in its run comes first.
  const order = new Map(events.map((each, index) => [each, index]));
  events.sort((a, b) => (a.at === b.at ? order.get(b)! - order.get(a)! : a.at < b.at ? 1 : -1));
  return { total: events.length, events: events.slice(0, limit) };
};
export const groupActivity = (from: From, group: Group, ticket: string | null): SpecActivity[] => {
  const attempts = new Map<string, number>();
  const ofSpec = group.specRuns.flatMap((run, index) => specActivity(run, index + 1, group.project, from)).filter((each) => ticket === null || each.ticket?.id === ticket);
  const ofTickets = group.ticketRuns.flatMap((run) => {
    const id = String(parse(run.input_json).ticket);
    if (ticket !== null && id !== ticket) return [];
    if (kindOf(run) === "implement-ticket") attempts.set(id, (attempts.get(id) ?? 0) + 1);
    return ticketActivity(run, attempts.get(id) ?? 1, group.ticketRuns, group.project, from);
  });
  return [...ofSpec, ...ofTickets].map((each) => ({ ...each, spec: group.key }));
};

export const activity = (from: From, spec: string, ticket: string | null, limit: number): ActivityPage =>
  newestFirst(groupRuns(from.runs).filter((each) => each.key === spec).flatMap((group) => groupActivity(from, group, ticket)), limit);

// Of every spec, or of those of one project. What is over no longer changes, so it is worked out once.
export const openFeed = () => {
  const over = new Map<string, { runs: string; events: SpecActivity[] }>();
  return (from: From, project: string | null, limit: number): ActivityPage =>
    newestFirst(groupRuns(from.runs).filter((group) => project === null || group.project.name === project).flatMap((group) => {
      const all = [...group.specRuns, ...group.ticketRuns];
      if (all.some(isLive)) return groupActivity(from, group, null);
      const runs = all.map((run) => `${run.run_id} ${run.ended_at}`).join(" ");
      const known = over.get(group.key);
      if (known?.runs === runs) return known.events;
      const events = groupActivity(from, group, null);
      over.set(group.key, { runs, events });
      return events;
    }), limit);
};
