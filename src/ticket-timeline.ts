// What happened to one ticket, oldest first: the rows that the run's timeline has of it, with each review and its fixes as one step.
import { groupRuns } from "./model.ts";
import { rowsOf, told, type Began, type Reads } from "./timeline.ts";
import type { Round, Stage, TicketPage, TicketRow } from "./shared.ts";

// Of one run, since another attempt counts its reviews anew.
const roundOf = ({ run, name }: Began) => {
  const number = /^(?:review(?:-\w+)?|fix)\/(\d+)$/.exec(name)?.[1];
  return number === undefined ? null : { key: `${run} round ${number}`, run, number: Number(number) };
};
const FOUND = ["Blocking", "Suggestion"];
const stepOf = (number: number, turns: Began[], isLast: boolean): Round => {
  const all = turns.map(told);
  const notes = all.flatMap((turn) => turn.notes);
  const findings = FOUND.flatMap((label) => notes.filter((note) => note.label === label));
  const agents = all.map(({ agent }) => agent);
  const isOver = agents.every(({ running }) => !running);
  const isFix = ({ stage }: Began) => stage === "fixing";
  const title = turns.every(isFix) ? `Fix ${number}` : turns.some(isFix) ? `Review ${number} and its fixes` : `Review ${number}`;
  const stage: Stage = !isOver && isFix(turns.at(-1)!) ? "fixing" : "review";
  const isAnswered = notes.some(({ label }) => label === "Fixed" || label === "Not changed");
  return {
    title, stage, agents, endedAt: isOver ? agents.map(({ endedAt }) => endedAt!).sort().at(-1)! : null, isSettled: isOver && (isAnswered || !isLast),
    notes: [...findings, ...notes.filter((note) => !findings.includes(note))],
  };
};

export const ticketTimeline = (from: Reads, spec: string, ticket: string): TicketPage => {
  const group = groupRuns(from.runs).find((each) => each.key === spec);
  if (!group) return { rows: [] };
  const own = rowsOf(from, group).filter((row) => (row.turn ?? row.event).ticket?.id === ticket);
  const turnsIn = Map.groupBy(own.flatMap(({ turn }) => (turn && roundOf(turn) ? [turn] : [])), (turn) => roundOf(turn)!.key);
  const last = new Map<string, number>(); // The last round of each run.
  for (const { turn } of own) { const round = turn && roundOf(turn); if (round) last.set(round.run, Math.max(last.get(round.run) ?? 0, round.number)); }
  return { rows: own.flatMap((row): TicketRow[] => {
    if (!row.turn) return [{ ...row, round: null }];
    const round = roundOf(row.turn);
    if (!round) return [{ ...row, turn: told(row.turn), round: null }];
    const turns = turnsIn.get(round.key)!;
    // It stands where its first agent began.
    return turns[0] === row.turn ? [{ id: round.key, at: row.at, event: null, merge: null, turn: null, round: stepOf(round.number, turns, last.get(round.run) === round.number) }] : [];
  }) };
};
