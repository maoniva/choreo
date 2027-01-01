// How much of Claude's limits is used, as T3 Code last heard it. Of what its command says only this leaves here: the rest has the accounts' emails and plans.
import type { RunT3 } from "./command.ts";
import { lineOf, RunnerProblem } from "./runner.ts";
import { openSocket } from "./socket.ts";
import type { Usage, UsageWindow } from "../shared.ts";

const EVERY_MS = 5 * 60_000;
const REFRESH_MS = 20_000;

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
// `instance` is what T3 Code calls that Claude, which its account's id ends with.
const usageIn = (said: string): { usage: Usage; instance: string } | null => {
  let accounts: any;
  try { accounts = JSON.parse(said)?.accounts; } catch { throw notUnderstood(); }
  if (!Array.isArray(accounts)) throw notUnderstood();
  const account = accounts.find((each) => each?.driver === "claudeAgent" && Array.isArray(each.limits?.windows));
  if (!account) return null;
  const { checkedAt, windows } = account.limits;
  return { usage: { checkedAt: timeIn(checkedAt), week: windowIn(windows, "seven_day"), fable: windowIn(windows, "seven_day_fable") }, instance: String(account.id).split(":").at(-1)! };
};

// Gives what was read last, and only the first time waits for it. What is five minutes old is read again meanwhile, for whoever asks next.
// With `now` it is read again at once and waited for.
// T3 Code itself asks Claude again only while an app of its own is open, so it is told to once its numbers are that old too.
export const openUsage = (folder: string, runT3: RunT3) => {
  const cached = async () => usageIn(await runT3(["usage", "limits"]));
  const fresh = async (): Promise<Usage | null> => {
    const known = await cached();
    if (!known || Date.now() - Date.parse(known.usage.checkedAt) < EVERY_MS) return known?.usage ?? null;
    try { await openSocket(folder, runT3, "Choreo, usage", REFRESH_MS, "orchestration:read")("server.refreshProviders", { instanceId: known.instance }); }
    catch { return known.usage; } // The old numbers are still worth showing, and the page says how old they are.
    return (await cached())?.usage ?? null;
  };
  const read = async () => {
    try { return await fresh(); } catch (error) { throw new RunnerProblem(`The Claude usage could not be read: ${lineOf(error)}`); }
  };
  let last: Promise<Usage | null> | null = null;
  let begunAt = 0;
  let reading: Promise<Usage | null> | null = null;
  return (now = false): Promise<Usage | null> => {
    if (!reading && (now || !last || Date.now() - begunAt >= EVERY_MS)) {
      begunAt = Date.now();
      const next = read();
      const done = () => { last = next; reading = null; };
      reading = next;
      next.then(done, done);
      last ??= next;
    }
    return (now ? reading : null) ?? last!;
  };
};
