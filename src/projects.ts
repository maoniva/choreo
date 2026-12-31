// The projects: rows in Choreo's own SQLite file, which is opened when it is first needed. The server and the commands, and a second
// server too, can use it at once.
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { keyOf } from "./model.ts";
import { lineOf } from "./runner/runner.ts";
import type { Project } from "./shared.ts";

type Change = (db: DatabaseSync) => void;
// Each takes the tables from one version to the next, and the file says how many it has had. A new one goes at the end. It only adds:
// a deploy that goes back leaves the file to the version before, which has to go on with it.
const CHANGES: Change[] = [
  (db) => db.exec(`create table projects (id text primary key, workspace text not null, title text not null, lead_thread text, spec text,
    made_at text not null, done_at text, ended text, is_gone integer not null default 0, unique (workspace, spec)) strict`),
];
const BUSY_MS = 2000;
const AGAIN_MS = 1000; // After it failed the file is left alone for so long, since each try can take as long as another keeps it busy.
const COLUMNS = "id, workspace, title, lead_thread as leadThread, spec, made_at as madeAt, done_at as doneAt, ended, is_gone as isGone";
const projectIn = (row: Record<string, unknown>) => ({ ...row, isGone: row.isGone === 1 }) as Project;

// A spec as the runs give it, with the start of the first and the end of the last. A title or an end is not sure while the tracker has not said what it knows of the issue.
export type Seen = Pick<Project, "workspace" | "title" | "leadThread" | "doneAt" | "ended"> & { spec: string; startedAt: string; isTitleSure: boolean; isDoneSure: boolean };

const open = (folder: string, changes: Change[]) => {
  const path = join(folder, "choreo.sqlite");
  closeSync(openSync(path, "a", 0o600));
  chmodSync(path, 0o600);
  const db = new DatabaseSync(path, { timeout: BUSY_MS });
  const version = () => Number(db.prepare("pragma user_version").get()!.user_version);
  try {
    if (version() < changes.length) {
      db.exec("begin immediate");
      // Another process can have changed them while this one waited.
      try { for (let at = version(); at < changes.length; at += 1) { changes[at]!(db); db.exec(`pragma user_version = ${at + 1}`); } db.exec("commit"); } catch (error) { db.exec("rollback"); throw error; }
    }
    return db;
  } catch (error) { db.close(); throw error; }
};

export type Projects = ReturnType<typeof openProjects>;
// `later`: what a newer version changes, for the tests.
export const openProjects = (folder: string, later: Change[] = []) => {
  let opened: DatabaseSync | null = null;
  let failed: { at: number; error: unknown } | null = null;
  const using = <A>(work: (db: DatabaseSync) => A): A => {
    if (failed && Date.now() - failed.at < AGAIN_MS) throw failed.error;
    try {
      const done = work(opened ??= open(folder, [...CHANGES, ...later]));
      failed = null;
      return done;
    } catch (error) {
      opened?.close();
      opened = null;
      failed = { at: Date.now(), error };
      throw error;
    }
  };
  const rows = (db: DatabaseSync) => db.prepare(`select ${COLUMNS} from projects order by made_at, id`).all().map(projectIn);
  const insert = (db: DatabaseSync, { id, workspace, title, leadThread, spec, madeAt, doneAt, ended }: Project) =>
    void db.prepare("insert into projects (id, workspace, title, lead_thread, spec, made_at, done_at, ended) values (?, ?, ?, ?, ?, ?, ?, ?) on conflict do nothing").run(id, workspace, title, leadThread, spec, madeAt, doneAt, ended);
  // What is read is empty while the file cannot be, since posts, replies and answers have to go on without it. `problem` says why.
  const read = <A>(work: (db: DatabaseSync) => A, otherwise: A): A => { try { return using(work); } catch { return otherwise; } };
  const one = (where: string, ...values: string[]) =>
    read((db) => { const row = db.prepare(`select ${COLUMNS} from projects where ${where}`).get(...values); return row ? projectIn(row) : null; }, null);

  return {
    all: () => read(rows, []),
    byId: (id: string) => one("id = ?", id),
    ofSpec: (workspace: string, spec: string) => one("workspace = ? and spec = ?", workspace, spec),
    problem: () => failed && `The projects could not be read: ${lineOf(failed.error)}`,
    // One without a run.
    add: ({ workspace, title, leadThread = null }: Pick<Project, "workspace" | "title"> & { leadThread?: string | null }, now = new Date()): Project => {
      const project = { id: randomBytes(16).toString("hex"), workspace, title, leadThread, spec: null, madeAt: now.toISOString(), doneAt: null, ended: null, isGone: false };
      using((db) => insert(db, project));
      return project;
    },
    // Makes the project of each spec that has none, and keeps the others as their runs now are. One made here is called what the
    // spec was called in addresses, so two servers that see it at once make the same one. With `isAll`, no other spec is in the runs.
    learn: (specs: Seen[], isAll = false) => using((db) => {
      const known = new Map(rows(db).filter((each) => each.spec !== null).map((each) => [keyOf(each.workspace, each.spec!), each]));
      const set = (before: Project, next: Pick<Project, "title" | "leadThread" | "doneAt" | "ended" | "isGone">) => {
        if ((Object.keys(next) as (keyof typeof next)[]).every((name) => next[name] === before[name])) return;
        db.prepare("update projects set title = ?, lead_thread = ?, done_at = ?, ended = ?, is_gone = ? where id = ?").run(next.title, next.leadThread, next.doneAt, next.ended, Number(next.isGone), before.id);
      };
      for (const { workspace, spec, title, leadThread, doneAt, ended, startedAt, isTitleSure, isDoneSure } of specs) {
        const key = keyOf(workspace, spec);
        const before = known.get(key);
        known.delete(key);
        if (!before) { insert(db, { id: key, workspace, title, leadThread, spec, madeAt: startedAt, doneAt, ended, isGone: false }); continue; }
        const isNewer = isDoneSure || before.doneAt === null || (doneAt !== null && doneAt > before.doneAt);
        const end = isNewer ? { doneAt, ended } : { doneAt: before.doneAt, ended: before.ended };
        set(before, { title: isTitleSure ? title : before.title, leadThread, ...end, isGone: false });
      }
      if (isAll) for (const each of known.values()) { const { title, leadThread, doneAt, ended } = each; set(each, { title, leadThread, doneAt, ended, isGone: true }); }
    }),
  };
};
