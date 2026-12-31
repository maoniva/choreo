// The projects: rows in Choreo's own SQLite file, which is opened when it is first needed. The server and the commands, and a second
// server too, can use it at once.
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { keyOf } from "./model.ts";
import type { Project } from "./shared.ts";

type Change = (db: DatabaseSync) => void;
// Each takes the tables from one version to the next, and the file says how many it has had. A new one goes at the end. It only adds:
// a deploy that goes back leaves the file to the version before, which has to go on with it.
const CHANGES: Change[] = [
  (db) => db.exec(`create table projects (id text primary key, workspace text not null, title text not null, lead_thread text, spec text,
    made_at text not null, done_at text, ended text, unique (workspace, spec)) strict`),
];
const BUSY_MS = 5000;
const COLUMNS = "id, workspace, title, lead_thread as leadThread, spec, made_at as madeAt, done_at as doneAt, ended";

// A spec as the runs give it. A title or an end is not sure while the tracker has not said what it knows of the issue.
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
  const db = () => (opened ??= open(folder, [...CHANGES, ...later]));
  const all = () => db().prepare(`select ${COLUMNS} from projects order by made_at, id`).all().map((row) => ({ ...row })) as Project[];
  const byId = (id: string) => { const row = db().prepare(`select ${COLUMNS} from projects where id = ?`).get(id); return row ? { ...row } as Project : null; };
  const ofSpec = (workspace: string, spec: string) => { const row = db().prepare(`select ${COLUMNS} from projects where workspace = ? and spec = ?`).get(workspace, spec); return row ? { ...row } as Project : null; };
  const insert = ({ id, workspace, title, leadThread, spec, madeAt, doneAt, ended }: Project) =>
    db().prepare("insert into projects (id, workspace, title, lead_thread, spec, made_at, done_at, ended) values (?, ?, ?, ?, ?, ?, ?, ?) on conflict do nothing").run(id, workspace, title, leadThread, spec, madeAt, doneAt, ended);

  return {
    all, byId, ofSpec,
    // One without a run.
    add: ({ workspace, title, leadThread = null }: Pick<Project, "workspace" | "title"> & { leadThread?: string | null }, now = new Date()): Project => {
      const project = { id: randomBytes(16).toString("hex"), workspace, title, leadThread, spec: null, madeAt: now.toISOString(), doneAt: null, ended: null };
      insert(project);
      return project;
    },
    // Makes the project of each spec that has none, and keeps the others as their runs now are. One made here is called what the
    // spec was called in addresses, so two servers that see it at once make the same one.
    learn: (specs: Seen[]) => {
      const known = new Map(all().map((each) => [JSON.stringify([each.workspace, each.spec]), each]));
      for (const { workspace, spec, title, leadThread, doneAt, ended, startedAt, isTitleSure, isDoneSure } of specs) {
        const before = known.get(JSON.stringify([workspace, spec]));
        if (!before) { insert({ id: keyOf(workspace, spec), workspace, title, leadThread, spec, madeAt: startedAt, doneAt, ended }); continue; }
        const end = isDoneSure || before.doneAt === null ? { doneAt, ended } : before;
        const next = { title: isTitleSure ? title : before.title, leadThread, doneAt: end.doneAt, ended: end.ended };
        if ((Object.keys(next) as (keyof typeof next)[]).every((name) => next[name] === before[name])) continue;
        db().prepare("update projects set title = ?, lead_thread = ?, done_at = ?, ended = ? where id = ?").run(next.title, next.leadThread, next.doneAt, next.ended, before.id);
      }
    },
  };
};
