// What the reviews of one round found, each finding whole and with its answer. Older runs can have left out any part of it.
import type { Finding, Note } from "./shared.ts";

const list = (of: unknown): any[] => (Array.isArray(of) ? of : []);
const words = (of: unknown) => (typeof of === "string" ? of.trim() : "");
// A label of its own says that it blocks. Without punctuation or a dash after it, or in one that does not block, the word is the writer's.
export const withoutLabel = (summary: string, blocking: boolean) => (blocking ? summary.replace(/^blocking\s*(?:[,.:;]|[-–—](?=\s))\s*/i, "") : summary);
// What an agent did not do, which some gave as a list.
export const leftIn = (said: any): string => words(Array.isArray(said?.left) ? said.left.join("\n") : said?.left);

// A finding's answer is the one that names its words, or else the one in the same place, counted as the one who fixes is given them: what blocks first.
// The workflow itself counts places in the order of the reviewers, takes the place also where there are not as many answers, and can take one answer for two
// findings of the same words. Those of no finding are `left`. `found`: how many each reviewer gave, by its name, or null where not
// all it returned can be read. `reviews`: what each reviewer returned, in the order of the workflow.
export const answered = (reviews: { name: string; findings: unknown }[], given: unknown): { findings: Finding[]; left: Note[]; found: Map<string, number | null> } => {
  const read = reviews.flatMap(({ name, findings }) => list(findings).map((each, index) => {
    const said = typeof each === "string" ? { summary: each } : each;
    return { by: name, id: `${name} ${index}`, blocking: said?.blocking === true, summary: words(said?.summary), place: words(said?.place) };
  })).sort((a, b) => Number(b.blocking) - Number(a.blocking));
  const answers = list(given).map((each) => ({ names: words(each?.finding), isOne: typeof each?.accepted === "boolean" || words(each?.reason) !== "", accepted: each?.accepted !== false, reason: words(each?.reason) }));
  const isBlank = ({ summary, place, blocking }: { summary: string; place: string; blocking: boolean }) => summary === "" && place === "" && !blocking;
  const free = new Set(answers.keys());
  const take = (index: number | undefined) => (index !== undefined && free.delete(index) ? answers[index] : undefined);
  const named = read.map(({ summary }) => take(summary === "" ? undefined : [...free].find((index) => answers[index]!.names === summary)));
  const findings = read.flatMap(({ by: _, summary, ...each }, index): Finding[] => {
    if (isBlank({ summary, ...each })) return [];
    const answer = named[index] ?? (answers.length === read.length ? take(index) : undefined);
    return [{ ...each, text: withoutLabel(summary, each.blocking), answer: answer?.isOne ? { accepted: answer.accepted, reason: answer.reason } : null }];
  });
  const left = [...free].flatMap((index): Note[] => { const { isOne, accepted, reason } = answers[index]!; return isOne ? [{ label: accepted ? "Fixed" : "Not changed", text: reason }] : []; });
  const found = new Map(reviews.map(({ name, findings }) => { const own = read.filter(({ by }) => by === name); return [name, Array.isArray(findings) && !own.some(isBlank) ? own.length : null]; }));
  return { findings, left, found };
};
