// What Choreo knows of the runner that its threads run on. T3 Code is the only one, and only this folder knows its
// database, folder, tools and attachments. Runs and steps come as T3's own rows.
import type { Question, RunRow, StepRow, ThreadRow } from "../model.ts";
import type { Turns } from "./steer.ts";
import type { Part, Row } from "./thread.ts";

// The runner cannot be read. Its message says why, for the owner, and never quotes what the runner holds.
export class RunnerProblem extends Error {}

// Runs and steps as they are now. Each step is read once, when it is first asked for.
export type Snapshot = {
  runs: RunRow[];
  stepsOf: (run: string) => StepRow[];
  thread: (id: string) => ThreadRow | undefined;
  turns: Turns; // As they are when asked, not at the time of the snapshot.
  question: Runner["question"];
  result: (run: string, step: string) => any; // What a step returned.
  asked: (run: string, wait: string) => string; // What a question asked, also once it is answered.
};
export type ReadThread = {
  title: string; model: string | null; running: boolean; asking: boolean;
  version: string; // Another one once the rows may differ.
  rows: () => Row[];
  parts: (item: string) => Part[] | null; // What one step put in and out, or null where the thread has no such step.
};
export type Check = { name: string; problem: string | null };

// Each read throws a RunnerProblem while the runner cannot be read, and works again as soon as it can.
export type Runner = {
  environmentId: () => string; // For links to a thread. Empty while it is not known.
  runs: () => RunRow[];
  snapshot: () => Snapshot;
  question: (run: string, wait: string) => Question | null; // As it stands now, or null once it is answered.
  // Whether a thread is the board's: an agent of a workflow, one that hears from a run, or what either of these started.
  isShown: (thread: string, hearers: Set<string>) => boolean;
  thread: (id: string) => ReadThread | null;
  check: () => Check[]; // Whether each thing that Choreo reads can be read, without reading any of it.
};
