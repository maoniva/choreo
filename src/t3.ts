// Reads T3 Code's database. It is opened read-only, and each query is short so T3's writes never wait.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { isLive, type Question, type RunRow, type StepRow, type ThreadRow } from "./model.ts";
import type { Item, Run } from "./thread.ts";
import { workflowNames } from "./workspaces.ts";

// Results can be long, so only those the board reads are loaded.
const RESULT = `case when name like 'graph/%' or name like 'open-pr%' or name like 'ship%'
  or name in ('cloud-session', 'find-pr') then result_json end`;

export const openT3 = (folder: string) => {
  const names = workflowNames();
  const isNamed = `workflow in (${names.map(() => "?").join(", ")})`;
  const db = new DatabaseSync(`${folder}/statev2.sqlite`, { readOnly: true, timeout: 2000 });
  const environmentId = readFileSync(`${folder}/environment-id`, "utf8").trim();
  const runsQuery = db.prepare(`select run_id, workflow, title, status, detail, input_json, result_json, parent_run_id,
    parent_wait, started_at, ended_at from workflow_runs where ${isNamed} order by started_at`);
  const stepsQuery = db.prepare(`select run_id, name, kind, status, detail, thread_id, started_at, ended_at,
    ${RESULT} as result_json from workflow_steps where run_id = ? order by started_at, rowid`);
  const threadQuery = db.prepare(`select title, updated_at, json_extract(payload_json, '$.modelSelection.model') as model
    from orchestration_v2_projection_threads where thread_id = ?`);
  const turnsQuery = db.prepare("select run_id, status from orchestration_v2_projection_runs where thread_id = ? and status in ('running', 'queued')");
  const askingQuery = db.prepare("select distinct thread_id from orchestration_v2_projection_runtime_requests where status = 'pending'");
  const questionQuery = db.prepare(`select w.request_json, w.opened_at from workflow_waits w join workflow_steps s on s.run_id = w.run_id and s.name = w.name
    where w.run_id = ? and w.name = ? and w.signalled_at is null and s.kind = 'ask' and s.status = 'running'`);
  // The agent that asked: its own step, a later answer's, or the wait of a cloud turn.
  const askerQuery = db.prepare(`select result_json from workflow_steps where run_id = ? and status = 'completed'
    and (name = ? or name like ? escape '\\') order by started_at desc limit 1`);

  // The recommendation is only in what the asking agent returned.
  const askedBy = (run: string, wait: string): { question?: string; recommendation?: string; why?: string } => {
    const found = /^question\/[^/]+\/(.+)\/(\d+)$/.exec(wait);
    if (!found) return {};
    const step = Number(found[2]) === 1 ? found[1]! : `${found[1]}/answer/${Number(found[2]) - 1}`;
    try {
      let result = JSON.parse(String(askerQuery.get(run, step, `${step.replace(/[%_\\]/g, "\\$&")}/cloud/wait/%`)?.result_json));
      if (typeof result === "string") result = JSON.parse(result);
      return result?.owner ?? {};
    } catch { return {}; }
  };

  // The question as it stands now, or null once it is answered.
  const question = (run: string, wait: string): Question | null => {
    const row = questionQuery.get(run, wait);
    if (!row) return null;
    let request: any = null;
    try { request = JSON.parse(String(row.request_json)); } catch { /* Shown without its options. */ }
    const asked = askedBy(run, wait);
    const choices = (Array.isArray(request?.choices) ? request.choices : []).map((each: any) => ({
      value: String(each?.value ?? each), description: String(each?.description ?? ""), requireReason: each?.requireReason === true,
    }));
    return {
      run, wait, choices, text: String(asked.question ?? request?.title ?? "A question is waiting for your answer"),
      recommendation: String(asked.recommendation ?? "").trim(), why: String(asked.why ?? ""), askedAt: String(row.opened_at),
    };
  };
  const resultQuery = db.prepare("select result_json, status from workflow_steps where run_id = ? and name = ?");
  const waitQuery = db.prepare("select request_json from workflow_waits where run_id = ? and name = ?");
  const results = new Map<string, unknown>(); // A completed step's result never changes.
  // What a step returned. Some agents hand their object back as text, so that is read once more.
  const result = (run: string, step: string): any => {
    const key = `${run} ${step}`;
    if (results.has(key)) return results.get(key);
    const row = resultQuery.get(run, step);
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
    try { return String(JSON.parse(String(waitQuery.get(run, wait)?.request_json))?.title ?? ""); } catch { return ""; }
  };

  // --- One thread, to be read here
  const workedInQuery = db.prepare(`select 1 from workflow_steps where thread_id = ? and run_id in (select run_id from workflow_runs where ${isNamed}) limit 1`);
  const aboutQuery = db.prepare("select title, payload_json from orchestration_v2_projection_threads where thread_id = ?");
  const threadRunsQuery = db.prepare(`select run_id, status, requested_at, json_extract(payload_json, '$.startedAt') as started_at, completed_at
    from orchestration_v2_projection_runs where thread_id = ? order by ordinal`);
  const versionQuery = db.prepare("select count(*) as count, max(updated_at) as at from orchestration_v2_projection_turn_items where thread_id = ?");
  const itemsQuery = db.prepare("select payload_json from orchestration_v2_projection_turn_items where thread_id = ? order by ordinal");
  const itemQuery = db.prepare("select payload_json from orchestration_v2_projection_turn_items where thread_id = ? and turn_item_id = ?");
  const about = (thread: string): { title: string; payload: any } | null => {
    const row = aboutQuery.get(thread);
    return row ? { title: String(row.title), payload: JSON.parse(String(row.payload_json)) } : null;
  };
  // Whether a thread is the board's: an agent of a workflow, one that hears from a run, or what either of these started.
  const isShown = (thread: string, hearers: Set<string>): boolean => {
    const seen = new Set<string>();
    for (let at: string | null = thread; at && !seen.has(at); at = about(at)?.payload.lineage?.parentThreadId ?? null) {
      if (hearers.has(at) || workedInQuery.get(at, ...names)) return true;
      seen.add(at);
    }
    return false;
  };
  const readThread = (thread: string) => {
    const found = about(thread);
    if (!found) return null;
    const runs = threadRunsQuery.all(thread).map((row): Run => ({ id: String(row.run_id), status: String(row.status), startedAt: (row.started_at ?? row.requested_at) as string | null, completedAt: row.completed_at as string | null }));
    return {
      title: found.title, model: (found.payload.modelSelection?.model ?? null) as string | null, folder: (found.payload.worktreePath ?? null) as string | null, runs,
      asking: askingQuery.all().some((row) => row.thread_id === thread),
      version: JSON.stringify([versionQuery.get(thread), runs]), // Changes with any item or run.
      items: () => itemsQuery.all(thread).map((row) => JSON.parse(String(row.payload_json)) as Item),
      item: (id: string) => { const row = itemQuery.get(thread, id); return row ? JSON.parse(String(row.payload_json)) as Item : null; },
    };
  };
  // The steps of ended runs. Each is for one end, since a run can be live again, and only once none of the steps is still
  // running, since the last ones can end after their run.
  const endedSteps = new Map<string, { endedAt: string | null; steps: StepRow[] }>();

  return {
    environmentId,
    question,
    isShown,
    readThread,
    runs: () => runsQuery.all(...names) as unknown as RunRow[],
    snapshot: () => {
      const runs = runsQuery.all(...names) as unknown as RunRow[];
      const ended = new Map(runs.filter((run) => !isLive(run)).map((run) => [run.run_id, run.ended_at]));
      for (const id of endedSteps.keys()) if (!ended.has(id)) endedSteps.delete(id);
      const asking = new Set(askingQuery.all().map((row) => String(row.thread_id)));
      const steps = new Map<string, StepRow[]>();
      const threads = new Map<string, ThreadRow | undefined>();
      return {
        runs,
        stepsOf: (id: string) => {
          const kept = endedSteps.get(id);
          let found = steps.get(id) ?? (kept && kept.endedAt === ended.get(id) ? kept.steps : undefined);
          if (!found) {
            found = stepsQuery.all(id) as unknown as StepRow[];
            const endedAt = ended.get(id);
            if (endedAt !== undefined && !found.some((step) => step.status === "running")) endedSteps.set(id, { endedAt, steps: found });
          }
          steps.set(id, found);
          return found;
        },
        thread: (id: string) => {
          if (!threads.has(id)) {
            const row = threadQuery.get(id);
            threads.set(id, row && {
              title: String(row.title), updatedAt: String(row.updated_at),
              model: row.model === null ? null : String(row.model), asking: asking.has(id),
            });
          }
          return threads.get(id);
        },
        // As it is now, not at the time of the snapshot.
        turns: (thread: string) => {
          const rows = turnsQuery.all(thread);
          const of = (status: string) => rows.filter((row) => row.status === status).map((row) => String(row.run_id));
          return { running: of("running").at(-1) ?? null, queued: of("queued") };
        },
        question,
        result,
        asked,
      };
    },
  };
};
