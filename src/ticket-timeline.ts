// What happened to one ticket, oldest first: the rows that the run's timeline has of it, with each review and its fixes as one step.
import { agentResult } from "./activity.ts";
import { answered, leftIn } from "./findings.ts";
import { groupRuns, parse, stageOfStep, type RunRow } from "./model.ts";
import { rowsOf, told, type Began, type Reads } from "./timeline.ts";
import { kindOf } from "./workspaces.ts";
import type { Round, Stage, TicketPage, TicketRow } from "./shared.ts";

const keyOf = (run: string, number: string) => `${run} round ${number}`;
// Of one run, since another attempt counts its reviews anew.
const roundOf = ({ run, name }: Began) => {
  const number = /^(?:review(?:-\w+)?|fix)\/(\d+)$/.exec(name)?.[1];
  return number === undefined ? null : { key: keyOf(run, number), run, number: Number(number) };
};
const stepOf = (from: Reads, runs: RunRow[], number: number, turns: Began[], isLast: boolean): Round => {
  const isOver = turns.every(({ agent }) => !agent.running);
  const isFix = ({ stage }: Began) => stage === "fixing";
  const run = runs.find((each) => each.run_id === turns[0]!.run)!;
  const steps = from.stepsOf(run.run_id);
  // An agent that was started anew has the name of the one before, and one result.
  const results = [...new Map(turns.map((turn) => [turn.name, isFix(turn)]))].map(([name, isFixer]) => ({ name, isFixer, said: agentResult(run, steps, name, from) }));
  const fixed = results.find(({ isFixer }) => isFixer)?.said;
  const { findings, left, found } = answered(results.filter(({ isFixer }) => !isFixer).map(({ name, said }) => ({ name, findings: said?.findings })), fixed?.answers);
  const unfixed = leftIn(fixed);
  const given = [...found.values()].includes(null) ? null : findings.length;
  const accepted = given !== null && findings.every(({ answer }) => answer !== null) ? findings.filter(({ answer }) => answer!.accepted).length : null;
  const agents = turns.map((turn) => {
    const isFixer = isFix(turn);
    const hasReported = !turn.agent.running && turns.findLast(({ name }) => name === turn.name) === turn;
    return { ...turn.agent, isFixer, found: isFixer ? given : hasReported ? (found.get(turn.name) ?? null) : null, fixed: isFixer && hasReported ? accepted : null };
  });
  const title = turns.every(isFix) ? `Fix ${number}` : turns.some(isFix) ? `Review ${number} and its fixes` : `Review ${number}`;
  const stage: Stage = !isOver && isFix(turns.at(-1)!) ? "fixing" : "review";
  const isAnswered = left.length > 0 || findings.some(({ answer }) => answer !== null);
  return {
    title, stage, agents, endedAt: isOver ? agents.map(({ endedAt }) => endedAt!).sort().at(-1)! : null, isSettled: isOver && (isAnswered || !isLast),
    findings, notes: [...left, ...(unfixed === "" ? [] : [{ label: "Left", text: unfixed }])],
  };
};

export const ticketTimeline = (from: Reads, spec: string, ticket: string): TicketPage => {
  const group = groupRuns(from.runs).find((each) => each.key === spec);
  if (!group) return { rows: [] };
  const own = rowsOf(from, group).filter((row) => (row.turn ?? row.event).ticket?.id === ticket);
  const turnsIn = Map.groupBy(own.flatMap(({ turn }) => (turn && roundOf(turn) ? [turn] : [])), (turn) => roundOf(turn)!.key);
  // What an earlier attempt left open, the next one started from.
  const attempt = group.ticketRuns.findLast((run) => kindOf(run) === "implement-ticket" && String(parse(run.input_json)?.ticket) === ticket)?.run_id;
  const last = Math.max(0, ...own.flatMap(({ turn }) => { const round = turn && roundOf(turn); return round?.run === attempt ? [round!.number] : []; }));
  return { rows: own.flatMap((row): TicketRow[] => {
    if (!row.turn) {
      // That a round began is said by the round, also where a step comes before its agents.
      const [, run, step] = /^(\S+) (.+)$/.exec(row.event.id)!;
      const began = row.event.kind === "stage" ? stageOfStep(false, step!) : null;
      const turns = began && began.round > 0 ? turnsIn.get(keyOf(run!, String(began.round))) : undefined;
      return turns?.some(({ stage }) => stage === began!.stage) ? [] : [{ ...row, round: null }];
    }
    const round = roundOf(row.turn);
    if (!round) return [{ ...row, turn: told(row.turn), round: null }];
    const turns = turnsIn.get(round.key)!;
    // It stands where its first agent began.
    return turns[0] === row.turn ? [{ id: round.key, at: row.at, event: null, merge: null, turn: null, round: stepOf(from, group.ticketRuns, round.number, turns, round.run === attempt && round.number === last) }] : [];
  }) };
};
