// Asks over the socket of T3 Code's own page for what its command cannot do, or not out of sight of other users of the machine.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RunT3 } from "./command.ts";

// The request was made and not taken. `cutOff`: nobody heard whether it was.
export class RequestProblem extends Error {
  cutOff: boolean;
  constructor(message: string, cutOff: boolean) { super(message); this.cutOff = cutOff; }
}

// Why T3 Code refused, in its own words where it has some.
const whyIn = (cause: unknown): string => {
  const said = [cause].flat().find((each: any) => each?._tag === "Fail" && typeof each.error?.message === "string") as any;
  return said ? said.error.message : JSON.stringify(cause).slice(0, 500);
};

// One request. Throws why it was refused, without the token.
const request = (origin: string, token: string, tag: string, payload: object, within: number) => new Promise<void>((done, failed) => {
  const socket = new WebSocket(`${origin.replace(/^http/, "ws")}/ws?orchestrationProtocol=2`, { headers: { authorization: `Bearer ${token}` } } as unknown as string[]);
  let asked = false;
  const end = (problem?: string, cutOff = false) => {
    clearTimeout(late);
    socket.close();
    if (problem === undefined) done(); else failed(new RequestProblem(problem, cutOff));
  };
  const late = setTimeout(() => end("T3 Code did not answer in time", asked), within);
  socket.onopen = () => { asked = true; socket.send(JSON.stringify({ _tag: "Request", id: "1", tag, payload, headers: [] })); };
  socket.onerror = () => end("the connection to T3 Code failed", asked);
  socket.onclose = () => end("T3 Code closed the connection", asked);
  socket.onmessage = ({ data }) => {
    try {
      for (const said of [JSON.parse(String(data))].flat()) {
        if (said._tag === "Exit") end(said.exit._tag === "Success" ? undefined : whyIn(said.exit.cause));
        else if (said._tag === "Defect" || said._tag === "ClientProtocolError") end(JSON.stringify(said).slice(0, 500));
      }
    } catch { end("T3 Code answered something else than expected", true); }
  };
});

const originIn = (folder: string): string => {
  try { return JSON.parse(readFileSync(join(folder, "server-runtime.json"), "utf8")).origin; } catch { throw new Error("T3 Code is not running"); }
};

export type Ask = (tag: string, payload: object) => Promise<void>;
// `label` is what T3 Code calls whoever asks, and `within` how many milliseconds it has to answer. With the usual `scope` the token can do much in T3, so it is made with the first request and not before,
// lasts two minutes and stays in memory.
export const openSocket = (folder: string, runT3: RunT3, label: string, within: number, scope: "orchestration:operate" | "orchestration:read" = "orchestration:operate"): Ask => {
  let token = "";
  return async (tag, payload) => {
    const origin = originIn(folder);
    token ||= (await runT3(["auth", "session", "issue", "--scope", scope, "--ttl", "2m", "--label", label, "--token-only"])).trim();
    await request(origin, token, tag, payload, within);
  };
};
