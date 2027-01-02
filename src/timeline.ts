// A spec's run as a graph, oldest first: the run on one line, and each ticket on a line of its own that leaves that one
// when work on it starts and comes back to it when it lands. What an agent's row says is not said twice.
import { AGAIN, answerNotes, agentResult, findingNotes, groupActivity, note, type From } from "./activity.ts";
import { leftIn } from "./findings.ts";
import { layOut } from "./lanes.ts";
import { mergesOf } from "./merges.ts";
import { cloudUrl, FINAL_FIX, finalFixReviewIn, groupRuns, isLive, modelOf, parse, roleOf, stageOfStep, type Group, type RunRow, type Sources, type StepRow } from "./model.ts";
import { kindOf } from "./workspaces.ts";
import type { Merge, Note, SpecActivity, Stage, TimelinePage, TimelineRow, Turn } from "./shared.ts";

export type Reads = From & Pick<Sources, "thread">;
// `run` and `name`: of its step, without what it was asked on.
export type Began = Omit<Turn, "notes"> & { run: string; name: string; notes: () => Note[] };

const reported = (run: RunRow, steps: StepRow[], name: string, from: From): Note[] => {
  const said = agentResult(run, steps, name, from);
  const list = (of: unknown) => (Array.isArray(of) ? of : []);
  return [...findingNotes(list(said?.findings)), ...answerNotes(list(said?.answers)), ...note(leftIn(said), "Left"), ...(said?.healthy === false ? note(said.concern, "Off track") : [])];
};
const stageOfAgent = (run: RunRow, name: string): Stage | null =>
  /^(final-review|follow-up-review)/.test(name) || finalFixReviewIn(name) ? "review" : FINAL_FIX.test(name) || /^(follow-up-fix|ios-fix)/.test(name) ? "fixing"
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
  const role = (name: string) => (attempt > 1 && name === "implement" ? `${roleOf(name)} again` : roleOf(name));
  const turns = new Map<string, Began>();
  for (const step of steps) {
    if (step.kind !== "agent" || step.thread_id === null) continue;
    // Asked to go on, given an answer, or once the Mac is there, it is still at the same.
    const name = step.name.replace(AGAIN, "");
    const key = `${run.run_id} ${name} ${step.thread_id}`;
    const running = live && step.status === "running";
    const endedAt = running ? null : (step.ended_at ?? run.ended_at ?? step.started_at);
    const known = turns.get(key);
    if (known) { known.agent.running = running; known.agent.endedAt = endedAt; continue; }
    turns.set(key, {
      run: run.run_id, name, id: `agent ${key}`, ticket, stage: stageOfAgent(run, name), notes: () => reported(run, steps, name, from),
      agent: { role: role(name), cloud: false, running, threadId: step.thread_id, url: null, model: modelOf(name, null), startedAt: step.started_at, endedAt, lastActivity: null, asking: false },
    });
  }
  for (const turn of turns.values()) {
    const thread = from.thread(turn.agent.threadId!);
    turn.agent.model = thread?.model ?? turn.agent.model;
    if (turn.agent.running) turn.agent.asking = thread?.asking ?? false;
  }
  return [...turns.values(), ...cloudTurnsOf(run, steps).map(({ name, ...agent }): Began => ({
    run: run.run_id, name, id: `agent ${run.run_id} ${name} ${agent.url}`, ticket, stage: stageOfAgent(run, name), notes: () => reported(run, steps, name, from),
    agent: { ...agent, role: role(name), cloud: true, threadId: null, model: null, lastActivity: null, asking: false },
  }))];
};

export type Row = { id: string; at: string } & ({ event: SpecActivity; merge: Merge | null; turn: null } | { event: null; merge: null; turn: Began });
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

