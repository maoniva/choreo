// Answers a workflow's question through T3's own command: the one thing this app writes to T3 Code.
import { execFile } from "node:child_process";
import type { IncomingHttpHeaders } from "node:http";
import { homedir } from "node:os";
import { promisify } from "node:util";
import type { Question } from "./model.ts";

const T3_CLI = process.env.T3_CLI ?? `${homedir()}/.local/bin/t3`;
const MAX_REASON = 4000;
const run = promisify(execFile);
const sending = new Set<string>();

// Another website can make a browser send a request here, but not with this page's origin and a JSON body.
export const sameOrigin = (headers: IncomingHttpHeaders): boolean => {
  const { origin, host } = headers;
  const site = headers["sec-fetch-site"];
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) return false;
  return (site === undefined || site === "same-origin") && /^application\/json\s*(;|$)/i.test(headers["content-type"] ?? "");
};

type Outcome = { status: number; error?: string };
export const answer = async (body: string, question: (run: string, wait: string) => Question | null): Promise<Outcome> => {
  let input: any;
  try { input = JSON.parse(body); } catch { return { status: 400, error: "The answer is not JSON." }; }
  const { run: id, wait, choice, reason = "" } = input ?? {};
  if (![id, wait, choice, reason].every((each) => typeof each === "string")) return { status: 400, error: "The answer needs a run, a wait and a choice." };
  if (reason.length > MAX_REASON) return { status: 400, error: `Keep the text under ${MAX_REASON} characters.` };
  const asked = question(id, wait);
  if (!asked) return { status: 409, error: "This question is no longer open." };
  const chosen = asked.choices.find((each) => each.value === choice);
  if (!chosen) return { status: 400, error: "That is not one of the question's options." };
  if (chosen.requireReason && reason.trim() === "") return { status: 400, error: "Write your answer in the text field." };
  const key = `${id} ${wait}`;
  if (sending.has(key)) return { status: 409, error: "This answer is already being sent." };
  sending.add(key);
  try {
    const value = JSON.stringify({ choice, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    await run(T3_CLI, ["workflow", "signal", "--run", id, "--wait", wait, value], { timeout: 30_000 });
    return { status: 200 };
  } catch (error) {
    const said = String((error as { stderr?: string }).stderr || (error as Error).message).trim().split("\n").at(-1)!.slice(0, 300);
    return { status: 502, error: `T3 Code did not take the answer: ${said}` };
  } finally { sending.delete(key); }
};
