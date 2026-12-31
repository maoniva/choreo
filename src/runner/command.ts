// Runs T3 Code's own command.
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

// `cutOff`: it was stopped on its way, so it may have done what it was asked.
export class CommandProblem extends Error {
  cutOff: boolean;
  constructor(message: string, cutOff: boolean) { super(message); this.cutOff = cutOff; }
}
export type RunT3 = (args: string[], input?: string) => Promise<string>;

export const t3Cli = () => process.env.T3_CLI ?? join(homedir(), ".local/bin/t3");
// The thread whose agent started this process, which T3 Code says in the environment of all that its agents run.
export const callingThread = (): string | null => process.env.T3CODE_THREAD_ID?.trim() || null;
const run = promisify(execFile);

// Not the error's own message, which is all of the command's arguments.
const saidBy = ({ stderr, killed, code, signal }: { stderr?: string; killed?: boolean; code?: unknown; signal?: string | null }): string => {
  if (stderr?.trim()) return stderr.trim().split("\n").at(-1)!.slice(0, 300);
  if (killed) return "T3 Code did not answer in time";
  return signal ? `T3 Code's command was stopped (${signal})` : `T3 Code's command failed (${code})`;
};

// Other users of the machine can see the arguments, so what the owner writes goes in as `input`. It always ends within its time,
// since nothing can be sent again before.
export const openCommand = (cli: string): RunT3 => async (args, input = "") => {
  try {
    const command = run(cli, args, { timeout: 60_000, killSignal: "SIGKILL" });
    command.child.stdin?.on("error", () => {}).end(input); // One that ends without reading it says why by itself.
    return (await command).stdout;
  } catch (error) { throw new CommandProblem(saidBy(error as object), Boolean((error as { signal?: string | null }).signal)); }
};
