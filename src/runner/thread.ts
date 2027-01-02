// Turns what T3 Code keeps of a thread into the rows that Choreo shows, by T3 Code's own rules for what to fold and to group
// (its session-logic.ts, MessagesTimeline.logic.ts and work-log/presentation.ts). Left out is what no workflow's thread has: an attempt that
// another took the place of. An item's output is not in a row, since most are never opened: `partsOf` gives it.
import { t3Tool } from "./t3-tools.ts";
import { addressIn, LINK_TO, type Icon, type Part, type Row, type Step, type Subagent } from "../shared.ts";

export type Item = { id: string; type: string; status: string; runId: string | null; startedAt: string | null; completedAt: string | null; updatedAt: string; title: string | null; [more: string]: any };
export type Run = { id: string; status: string; startedAt: string | null; completedAt: string | null };
type Kept = Row extends infer Each ? (Each extends Row ? Omit<Each, "in"> : never) : never;

export const ACTIVE = new Set(["preparing", "starting", "running", "waiting"]);
export const activeRun = (runs: Run[]): Run | null => runs.findLast((run) => ACTIVE.has(run.status)) ?? null;
const LIVE = new Set(["pending", "running", "waiting"]);
const TOOLS = new Set(["command_execution", "file_change", "file_search", "web_search", "dynamic_tool", "thread_created", "user_input_request", "approval_request"]);
const CARDS = new Set(["fork", "handoff", "run_interrupt_request", "run_interrupt_result", "secret_request", "link_request", "subagent"]);
const LASTING_CARDS = new Set(["fork", "secret_request", "link_request"]);
const LABEL_LENGTH = 300;

const record = (value: unknown): Record<string, any> => (value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {});
const words = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const flat = (text: string) => text.trim().replace(/\s+/g, " ").slice(0, LABEL_LENGTH);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
const startOf = (item: Item) => item.startedAt ?? item.updatedAt;

export const lasted = (from: string | null | undefined, to: string | null | undefined): string | null => {
  const ms = Date.parse(to ?? "") - Date.parse(from ?? "");
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  if (ms < 10_000) return `${Math.round(ms / 100) / 10}s`;
  const all = Math.round(ms / 1000);
  const [hours, minutes, seconds] = [Math.floor(all / 3600), Math.floor((all % 3600) / 60), all % 60];
  return [hours && `${hours}h`, minutes && `${minutes}m`, seconds && `${seconds}s`].filter(Boolean).join(" ");
};

// --- What one item is

const isSteer = (item: Item) => item.type === "user_message" && /steer$/.test(String(item.inputIntent));
const isTool = (item: Item) => TOOLS.has(item.type) || item.type === "reasoning";
const isWork = (item: Item) => !CARDS.has(item.type) && !["user_message", "assistant_message", "proposed_plan"].includes(item.type) && !isPage(item);
const isPage = (item: Item) => item.type === "dynamic_tool" && item.status === "completed" && /^mcp__t3[-_]?code.*__html_render$/.test(String(item.toolName));
const startsAnswer = (item: Item) => (item.type === "user_message" && !isSteer(item)) || item.type === "notification";
// Nothing else goes into a group with these.
const isAlone = (item: Item) => ["compaction", "system_notice", "notification", "todo_list"].includes(item.type) || (item.type === "error" && item.status === "failed") || Boolean(item.questionAnswer);
const isRootFailure = (item: Item) => item.type === "error" && item.status === "failed" && !item.parentItemId;

const FAILS = /file not found|no files found|enoent|no such file|command not found|exit(?:ed)? with exit code\s+[1-9]\d*|exit code\s*[:\s]\s*[1-9]\d*\b/i;
const failed = (item: Item): boolean => {
  if (item.status === "failed") return true;
  if (item.type === "dynamic_tool") return t3Tool(item.toolName, item.input) !== null && record(item.output).isError === true;
  if (item.type !== "command_execution") return false;
  if (typeof item.exitCode === "number") return item.exitCode !== 0; // It says more than any text.
  return item.outputIndicatesFailure === true || FAILS.test(words(item.output).slice(0, 32_768));
};
// A tool that neither failed nor finished says nothing, unless it runs now or was stopped.
const shows = (item: Item, live: boolean): boolean => {
  if (item.type === "reasoning") return words(item.text) !== "";
  return !isTool(item) || failed(item) || item.status === "completed" || ["cancelled", "interrupted"].includes(item.status) || (live && LIVE.has(item.status));
};

