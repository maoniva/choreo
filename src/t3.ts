// Reads T3 Code's database. It is opened read-only, and each query is short so T3's writes never wait.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { isLive, type RunRow, type StepRow, type ThreadRow } from "./model.ts";

const WORKFLOWS = "workflow like '%implement%' or workflow like '%merge-ticket' or workflow like 'ecos-%'";
// Results can be long, so only those the board reads are loaded.
const RESULT = `case when name like 'graph/%' or name like 'open-pr%' or name like 'ship%'
  or name in ('cloud-session', 'find-pr') then result_json end`;

export const openT3 = (folder: string) => {
  const db = new DatabaseSync(`${folder}/statev2.sqlite`, { readOnly: true, timeout: 2000 });
  const environmentId = readFileSync(`${folder}/environment-id`, "utf8").trim();
  const runsQuery = db.prepare(`select run_id, workflow, title, status, detail, input_json, result_json, parent_run_id,
    parent_wait, started_at, ended_at from workflow_runs where ${WORKFLOWS} order by started_at`);
  const stepsQuery = db.prepare(`select run_id, name, kind, status, detail, thread_id, started_at, ended_at,
    ${RESULT} as result_json from workflow_steps where run_id = ? order by started_at, rowid`);
  const threadQuery = db.prepare(`select title, updated_at, json_extract(payload_json, '$.modelSelection.model') as model
    from orchestration_v2_projection_threads where thread_id = ?`);
  const askingQuery = db.prepare("select distinct thread_id from orchestration_v2_projection_runtime_requests where status = 'pending'");
  const questionQuery = db.prepare("select request_json from workflow_waits where run_id = ? and name = ?");
  const endedSteps = new Map<string, StepRow[]>(); // An ended run's steps never change.

  return {
    environmentId,
    runs: () => runsQuery.all() as unknown as RunRow[],
    snapshot: () => {
      const runs = runsQuery.all() as unknown as RunRow[];
      const live = new Set(runs.filter(isLive).map((run) => run.run_id));
      const asking = new Set(askingQuery.all().map((row) => String(row.thread_id)));
      const steps = new Map<string, StepRow[]>();
      const threads = new Map<string, ThreadRow | undefined>();
      return {
        runs,
        stepsOf: (id: string) => {
          const cache = live.has(id) ? steps : endedSteps;
          let found = cache.get(id);
          if (!found) cache.set(id, (found = stepsQuery.all(id) as unknown as StepRow[]));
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
        question: (run: string, step: string) => {
          try {
            const request = JSON.parse(String(questionQuery.get(run, step)?.request_json));
            return String(request?.title ?? request?.question ?? "");
          } catch { return ""; }
        },
      };
    },
  };
};
