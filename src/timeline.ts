// A spec's run as a graph, newest first: the run on one line, and each ticket on a line of its own that leaves that one
// when work on it starts and comes back to it when it lands. What an agent's row says is not said twice.
import { answerNotes, agentResult, findingNotes, groupActivity, note, type From, type Note, type SpecActivity } from "./activity.ts";
import { layOut } from "./lanes.ts";
import { mergesOf, type Merge } from "./merges.ts";
import { cloudUrl, groupRuns, isLive, modelOf, parse, roleOf, stageOfStep, type Agent, type Group, type RunRow, type Sources, type Stage, type StepRow } from "./model.ts";
import { kindOf } from "./workspaces.ts";

// Lane 0 is the run's own line, so tickets have those from 1 up. The stage is what the ticket is at there.
export type Lane = { lane: number; stage: Stage | null };
// What an agent did from one start to its end. The same thread can work more than once.
export type Turn = { id: string; ticket: { id: string; label: string } | null; stage: Stage | null; agent: Agent; notes: Note[] };
export type TimelineRow = {
  id: string; at: string;
  passing: Lane[]; // The lines of other tickets, from the row below to the row above.
  ending: Lane[]; // From the row below, or from this row's own dot, back to the run's line.
  // The line this is on, unless it is the run's: what its ticket is at from here on, and was `before`, or null where the line starts.
  // It is `cut` where it goes on but is not drawn until its next dot, because too many others are.
  on: (Lane & { before: Lane | null; cut: { above: boolean; below: boolean } }) | null;
} & ({ event: SpecActivity; merge: Merge | null; turn: null } | { event: null; merge: null; turn: Turn });
export type TimelinePage = { total: number; width: number; rows: TimelineRow[] };

type Reads = From & Pick<Sources, "thread">;
type Began = Omit<Turn, "notes"> & { notes: () => Note[] };

const AGAIN = /(\/(continue|answer)\/\d+)+$/;
const reported = (run: RunRow, steps: StepRow[], name: string, from: From): Note[] => {
  const said = agentResult(run, steps, name, from);
  const list = (of: unknown) => (Array.isArray(of) ? of : []);
  const left = Array.isArray(said?.left) ? said.left.join("\n") : said?.left;
  return [...findingNotes(list(said?.findings)), ...answerNotes(list(said?.answers)), ...note(left, "Left"), ...(said?.healthy === false ? note(said.concern, "Off track") : [])];
};
const stageOfAgent = (run: RunRow, name: string): Stage | null =>
  /^(final-review|follow-up-review)/.test(name) ? "review" : /^(final-fix|follow-up-fix|ios-fix)/.test(name) ? "fixing"
    : kindOf(run) === "implement-ticket" || kindOf(run) === "merge-ticket" ? (stageOfStep(kindOf(run) === "merge-ticket", name)?.stage ?? null) : null;

// A ticket's cloud session as the turns it took: it builds, and then fixes what each review found.
const cloudTurnsOf = (run: RunRow, steps: StepRow[]) => {
  const start = steps.find((step) => step.name === "cloud-session");
  const session = parse(start?.result_json);
  if (!start || typeof session !== "string") return [];
  const turnOf = (step: StepRow) => /^(.+?)\/cloud\//.exec(step.name)?.[1]!.replace(AGAIN, "");
  const names = [...new Set(steps.flatMap((step) => turnOf(step) ?? []))];
  // It works on between the steps that wait for it, so its turn lasts until a step of something else.
  const last = steps.findLast((step) => step.kind !== "queue");
  return names.map((name, index) => {
    const own = steps.filter((step) => turnOf(step) === name);
    const running = isLive(run) && run.status !== "paused" && last !== undefined && turnOf(last) === name;
    const said = own.findLast((step) => step.name.includes("/cloud/wait/")) ?? own.at(-1)!;
    return { name, url: cloudUrl(session), running, startedAt: index === 0 ? start.started_at : own[0]!.started_at, endedAt: running ? null : (said.ended_at ?? run.ended_at ?? said.started_at) };
  });
};