const PATHS = ["path", "filePath", "file_path", "relativePath", "filename", "fileName"];
const pathIn = (input: unknown) => PATHS.map((key) => words(record(input)[key])).find(Boolean) ?? "";
const within = (path: string, folder: string | null) => (folder && path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path);
const first = (input: Record<string, any>, keys: string[]) => keys.map((key) => words(input[key])).find(Boolean) ?? "";
const searched = (input: unknown) => {
  const from = record(input);
  const query = first(from, ["pattern", "query", "regex", "grep"]);
  const glob = first(from, ["glob", "include"]);
  const folder = first(from, ["path", "directory", "cwd", "root"]).split("/").findLast((part) => part && part !== ".");
  const what = query || (glob && `files ${glob}`);
  return what || folder ? ["Searched", what, folder && `in ${folder}`].filter(Boolean).join(" ") : "";
};

const plainCommand = (command: string) => /^(?:\/\S*\/)?(?:ba|z)?sh -l?c (['"])([^]*)\1$/.exec(command.trim())?.[2] ?? command.trim();
// The program a command is about, past what only prepares it.
export const programOf = (command: string): string | null => {
  for (const part of plainCommand(command).split(/&&|\|\||[;\n|]/)) {
    const program = part.trim().replace(/^(?:(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)|sudo|env|exec|nohup|time|command|timeout(?:\s+-\S+)*\s+\S+)\s+)+/, "").split(/\s/)[0]!;
    if (/^[\w@./+-]+$/.test(program) && !["cd", "set", "export", "source", "."].includes(program)) return program.split("/").at(-1)!;
  }
  return null;
};

type Kind = "read" | "edit" | "command" | "thread" | "browser" | "device" | "code" | "web" | "other" | "update" | `t3 ${string}`;
const kindOf = (item: Item): Kind => {
  if (item.type === "thread_created") return "thread";
  const t3 = item.type === "dynamic_tool" ? t3Tool(item.toolName, item.input) : null;
  if (t3) return t3.kind === "browser" || t3.kind === "device" ? t3.kind : `t3 ${t3.kind}`;
  if (item.viewedImagePath) return "read";
  if (item.type === "command_execution") return "command";
  if (item.type === "file_change") return "edit";
  if (item.type === "file_search") return "code";
  if (item.type === "web_search") return "web";
  if (item.type !== "dynamic_tool") return isTool(item) ? "other" : "update";
  const name = /__|[./]/.test(String(item.toolName ?? "")) ? "" : String(item.toolName ?? "").replace(/[_\s-]/g, "").toLowerCase();
  if (["find", "grep", "glob", "rg", "ls"].includes(name)) return "code";
  if (["read", "readfile"].includes(name)) return "read";
  return ["terminal", "bash", "shell"].includes(name) ? "command" : "other";
};
const ICONS: Record<string, Icon> = { read: "read", edit: "edit", command: "command", thread: "t3", browser: "browser", device: "device", code: "search", web: "web" };
const iconOfKind = (kind: Kind): Icon | undefined => (/^t3 .*(-prs?|pr-guides?)$/.test(kind) ? "pull" : kind.startsWith("t3 ") ? "t3" : ICONS[kind]);
const iconOf = (item: Item): Icon => {
  if (item.type === "reasoning") return "thought";
  if (item.type === "todo_list") return "list";
  if (item.type === "user_input_request" || item.type === "approval_request") return "question";
  if (item.type === "system_notice" || item.type === "error") return "alert";
  if (item.type === "notification") return item.outcome === "failed" ? "alert" : ({ command: "command", monitor: "read", system: "t3" } as Record<string, Icon>)[record(item.source).kind] ?? "agent";
  return iconOfKind(kindOf(item)) ?? (isTool(item) ? "tool" : "check");
};

const isWords = (item: Item) => !(["command", "read", "edit", "code", "web"] as Kind[]).includes(kindOf(item));

const t3Label = (item: Item): string => {
  const tool = item.type === "dynamic_tool" ? t3Tool(item.toolName, item.input) : null;
  if (!tool) return "";
  const act = tool.act.toLowerCase();
  const verb = failed(item) ? `Failed to ${act}` : item.status === "completed" ? tool.done : LIVE.has(item.status) ? tool.doing : `Stopped ${tool.doing.toLowerCase()}`;
  return `${verb} ${tool.what}`;
};
const providerError = (item: Item): string => {
  const limit = record(item.failure).class === "usage_limit";
  if (!item.retry) return limit ? "Usage limit reached" : words(item.title) || "Provider error";
  const { attempt, maxAttempts } = item.retry;
  const progress = maxAttempts === null ? String(attempt) : `${attempt}/${maxAttempts}`;
  if (item.status === "running") return `Retrying provider (${progress})`;
  if (item.status === "completed") return `Provider recovered (${progress} retries)`;
  return item.status === "failed" ? `${limit ? "Usage limit reached" : "Provider error"} after ${progress} retries` : `Provider retry stopped (${progress})`;
};

export const labelOf = (item: Item, folder: string | null): string => {
  const title = words(item.title);
  switch (item.type) {
    case "reasoning": return flat(words(item.text)) || "Thought";
    case "command_execution": return plainCommand(words(item.input)).slice(0, LABEL_LENGTH) || title || "Ran a command";
    case "file_change": { const paths = pathsOf(item).map((path) => within(path, folder)); return paths.length > 1 ? `${paths[0]} +${paths.length - 1} more` : paths[0] ?? (title || "Changed a file"); }
    case "file_search": return searched(item) || title || "Searched files";
    case "web_search": return flat((item.patterns ?? []).join(", ")) || title || "Searched the web";
    case "thread_created": return "Created thread";
    case "system_notice": return flat(words(item.message));
    case "notification": return flat(words(item.summary)) || "Notification";
    case "error": return providerError(item);
    case "approval_request": return flat(words(item.prompt)) || title || "Approval requested";
    case "user_input_request": return title || (item.questionAnswer ? "Answered questions" : "Input requested");
    case "todo_list": {
      const steps: any[] = item.steps ?? [];
      const now = steps.find((step) => step.status === "running") ?? steps.find((step) => step.status === "pending");
      return `Tasks ${steps.filter((step) => step.status === "completed").length}/${steps.length}${now ? ` · ${flat(words(now.text))}` : ""}`;
    }
    case "dynamic_tool": {
      const own = t3Label(item);
      if (own) return own;
      if (item.toolName === "Skill" && words(record(item.input).skill)) return `Skill: ${words(record(item.input).skill)}`;
      const kind = kindOf(item);
      if (kind === "code") return searched(item.input) || capital(title || "Searched files");
      if (kind === "read") { const path = pathIn(item.input) || words(item.viewedImagePath); return path ? `Read ${within(path, folder)}` : "Read file"; }
      return flat(capital(title || String(item.toolName ?? "Tool call")));
    }
    default: return flat(capital(title || item.type.replaceAll("_", " ")));
  }
};
const liveLabel = (item: Item, folder: string | null): string => {
  if (item.type !== "command_execution") return labelOf(item, folder);
  const verb = failed(item) ? "Failed" : ["cancelled", "interrupted"].includes(item.status) ? "Stopped" : "Running";
  return `${verb} ${programOf(words(item.input)) ?? "command"}`;
};
// The first sentence of a thought, or its heading, without Markdown but for its links. Their addresses are put aside meanwhile, as they count for
// nothing where it is cut, and two signs that no text has stand around the words of each.
const LINK = new RegExp(String.raw`!?\[([^\]]*)\]\((?:${LINK_TO}|([^)]*))\)`, "g");
// The address in what is between the brackets of a link that is not written as it should be, without a sign that would end it too early for the page.
const looseAddress = (to: string) => {
  const inner = to.trim();
  const address = inner.startsWith("<") ? inner.slice(1).trim().split(/[\s>]/)[0]! : inner.split(/\s/)[0]!;
  return address.replace(/[()]/g, (sign) => (sign === "(" ? "%28" : "%29"));
};
const [OPENS, CLOSES] = ["\uE000", "\uE001"];
export const thoughtLine = (text: string): string => {
  const addresses: string[] = [];
  const marked = text.replace(/[\uE000\uE001]/g, "").replace(LINK, (_, said: string, to: string | undefined, loose = "") => { addresses.push(to === undefined ? looseAddress(loose) : addressIn(to)); return `${OPENS}${said}${CLOSES}`; });
  const heading = /^\s*\*\*([^*\r\n]+)\*\*[ \t]*\r?(?:\n|$)/.exec(marked)?.[1];
  const plain = (heading ?? marked).replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+\.)[ \t]+/gm, "").replace(/`+|\*\*|~~/g, "").replace(/\s+/g, " ").trim();
  const end = heading === undefined ? /[.?!]["'”’)]?\uE001?["'”’)]?(?=\s)/.exec(plain) : null;
  let at = 0;
  return (end ? plain.slice(0, end.index + end[0].length) : plain).slice(0, LABEL_LENGTH)
    .replace(/\uE000([^\uE001]*)\uE001?/g, (_, said: string) => { const to = addresses[at++]; return said && to ? `[${said}](${to})` : said; });
};

const pathsOf = (item: Item): string[] => (Array.isArray(item.changes) && item.changes.length > 0 ? item.changes.map((change: any) => String(change.path)) : [words(item.fileName)]).filter(Boolean);
const SAYS: Record<string, (count: number) => string> = {
  read: (count) => `Read ${plural(count, "file")}`, edit: (count) => `Changed ${plural(count, "file")}`, command: (count) => `Ran ${plural(count, "command")}`,
  thread: (count) => `Created ${plural(count, "thread")}`, device: (count) => `Used device controls ${plural(count, "time")}`, browser: (count) => `Used browser ${plural(count, "time")}`,
  web: (count) => `Searched the web ${plural(count, "time")}`, code: (count) => `Searched code ${plural(count, "time")}`, other: (count) => `Used ${plural(count, "tool")}`, update: (count) => `Received ${plural(count, "update")}`,
  "t3 link-pr": (count) => `Linked ${plural(count, "pull request")}`, "t3 unlink-pr": (count) => `Unlinked ${plural(count, "pull request")}`,
};
const listed = (parts: string[]) => (parts.length < 3 ? parts.join(" and ") : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`);
// "Ran 4 commands and changed 2 files": the two kinds that say most, and how many others there were.
export const summaryOf = (items: Item[]): string => {
  const tools = items.filter((item) => item.type !== "reasoning");
  if (tools.length === 0) return items.length === 1 ? "Thought" : `Thought (×${items.length})`;
  const kinds = new Map<Kind, Item[]>();
  const sources = new Set<string>();
  let sourced = 0;
  for (const item of tools) {
    const kind = kindOf(item);
    const source = words(record(item.toolSource).name);
    if (source && !kind.startsWith("t3 ")) { sources.add(source); sourced += 1; }
    else kinds.set(kind, [...(kinds.get(kind) ?? []), item]);
  }
  const said = [...kinds].map(([kind, of], index) => {
    const tool = kind.startsWith("t3 ") ? t3Tool(of[0]!.toolName, of[0]!.input)! : null;
    const count = kind === "edit" ? new Set(of.flatMap((item) => pathsOf(item))).size || of.length : of.length;
    const label = SAYS[kind]?.(count) ?? (of.length === 1 ? t3Label(of[0]!) : `${tool!.done} ${tool!.what} ${of.length} times`);
    const weight = kind === "command" || kind === "edit" || kind === "thread" ? 0 : kind === "other" || kind === "update" ? 2 : tool && !/^(Get|List|Read|Check|Search|Wait|Ask|Preview|Render)/.test(tool.act) ? 0 : 1;
    return { index, label, weight, count: of.length };
  });
  const told = said.toSorted((a, b) => a.weight - b.weight || a.index - b.index).slice(0, 2).sort((a, b) => a.index - b.index);
  const labels = told.map(({ label }) => label);
  if (sources.size > 0) labels.unshift(`Used ${listed([...sources])}`);
  const others = tools.length - sourced - told.reduce((sum, { count }) => sum + count, 0);
  if (others > 0) labels.push(`Performed ${plural(others, "other action")}`);
  return listed(labels.map((label, index) => (index === 0 ? label : label.charAt(0).toLowerCase() + label.slice(1))));
};
const groupIcon = (items: Item[]): Icon => {
  const tools = items.filter((item) => item.type !== "reasoning");
  if (tools.length === 0) return "thought";
  const icons = new Set(tools.map((item) => iconOfKind(kindOf(item)) ?? "tool"));
  return icons.size === 1 ? [...icons][0]! : "mixed";
};

