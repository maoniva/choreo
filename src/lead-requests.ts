// Takes what the owner does with the agent of a project's lead thread besides writing to it: answering its question, and stopping it.
// Both go to the thread that hears from the project, as messages do, and only for what that thread asks or does at that moment.
import { STILL_UNDERWAY, type Outcome } from "./answer.ts";
import { taking, wrong } from "./project-requests.ts";
import type { Runner } from "./runner/runner.ts";
import { answerTo, MAX_MESSAGE, type AnswerDraft, type PartAnswer, type ThreadQuestion } from "./shared.ts";
import { heardBy, type Store } from "./store.ts";

const DONE: Outcome = { status: 200 };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isDraft = (value: unknown): value is AnswerDraft =>
  isRecord(value) && typeof value.words === "string" && Array.isArray(value.picked) && value.picked.every((each) => typeof each === "string");

// What the runner gets for each part of the question, or what is wrong with it.
const answersIn = (question: ThreadQuestion, given: unknown): { answers: Record<string, PartAnswer> } | { refused: Outcome } => {
  const refused = (error: string) => ({ refused: wrong(400, error) });
  if (!isRecord(given) || !Object.values(given).every(isDraft)) return refused("The answer is not as the page gives it.");
  const drafts = new Map(Object.entries(given as Record<string, AnswerDraft>));
  if ([...drafts.keys()].some((id) => !question.parts.some((part) => part.id === id))) return refused("The question has no such part.");
  const answers: [string, PartAnswer][] = [];
  for (const part of question.parts) {
    const draft = drafts.get(part.id) ?? { picked: [], words: "" };
    if (draft.words.length > MAX_MESSAGE) return refused(`Keep the text under ${MAX_MESSAGE} characters.`);
    if (draft.picked.some((value) => !part.options.some((option) => option.value === value))) return refused("That is not one of the question's options.");
    const answer = answerTo(part, draft);
    if (answer === null) return refused("Answer each part of the question.");
    if (answer !== "skipped") answers.push([part.id, answer.is]);
  }
  return { answers: Object.fromEntries(answers) };
};

export type LeadRequests = ReturnType<typeof openLeadRequests>;
export const openLeadRequests = (store: Store, runner: Pick<Runner, "thread" | "questionState" | "respond" | "interrupt">) => {
  const underway = new Set<string>();
  const hearerOf = (id: unknown): string | Outcome => {
    const project = store.projects.byId(String(id));
    if (!project) return wrong(404, "There is no such project.");
    return project.leadThread === null ? wrong(409, "No thread hears from this project.") : heardBy(store)(project.leadThread);
  };
  const closed = (thread: string, question: string): Outcome | null => {
    const state = runner.questionState(thread, question);
    return state === "open" ? null : wrong(409, `This question ${state === "answered" ? "was already answered" : "is no longer open"}, so this was not sent.`);
  };
  return {
    answer: taking(["project", "question", "answers"], async ({ project, question: id, answers: given }): Promise<Outcome> => {
      const thread = hearerOf(project);
      if (typeof thread !== "string") return thread;
      const gone = closed(thread, String(id));
      if (gone) return gone;
      const question = runner.thread(thread)?.question;
      if (!question || question.id !== id) return wrong(409, "Another question comes before this one.");
      const read = answersIn(question, given);
      if ("refused" in read) return read.refused;
      if (underway.has(question.id)) return STILL_UNDERWAY;
      underway.add(question.id);
      try {
        const { delivery, problem } = await runner.respond(thread, question.id, read.answers);
        if (delivery === "sent") return DONE;
        if (delivery === "unsure") return wrong(502, `The answer may have arrived: ${problem}`);
        return closed(thread, question.id) ?? wrong(502, `T3 Code did not take the answer: ${problem}`);
      } finally { underway.delete(question.id); }
    }),
    // `run` is the one that the page shows. Where another one runs by now, or none, there is nothing to stop.
    stop: taking(["project", "run"], async ({ project, run }): Promise<Outcome> => {
      const thread = hearerOf(project);
      if (typeof thread !== "string") return thread;
      const goesOn = () => runner.thread(thread)?.run === run;
      if (typeof run !== "string" || !goesOn()) return DONE;
      const { delivery, problem } = await runner.interrupt(thread, run);
      if (delivery === "sent" || !goesOn()) return DONE;
      return wrong(502, `${delivery === "unsure" ? "The stop may have arrived" : "T3 Code did not stop it"}: ${problem}`);
    }),
  };
};
