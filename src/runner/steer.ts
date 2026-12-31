// Does what "Send now" does in T3 Code: moves a message that waits for a thread's next turn into the turn that runs, where the
// agent reads it after the tools it is using. T3's own command can only queue. The message is T3's before any of this, so
// whatever goes wrong here leaves it to be read in the next turn.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { t3Folder } from "./t3.ts";

type Run = (args: string[]) => Promise<string>;
export type Turns = (thread: string) => { running: string | null; queued: string[] };

const TRIES = 5;
const PAUSE_MS = 2000;
const ANSWER_MS = 10_000;

// One command over the socket T3's own page uses. Throws why it was refused, without the token.
const dispatch = (origin: string, token: string, command: object) => new Promise<void>((done, failed) => {
  const socket = new WebSocket(`${origin.replace(/^http/, "ws")}/ws?orchestrationProtocol=2`, { headers: { authorization: `Bearer ${token}` } } as unknown as string[]);
  const end = (problem?: string) => {
    clearTimeout(late);
    socket.close();
    if (problem === undefined) done(); else failed(new Error(problem));
  };
  const late = setTimeout(() => end("T3 Code did not answer"), ANSWER_MS);
  socket.onopen = () => socket.send(JSON.stringify({ _tag: "Request", id: "1", tag: "orchestration.dispatchCommand", payload: command, headers: [] }));
  socket.onerror = () => end("the connection to T3 Code failed");
  socket.onclose = () => end("T3 Code closed the connection");
  socket.onmessage = ({ data }) => {
    try {
      for (const said of [JSON.parse(String(data))].flat()) {
        if (said._tag === "Exit") end(said.exit._tag === "Success" ? undefined : JSON.stringify(said.exit.cause).slice(0, 500));
        else if (said._tag === "Defect" || said._tag === "ClientProtocolError") end(JSON.stringify(said).slice(0, 500));
      }
    } catch { end("T3 Code answered something else than expected"); }
  };
});

// Tries for a few seconds, since a turn that only starts cannot take a message yet. `sent` is what `t3 thread send --json` said.
export const sendNow = async (thread: string, sent: string, { run, turns, folder = t3Folder() }: { run: Run; turns: Turns; folder?: string }): Promise<"next turn" | "this turn"> => {
  const { delivery, runId } = JSON.parse(sent);
  if (delivery !== "queued" || typeof runId !== "string") return "next turn";
  let token = "";
  let problem = "no turn runs";
  for (let tries = 0; tries < TRIES; tries += 1) {
    if (tries > 0) await new Promise((done) => setTimeout(done, PAUSE_MS));
    const { running, queued } = turns(thread);
    if (!queued.includes(runId)) return "next turn"; // It has begun by itself.
    if (running === null) continue;
    // It can do much in T3, so it is only made when needed, lasts two minutes and stays in memory.
    token ||= (await run(["auth", "session", "issue", "--scope", "orchestration:operate", "--ttl", "2m", "--label", "Choreo, send now", "--token-only"])).trim();
    const { origin } = JSON.parse(readFileSync(`${folder}/server-runtime.json`, "utf8"));
    try {
      // `unattended`: refused where joining the turn would stop something, such as a compaction.
      await dispatch(origin, token, { type: "queued-message.promote-to-steer", commandId: `choreo:${randomUUID()}`, threadId: thread, queuedRunId: runId, targetRunId: running, unattended: true });
      return "this turn";
    } catch (error) { problem = (error as Error).message; }
  }
  throw new Error(problem);
};