const tokens = (count: number) => (count >= 1_000_000 ? `${(count / 1_000_000).toFixed(1)}M` : count >= 1000 ? `${Math.round(count / 1000)}k` : String(count));
const compacted = (item: Item) => {
  if (item.status === "failed") return "Context compaction failed";
  if (["cancelled", "interrupted"].includes(item.status)) return "Context compaction stopped";
  if (LIVE.has(item.status)) return "Compacting context";
  return item.beforeTokenCount === undefined || item.afterTokenCount === undefined ? "Context compacted" : `Context compacted ${tokens(item.beforeTokenCount)} → ${tokens(item.afterTokenCount)} tokens`;
};

// --- The rows of a thread

type Picture = (source: string) => string | null;
const IMAGE = /!\[[^\]\n]*\]\(<?([^\s()<>]+(?:\([^\s()]*\)[^\s()<>]*)*)>?(?:\s+"[^"\n]*")?\)/g;
export const picturesIn = (text: string, picture: Picture): Record<string, string> =>
  Object.fromEntries([...text.matchAll(IMAGE)].flatMap(([, source]) => { const id = picture(source!); return id ? [[source!, id]] : []; }));

// `held`: the messages that wait and begin no turn by themselves. T3 Code has no item of one before its turn begins.
type About = { runs: Run[]; held: Item[]; folder: string | null; picture: Picture; attachment: (id: string) => string | null };
export const rowsOf = (all: Item[], { runs, held, folder, picture, attachment }: About): Row[] => {
  const runOf = new Map(runs.map((run) => [run.id, run]));
  const answers = new Set(all.flatMap((item) => (item.questionAnswer ? [`async-answer:${item.questionAnswer.requestId}`] : [])));
  const delegated = new Set(all.flatMap((item) => (item.type === "subagent" && item.origin === "app_owned" ? [String(item.subagentId)] : [])));
  const seen = all.filter((item) => {
    const run = item.runId === null ? undefined : runOf.get(item.runId)?.status;
    if (run === "rolled_back" || item.type === "checkpoint" || (item.type === "command_execution" && item.input === "Preparing workspace")) return false;
    if (item.type === "user_message") return !(item.inputIntent === "queued_turn" && (item.status === "pending" || run === "cancelled")) && !answers.has(item.messageId);
    // The card of the subagent that it started says it already.
    if (item.type === "dynamic_tool" && t3Tool(item.toolName, item.input)?.kind === "delegate" && !failed(item)) return !delegated.has(String(record(record(item.output).structuredContent).taskId));
    return true;
  });
  // A thought ends where something else begins.
  const items = seen.map((item, index) => (item.type === "reasoning" && index < seen.length - 1 && LIVE.has(item.status) ? { ...item, status: "completed" } : item));

  const unsettled = activeRun(runs);
  const latest = runs.findLast((run) => run.status !== "queued" && run.status !== "cancelled") ?? null;
  const working = unsettled !== null;
  const asked = items.findLastIndex(startsAnswer);
  const active = new Set<string>(unsettled ? [unsettled.id] : []);
  if (working) for (const item of items.slice(asked + 1)) if (item.type !== "user_message" && item.runId) active.add(item.runId);

  const lastWords = new Map<string, string>();
  const limited = new Set<string>(), broken = new Set<string>(), interrupted = new Set<string>();
  // What belongs to no run belongs to the message before it.
  const ownRun = new Map<string, string>();
  let before = "";
  for (const item of items) {
    if (item.type === "user_message") before = item.runId ?? `without:${item.id}`;
    const run = item.runId ?? before;
    ownRun.set(item.id, run);
    if (item.type === "assistant_message") lastWords.set(run, item.id);
    if (isRootFailure(item)) (record(item.failure).class === "usage_limit" ? limited : broken).add(run);
    if (item.type === "run_interrupt_request" || item.type === "run_interrupt_result") interrupted.add(run);
  }
  if (latest?.status === "failed" && !limited.has(latest.id)) broken.add(latest.id);

  // --- Folds: once a run is done, what it did on the way to its last message goes under one row.
  type Part = { items: Item[]; steer: Item | null; anchor: string };
  type Turn = { parts: Part[]; from: string | null };
  const turns = new Map<string, Turn>();
  let begins: { at: string; anchor: string } | null = null;
  for (const [index, item] of items.entries()) {
    if (startsAnswer(item)) { const next = items[index + 1]; begins = next ? { at: startOf(item), anchor: next.id } : null; continue; }
    const run = ownRun.get(item.id)!;
    if (isSteer(item)) {
      const turn = turns.get(run);
      if (!turn) continue;
      if (turn.parts.at(-1)!.items.length === 0) turn.parts.pop(); // Two in a row part it once.
      turn.parts.push({ items: [], steer: item, anchor: "" });
      continue;
    }
    const folds = item.type === "assistant_message" || item.type === "subagent" || LASTING_CARDS.has(item.type) || (isWork(item) && item.type !== "system_notice");
    if (!folds) continue;
    let turn = turns.get(run);
    if (!turn) { turns.set(run, (turn = { parts: [{ items: [], steer: null, anchor: begins?.anchor ?? item.id }], from: begins?.at ?? null })); begins = null; }
    const part = turn.parts.at(-1)!;
    if (part.items.length === 0 && part.anchor === "") part.anchor = item.id;
    part.items.push(item);
  }
  // A row that opens to nothing would only be in the way.
  const hasRow = (item: Item) => (item.type === "assistant_message" ? words(item.text) !== "" || (item.attachments ?? []).length > 0 : shows(item, false));
  const foldBefore = new Map<string, Kept>();
  const foldOf = new Map<string, string>();
  const latestEnd = (of: Item[]) => of.map((item) => (item.type === "assistant_message" ? item.updatedAt : startOf(item))).reduce((last, at) => (at > last ? at : last), "");
  for (const [run, { parts, from }] of turns) {
    const own = parts.flatMap((part) => part.items);
    if (own.length === 0 || active.has(run) || broken.has(run) || limited.has(run) || interrupted.has(run) || own.some((item) => item.type === "assistant_message" && item.streaming)) continue;
    const ending = lastWords.has(run) ? own.findIndex((item) => item.id === lastWords.get(run)) : own.length;
    const hidden = new Set(own.filter((item, index) => {
      if (index === ending || item.type === "compaction" || item.type === "notification" || item.questionAnswer || LASTING_CARDS.has(item.type)) return false;
      if (item.type === "subagent" && LIVE.has(item.status)) return false;
      return index < ending || (isWork(item) && !LIVE.has(item.status) && !failed(item));
    }).map((item) => item.id));
    for (const [index, part] of parts.entries()) {
      const under = part.items.filter((item) => hidden.has(item.id));
      if (!under.some(hasRow)) continue;
      const id = `fold:${run}:${index}`;
      const whole = latest?.id === run ? lasted(latest.startedAt, latest.completedAt) : null;
      const time = index === 0 ? whole ?? lasted(from ?? startOf(own[0]!), latestEnd(own)) : lasted(startOf(part.steer!), latestEnd(part.items));
      const stopped = index === 0 && latest?.id === run && latest.status === "interrupted";
      const label = stopped ? (time ? `Stopped after ${time}` : "Stopped") : [index === 0 ? "Worked" : "Continued", time && `for ${time}`].filter(Boolean).join(" ");
      if (part.anchor) foldBefore.set(part.anchor, { kind: "fold", id, at: from ?? startOf(own[0]!), label });
      for (const item of under) foldOf.set(item.id, id);
    }
  }

  // --- Rows
  const stepOf = (item: Item, label = labelOf(item, folder)): Step => ({
    id: item.id, at: startOf(item), label, isWords: isWords(item), icon: iconOf(item), failed: failed(item) && item.type !== "error", running: LIVE.has(item.status) && item.runId !== null && active.has(item.runId),
    opens: !["system_notice", "thread_created"].includes(item.type) && !(item.type === "notification" && !words(item.detail)),
  });
  const isLive = (item: Item) => working && LIVE.has(item.status) && ownRun.get(item.id) === unsettled!.id;
  const groupOf = (of: Item[], live: boolean): Kept => {
    const now = of.findLast((item) => LIVE.has(item.status)) ?? of.at(-1)!;
    const thought = live ? thoughtLine(words(of.findLast((item) => item.type === "reasoning")?.text)) : "";
    const label = !live ? summaryOf(of) : now.type === "reasoning" ? "Thinking" : liveLabel(now, folder);
    const lastTool = of.findLast(isTool);
    return { kind: "group", id: `group:${of[0]!.id}`, at: startOf(of[0]!), label, isWords: !live || isWords(now), icon: live ? iconOf(now) : groupIcon(of), failed: lastTool !== undefined && failed(lastTool), live, thought, steps: of.map((item) => stepOf(item)) };
  };

  // What the agent is at now: the tools at the very end, as one row that says the newest.
  const tail: Item[] = [];
  if (working) for (let index = items.length - 1; index > asked; index -= 1) {
    const item = items[index]!;
    if (!isWork(item) || isAlone(item) || !active.has(ownRun.get(item.id)!) || foldOf.has(item.id)) break;
    tail.unshift(item);
  }
  const tailShown = tail.filter((item) => shows(item, true));
  const newest = tailShown.at(-1);
  const isStuck = newest !== undefined && !tailShown.some((item) => LIVE.has(item.status)) && failed(newest);
  const inTail = new Set(tail.map((item) => item.id));

  const rows: Row[] = [];
  const push = (row: Kept, under: string | null = null) => { rows.push({ ...row, in: under } as Row); };
  const pushMessage = (item: Item, under: string | null, isHeld = false) => {
    const text = String(item.text ?? item.markdown ?? "");
    const attached = (item.attachments ?? []).flatMap((each: any) => { const id = each?.type === "image" ? attachment(String(each.id)) : null; return id ? [{ id, name: String(each.name ?? "Picture") }] : []; });
    if (text.trim() === "" && attached.length === 0) return;
    const last = item.type === "assistant_message" && lastWords.get(ownRun.get(item.id)!) === item.id && !active.has(ownRun.get(item.id)!);
    push({ kind: "message", id: item.id, at: startOf(item), from: item.type === "user_message" ? "user" : "agent", by: item.createdBy ?? null, text, pictures: picturesIn(text, picture), attached, last, held: isHeld }, under);
  };
  const since = unsettled && (startsAnswer(items[asked] ?? { type: "" } as Item) ? unsettled.startedAt ?? startOf(items[asked]!) : unsettled.startedAt);
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    const at = startOf(item);
    if (working && index === asked + 1) push({ kind: "working", id: "working", at: since ?? at });
    const fold = foldBefore.get(item.id);
    if (fold) push(fold);
    const under = foldOf.get(item.id) ?? null;
    if (inTail.has(item.id)) continue;
    if (item.type === "user_message" || item.type === "assistant_message" || item.type === "proposed_plan") pushMessage(item, under);
    else if (item.type === "subagent") {
      const agent: Subagent = { id: item.id, title: words(item.title) || "Subagent", status: item.status, thread: item.childThreadId ?? null, startedAt: item.startedAt, endedAt: item.completedAt };
      const last = rows.at(-1);
      if (last?.kind === "agents" && last.in === under && items[index - 1]?.type === "subagent" && items[index - 1]!.providerTurnId === item.providerTurnId) last.agents.push(agent);
      else push({ kind: "agents", id: item.id, at, agents: [agent] }, under);
    } else if (item.type === "run_interrupt_request") continue;
    else if (CARDS.has(item.type)) push({ kind: "mark", id: item.id, at, label: item.type === "run_interrupt_result" ? words(item.message) || "Stopped" : item.type === "handoff" ? `Handed off${item.toModel ? ` to ${item.toModel}` : ""}` : item.type === "fork" ? "Forked" : `Asked for ${flat(words(item.label)) || "access"}` }, under);
    else if (isPage(item)) push({ kind: "mark", id: item.id, at, label: `Showed a page${words(record(item.input).title) ? `: ${flat(words(record(item.input).title))}` : ""}` }, under);
    else if (item.type === "compaction") push({ kind: "mark", id: item.id, at, label: compacted(item) }, under);
    else if (item.type === "error" && item.status === "failed") push({ kind: "failure", id: item.id, at, label: providerError(item), text: words(record(item.failure).message), mild: record(item.failure).class === "usage_limit" }, under);
    else if (isAlone(item) || broken.has(ownRun.get(item.id)!)) { if (shows(item, isLive(item))) push({ kind: "step", id: item.id, at, step: stepOf(item) }, under); }
    else {
      const of = [item];
      for (let next = items[index + 1]; next && isWork(next) && !isAlone(next) && !inTail.has(next.id) && !foldBefore.has(next.id) && (foldOf.get(next.id) ?? null) === under && ownRun.get(next.id) === ownRun.get(item.id); next = items[index + 1]) { of.push(next); index += 1; }
      const shown = of.filter((each) => shows(each, isLive(each)));
      const [only] = shown;
      if (shown.some(isLive)) push(groupOf(shown, true), under);
      else if (shown.length === 1 && isTool(only!)) push({ kind: "step", id: only!.id, at, step: stepOf(only!, kindOf(only!) === "edit" ? summaryOf(shown) : undefined) }, under);
      else if (shown.length > 0) push(groupOf(shown, false), under);
    }
  }
  if (working && asked === items.length - 1) push({ kind: "working", id: "working", at: since ?? startOf(items[asked]!) });
  if (working) {
    if (tailShown.length > 0) push(groupOf(tailShown, !isStuck));
    const compacting = items.some((item) => item.type === "compaction" && isLive(item));
    if ((tailShown.length === 0 || isStuck) && !compacting && !rows.some((row) => row.kind === "group" && row.live)) push({ kind: "thinking", id: "thinking", at: unsettled!.startedAt ?? "" });
  }
  for (const item of held) pushMessage(item, null, true);
  return rows;
};

