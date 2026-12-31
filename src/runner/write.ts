// The only way in which the page writes to T3 Code: new threads, messages to a thread, answers to its question or to a run's own, and stops.
import { randomUUID } from "node:crypto";
import { CommandProblem, openCommand } from "./command.ts";
import { lineOf, type Runner, type Sent } from "./runner.ts";
import { openSocket, RequestProblem } from "./socket.ts";
import { sendNow, type Turns } from "./steer.ts";

const STEER_MS = 10_000;
const ANSWER_MS = 30_000;
const notSent = (error: unknown, cutOff: boolean): Sent => ({ delivery: cutOff ? "unsure" : "failed", problem: lineOf(error) });

// It went well, so there is one.
const NOT_NAMED: Sent = { delivery: "unsure", problem: "T3 Code did not say which thread it started" };

type Reads = { isAsking: (thread: string) => boolean; turns: Turns };
export const openWriter = (folder: string, cli: string, { isAsking, turns }: Reads): Pick<Runner, "start" | "send" | "answer" | "respond" | "interrupt"> => {
  const runT3 = openCommand(cli);
  // `label` is what T3 Code calls whoever asks. One that was cut off while the token was made never left.
  const ask = async (label: string, tag: string, payload: object): Promise<Sent> => {
    try {
      await openSocket(folder, runT3, label, ANSWER_MS)(tag, payload);
      return { delivery: "sent", problem: "" };
    } catch (error) { return notSent(error, error instanceof RequestProblem && error.cutOff); }
  };
  const dispatch = (label: string, command: object) => ask(label, "orchestration.dispatchCommand", { commandId: `choreo:${randomUUID()}`, ...command });
  return {
    start: async (folder, message) => {
      try {
        const { threadId } = JSON.parse(await runT3(["thread", "start", "--json", folder, "-"], message).then((said) => said.trim() || "{}"));
        return typeof threadId === "string" && threadId !== "" ? { delivery: "sent", problem: "", thread: threadId } : { ...NOT_NAMED, thread: null };
      } catch (error) { return error instanceof SyntaxError ? { ...NOT_NAMED, thread: null } : { ...notSent(error, error instanceof CommandProblem && error.cutOff), thread: null }; }
    },
    send: async (thread, message) => {
      try {
        // T3 would take the message as the answer to that thread's own question.
        if (isAsking(thread)) return { delivery: "failed", problem: "its thread is waiting for an answer to a question of its own; answer that first" };
        const sent = await runT3(["thread", "send", "--json", thread, "-"], message);
        // It is delivered by now. What fails from here on only makes the agent read it later.
        sendNow(thread, sent, { ask: openSocket(folder, runT3, "Choreo, send now", STEER_MS), turns })
          .catch((error) => console.error(`A message waits for the next turn: ${lineOf(error)}`));
        return { delivery: "sent", problem: "" };
      } catch (error) { return notSent(error, error instanceof CommandProblem && error.cutOff); }
    },
    // Not with `t3 workflow signal`, which takes the answer only as an argument.
    answer: (run, wait, { choice, reason }) => ask("Choreo", "workflows.answer", { runId: run, name: wait, choice, ...(reason ? { reason } : {}) }),
    // Not with `t3 thread send`, which answers only a question with one part.
    respond: (thread, question, answers) => dispatch("Choreo, answer", { type: "runtime-request.respond", threadId: thread, requestId: question, answers }),
    // `holdQueue` as T3's own stop button has it: it also ends work in the background, and a message that waits begins no new run.
    interrupt: (thread, run) => dispatch("Choreo, stop", { type: "run.interrupt", threadId: thread, runId: run, holdQueue: true }),
  };
};
