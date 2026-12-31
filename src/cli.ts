import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chainAt, groupRuns, isLive, kindOf, projectOf, type RunRow } from "./model.ts";
import { checkAttachment, checkChoice, checkPost, InputError, openStore, type Post, type PostInput } from "./store.ts";

const USAGE = `choreo post                              Post a message or a question: one JSON object on stdin.
choreo attach                            Put files or links on a ticket or a spec: one JSON object on stdin.
choreo questions [<spec>]                List the questions the owner has not answered.
choreo answer <key> --choice <label> [--reason <text>]
                                         Store the answer the owner gave in chat. Sends nothing.
choreo follow <spec> --thread <thread>   Make a thread the one that hears from the spec's live run.
                                         <spec> is 12 or AVH-12, or notebook/12 or choreo/12 where both have that number.

The JSON of post, for a message. Fields marked ? can be left out; an unknown field is refused.
  key         Your name for it. Posting the same key again replaces the earlier post.
  project     "notebook", "choreo" or "ecos"
  kind        "message"
  title       One line
  text?       Markdown, shown without raw HTML
  links?      [{"label", "url"}]. Only the owner can open Choreo, so a secret install link may go here.
  artifacts?  [{"path", "caption"?}], absolute paths; at most 12 files of 50 MB. They are copied at once.
              HTML must hold all it needs, since it cannot load anything.
  spec?, ticket?, run?, from?
              Strings: spec and ticket numbers, a workflow run's id, and who writes. A run or a ticket
              alone finds its spec; a question that a chain of specs waits for before its first finds
              that first spec. One of the three is needed.

The JSON of post, for a question. Put anything else in a message beside it, with the same run and from,
and with the spec if that is a chain's first, which has not started.
  key, project, spec?, ticket?, run?, from?    As above
  kind            "question"
  title           The whole question, at most 1000 characters
  options         [{"label", "description"?}], at least two. The page adds "Something else" itself.
  recommendation  The label of one option. The work goes on with it, unless there is a "waits".
  why             Why you recommend it
  waits?          {"run", "wait"}: the run that stands still until this is answered, and its wait, as in
                  \`t3 workflow questions\`. The spec says it needs the owner until then.
Every answer from the page goes to the thread that hears from the run, also when it is the recommendation.
Three or more questions posted in a row with the same from and run show as one card, and come back answered in
one message, so post those of an interview together.
That thread signals the run of a "waits".

The JSON of attach: files or links on a ticket or a spec, which are no message.
  key, project, spec?, ticket?, run?, from?    As above; one of spec, ticket and run is needed
  title?      One line
  links?, artifacts?    As above; at least one link or file`;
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

// Fills in the spec and the ticket from the run or, for a ticket alone, from the runs that built it.
const place = async (input: PostInput) => {
  const id = input.run ?? input.waits?.run ?? null;
  if (input.spec !== null && (input.ticket !== null || id === null)) return;
  if (id === null && input.ticket === null) return;
  const runs = (await t3()).runs();
  const groups = groupRuns(runs);
  if (id === null) {
    const built = groups.filter((each) => each.project.name.toLowerCase() === input.project && !each.id.startsWith("on:")
      && each.ticketRuns.some((run) => String(inputOf(run).ticket) === input.ticket));
    input.spec = built.at(-1)?.id ?? null;
    return;
  }
  const named = runs.find((each) => each.run_id === id);
  if (!named) throw new InputError(`T3 Code has no workflow run ${id}`);
  // A chain asks about the spec it ran last or, before its first, the one that comes next.
  const chain = kindOf(named) === "implement-specs" ? chainAt(named, runs) : null;
  const run = chain?.last ?? named;
  const group = groups.find((each) => [...each.specRuns, ...each.ticketRuns, ...each.others].includes(run));
  const project = (chain ? projectOf(named) : group?.project)?.name.toLowerCase();
  if (project && project !== input.project) throw new InputError(`run ${id} belongs to ${project}, not ${input.project}`);
  // Until it starts, the board opens that spec only for a question. Anything else has to name it.
  if (chain?.next !== undefined && input.waits) input.spec ??= chain.next;
  if (group) input.spec ??= group.id;
  if (group?.ticketRuns.includes(run)) input.ticket ??= String(inputOf(run).ticket);
};

const post = async () => {
  const input = checkPost(await stdin());
  await place(input);
  if (input.spec === null) throw new InputError('no spec was found for this, and a post without one is shown nowhere; name it in "spec"');
  const made = openStore().post(input);
  console.log(`Posted ${made.kind} "${made.title}"${placeOf(made)}${filesOf(made)}.`);
};
const attach = async () => {
  const input = checkAttachment(await stdin());
  await place(input);
  if (input.spec === null) throw new InputError('no spec was found for this; name it in "spec"');
  const made = openStore().post(input);
  const count = made.artifacts.length + made.links.length;
  console.log(`Attached ${count} artifact${count === 1 ? "" : "s"}${placeOf(made)}.`);
};
const placeOf = (made: Post) => `${made.spec ? ` on spec ${made.spec}` : ""}${made.ticket ? `, ticket ${made.ticket}` : ""}`;
const filesOf = (made: Post) => (made.artifacts.length ? `, with ${made.artifacts.length} artifact${made.artifacts.length === 1 ? "" : "s"}` : "");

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
    return { choice, reason: reason.trim(), at: new Date().toISOString(), by: "chat" };
  });
  if (!post) throw new InputError(`there is no question with the key ${key}`);
  console.log(`Stored: "${choice}" on "${post.title}"${before ? `, in place of "${before}"` : ""}. The default was "${post.recommendation}".`);
};

const inputOf = (run: RunRow) => JSON.parse(run.input_json ?? "{}");

const follow = async (args: string[]) => {
  const { values: { thread }, positionals: [named, ...rest] } = read(args, ["thread"]);
  if (!named || !thread || rest.length > 0) throw new InputError(USAGE);
  // Two projects on GitHub can have a spec of the same number.
  const [, project, id] = /^(?:(notebook|choreo|ecos)\/)?#?(.+)$/i.exec(named)!;
  const spec = id!.toUpperCase();
  const source = await t3();
  const runs = source.runs();
  const specRuns = runs.filter((run) => /(^|-)implement-spec$/.test(run.workflow) && String(inputOf(run).spec) === spec && (!project || projectOf(run).name.toLowerCase() === project.toLowerCase()));
  const projects = [...new Set(specRuns.map((run) => projectOf(run).name.toLowerCase()))];
  if (projects.length > 1) throw new InputError(`spec ${spec} is in more than one project: name it as ${projects.map((each) => `${each}/${spec}`).join(" or ")}`);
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
  else if (command === "attach" && args.length === 0) await attach();
  else if (command === "follow") await follow(args);
  else if (command === "questions") questions(args);
  else if (command === "answer") answer(args);
  else if (command === undefined || command === "--help" || command === "-h") console.log(USAGE);
  else throw new InputError(USAGE);
} catch (error) {
  console.error(error instanceof InputError ? error.message : `choreo: ${(error as Error).message}`);
  process.exitCode = 1;
}
