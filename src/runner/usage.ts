// How much of Claude's limits is used, as T3 Code last heard it. Of what its command says only this leaves here: the rest has the accounts' emails and plans.
import type { RunT3 } from "./command.ts";
import { lineOf, RunnerProblem } from "./runner.ts";
import type { Usage, UsageWindow } from "../shared.ts";

const EVERY_MS = 5 * 60_000;

// Quotes nothing of what was read.
const notUnderstood = () => new Error("what T3 Code says of it could not be understood");
const timeIn = (said: unknown): string => {
  const at = typeof said === "string" ? Date.parse(said) : NaN;
  if (Number.isNaN(at)) throw notUnderstood();
  return new Date(at).toISOString();
};
const windowIn = (windows: any[], id: string): UsageWindow | null => {
  const { usedPercent: used, resetsAt, windowDurationMins: minutes } = windows.find((each) => each?.id === id) ?? {};
  if (used == null || resetsAt == null || minutes == null) return null;
  if (!Number.isFinite(used) || !Number.isFinite(minutes) || minutes <= 0) throw notUnderstood();
  return { used: Math.min(100, Math.max(0, used)), resetsAt: timeIn(resetsAt), minutes };
};
const usageIn = (said: string): Usage | null => {
  let accounts: any;
  try { accounts = JSON.parse(said)?.accounts; } catch { throw notUnderstood(); }
  if (!Array.isArray(accounts)) throw notUnderstood();
  const limits = accounts.find((each) => each?.driver === "claudeAgent" && Array.isArray(each.limits?.windows))?.limits;
  return limits ? { checkedAt: timeIn(limits.checkedAt), week: windowIn(limits.windows, "seven_day"), fable: windowIn(limits.windows, "seven_day_fable") } : null;
};

// Gives what was read last, and only the first time waits for it. What is five minutes old is read again meanwhile, for whoever asks next.
export const openUsage = (runT3: RunT3) => {
  const read = async () => {
    try { return usageIn(await runT3(["usage", "limits"])); } catch (error) { throw new RunnerProblem(`The Claude usage could not be read: ${lineOf(error)}`); }
  };
  let last: Promise<Usage | null> | null = null;
  let begunAt = 0;
  let isReading = false;
  return (): Promise<Usage | null> => {
    if (last && (isReading || Date.now() - begunAt < EVERY_MS)) return last;
    begunAt = Date.now();
    isReading = true;
    const next = read();
    const done = () => { last = next; isReading = false; };
    next.then(done, done);
    return (last ??= next);
  };
};
