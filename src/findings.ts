// What the reviews of one round found, each finding whole and with its answer. Older runs can have left out any part of it.
import type { Finding, Note } from "./shared.ts";

const list = (of: unknown): any[] => (Array.isArray(of) ? of : []);
const words = (of: unknown) => (typeof of === "string" ? of.trim() : "");
// A label of its own says that it blocks.
export const withoutBlocking = (summary: string) => summary.replace(/^blocking\b[,.:;]?\s*/i, "");

// What the workflow gives a finding: the answer that names its words, or else the one in the same place where there are as many. Each answer is for one
// finding, and those of no finding are `left`. `reviews`: what each reviewer returned, in the order of the workflow.
export const answered = (reviews: { name: string; findings: unknown }[], given: unknown): { findings: Finding[]; left: Note[] } => {
  const found = reviews.flatMap(({ name, findings }) => list(findings).map((each, index) => {
    const said = typeof each === "string" ? { summary: each } : each;
    return { id: `${name} ${index}`, blocking: said?.blocking === true, summary: words(said?.summary), place: words(said?.place) };
  }));
  const answers = list(given).map((each) => ({ names: words(each?.finding), isOne: typeof each?.accepted === "boolean" || words(each?.reason) !== "", accepted: each?.accepted !== false, reason: words(each?.reason) }));
  const free = new Set(answers.keys());
  const take = (index: number | undefined) => (index !== undefined && free.delete(index) ? answers[index] : undefined);
  const named = found.map(({ summary }) => take(summary === "" ? undefined : [...free].find((index) => answers[index]!.names === summary)));
  const findings = found.flatMap(({ summary, ...each }, index): Finding[] => {
    if (summary === "" && each.place === "" && !each.blocking) return [];
    const answer = named[index] ?? (answers.length === found.length ? take(index) : undefined);
    return [{ ...each, text: withoutBlocking(summary), answer: answer?.isOne ? { accepted: answer.accepted, reason: answer.reason } : null }];
  });
  const left = [...free].flatMap((index): Note[] => { const { isOne, accepted, reason } = answers[index]!; return isOne ? [{ label: accepted ? "Fixed" : "Not changed", text: reason }] : []; });
  return { findings: findings.toSorted((a, b) => Number(b.blocking) - Number(a.blocking)), left };
};