const turnsOf = (run: RunRow, group: Group, from: Reads): Began[] => {
  const live = isLive(run);
  const steps = from.stepsOf(run.run_id);
  const id = String(parse(run.input_json)?.ticket ?? "");
  const ticket = group.ticketRuns.includes(run) ? { id, label: group.workspace.label(id) } : null;
  const attempts = group.ticketRuns.filter((each) => kindOf(each) === "implement-ticket" && String(parse(each.input_json)?.ticket) === id);
  const attempt = attempts.indexOf(run) + 1;
  const role = (name: string) => (attempt > 1 && name === "implement" ? `${roleOf(name)}, attempt ${attempt}` : roleOf(name));
  const turns = new Map<string, Began>();
  for (const step of steps) {
    if (step.kind !== "agent" || step.thread_id === null) continue;
    // Asked to go on, or given an answer, it is still at the same.
    const name = step.name.replace(AGAIN, "");
    const key = `${run.run_id} ${name} ${step.thread_id}`;
    const running = live && step.status === "running";
    const endedAt = running ? null : (step.ended_at ?? run.ended_at ?? step.started_at);
    const known = turns.get(key);
    if (known) { known.agent.running = running; known.agent.endedAt = endedAt; continue; }
    turns.set(key, {
      id: `agent ${key}`, ticket, stage: stageOfAgent(run, name), notes: () => reported(run, steps, name, from),
      agent: { role: role(name), cloud: false, running, threadId: step.thread_id, url: null, model: modelOf(name, null), startedAt: step.started_at, endedAt, lastActivity: null, asking: false },
    });
  }
  for (const turn of turns.values()) {
    const thread = from.thread(turn.agent.threadId!);
    turn.agent.model = thread?.model ?? turn.agent.model;
    if (turn.agent.running) turn.agent.asking = thread?.asking ?? false;
  }
  return [...turns.values(), ...cloudTurnsOf(run, steps).map(({ name, ...agent }): Began => ({
    id: `agent ${run.run_id} ${name} ${agent.url}`, ticket, stage: stageOfAgent(run, name), notes: () => reported(run, steps, name, from),
    agent: { ...agent, role: role(name), cloud: true, threadId: null, model: null, lastActivity: null, asking: false },
  }))];
};

type Row = { at: string } & ({ event: SpecActivity; merge: Merge | null; turn: null } | { event: null; merge: null; turn: Began });
type Line = { endedAt: string | null; dots: number[] }; // `dots` are the indexes of its rows.
// Which line each row is on, if not on the run's. A ticket that lands in parts has a line for each.
const linesOf = (rows: Row[], group: Group): Map<Row, Line> => {
  const lines = new Map<Row, Line>();
  const working = new Set(group.ticketRuns.filter(isLive).map((run) => String(parse(run.input_json)?.ticket)));
  const goesOn = group.specRuns.some(isLive);
  const indexOf = new Map(rows.map((row, index) => [row, index]));
  const ofTickets = Map.groupBy(rows, ({ event, turn }) => (event?.kind === "warning" ? undefined : (turn ?? event)!.ticket?.id));
  for (const [id, own] of ofTickets) {
    if (id === undefined) continue;
    let line: Line & { landed: boolean } = { endedAt: null, dots: [], landed: false };
    own.forEach((row, index) => {
      if (index === 0 || (line.landed && row.at >= line.endedAt!)) line = { endedAt: row.at, dots: [], landed: false };
      lines.set(row, line);
      line.dots.push(indexOf.get(row)!);
      const endedAt = row.turn ? row.turn.agent.endedAt : row.merge ? row.merge.endedAt : row.at;
      if (row.merge && row.merge.endedAt !== null && ["landed", "part", "nothing"].includes(row.merge.outcome ?? "")) Object.assign(line, { endedAt, landed: true });
      else if (!line.landed && line.endedAt !== null) line.endedAt = endedAt === null || endedAt > line.endedAt ? endedAt : line.endedAt;
    });
    if (!line.landed && (working.has(id) || (goesOn && own.at(-1)!.merge?.outcome === "waiting"))) line.endedAt = null;
  }
  return lines;
};

