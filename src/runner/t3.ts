// T3 Code as the runner: this reads its database, and `write.ts` has what is written to it. The database is opened read-only, and each
// query is short so T3's writes never wait. It is T3's own and undocumented: it is opened when first needed, and again after anything
// went wrong or once another file is in its place.
import { readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import { activeIn, isLive, newestOf, type RunRow, type StepRow, type ThreadRow } from "../model.ts";
import { pictureAt } from "../pictures.ts";
import { workflowNames } from "../workspaces.ts";
import { openCommand, t3Cli } from "./command.ts";
import { t3Folder } from "./folder.ts";
import { RunnerProblem, type Check, type ReadThread, type Runner } from "./runner.ts";
import { questionIn } from "./question.ts";
import { ACTIVE, activeRun, partsOf, rowsOf, type Item, type Run } from "./thread.ts";
import { openUsage } from "./usage.ts";
import { openWriter } from "./write.ts";
import type { Doing, Question } from "../shared.ts";

// `named` has a ? for each workflow of a workspace. Results can be long, so of the steps only those the board reads are loaded.
const queriesFor = (named: string) => ({
  "runs": `select run_id, workflow, title, status, detail, input_json, result_json, parent_run_id,
    parent_wait, started_at, ended_at from workflow_runs where workflow in (${named}) order by started_at, rowid`,
  "steps of a run": `select run_id, name, kind, status, detail, thread_id, started_at, ended_at,
    case when name like 'graph/%' or name like 'open-pr%' or name like 'ship%' or name in ('cloud-session', 'find-pr') then result_json end as result_json
    from workflow_steps where run_id = ? order by started_at, rowid`,
  "result of a step": "select result_json, status from workflow_steps where run_id = ? and name = ?",
  "open question": `select w.request_json, w.opened_at from workflow_waits w join workflow_steps s on s.run_id = w.run_id and s.name = w.name
    where w.run_id = ? and w.name = ? and w.signalled_at is null and s.kind = 'ask' and s.status = 'running'`,
  "any question": "select request_json from workflow_waits where run_id = ? and name = ?",
  // The agent that asked: its own step, a later answer's, or the wait of a cloud turn.
  "who asked": `select result_json from workflow_steps where run_id = ? and status = 'completed'
    and (name = ? or name like ? escape '\\') order by started_at desc limit 1`,
  "agent of a run": `select 1 from workflow_steps where thread_id = ? and run_id in (select run_id from workflow_runs where workflow in (${named})) limit 1`,
  "state of a thread": `select title, updated_at, json_extract(payload_json, '$.modelSelection.model') as model
    from orchestration_v2_projection_threads where thread_id = ?`,
  "thread": "select title, payload_json from orchestration_v2_projection_threads where thread_id = ?",
  "checkout of a thread": `select p.workspace_root from projection_projects p join orchestration_v2_projection_threads t on t.project_id = p.project_id
    where t.thread_id = ?`,
  "threads that ask": "select distinct thread_id from orchestration_v2_projection_runtime_requests where status = 'pending'",
  "open questions of a thread": `select runtime_request_id as id from orchestration_v2_projection_runtime_requests
    where thread_id = ? and status = 'pending' and kind = 'user_input' and json_extract(payload_json, '$.responseCapability.type') in ('live', 'message') order by created_at, id`,
  "state of a question": "select status from orchestration_v2_projection_runtime_requests where thread_id = ? and runtime_request_id = ?",
  "item of a question": `select payload_json from orchestration_v2_projection_turn_items where thread_id = ? and json_extract(payload_json, '$.type') = 'user_input_request'
    and json_extract(payload_json, '$.requestId') = ? order by ordinal desc limit 1`,
  "turns that go on": `select run_id, status, coalesce(json_extract(payload_json, '$.queueHeld'), 0) as held from orchestration_v2_projection_runs where thread_id = ? and status in ('running', 'queued')`,
  "stop of a turn": `select 1 from orchestration_v2_projection_turn_items where thread_id = ? and json_extract(payload_json, '$.type') = 'run_interrupt_request'
    and json_extract(payload_json, '$.runId') = ? limit 1`,
  "turns of a thread": `select run_id, status, requested_at, json_extract(payload_json, '$.startedAt') as started_at, completed_at
    from orchestration_v2_projection_runs where thread_id = ? order by ordinal`,
  "held messages of a thread": `select m.message_id, m.run_id, m.created_at, m.updated_at, m.payload_json from orchestration_v2_projection_runs r
    join orchestration_v2_projection_messages m on m.run_id = r.run_id and m.thread_id = r.thread_id and m.role = 'user'
    where r.thread_id = ? and r.status = 'queued' and json_extract(r.payload_json, '$.queueHeld') = 1 order by r.ordinal, m.created_at`,
  "turns and their ends": "select status, completed_at, coalesce(json_extract(payload_json, '$.queueHeld'), 0) as held from orchestration_v2_projection_runs where thread_id = ?",
  "last question of a thread": `select json_extract(payload_json, '$.startedAt') as at from orchestration_v2_projection_turn_items
    where thread_id = ? and json_extract(payload_json, '$.type') in ('user_input_request', 'approval_request') order by ordinal desc limit 1`,
  "version of a thread": "select count(*) as count, max(updated_at) as at from orchestration_v2_projection_turn_items where thread_id = ?",
  "times of the items": "select turn_item_id, updated_at from orchestration_v2_projection_turn_items where thread_id = ? order by ordinal",
  "items of a thread": "select turn_item_id, updated_at, payload_json from orchestration_v2_projection_turn_items where thread_id = ? order by ordinal",
  // Only the first items are looked at, since a thread can be long.
  "thread that begins with": `select i.thread_id, json_extract(i.payload_json, '$.text') as said
    from orchestration_v2_projection_threads t join orchestration_v2_projection_turn_items i on i.thread_id = t.thread_id
    where t.updated_at >= ? and i.turn_item_id in (select turn_item_id from orchestration_v2_projection_turn_items where thread_id = t.thread_id order by ordinal limit 5)
    and json_extract(i.payload_json, '$.type') = 'user_message' and instr(json_extract(i.payload_json, '$.text'), ?) > 0 order by t.updated_at, t.rowid limit 1`,
  "item": "select payload_json from orchestration_v2_projection_turn_items where thread_id = ? and turn_item_id = ?",
});
type Query = keyof ReturnType<typeof queriesFor>;

// Whether a turn waits that T3 Code will not begin by itself.
const isHeld = (row: Record<string, unknown>) => row.status === "queued" && row.held === 1;

const MOST_READ = 4; // Of how many running threads the items are kept.
const ENDINGS = ["png", "jpg", "jpeg", "webp", "gif"];

export const openT3 = (folder = t3Folder(), cli = t3Cli(), temporary = [tmpdir(), "/var/tmp"]): Runner => {
  const names = workflowNames();
  const queries = queriesFor(names.map(() => "?").join(", "));
  const path = join(folder, "statev2.sqlite");
  const open = () => new DatabaseSync(path, { readOnly: true, timeout: 2000 });

  let opened: { db: DatabaseSync; file: string; prepared: Map<Query, StatementSync> } | null = null;
  const results = new Map<string, unknown>(); // A completed step's result never changes.
  // The steps of ended runs. Each is for one end, since a run can be live again, and only once none of the steps is still
  // running, since the last ones can end after their run.
  const endedSteps = new Map<string, { endedAt: string | null; steps: StepRow[] }>();
  const shownThreads = new Set<string>(); // Those found to be the board's. One that is not can become so.
  const itemsRead = new Map<string, Map<string, { at: string; item: Item }>>(); // Of the threads that run, the one read last at the end.
  const close = () => {
    opened?.db.close();
    opened = null;
    results.clear();
    endedSteps.clear();
    shownThreads.clear();
    itemsRead.clear();
  };
  const fileNow = () => {
    const at = statSync(path, { throwIfNoEntry: false });
    if (!at) throw new Error("its database is not there");
    return `${at.dev} ${at.ino} ${at.birthtimeMs}`; // A new file can get the number of one that was removed.
  };
  const using = <A>(read: (from: NonNullable<typeof opened>) => A): A => {
    try {
      const file = fileNow();
      if (opened?.file !== file) { close(); opened = { db: open(), file, prepared: new Map() }; }
      return read(opened!);
    } catch (error) {
      close();
      throw new RunnerProblem(`T3 Code could not be read: ${(error as Error).message}`);
    }
  };
  // The database that is there now. Where that is another one, or the last read failed, nothing is remembered of the one before.
  const openedNow = () => using((now) => now);
  const query = <A>(name: Query, read: (statement: StatementSync) => A): A => using(({ db, prepared }) => {
    const statement = prepared.get(name) ?? db.prepare(queries[name]);
    prepared.set(name, statement);
    return read(statement);
  });
  const all = (name: Query, ...values: SQLInputValue[]) => query(name, (statement) => statement.all(...values));
  const get = (name: Query, ...values: SQLInputValue[]) => query(name, (statement) => statement.get(...values));

  // The recommendation is only in what the asking agent returned.
  const askedBy = (run: string, wait: string): { question?: string; recommendation?: string; why?: string } => {
    const found = /^question\/[^/]+\/(.+)\/(\d+)$/.exec(wait);
    if (!found) return {};
    const step = Number(found[2]) === 1 ? found[1]! : `${found[1]}/answer/${Number(found[2]) - 1}`;
    const row = get("who asked", run, step, `${step.replace(/[%_\\]/g, "\\$&")}/cloud/wait/%`);
    try {
      let result = JSON.parse(String(row?.result_json));
      if (typeof result === "string") result = JSON.parse(result);
      return result?.owner ?? {};
    } catch { return {}; }
  };

  // The question as it stands now, or null once it is answered.
  const question = (run: string, wait: string): Question | null => {
    const row = get("open question", run, wait);
    if (!row) return null;
    let request: any = null;
    try { request = JSON.parse(String(row.request_json)); } catch { /* Shown without its options. */ }
    const asked = askedBy(run, wait);
    // T3 keeps the choices by name, and the details only of those that have any.
    const names: unknown[] = Array.isArray(request?.choices) ? request.choices : [];
    const details: any[] = Array.isArray(request?.choiceDetails) ? request.choiceDetails : [];
    const choices = names.map((name) => {
      const more = details.find((each) => each?.value === name);
      return { value: String(name), description: String(more?.description ?? ""), requireReason: more?.requireReason === true };
    });
    return {
      run, wait, choices, text: String(asked.question ?? request?.title ?? "A question is waiting for your answer"),
      recommendation: String(asked.recommendation ?? "").trim(), why: String(asked.why ?? ""), askedAt: String(row.opened_at),
    };
  };
  // What a step returned. Some agents hand their object back as text, so that is read once more.
  const result = (run: string, step: string): any => {
    const key = `${run} ${step}`;
    if (results.has(key)) return results.get(key);
    const row = get("result of a step", run, step);
    let value: unknown = null;
    try {
      value = JSON.parse(String(row?.result_json ?? "null"));
      if (typeof value === "string" && /^\s*[{"]/.test(value)) { try { value = JSON.parse(value); } catch { /* Text that only looks like it. */ } }
    } catch { /* As if it returned nothing. */ }
    if (row?.status === "completed") results.set(key, value);
    return value;
  };
  // What a question asked, also once it is answered.
  const asked = (run: string, wait: string): string => {
    const own = askedBy(run, wait).question;
    if (own) return own;
    const row = get("any question", run, wait);
    try { return String(JSON.parse(String(row?.request_json))?.title ?? ""); } catch { return ""; }
  };

  // --- One thread, to be read here
  const payloadIn = (row: Record<string, unknown>) => {
    try { return JSON.parse(String(row.payload_json)); } catch { throw new RunnerProblem("T3 Code could not be read: a thread is not kept as expected"); } // The parser quotes it.
  };
  const about = (thread: string): { title: string; payload: any } | null => {
    const row = get("thread", thread);
    return row ? { title: String(row.title), payload: payloadIn(row) } : null;
  };
  const isShown = (thread: string, hearersNow: () => Set<string>): boolean => {
    const database = openedNow();
    if (shownThreads.has(thread)) return true;
    const hearers = hearersNow();
    const seen = new Set<string>();
    for (let at: string | null = thread; at && !seen.has(at); at = about(at)?.payload.lineage?.parentThreadId ?? null) {
      seen.add(at);
      if (!shownThreads.has(at) && !hearers.has(at) && !get("agent of a run", at, ...names)) continue;
      if (opened === database) for (const each of seen) shownThreads.add(each);
      return true;
    }
    return false;
  };
  const attachments = join(folder, "attachments");
  const attachment = (id: string): string | null => {
    if (!/^[\w-]+$/.test(id)) return null;
    for (const ending of ENDINGS) { const found = pictureAt(`${id}.${ending}`, attachments, [attachments]); if (found) return found; }
    return null;
  };
  const itemIn = (row: Record<string, unknown>) => payloadIn(row) as Item;
  // While a thread runs, only what changed since it was last read is read again. What changed last then can have changed once more at the
  // same time, so that is too.
  const itemsOf = (thread: string, isRunning: boolean): Item[] => {
    const database = openedNow();
    const before = itemsRead.get(thread);
    let found: NonNullable<typeof before>;
    if (before) {
      let newest = "";
      for (const { at } of before.values()) if (at > newest) newest = at;
      found = new Map(all("times of the items", thread).flatMap((row) => {
        const [id, at] = [String(row.turn_item_id), String(row.updated_at)];
        const known = before.get(id);
        if (known?.at === at && at < newest) return [[id, known]];
        const now = get("item", thread, id);
        return now ? [[id, { at, item: itemIn(now) }]] : [];
      }));
    } else found = new Map(all("items of a thread", thread).map((row) => [String(row.turn_item_id), { at: String(row.updated_at), item: itemIn(row) }]));
    if (opened !== database) return itemsOf(thread, isRunning); // It was replaced meanwhile, so these can be of both.
    itemsRead.delete(thread);
    if (isRunning) itemsRead.set(thread, found);
    if (itemsRead.size > MOST_READ) itemsRead.delete(itemsRead.keys().next().value!);
    return [...found.values()].map(({ item }) => item);
  };
  const thread = (id: string): ReadThread | null => {
    const found = about(id);
    if (!found) return null;
    const runs = all("turns of a thread", id).map((row): Run => ({ id: String(row.run_id), status: String(row.status), startedAt: (row.started_at ?? row.requested_at) as string | null, completedAt: row.completed_at as string | null }));
    const held = all("held messages of a thread", id).map((row): Item => ({
      ...payloadIn(row), id: String(row.message_id), type: "user_message", status: "pending", runId: String(row.run_id), startedAt: String(row.created_at), completedAt: null, updatedAt: String(row.updated_at), title: null,
    }));
    // One without a worktree works in the checkout of its workspace.
    const workedIn = (found.payload.worktreePath || get("checkout of a thread", id)?.workspace_root || null) as string | null;
    const shown = { runs, held, folder: workedIn, picture: (source: string) => pictureAt(source, workedIn, [workedIn ?? [], attachments, ...temporary].flat()), attachment };
    const running = runs.some((run) => run.status === "running");
    return {
      title: found.title, model: (found.payload.modelSelection?.model ?? null) as string | null,
      running,
      asking: isAsking(id),
      run: activeRun(runs)?.id ?? null,
      question: askedIn(id),
      version: JSON.stringify([get("version of a thread", id), runs, held.map((each) => [each.id, each.updatedAt])]), // Changes with any item, run or held message.
      rows: () => rowsOf(itemsOf(id, running), shown),
      parts: (item) => { const row = get("item", id, item); return row ? partsOf(itemIn(row), shown) : null; },
    };
  };

  // One whose item is not there yet, or cannot be understood, is not given.
  const askedIn = (thread: string) => {
    for (const { id } of all("open questions of a thread", thread)) {
      const row = get("item of a question", thread, String(id));
      const question = row && questionIn(String(id), payloadIn(row));
      if (question) return question;
    }
    return null;
  };
  const doing = (id: string): Doing | null => {
    const thread = get("state of a thread", id);
    if (!thread) return null;
    const turns = all("turns and their ends", id);
    const times = turns.filter((turn) => turn.status !== "cancelled").map((turn) => turn.completed_at); // Such a message was taken back before its turn.
    const asks = isAsking(id);
    // A turn can end with its question still open.
    if (asks) times.push(get("last question of a thread", id)?.at ?? thread.updated_at);
    const newsAt = times.flatMap((at) => (at === null ? [] : [String(at)])).sort().at(-1) ?? null;
    // A thread begins with a message, so one without a turn is about to have it.
    const works = turns.length === 0 || turns.some((turn) => (turn.status === "queued" && !isHeld(turn)) || ACTIVE.has(String(turn.status)));
    return { state: asks ? "waits" : works ? "works" : "finished", newsAt, activeAt: newestOf([newsAt, activeIn({ updatedAt: String(thread.updated_at) })]) };
  };
  const isAsking = (thread: string) => all("threads that ask").some((row) => row.thread_id === thread);
  const turns = (thread: string) => {
    const rows = all("turns that go on", thread);
    const of = (status: string) => rows.filter((row) => row.status === status).map((row) => String(row.run_id));
    const running = of("running").at(-1) ?? null;
    return { running: running !== null && get("stop of a turn", thread, running) ? null : running, queued: of("queued"), isHeld: rows.some(isHeld) };
  };

  const environmentId = () => readFileSync(join(folder, "environment-id"), "utf8").trim();
  const checked = (name: string, attempt: () => void): Check => { try { attempt(); return { name, problem: null }; } catch (error) { return { name, problem: (error as Error).message }; } };
  const check = (): Check[] => {
    let db: DatabaseSync;
    try { fileNow(); db = open(); } catch (error) { return [{ name: "database", problem: (error as Error).message }]; }
    try {
      // Where it is no database every query would fail, for the same reason.
      const database = checked("database", () => db.prepare("select 1 from sqlite_schema"));
      if (database.problem) return [database];
      return [database, checked("environment-id", environmentId), ...Object.entries(queries).map(([name, sql]) => checked(name, () => db.prepare(sql)))];
    } finally { db.close(); }
  };

  return {
    environmentId: () => { try { return environmentId(); } catch { return ""; } },
    question,
    isShown,
    thread,
    doing,
    started: (words, since) => { const row = get("thread that begins with", since, words); return row ? { thread: String(row.thread_id), said: String(row.said) } : null; },
    questionState: (thread, id) => { const status = get("state of a question", thread, id)?.status; return status === "pending" ? "open" : status === "resolved" ? "answered" : "closed"; },
    ...openWriter(folder, cli, { isAsking, turns }),
    usage: openUsage(folder, openCommand(cli)),
    check,
    runs: () => all("runs", ...names) as unknown as RunRow[],
    snapshot: () => {
      const runs = all("runs", ...names) as unknown as RunRow[];
      const ended = new Map(runs.filter((run) => !isLive(run)).map((run) => [run.run_id, run.ended_at]));
      for (const id of endedSteps.keys()) if (!ended.has(id)) endedSteps.delete(id);
      const asking = new Set(all("threads that ask").map((row) => String(row.thread_id)));
      const steps = new Map<string, StepRow[]>();
      const threads = new Map<string, ThreadRow | undefined>();
      return {
        runs,
        stepsOf: (id: string) => {
          const kept = endedSteps.get(id);
          let found = steps.get(id) ?? (kept && kept.endedAt === ended.get(id) ? kept.steps : undefined);
          if (!found) {
            found = all("steps of a run", id) as unknown as StepRow[];
            const endedAt = ended.get(id);
            if (endedAt !== undefined && !found.some((step) => step.status === "running")) endedSteps.set(id, { endedAt, steps: found });
          }
          steps.set(id, found);
          return found;
        },
        thread: (id: string) => {
          if (!threads.has(id)) {
            const row = get("state of a thread", id);
            threads.set(id, row && {
              title: String(row.title), updatedAt: String(row.updated_at),
              model: row.model === null ? null : String(row.model), asking: asking.has(id),
            });
          }
          return threads.get(id);
        },
        question,
        result,
        asked,
      };
    },
  };
};
