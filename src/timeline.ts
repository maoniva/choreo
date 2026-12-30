// A spec's run as a graph, newest first: what happened to it on one line, and each agent on a line of its own
// that leaves that one where it starts and comes back to it where it ends.
import { answerNotes, agentResult, findingNotes, groupActivity, note, type From, type Note, type SpecActivity } from "./activity.ts";
import { agentsOf, groupRuns, isLive, kindOf, parse, roleOf, stageOfStep, type Agent, type Group, type RunRow, type Sources, type Stage, type StepRow } from "./model.ts";

// Lane 0 is the run's own line, so agents have those from 1 up.
export type Lane = { lane: number; stage: Stage | null };
// What an agent did from one start to its end. The same thread can work more than once.
export type Turn = { id: string; ticket: { id: string; label: string } | null; stage: Stage | null; agent: Agent; notes: Note[] };
export type TimelineRow = {
  id: string; at: string;
  passing: Lane[]; // From the row below to the row above.
  ending: Lane[]; // From the row below, or from this row's own dot, back to the run's line.
  starting: Lane | null;
} & ({ event: SpecActivity; turn: null } | { event: null; turn: Turn });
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
    : /-(ticket)$/.test(run.workflow) ? (stageOfStep(kindOf(run) === "merge-ticket", name)?.stage ?? null) : null;

const turnsOf = (run: RunRow, group: Group, from: Reads): Began[] => {
  const live = isLive(run);
  const steps = from.stepsOf(run.run_id);
  const id = String(parse(run.input_json)?.ticket ?? "");
  const ticket = group.ticketRuns.includes(run) ? { id, label: group.project.label(id) } : null;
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
      agent: { role: roleOf(name), cloud: false, running, threadId: step.thread_id, url: null, model: null, startedAt: step.started_at, endedAt, lastActivity: null, asking: false },
    });
  }
  for (const turn of turns.values()) {
    const thread = from.thread(turn.agent.threadId!);
    turn.agent.model = thread?.model ?? null;
    if (turn.agent.running) turn.agent.asking = thread?.asking ?? false;
  }
  // A cloud session is one agent for as long as its ticket is built.
  const cloud = agentsOf([run], { ...from, question: () => null, heardBy: (thread) => thread, issue: () => undefined, pr: () => undefined }).filter((each) => each.cloud);
  return [...turns.values(), ...cloud.map((agent): Began => ({
    id: `agent ${run.run_id} ${agent.url}`, ticket, stage: "building", notes: () => reported(run, steps, "implement", from), agent,
  }))];
};

export const timeline = (from: Reads, spec: string, limit: number): TimelinePage => {
  const group = groupRuns(from.runs).find((each) => each.key === spec);
  if (!group) return { total: 0, width: 0, rows: [] };
  const all = [
    // At the same moment, what happened comes before the agents it started.
    ...groupActivity(from, group, null).map((event) => ({ id: event.id, at: event.at, event, turn: null })),
    ...[...group.specRuns, ...group.ticketRuns, ...group.others].flatMap((run) => turnsOf(run, group, from)).map((turn) => ({ id: turn.id, at: turn.agent.startedAt, event: null, turn })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  // From the oldest on, so that an agent keeps its lane however much of this is shown.
  let open: (Lane & { endedAt: string | null })[] = [];
  let width = 0;
  const lanes = all.map((row, index) => {
    const before = open;
    let starting: (typeof open)[number] | null = null;
    if (row.turn) {
      let lane = 1;
      while (before.some((each) => each.lane === lane)) lane += 1;
      width = Math.max(width, lane);
      starting = { lane, stage: row.turn.stage, endedAt: row.turn.agent.endedAt };
    }
    const next = all[index + 1];
    const ends = (each: (typeof open)[number]) => each.endedAt !== null && (!next || Date.parse(each.endedAt) <= Date.parse(next.at));
    const here = starting ? [...before, starting] : before;
    open = here.filter((each) => !ends(each));
    const plain = ({ lane, stage }: Lane): Lane => ({ lane, stage });
    return { passing: before.filter((each) => !ends(each)).map(plain), ending: here.filter(ends).map(plain), starting: starting && plain(starting) };
  });
  const rows = all.map((row, index) => ({ ...row, ...lanes[index]! })).reverse().slice(0, limit);
  return { total: all.length, width, rows: rows.map((row): TimelineRow => (row.turn ? { ...row, event: null, turn: { ...row.turn, notes: row.turn.notes() } } : row)) };
};