export const timeline = (from: Reads, spec: string, limit: number, most = Infinity): TimelinePage => {
  const group = groupRuns(from.runs).find((each) => each.key === spec);
  if (!group) return { total: 0, width: 0, rows: [] };
  const turns = [...group.specRuns, ...group.ticketRuns, ...group.others].flatMap((run) => turnsOf(run, group, from).map((turn) => ({ run: run.run_id, turn })));
  // A stage that starts with an agent is that agent's line, which then also says which checks had failed.
  const agentsAt = Map.groupBy(turns, ({ run, turn }) => `${run} ${turn.agent.startedAt}`);
  const happened = groupActivity(from, group, null);
  const ofTickets = [...Map.groupBy(happened.filter(({ ticket }) => ticket !== null), ({ ticket }) => ticket!.id).values()]
    .map((events) => mergesOf(events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))));
  const told = new Set(ofTickets.flatMap(({ told }) => told));
  const events = happened.filter((event) => {
    if (told.has(event)) return false;
    const agents = ["stage", "run"].includes(event.kind) ? agentsAt.get(`${event.id.split(" ")[0]} ${event.at}`) : undefined;
    const failed = event.notes.filter(({ label }) => label === "Failed");
    if (failed.length > 0) for (const { turn } of agents ?? []) { const { notes } = turn; turn.notes = () => [...failed, ...notes()]; }
    return agents === undefined;
  });
  const all: (Row & { id: string })[] = [
    // At the same moment, what happened comes before the agents it started.
    ...events.map((event) => ({ id: event.id, at: event.at, event, merge: null, turn: null })),
    ...ofTickets.flatMap(({ merges }) => merges).map(({ merge, ...event }) => ({ id: event.id, at: event.at, event, merge, turn: null })),
    ...turns.map(({ turn }) => ({ id: turn.id, at: turn.agent.startedAt, event: null, merge: null, turn })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const lines = linesOf(all, group);
  const stageAt = (index: number) => (all[index]!.turn ?? all[index]!.event)!.stage;
  const drawn = [...new Set(lines.values())].map(({ endedAt, dots }) => {
    // It ends at the last row before something else happens.
    let end = dots.at(-1)!;
    while (endedAt !== null && end + 1 < all.length && Date.parse(endedAt) > Date.parse(all[end + 1]!.at)) end += 1;
    let stage: Stage | null = null;
    const stages = dots.map((index) => (stage = stageAt(index) ?? stage));
    return { dots, end: endedAt === null ? null : end, stages };
  });
  // From all of it, so that a ticket keeps its lane however much of this is shown.
  const lanes = all.map((): Pick<TimelineRow, "passing" | "ending" | "on"> => ({ passing: [], ending: [], on: null }));
  let width = 0;
  for (const { line: { dots, end, stages }, lane, from, to } of layOut(drawn, all.length, most)) {
    width = Math.max(width, lane);
    // One that is not drawn to its end still comes back to the run's line, from its last dot.
    const ends = end !== null && (to === end || to === dots.at(-1));
    let dot = dots.indexOf(from);
    for (let index = from; index <= to; index += 1) {
      const row = lanes[index]!;
      if (index > from && dots[dot + 1] === index) dot += 1;
      const at = { lane, stage: stages[dot]! };
      const last = index === to;
      if (dots[dot] === index) row.on = { ...at, before: dot === 0 ? null : { lane, stage: stages[dot - 1]! }, cut: { above: last && !ends && index < all.length - 1, below: index === from && dot > 0 } };
      if (last && ends) row.ending.push(at);
      else if (dots[dot] !== index) row.passing.push(at);
    }
  }
  const rows = all.map((row, index) => ({ ...row, ...lanes[index]! })).reverse().slice(0, limit);
  return { total: all.length, width, rows: rows.map((row): TimelineRow => (row.turn ? { ...row, turn: { ...row.turn, notes: row.turn.notes() } } : row)) };
};
