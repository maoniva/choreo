import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { groupRuns, isLive, type RunRow } from "./model.ts";
import { checkChoice, checkPost, InputError, openStore } from "./store.ts";

const USAGE = `choreo post                              Post a message or a question: one JSON object on stdin.
choreo questions [<spec>]                List the questions the owner has not answered.
choreo answer <key> --choice <label> [--reason <text>]
                                         Store the answer the owner gave in chat. Sends nothing.
choreo follow <spec> --thread <thread>   Make a thread the one that hears from the spec's live run.`;
const MAX_INPUT = 1024 * 1024;
const NO_LIVE_RUN = 3;

const t3 = async () => (await import("./t3.ts")).openT3(process.env.T3_FOLDER ?? join(homedir(), ".t3/userdata"));

const stdin = async () => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_INPUT) throw new InputError("the post is larger than 1 MB; give artifacts by path");
    chunks.push(chunk);
  }
  // The parser's own message quotes the input, which can hold a secret link.
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new InputError("stdin is not one JSON object"); }
};

const post = async () => {
  const input = checkPost(await stdin());
  if (input.run !== null && (input.spec === null || input.ticket === null)) {
    const runs = (await t3()).runs();
    const run = runs.find((each) => each.run_id === input.run);
    if (!run) throw new InputError(`T3 Code has no workflow run ${input.run}`);
    const group = groupRuns(runs).find((each) => [...each.specRuns, ...each.ticketRuns, ...each.others].includes(run));
    if (group && group.project.name.toLowerCase() !== input.project) throw new InputError(`run ${input.run} belongs to ${group.project.name.toLowerCase()}, not ${input.project}`);
    if (group && !group.id.startsWith("on:")) input.spec ??= group.id;
    const ticket = JSON.parse(run.input_json ?? "{}").ticket;
    if (ticket !== undefined && group?.ticketRuns.includes(run)) input.ticket ??= String(ticket);
  }
  const made = openStore().post(input);
  console.log(`Posted ${made.kind} "${made.title}"${made.spec ? ` on spec ${made.spec}` : ""}${made.ticket ? `, ticket ${made.ticket}` : ""}${made.artifacts.length ? `, with ${made.artifacts.length} artifact${made.artifacts.length === 1 ? "" : "s"}` : ""}.`);
};

// A mistyped flag shows how the command is used.
const read = (args: string[], flags: string[]) => {
  try {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: Object.fromEntries(flags.map((flag) => [flag, { type: "string" as const }])) });
    return { values: values as Record<string, string | undefined>, positionals };
  } catch (error) { throw new InputError(`${(error as Error).message}\n${USAGE}`); }
};

const questions = (args: string[]) => {
  const { positionals: [named, ...rest] } = read(args, []);
  if (rest.length > 0) throw new InputError(USAGE);
  const spec = named?.replace(/^#/, "").toUpperCase();
  const open = openStore().posts().filter((post) => post.kind === "question" && !post.answer && (spec === undefined || post.spec === spec));
  if (open.length === 0) return console.log(`No open questions${spec ? ` on spec ${spec}` : ""}.`);
  console.log(open.map((post) => [
    `key: ${post.key}`, `where: ${[post.project, post.spec && `spec ${post.spec}`, post.ticket && `ticket ${post.ticket}`].filter(Boolean).join(", ")}`,
    `question: ${post.title}`, `options: ${post.options.map((each) => each.label).join(" | ")}`, `default: ${post.recommendation}`,
  ].join("\n")).join("\n\n"));
};

const answer = (args: string[]) => {
  const { values: { choice, reason = "" }, positionals: [key, ...rest] } = read(args, ["choice", "reason"]);
  if (!key || !choice || rest.length > 0) throw new InputError(USAGE);
  const store = openStore();
  let before = "";
  const post = store.answer(key, (now) => {
    const wrong = checkChoice(now, choice, reason);
    if (wrong) throw new InputError(`${wrong} Options: ${now.options.map((each) => each.label).join(" | ")}, or "Something else" with --reason.`);
    before = now.answer?.choice ?? "";
    return { choice, reason: reason.trim(), at: new Date().toISOString(), by: "chat", delivery: "kept", thread: null, problem: "" };
  });
  if (!post) throw new InputError(`there is no question with the key ${key}`);
  console.log(`Stored: "${choice}" on "${post.title}"${before ? `, in place of "${before}"` : ""}. The default was "${post.recommendation}".`);
};

const inputOf = (run: RunRow) => JSON.parse(run.input_json ?? "{}");

const follow = async (args: string[]) => {
  const { values: { thread }, positionals: [named, ...rest] } = read(args, ["thread"]);
  if (!named || !thread || rest.length > 0) throw new InputError(USAGE);
  const spec = named.replace(/^#/, "").toUpperCase();
  const source = await t3();
  const runs = source.runs();
  const specRuns = runs.filter((run) => /(^|-)implement-spec$/.test(run.workflow) && String(inputOf(run).spec) === spec);
  // Between two tries at a spec, the chain that runs it is what still talks.
  const last = specRuns.at(-1);
  const live = specRuns.filter(isLive).at(-1) ?? runs.find((run) => run.run_id === last?.parent_run_id && isLive(run)
    && runs.filter((each) => each.parent_run_id === run.run_id).at(-1) === last);
  if (!live) {
    console.error(`Spec ${spec} has no live run${last ? `; its last one (${last.run_id}) ${last.status}` : ""}.`);
    process.exitCode = NO_LIVE_RUN;
    return;
  }
  const notify = inputOf(live).notify;
  if (typeof notify !== "string") throw new InputError(`run ${live.run_id} tells no thread anything, so there is nothing to follow`);
  const threads = source.snapshot().thread;
  if (!threads(thread)) throw new InputError(`T3 Code has no thread ${thread}`);
  const before = openStore().follow(notify, thread);
  console.log(`Run: ${live.run_id} (${live.title})
State: ${live.status}${live.detail ? `, at ${live.detail}` : ""}
Previous thread: ${before}${threads(before) ? ` (${threads(before)!.title})` : ""}
Now heard by: ${thread} (${threads(thread)!.title})`);
};

try {
  const [command, ...args] = process.argv.slice(2);
  if (command === "post" && args.length === 0) await post();
  else if (command === "follow") await follow(args);
  else if (command === "questions") questions(args);
  else if (command === "answer") answer(args);
  else if (command === undefined || command === "--help" || command === "-h") console.log(USAGE);
  else throw new InputError(USAGE);
} catch (error) {
  console.error(error instanceof InputError ? error.message : `choreo: ${(error as Error).message}`);
  process.exitCode = 1;
}
