// All that is written to T3 Code: messages to a thread, and answers to a run's own question.
import { CommandProblem, openCommand } from "./command.ts";
import type { Runner } from "./runner.ts";
import { openSocket } from "./socket.ts";
import { sendNow, type Turns } from "./steer.ts";

type Reads = { isAsking: (thread: string) => boolean; turns: Turns };
export const openWriter = (folder: string, cli: string, { isAsking, turns }: Reads): Pick<Runner, "send" | "answer"> => {
  const runT3 = openCommand(cli);
  return {
    send: async (thread, message) => {
      try {
        // T3 would take the message as the answer to that thread's own question.
        if (isAsking(thread)) return { delivery: "failed", problem: "its thread is waiting for an answer to a question of its own; answer that first" };
        const sent = await runT3(["thread", "send", "--json", thread, "-"], message);
        // It is delivered by now. What fails from here on only makes the agent read it later.
        sendNow(thread, sent, { ask: openSocket(folder, runT3, "Choreo, send now"), turns })
          .catch((error: Error) => console.error(`A message waits for the next turn: ${error.message.split("\n")[0]}`));
        return { delivery: "sent", problem: "" };
      } catch (error) {
        return { delivery: error instanceof CommandProblem && error.cutOff ? "unsure" : "failed", problem: (error as Error).message };
      }
    },
    // Not with `t3 workflow signal`, which takes the answer only as an argument.
    answer: (run, wait, { choice, reason }) => openSocket(folder, runT3, "Choreo")("workflows.answer", { runId: run, name: wait, choice, ...(reason ? { reason } : {}) }),
  };
};
