// PROTOTYPE for issue #70, never to be merged. What the details of a ticket need beyond what Choreo gives today: the findings of each
// review round with their place and what the implementer answered, and the timeline's rows of one ticket. All of it is in T3 Code's
// workflow steps already. Choreo leaves out `place`, and shows findings and answers apart.
import { agentResult, type From } from "./activity.ts";
import { groupRuns, isLive, modelOf, parse, type Sources } from "./model.ts";
import type { Finding, ReviewRound, TicketDetails } from "./shared.ts";
import { timeline } from "./timeline.ts";
import { kindOf } from "./workspaces.ts";

export const ticketDetails = (from: From & Pick<Sources, "thread">, spec: string, ticket: string): TicketDetails => {
  const group = groupRuns(from.runs).find((each) => each.key === spec);
  const rows = timeline(from, spec, 5000).rows.filter((row) => (row.turn ?? row.event)!.ticket?.id === ticket);
  const run = group?.ticketRuns.filter((each) => kindOf(each) === "implement-ticket" && String(parse(each.input_json)?.ticket) === ticket).at(-1);
  if (!run) return { rounds: [], rows };
  const steps = from.stepsOf(run.run_id);
  const numbers = [...new Set(steps.flatMap((step) => /^review-\w+\/(\d+)$/.exec(step.name)?.[1] ?? []))].map(Number);
  const rounds = numbers.map((round): ReviewRound => {
    const reviews = steps.filter((step) => step.kind === "agent" && new RegExp(`^review-\\w+/${round}$`).test(step.name));
    const fix = steps.find((step) => step.name === `fix/${round}`);
    const fixing = fix !== undefined && fix.status === "running" && isLive(run);
    const answers: any[] = agentResult(run, steps, `fix/${round}`, from)?.answers ?? [];
    const found = reviews.flatMap((step) => ((agentResult(run, steps, step.name, from)?.findings ?? []) as any[]).map((each) => ({ each, thread: step.thread_id })));
    const findings = found.map(({ each, thread }, index): Finding => {
      // As the workflow itself matches them.
      const answer = answers.find((given) => String(given.finding).trim() === String(each.summary).trim()) ?? answers[index];
      return {
        id: `${round}-${index}`, round, blocking: each.blocking === true, place: String(each.place ?? ""), text: String(each.summary), thread,
        state: answer ? (answer.accepted === false ? "declined" : "fixed") : fixing ? "fixing" : "open", answer: String(answer?.reason ?? ""),
      };
    });
    const last = reviews.map((step) => step.ended_at).sort().at(-1) ?? null;
    return {
      round, startedAt: reviews[0]!.started_at, endedAt: reviews.some((step) => step.status === "running") ? null : last,
      reviewers: reviews.map((step) => ({ thread: step.thread_id, model: modelOf(step.name, step.thread_id ? from.thread(step.thread_id)?.model : null), running: step.status === "running" })),
      fix: fix ? { thread: fix.thread_id, startedAt: fix.started_at, endedAt: fixing ? null : fix.ended_at } : null, findings,
    };
  });
  return { rounds, rows };
};