// All that happened, without the lines, oldest first.
export const rowsOf = (from: Reads, group: Group): Row[] => {
  const turns = [...group.specRuns, ...group.ticketRuns, ...group.others].flatMap((run) => turnsOf(run, group, from));
  // A stage that starts with an agent is that agent's line, which then also says which checks had failed.
  const agentsAt = Map.groupBy(turns, ({ run, agent }) => `${run} ${agent.startedAt}`);
  const happened = groupActivity(from, group);
  const ofTickets = [...Map.groupBy(happened.filter(({ ticket }) => ticket !== null), ({ ticket }) => ticket!.id).values()]
    .map((events) => mergesOf(events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))));
  const merged = new Set(ofTickets.flatMap(({ told }) => told));
  const events = happened.filter((event) => {
    if (merged.has(event)) return false;
    const agents = ["stage", "run"].includes(event.kind) ? agentsAt.get(`${event.id.split(" ")[0]} ${event.at}`) : undefined;
    const failed = event.notes.filter(({ label }) => label === "Failed");
    if (failed.length > 0) for (const turn of agents ?? []) { const { notes } = turn; turn.notes = () => [...failed, ...notes()]; }
    return agents === undefined;
  });
  const plain = (event: SpecActivity) => ({ id: event.id, at: event.at, event, merge: null, turn: null });
  return [
    // At the same moment, what happened comes before the agents it started, and a stop after the one that it stopped.
    ...events.filter(({ kind }) => kind !== "stopped").map(plain),
    ...ofTickets.flatMap(({ merges }) => merges).map(({ merge, ...event }) => ({ id: event.id, at: event.at, event, merge, turn: null })),
    ...turns.map((turn) => ({ id: turn.id, at: turn.agent.startedAt, event: null, merge: null, turn })),
    ...events.filter(({ kind }) => kind === "stopped").map(plain),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
};
export const told = ({ run: _, name: __, notes, ...turn }: Began): Turn => ({ ...turn, notes: notes() });

export const timeline = (from: Reads, spec: string, limit: number, most = Infinity): TimelinePage => {
  const group = groupRuns(from.runs).find((each) => each.key === spec);
  if (!group) return { total: 0, width: 0, rows: [] };
  const all = rowsOf(from, group);
  const lines = linesOf(all, group);
  const stageAt = (index: number) => (all[index]!.turn ?? all[index]!.event)!.stage;
  const ticketAt = (index: number) => (all[index]!.turn ?? all[index]!.event)!.ticket!.id;
  const drawn = [...new Set(lines.values())].map(({ endedAt, dots }) => {
    // It ends at the last row before something else happens.
    let end = dots.at(-1)!;
    while (endedAt !== null && end + 1 < all.length && Date.parse(endedAt) > Date.parse(all[end + 1]!.at)) end += 1;
    let stage: Stage | null = null;
    const stages = dots.map((index) => (stage = stageAt(index) ?? stage));
    return { ticket: ticketAt(dots[0]!), dots, end: endedAt === null ? null : end, stages };
  });
  // From all of it, so that a ticket keeps its lane however much of this is shown.
  const lanes = all.map((): Pick<TimelineRow, "passing" | "ending" | "on"> => ({ passing: [], ending: [], on: null }));
  let width = 0;
  for (const { line: { ticket, dots, end, stages }, lane, from, to } of layOut(drawn, all.length, most)) {
    width = Math.max(width, lane);
    // One that is not drawn to its end still comes back to the run's line, from its last dot.
    const ends = end !== null && (to === end || to === dots.at(-1));
    let dot = dots.indexOf(from);
    for (let index = from; index <= to; index += 1) {
      const row = lanes[index]!;
      if (index > from && dots[dot + 1] === index) dot += 1;
      const at = { lane, ticket, stage: stages[dot]! };
      const last = index === to;
      if (dots[dot] === index) row.on = { ...at, before: dot === 0 ? null : { lane, ticket, stage: stages[dot - 1]! }, cut: { before: index === from && dot > 0, after: last && !ends && index < all.length - 1 } };
      if (last && ends) row.ending.push(at);
      else if (dots[dot] !== index) row.passing.push(at);
    }
  }
  const rows = all.map((row, index) => ({ ...row, ...lanes[index]! })).slice(-limit);
  return { total: all.length, width, rows: rows.map((row): TimelineRow => (row.turn ? { ...row, turn: told(row.turn) } : row)) };
};
