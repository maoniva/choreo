// Does what "Send now" does in T3 Code: moves a message that waits for a thread's next turn into the turn that runs, where the
// agent reads it after the tools it is using. T3's own command can only queue. The message is T3's before any of this, so
// whatever goes wrong here leaves it to be read in the next turn.
import { randomUUID } from "node:crypto";
import { RequestProblem, type Ask } from "./socket.ts";

// `running` is null also for a turn that is being stopped: T3 Code holds back a message that such a one no longer takes.
export type Turns = (thread: string) => { running: string | null; queued: string[] };

const TRIES = 5;
const PAUSE_MS = 2000;

// Tries for a few seconds, since a turn that only starts cannot take a message yet. `sent` is what `t3 thread send --json` said.
export const sendNow = async (thread: string, sent: string, { ask, turns }: { ask: Ask; turns: Turns }): Promise<"next turn" | "this turn"> => {
  const { delivery, runId } = JSON.parse(sent);
  if (delivery !== "queued" || typeof runId !== "string") return "next turn";
  let problem = "no turn runs";
  for (let tries = 0; tries < TRIES; tries += 1) {
    if (tries > 0) await new Promise((done) => setTimeout(done, PAUSE_MS));
    const { running, queued } = turns(thread);
    if (!queued.includes(runId)) return "next turn"; // It has begun by itself.
    if (running === null) continue;
    try {
      // `unattended`: refused where joining the turn would stop something, such as a compaction.
      await ask("orchestration.dispatchCommand", { type: "queued-message.promote-to-steer", commandId: `choreo:${randomUUID()}`, threadId: thread, queuedRunId: runId, targetRunId: running, unattended: true });
      return "this turn";
    } catch (error) {
      if (!(error instanceof RequestProblem)) throw error; // T3 Code does not run or gives no token, which waiting does not change.
      problem = error.message;
    }
  }
  throw new Error(problem);
};
