// Logs what goes wrong with a request, and with what the server does by itself. The page asks for each thing every few seconds, so what is wrong with it is
// logged once, until it is cleared or something else is wrong with it.
import { inspect } from "node:util";
import { RunnerProblem } from "./runner/runner.ts";

const MOST_LOGGED = 100;

export type Problems = ReturnType<typeof openProblems>;
export const openProblems = (write: (line: unknown) => void = console.error) => {
  const logged = new Map<string, string>(); // The one logged longest ago first.
  const say = (error: unknown) => write(error instanceof RunnerProblem ? error.message : error);
  return {
    say, // Each time, for what nobody asks for again.
    // `error` is whatever was thrown, which may be no Error.
    log: (asked: string, error: unknown) => {
      const said = error instanceof Error ? error.message : inspect(error);
      if (logged.get(asked) === said) return;
      logged.delete(asked);
      logged.set(asked, said);
      if (logged.size > MOST_LOGGED) logged.delete(logged.keys().next().value!);
      say(error);
    },
    clear: (asked: string) => { logged.delete(asked); },
  };
};
