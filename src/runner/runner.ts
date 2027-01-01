// What Choreo knows of the runner that its threads run on. T3 Code is the only one, and only this folder knows its
// database, folder, command, socket, tools and attachments. Runs and steps come as T3's own rows.
import type { RunRow, StepRow, ThreadRow } from "../model.ts";
import type { Doing, Part, PartAnswer, Question, Row, ThreadQuestion, Usage } from "../shared.ts";

// The runner cannot be read. Its message says why, for the owner, and never quotes what the runner holds.
export class RunnerProblem extends Error {}
// What the page and the log say of an error.
export const lineOf = (error: unknown) => String((error as Error | null)?.message ?? error).split("\n")[0]!.slice(0, 300);

// Runs and steps as they are now. Each step is read once, when it is first asked for.
export type Snapshot = {
  runs: RunRow[];
  stepsOf: (run: string) => StepRow[];
  thread: (id: string) => ThreadRow | undefined;
  question: Runner["question"];
  result: (run: string, step: string) => any; // What a step returned.
  asked: (run: string, wait: string) => string; // What a question asked, also once it is answered.
};
export type ReadThread = {
  title: string; model: string | null; running: boolean; asking: boolean;
  run: string | null; // The one that goes on.
  question: ThreadQuestion | null; // The oldest that waits for an answer which can be given here.
  version: string; // Another one once the rows may differ.
  rows: () => Row[];
  parts: (item: string) => Part[] | null; // What one step put in and out, or null where the thread has no such step.
};
// How a message went. `unsure`: nobody heard whether it arrived.
export type Sent = { delivery: "sent" | "failed" | "unsure"; problem: string };
export type Check = { name: string; problem: string | null };

// Each read throws a RunnerProblem while the runner cannot be read, and works again as soon as it can. What is written is in no
// command's arguments, where other users of the machine could see it.
export type Runner = {
  environmentId: () => string; // For links to a thread. Empty while it is not known.
  runs: () => RunRow[];
  snapshot: () => Snapshot;
  question: (run: string, wait: string) => Question | null; // As it stands now, or null once it is answered.
  // Whether a thread is the board's: an agent of a workflow, one of `hearers`, or what either of these started. Once it is found to be, that is
  // remembered, and `hearers` is not asked for again.
  isShown: (thread: string, hearers: () => Set<string>) => boolean;
  thread: (id: string) => ReadThread | null;
  doing: (thread: string) => Doing | null; // Null where there is no such thread.
  // Gives a thread a message, which its agent reads as soon as it can, also in the middle of a turn. What T3 Code holds back goes before it. Never throws.
  send: (thread: string, message: string) => Promise<Sent>;
  // Starts a thread in a folder, without a worktree and with the model that is set for it. `thread` is null where none is known to have begun. Never throws.
  start: (folder: string, message: string) => Promise<Sent & { thread: string | null }>;
  // The oldest thread since then that begins with a message with these words in it, and that message.
  started: (words: string, since: string) => { thread: string; said: string } | null;
  answer: (run: string, wait: string, answer: { choice: string; reason: string }) => Promise<Sent>; // To a run's own question. Never throws.
  // Whether a question of a thread's agent still waits for its answer. One that is not known is closed.
  questionState: (thread: string, question: string) => "open" | "answered" | "closed";
  // Answers such a question, with what each of its parts gets, by the part's id. Never throws.
  respond: (thread: string, question: string, answers: Record<string, PartAnswer>) => Promise<Sent>;
  interrupt: (thread: string, run: string) => Promise<Sent>; // Stops a run and what it started, and holds the messages that wait until the next one is sent. Never throws.
  // How much of Claude's limits is used, or null where none are known. It is read only when this is asked, and at most every five minutes, or at once with `now`.
  usage: (now?: boolean) => Promise<Usage | null>;
  check: () => Check[]; // Whether each thing that Choreo reads can be read, without reading any of it.
};
