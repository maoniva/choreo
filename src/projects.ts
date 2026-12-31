// The projects: rows in Choreo's own SQLite file, which is opened when it is first needed, and again after a failure. The server and the commands, and a second
// server too, can use it at once.
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { keyOf } from "./model.ts";
import { lineOf } from "./runner/runner.ts";
import type { Notes, Project, SavedNotes, SaveName } from "./shared.ts";

type Change = (db: DatabaseSync) => void;
// Each takes the tables from one version to the next, and the file says how many it has had. A new one goes at the end. It only adds:
// a deploy that goes back leaves the file to the version before, which has to go on with it.
const CHANGES: Change[] = [
  (db) => db.exec(`create table projects (id text primary key, workspace text not null, title text not null, lead_thread text, spec text,
    made_at text not null, done_at text, ended text, is_gone integer not null default 0, unique (workspace, spec)) strict`),
  // Each save of the notes is their next version. A project without any has no row.
  (db) => db.exec("create table notes (project text primary key, text text not null, version integer not null, saved_at text not null, saved_by text, save_number integer) strict"),
];
const BUSY_MS = { read: 250, write: 1000 }; // How long each waits for another process. The server does nothing else meanwhile.
const AGAIN_MS = 1000; // After it failed the file is left alone for so long, since each try can take as long as another keeps it busy.
const COLUMNS = "id, workspace, title, lead_thread as leadThread, spec, made_at as madeAt, done_at as doneAt, ended, is_gone as isGone";
const projectIn = (row: Record<string, unknown>) => ({ ...row, isGone: row.isGone === 1 }) as Project;

// A spec as the runs give it, with the start of the first and the end of the last. A title or an end is not sure while the tracker has not said what it knows of the issue.
export type Seen = Pick<Project, "workspace" | "title" | "leadThread" | "doneAt" | "ended"> & { spec: string; startedAt: string; isTitleSure: boolean; isDoneSure: boolean };

// All of the work or none of it. No other process writes from its first read on.
const atOnce = <A>(db: DatabaseSync, work: () => A): A => {
  db.exec("begin immediate");
  try { const done = work(); db.exec("commit"); return done; } catch (error) { if (db.isTransaction) db.exec("rollback"); throw error; }
};

const open = (folder: string, changes: Change[], timeout: number) => {
  const path = join(folder, "choreo.sqlite");
  closeSync(openSync(path, "a", 0o600));
  chmodSync(path, 0o600);
  const db = new DatabaseSync(path, { timeout });
  const version = () => Number(db.prepare("pragma user_version").get()!.user_version);
  try {
    // Another process can have changed them while this one waited, so the version is read again.
    if (version() < changes.length) atOnce(db, () => { for (let at = version(); at < changes.length; at += 1) { changes[at]!(db); db.exec(`pragma user_version = ${at + 1}`); } });
    return db;
  } catch (error) { db.close(); throw error; }
};

