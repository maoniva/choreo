// The projects: rows in Choreo's own SQLite file, which is opened when it is first needed, and again after a failure. The server and the commands, and a second
// server too, can use it at once.
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, openSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isLoose, keyOf } from "./model.ts";
import { lineOf } from "./runner/runner.ts";
import { isOwners, MAX_TITLE, type Delivery, type Message, type Notes, type Project, type SavedNotes, type SaveName } from "./shared.ts";

type Change = (db: DatabaseSync) => void;
// Each takes the tables from one version to the next, and the file says how many it has had. A new one goes at the end. It only adds:
// a deploy that goes back leaves the file to the version before, which has to go on with it.
const CHANGES: Change[] = [
  (db) => db.exec(`create table projects (id text primary key, workspace text not null, title text not null, lead_thread text, spec text,
    made_at text not null, done_at text, ended text, is_gone integer not null default 0, unique (workspace, spec)) strict`),
  // Where a title came from was not kept before, but only the owner could give one to a project without a spec.
  (db) => db.exec(`alter table projects add column title_from text;
    update projects set title_from = 'owner' where spec is null and title <> '';
    create table messages (id text primary key, project text not null, text text not null, made_at text not null,
      at text not null, delivery text not null, thread text, problem text not null) strict;
    create index messages_of on messages (project)`),
  (db) => db.exec("alter table projects add column seen_at text"),
  // Each save of the notes is their next version. A project without any has no row.
  (db) => db.exec("create table notes (project text primary key, text text not null, version integer not null, saved_at text not null, saved_by text, save_number integer) strict"),
  // What the spec is called by itself, beside a title of the owner's. Of one that has such a title already, the next read of the runs says it.
  (db) => db.exec("alter table projects add column spec_title text; update projects set spec_title = title where spec is not null and title_from is null"),
  // The number that each ticket got as it started, by the key of its spec. None is ever changed or given again.
  (db) => db.exec("create table ticket_numbers (spec text not null, ticket text not null, number integer not null, primary key (spec, ticket), unique (spec, number)) strict"),
];
const BUSY_MS = { read: 250, write: 1000 }; // How long each waits for another process. The server does nothing else meanwhile.
const AGAIN_MS = 1000; // After it failed the file is left alone for so long, since each try can take as long as another keeps it busy.
const COLUMNS = "id, workspace, title, title_from as titleFrom, spec_title as specTitle, lead_thread as leadThread, spec, made_at as madeAt, done_at as doneAt, ended, seen_at as seenAt, is_gone as isGone";
const MESSAGE = "id, project, text, at, delivery, thread, problem, made_at as madeAt, (select min(made_at) from messages of where of.project = messages.project) as triedSince";
const projectIn = (row: Record<string, unknown>) => ({ ...row, isGone: row.isGone === 1 }) as Project;

// A spec as the runs give it, with the start of the first and the end of the last. A title or an end is not sure while the tracker has not said what it knows of the issue.
export type Seen = Pick<Project, "workspace" | "title" | "leadThread" | "doneAt" | "ended"> & { spec: string; startedAt: string; isTitleSure: boolean; isDoneSure: boolean };

// Whether a project keeps its title where its spec has one too: the owner's always, and any other until it is known what the issue is called.
export const keepsTitle = ({ title, titleFrom }: Pick<Project, "title" | "titleFrom">, isTitleSure: boolean) => titleFrom === "owner" || (!isTitleSure && title !== "");

// A message as it is stored: when it was first sent, and since when any was in its project, or null where this is the first try of the first.
export type Kept = Message & { madeAt: string; triedSince: string | null };
const titleIn = (text: string) => text.trim().split("\n")[0]!.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE).replace(/[\uD800-\uDBFF]$/, "");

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