// --- What a step opens to

const MOST = 60_000;
const cut = (text: string) => (text.length <= MOST ? text : `${text.slice(0, MOST)}\n… ${text.length - MOST} more characters, which T3 Code has.`);
const asText = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.some((each) => typeof record(each).text === "string")) return value.map((each) => words(record(each).text)).filter(Boolean).join("\n\n");
  const inner = record(value).content;
  if (typeof inner === "string" || Array.isArray(inner)) return asText(inner);
  return value === undefined || value === null ? "" : JSON.stringify(value, null, 2);
};
export const partsOf = (item: Item, { folder, picture }: Pick<About, "folder" | "picture">): Part[] => {
  const code = (name: string, text: unknown): Part => ({ name, kind: "code", text: cut(asText(text).trimEnd()) });
  const prose = (name: string, text: unknown): Part => { const said = cut(words(text)); return { name, kind: "words", text: said, pictures: picturesIn(said, picture) }; };
  const seen = item.viewedImagePath ? picture(String(item.viewedImagePath)) : null;
  const parts = ((): Part[] => {
    switch (item.type) {
      case "reasoning": return [prose("", item.text)];
      case "command_execution": return [code("Command", plainCommand(words(item.input))), code(typeof item.exitCode === "number" && item.exitCode !== 0 ? `Output, exit code ${item.exitCode}` : "Output", item.output)];
      case "file_change": {
        const changes: any[] = Array.isArray(item.changes) && item.changes.length > 0 ? item.changes : [{ path: item.fileName, diff: item.diffStr ?? item.diff }];
        return changes.map((change): Part => ({ name: within(words(change.path), folder), kind: "diff", text: cut(words(change.diff ?? change.diffStr) || (changes.length === 1 ? words(item.diffStr) : "") || "No diff was kept.") }));
      }
      case "file_search": case "web_search": return [code("Searched for", item.pattern ?? (item.patterns ?? []).join("\n")), code("Found", (item.results ?? []).map((each: any) => (typeof each === "string" ? each : [each.title, each.url ?? each.path ?? each.fileName, each.line].filter(Boolean).join(" · "))).join("\n"))];
      case "todo_list": return [code("", (item.steps ?? []).map((step: any) => `${step.status === "completed" ? "☑" : step.status === "running" ? "▸" : "☐"} ${words(step.text)}`).join("\n"))];
      case "user_input_request": case "approval_request": {
        const given = record(record(item.questionAnswer).answers);
        const questions = (item.questions ?? []).map((each: any) => prose(words(each.header), [words(each.question), asText(given[each.id])].filter(Boolean).join("\n\n**Answer:** ")));
        return questions.length > 0 ? questions : [prose("", item.prompt ?? item.reason)];
      }
      case "notification": return [prose("", item.detail)];
      case "error": return [code("", record(item.failure).message)];
      case "dynamic_tool": {
        if (seen) return [code("File", pathIn(item.input) || item.viewedImagePath)];
        if (item.toolName === "Skill" && words(record(item.input).skill)) return [prose("Given to it", record(item.input).args)];
        // T3 shows of a file that was read only which one it was.
        return kindOf(item) === "read" ? [code("File", pathIn(item.input))] : [code("Input", item.input), code("Output", item.output)];
      }
      default: return [];
    }
  })().filter((part) => part.text !== "");
  return seen ? [...parts, { name: "", kind: "picture", text: seen }] : parts;
};