export type Projects = ReturnType<typeof openProjects>;
// `later`: what a newer version changes, for the tests.
export const openProjects = (folder: string, later: Change[] = []) => {
  let opened: DatabaseSync | null = null;
  // Apart, since what cannot be written now can often still be read.
  const failed: Record<keyof typeof BUSY_MS, { at: number; error: unknown } | null> = { read: null, write: null };
  const using = <A>(to: keyof typeof BUSY_MS, work: (db: DatabaseSync) => A): A => {
    const before = failed[to];
    if (before && Date.now() - before.at < AGAIN_MS) throw before.error;
    try {
      opened ??= open(folder, [...CHANGES, ...later], BUSY_MS[to]);
      opened.exec(`pragma busy_timeout = ${BUSY_MS[to]}`);
      const done = work(opened);
      failed[to] = null;
      return done;
    } catch (error) {
      opened?.close();
      opened = null;
      failed[to] = { at: Date.now(), error };
      throw error;
    }
  };
  const rows = (db: DatabaseSync) => db.prepare(`select ${COLUMNS} from projects order by made_at, id`).all().map(projectIn);
  const insert = (db: DatabaseSync, { id, workspace, title, leadThread, spec, madeAt, doneAt, ended }: Project) =>
    void db.prepare("insert into projects (id, workspace, title, lead_thread, spec, made_at, done_at, ended) values (?, ?, ?, ?, ?, ?, ?, ?) on conflict do nothing").run(id, workspace, title, leadThread, spec, madeAt, doneAt, ended);
  const rowOf = (db: DatabaseSync, id: string) => db.prepare(`select ${COLUMNS} from projects where id = ?`).get(id);
  // How a change of one row went, which only changes it where it may.
  const changed = (db: DatabaseSync, id: string, { changes }: { changes: number | bigint }) => (Number(changes) > 0 ? "done" : rowOf(db, id) ? "refused" : "missing");
  const notesOf = (db: DatabaseSync, id: string): Notes | null => {
    if (!rowOf(db, id)) return null;
    const row = db.prepare("select text, version from notes where project = ?").get(id);
    return { text: String(row?.text ?? ""), version: Number(row?.version ?? 0) };
  };
  // What is read is empty while the file cannot be, since posts, replies and answers have to go on without it. `problem` says why.
  const read = <A>(work: (db: DatabaseSync) => A, otherwise: A): A => { try { return using("read", work); } catch { return otherwise; } };
  const one = (where: string, ...values: string[]) =>
    read((db) => { const row = db.prepare(`select ${COLUMNS} from projects where ${where}`).get(...values); return row ? projectIn(row) : null; }, null);

  return {
    all: () => read(rows, []),
    byId: (id: string) => one("id = ?", id),
    ofSpec: (workspace: string, spec: string) => one("workspace = ? and spec = ?", workspace, spec),
    problem: () => (failed.read ? `The projects could not be read: ${lineOf(failed.read.error)}` : failed.write && `The projects could not be kept up to date: ${lineOf(failed.write.error)}`),
    // One without a spec. The same `id` again makes no other, and gives the one that is there.
    add: ({ id = randomBytes(16).toString("hex"), workspace, title, leadThread = null }: Pick<Project, "workspace" | "title"> & Partial<Pick<Project, "id" | "leadThread">>, now = new Date()): Project =>
      using("write", (db) => {
        insert(db, { id, workspace, title, leadThread, spec: null, madeAt: now.toISOString(), doneAt: null, ended: null, isGone: false });
        return projectIn(rowOf(db, id)!);
      }),
    // Both are for one without a spec, and `remove` only for one that has no thread either.
    rename: (id: string, title: string) => using("write", (db) => changed(db, id, db.prepare("update projects set title = ? where id = ? and spec is null").run(title, id))),
    remove: (id: string) => using("write", (db) => atOnce(db, () => {
      const done = changed(db, id, db.prepare("delete from projects where id = ? and spec is null and lead_thread is null").run(id));
      if (done === "done") db.prepare("delete from notes where project = ?").run(id);
      return done;
    })),
    // Both give null where there is no such project, and throw while the file cannot be read, which must not look like empty notes.
    notes: (id: string) => using("read", (db) => notesOf(db, id)),
    // `from` is the version that the text was made from. When another was saved since, nothing changes, and what is there comes back, unless that is
    // an earlier save of the same draft. A save that comes after a later one of its draft changes nothing either. The same text from an older version is
    // there already: it makes no new version, or whoever has this one would seem to be behind.
    saveNotes: (id: string, text: string, from: number, name: SaveName | null = null, now = new Date()) => using("write", (db) => atOnce(db, (): SavedNotes | null => {
      const before = notesOf(db, id);
      if (!before) return null;
      const last = name && db.prepare("select save_number as number from notes where project = ? and saved_by = ?").get(id, name.by);
      const isNext = last ? Number(last.number) < name!.number : before.version === from;
      if (!isNext) return { saved: !last && before.text === text, ...before };
      const version = before.version + 1;
      db.prepare("insert or replace into notes (project, text, version, saved_at, saved_by, save_number) values (?, ?, ?, ?, ?, ?)").run(id, text, version, now.toISOString(), name?.by ?? null, name?.number ?? null);
      return { saved: true, text, version };
    })),
    // Makes the project of each spec that has none, and keeps the others as their runs now are. One made here is called what the
    // spec was called in addresses, so two servers that see it at once make the same one. With `isAll`, no other spec is in the runs. Where
    // they have none at all, T3 Code has more likely lost them than that every project is gone.
    learn: (specs: Seen[], isAll = false) => using("write", (db) => atOnce(db, () => {
      const known = new Map(rows(db).filter((each) => each.spec !== null).map((each) => [keyOf(each.workspace, each.spec!), each]));
      const set = (before: Project, to: Partial<Project>) => {
        if ((Object.keys(to) as (keyof Project)[]).every((name) => to[name] === before[name])) return;
        const next = { ...before, ...to };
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
      if (isAll && specs.length > 0) for (const each of known.values()) set(each, { isGone: true });
    })),
  };
};