// The numbers of the tickets of each spec, by its key.
export type Numbers = Map<string, Map<string, number>>;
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
  const insert = (db: DatabaseSync, { id, workspace, title, titleFrom, specTitle, leadThread, spec, madeAt, doneAt, ended }: Project) =>
    void db.prepare("insert into projects (id, workspace, title, title_from, spec_title, lead_thread, spec, made_at, done_at, ended) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict do nothing").run(id, workspace, title, titleFrom, specTitle, leadThread, spec, madeAt, doneAt, ended);
  const rowOf = (db: DatabaseSync, id: string) => db.prepare(`select ${COLUMNS} from projects where id = ?`).get(id);
  // How a change of one row went, which only changes it where it may.
  const changed = (db: DatabaseSync, id: string, { changes }: { changes: number | bigint }) => (Number(changes) > 0 ? "done" : rowOf(db, id) ? "refused" : "missing");
  const notesOf = (db: DatabaseSync, id: string): Notes | null => {
    if (!rowOf(db, id)) return null;
    const row = db.prepare("select text, version from notes where project = ?").get(id);
    return { text: String(row?.text ?? ""), version: Number(row?.version ?? 0) };
  };
  // From a first message, unless the owner gave it one.
  const giveTitle = (db: DatabaseSync, project: string, text: string) => db.prepare("update projects set title = ?, title_from = 'message' where id = ? and title_from is not 'owner'").run(titleIn(text), project);
  // One that the owner writes in goes on. Whether one with a spec does is for its runs to say.
  const bringBack = (db: DatabaseSync, project: string) => db.prepare("update projects set done_at = null, ended = null where id = ? and spec is null").run(project);
  const isStarting = (db: DatabaseSync, project: string, but: string) => db.prepare("select 1 from messages where project = ? and id <> ? and delivery <> 'failed'").get(project, but) !== undefined;
  // What is read is empty while the file cannot be, since posts, replies and answers have to go on without it. `problem` says why.
  const read = <A>(work: (db: DatabaseSync) => A, otherwise: A): A => { try { return using("read", work); } catch { return otherwise; } };
  let numbers: Numbers = new Map(); // As they were last read, for while they cannot be.
  const numbersIn = (db: DatabaseSync): Numbers => {
    const found: Numbers = new Map();
    for (const { spec, ticket, number } of db.prepare("select spec, ticket, number from ticket_numbers order by spec, number").all()) {
      if (!found.has(String(spec))) found.set(String(spec), new Map());
      found.get(String(spec))!.set(String(ticket), Number(number));
    }
    return (numbers = found);
  };
  const numbersOf = (): Numbers => read(numbersIn, numbers);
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
        insert(db, { id, workspace, title, titleFrom: title === "" ? null : "owner", specTitle: null, leadThread, spec: null, madeAt: now.toISOString(), doneAt: null, ended: null, seenAt: null, isGone: false });
        return projectIn(rowOf(db, id)!);
      }),
    // The owner's title, which stays until they clear it with an empty one. That gives one with a spec the spec's own again, and is refused for any other.
    rename: (id: string, title: string) => using("write", (db) => changed(db, id, title === ""
      ? db.prepare("update projects set title = coalesce(spec_title, ''), title_from = null where id = ? and spec is not null").run(id)
      : db.prepare("update projects set title = ?, title_from = 'owner' where id = ?").run(title, id))),
    // `markDone`, `goOn` and `remove` are for one without a spec, and `remove` only for one that has no thread either and is not about to get one.
    markDone: (id: string, now = new Date()) => using("write", (db) => changed(db, id, db.prepare("update projects set done_at = coalesce(done_at, ?), ended = 'done' where id = ? and spec is null").run(now.toISOString(), id))),
    // The owner has a part in it again, other than with a message, which `take` sees to.
    goOn: (id: string) => using("write", (db) => void bringBack(db, id)),
    // A page that knew less takes nothing back.
    see: (id: string, at: string) => using("write", (db) => changed(db, id, db.prepare("update projects set seen_at = max(coalesce(seen_at, ''), ?) where id = ?").run(at, id))),
    remove: (id: string) => using("write", (db) => atOnce(db, () => {
      const done = changed(db, id, db.prepare("delete from projects where id = ? and spec is null and lead_thread is null and not exists (select 1 from messages where project = projects.id and delivery <> 'failed')").run(id));
      if (done !== "refused") { db.prepare("delete from messages where project = ?").run(id); db.prepare("delete from notes where project = ?").run(id); }
      return done;
    })),
    // Takes a message to be sent, in one step with what decides whether it may be, and gives it. It brings the project back from Done. `known`: it was taken before. `starting`: another one
    // is starting the thread. `deaf`: its spec has no thread. Each that would start the thread gives the project its title, unless the owner did, also when it goes again, and so
    // does what the thread then begins with.
    take: (message: Message): Kept | "known" | "missing" | "deaf" | "starting" => using("write", (db) => atOnce(db, () => {
      const { id, project: of, text, at, delivery, thread, problem } = message;
      if (db.prepare("select 1 from messages where id = ?").get(id)) return "known";
      const project = rowOf(db, of);
      if (!project) return "missing";
      if (project.leadThread === null) {
        if (project.spec !== null) return "deaf";
        if (isStarting(db, of, id)) return "starting";
        giveTitle(db, of, text);
      }
      bringBack(db, of);
      const { since } = db.prepare("select min(made_at) as since from messages where project = ?").get(of)!;
      db.prepare("insert into messages (id, project, text, made_at, at, delivery, thread, problem) values (?, ?, ?, ?, ?, ?, ?, ?)").run(id, of, text, at, at, delivery, thread, problem);
      return { ...message, madeAt: at, triedSince: since as string | null };
    })),
    // The same for one that did not get through. False where another one is starting the thread.
    takeAgain: (id: string, { at, delivery, thread, problem }: Delivery) => using("write", (db) => atOnce(db, () => {
      const row = db.prepare("select m.project, m.text, p.lead_thread from messages m join projects p on p.id = m.project where m.id = ? and m.delivery <> 'sent'").get(id);
      if (!row || (row.lead_thread === null && isStarting(db, String(row.project), id))) return false;
      if (row.lead_thread === null) giveTitle(db, String(row.project), String(row.text));
      bringBack(db, String(row.project));
      db.prepare("update messages set at = ?, delivery = ?, thread = ?, problem = ? where id = ?").run(at, delivery, thread, problem, id);
      return true;
    })),
    // Not a first message: a thread that it may have started after all is looked for by it.
    drop: (id: string) => using("write", (db) =>
      Number(db.prepare("delete from messages where id = ? and delivery <> 'sent' and exists (select 1 from projects where projects.id = messages.project and lead_thread is not null)").run(id).changes) > 0),
    // How it went. The runner has the text of one that was sent, so only its id is kept, and it stays sent whatever is said of it later.
    told: (id: string, { delivery, thread, problem }: Pick<Delivery, "delivery" | "thread" | "problem">) => using("write", (db) =>
      void db.prepare("update messages set delivery = ?1, thread = ?2, problem = ?3, text = case when ?1 = 'sent' then '' else text end where id = ?4 and delivery <> 'sent'").run(delivery, thread, problem, id)),
    // With what the thread begins with, since another message can have given the title meanwhile.
    begin: (id: string, thread: string, said: string) => using("write", (db) => atOnce(db, () => {
      const { changes } = db.prepare("update projects set lead_thread = ? where id = ? and lead_thread is null").run(thread, id);
      if (Number(changes) > 0) giveTitle(db, id, said);
    })),
    unsent: (): Kept[] => read((db) => db.prepare(`select ${MESSAGE} from messages where delivery <> 'sent' order by made_at, rowid`).all() as unknown as Kept[], []),
    // When the owner last wrote in each, a message or in its notes. One where they never did is not in it.
    writtenAt: (): Map<string, string> => read((db) => new Map(db.prepare("select project, max(at) as at from (select project, at from messages union all select project, saved_at from notes) group by project").all()
      .map((row) => [String(row.project), String(row.at)])), new Map()),
    numbersOf,
    // Gives each ticket that has none the next number of its spec, in the order of the list, which has those that started.
    number: (started: Map<string, string[]>) => {
      const lacks = (known: Numbers) => [...started].flatMap(([spec, tickets]) => tickets.filter((ticket) => !known.get(spec)?.has(ticket)).map((ticket) => ({ spec, ticket })));
      if (lacks(numbersOf()).length === 0) return;
      using("write", (db) => {
        atOnce(db, () => {
          const add = db.prepare("insert into ticket_numbers (spec, ticket, number) select ?1, ?2, coalesce(max(number), 0) + 1 from ticket_numbers where spec = ?1");
          for (const { spec, ticket } of lacks(numbersIn(db))) add.run(spec, ticket);
        });
        numbersIn(db);
      });
    },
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
    // Gives each spec that has no project the one whose lead thread it tells, or else a new one, and keeps the others as their runs now are.
    // One made here is called what the spec was called in addresses, so two servers that see it at once make the same one. With `isAll`, no other spec
    // is in the runs. Where they have none at all, T3 Code has more likely lost them than that every project is gone. One with something of the
    // owner's is without a spec then, so that it still shows, and gets the spec back with its runs.
    learn: (specs: Seen[], isAll = false) => using("write", (db) => atOnce(db, () => {
      const all = rows(db);
      const known = new Map(all.filter((each) => each.spec !== null).map((each) => [keyOf(each.workspace, each.spec!), each]));
      const free = new Set(all.filter((each) => each.spec === null));
      const freeFor = ({ workspace, spec, leadThread }: Seen) => {
        const own = [...free].find((each) => each.id === keyOf(workspace, spec));
        return own ?? (leadThread === null || isLoose(spec) ? undefined : [...free].find((each) => isOwners(each) && each.leadThread === leadThread));
      };
      const set = (before: Project, to: Partial<Project>) => {
        if ((Object.keys(to) as (keyof Project)[]).every((name) => to[name] === before[name])) return;
        const next = { ...before, ...to };
        db.prepare("update projects set workspace = ?, spec = ?, title = ?, title_from = ?, spec_title = ?, lead_thread = ?, done_at = ?, ended = ?, is_gone = ? where id = ?")
          .run(next.workspace, next.spec, next.title, next.titleFrom, next.specTitle, next.leadThread, next.doneAt, next.ended, Number(next.isGone), before.id);
      };
      const seen = new Set(specs.map((each) => keyOf(each.workspace, each.spec)));
      // One that Choreo made can only get the same spec back, so it keeps what that is called.
      if (isAll) for (const [key, each] of known) {
        if (seen.has(key)) continue;
        if (isOwners(each) || (notesOf(db, each.id)?.text ?? "") !== "") { const without = { spec: null, specTitle: isOwners(each) ? null : each.specTitle, isGone: false }; set(each, without); free.add({ ...each, ...without }); }
        else if (specs.length > 0) set(each, { isGone: true });
      }
      // The first of a thread comes first, since that one is its project's.
      for (const each of specs.toSorted((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0))) {
        const { workspace, spec, title, leadThread, doneAt, ended, startedAt, isTitleSure, isDoneSure } = each;
        const key = keyOf(workspace, spec);
        const taken = known.has(key) ? undefined : freeFor(each);
        if (taken && !isAll) continue; // The thread can have started another one before it.
        if (taken) free.delete(taken);
        const before = known.get(key) ?? taken;
        if (!before) { insert(db, { id: key, workspace, title, titleFrom: null, specTitle: title, leadThread, spec, madeAt: startedAt, doneAt, ended, seenAt: null, isGone: false }); continue; }
        const isNewer = taken !== undefined || isDoneSure || before.doneAt === null || (doneAt !== null && doneAt > before.doneAt);
        const end = isNewer ? { doneAt, ended } : { doneAt: before.doneAt, ended: before.ended };
        const named = keepsTitle(before, isTitleSure) ? {} : { title, titleFrom: null };
        set(before, { workspace, spec, ...named, specTitle: isTitleSure ? title : before.specTitle ?? title, leadThread: leadThread ?? (isOwners(before) ? before.leadThread : null), ...end, isGone: false });
      }
    })),
  };
};
