// What Choreo keeps itself: posts, their artifacts, the owner's answers, and which thread hears from a run. Only the owner can
// read the folder, because install links are secret: no message here may name a link.
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync,
  utimesSync, writeFileSync, type Stats,
} from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { typeOf } from "./artifact.ts";
import { keyOf } from "./model.ts";
import { openProjects } from "./projects.ts";
import { shapeOf } from "./shape.ts";
import { workspaceNamed, WORKSPACES, workspacesListed, type Workspace } from "./workspaces.ts";
import type { Answer, Artifact, Post, Reply, Waits } from "./shared.ts";

export class InputError extends Error {}
const wrong = (reason: string): never => { throw new InputError(reason); };

// What tells a message or a question from every other: two workspaces can use the same key. An attachment can share both with one of them.
export type PostName = Pick<Post, "workspace" | "key">;
export const postName = ({ workspace, key }: PostName) => JSON.stringify([workspace, key]);
export type PostInput = Omit<Post, "artifacts" | "postedAt" | "answer" | "project"> & { artifacts: { path: string; caption: string }[] };
export const OTHER_ANSWER = "Something else";
export const MAX_REASON = 4000;

// --- Checking a post ----------------------------------------------------------------------------

const KINDS = ["message", "question"] as const;
// `replaces` meant something once, and `project` is what `workspace` was called. Agents that began before may still give
// them, and are not refused for it.
const FIELDS = ["key", "workspace", "project", "spec", "ticket", "run", "kind", "title", "text", "from", "replaces",
  "options", "recommendation", "why", "waits", "links", "artifacts"];
const MAX_ARTIFACTS = 12;
const MAX_ARTIFACT_BYTES = 50 * 1024 * 1024;

const object = (value: unknown, name: string, fields: string[]): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return wrong(`${name} must be a JSON object`);
  const extra = Object.keys(value).find((key) => !fields.includes(key));
  if (extra !== undefined) wrong(`${name} has an unknown field "${extra.slice(0, 40)}"; it takes ${fields.join(", ")}`);
  return value as Record<string, unknown>;
};
const text = (value: unknown, name: string, limit: number, required: boolean): string => {
  if (value === undefined || value === null) return required ? wrong(`"${name}" is missing`) : "";
  if (typeof value !== "string") return wrong(`"${name}" must be a string`);
  if (required && value.trim() === "") wrong(`"${name}" is empty`);
  if (value.length > limit) wrong(`"${name}" is longer than ${limit} characters`);
  return value.trim();
};
const list = (value: unknown, name: string, limit: number): unknown[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return wrong(`"${name}" must be a list`);
  if (value.length > limit) wrong(`"${name}" has more than ${limit} entries`);
  return value;
};
const workspaceIn = (input: Record<string, unknown>) => {
  const [said, before] = ["workspace", "project"].map((name) => {
    if (input[name] === undefined || input[name] === null) return null;
    return workspaceNamed(text(input[name], name, 40, true)) ?? wrong(`"${name}" must be ${workspacesListed()}`);
  });
  if (said && before && said !== before) wrong('"workspace" and "project" name two workspaces; leave out "project"');
  return said ?? before ?? wrong('"workspace" is missing');
};

export const checkPost = (value: unknown): PostInput => {
  const input = object(value, "the post", FIELDS);
  const key = text(input.key, "key", 300, true);
  const workspace = workspaceIn(input);
  const kind = KINDS.find((each) => each === input.kind) ?? wrong(`"kind" must be ${KINDS.map((each) => `"${each}"`).join(", ")}`);
  if (kind === "question") {
    const extra = ["text", "links", "artifacts"].find((name) => input[name] !== undefined && input[name] !== null);
    if (extra !== undefined) wrong(`a question takes no "${extra}"; send a message beside it`);
  }
  const id = (name: "spec" | "ticket") => (input[name] === undefined || input[name] === null ? null
    : workspace.issueIn(text(input[name], name, 40, true)) ?? wrong(`"${name}" is not an issue of ${workspace.id}, such as "${workspace.example}"`));
  const options = list(input.options, "options", 8).map((each, index) => {
    const option = object(each, `options[${index}]`, ["label", "description"]);
    return { label: text(option.label, `options[${index}].label`, 100, true), description: text(option.description, `options[${index}].description`, 500, false) };
  });
  const recommendation = text(input.recommendation, "recommendation", 100, kind === "question");
  if (kind === "question") {
    const labels = options.map((each) => each.label);
    if (labels.length < 2) wrong('a question needs "options", a list with at least two entries');
    if (new Set(labels).size < labels.length) wrong("two options have the same label");
    if (labels.includes(OTHER_ANSWER)) wrong(`leave out the option "${OTHER_ANSWER}"; the page adds it`);
    if (!labels.includes(recommendation)) wrong('"recommendation" must be the label of one of the options');
  } else {
    const extra = ["options", "recommendation", "why", "waits"].find((name) => input[name] !== undefined && input[name] !== null);
    if (extra !== undefined) wrong(`a message takes no "${extra}"; only a question does`);
  }
  let waits: Waits | null = null;
  if (input.waits !== undefined && input.waits !== null) {
    const { run, wait } = object(input.waits, "waits", ["run", "wait"]);
    waits = { run: text(run, "waits.run", 100, true), wait: text(wait, "waits.wait", 300, true) };
  }
  const artifacts = list(input.artifacts, "artifacts", MAX_ARTIFACTS).map((each, index) => {
    const artifact = object(each, `artifacts[${index}]`, ["path", "caption"]);
    return { path: text(artifact.path, `artifacts[${index}].path`, 4096, true), caption: text(artifact.caption, `artifacts[${index}].caption`, 500, false) };
  });
  const links = list(input.links, "links", 20).map((each, index) => {
    const link = object(each, `links[${index}]`, ["label", "url"]);
    const url = text(link.url, `links[${index}].url`, 4000, true);
    if (!URL.canParse(url) || !["https:", "http:", "itms-services:"].includes(new URL(url).protocol)) wrong(`links[${index}].url is not a web address`);
    return { label: text(link.label, `links[${index}].label`, 80, true), url };
  });
  return {
    key, workspace: workspace.id, kind, spec: id("spec"), ticket: id("ticket"), run: text(input.run, "run", 100, false) || null,
    title: text(input.title, "title", kind === "question" ? 1000 : 300, true), text: text(input.text, "text", 20_000, false), from: text(input.from, "from", 120, false),
    options, recommendation, why: text(input.why, "why", 4000, kind === "question"), waits, links, artifacts,
  };
};

// Files and links on a ticket or a spec, which are no message.
export const checkAttachment = (value: unknown): PostInput => {
  const input = object(value, "the attachment", ["key", "workspace", "project", "spec", "ticket", "run", "from", "title", "links", "artifacts"]);
  if (![input.artifacts, input.links].some((each) => Array.isArray(each) && each.length > 0)) wrong('it needs at least one file in "artifacts" or one of "links"');
  if (["spec", "ticket", "run"].every((name) => input[name] === undefined || input[name] === null)) wrong('say what they are for: a "spec", a "ticket" or a "run"');
  const { title, ...rest } = input;
  return { ...checkPost({ ...rest, kind: "message", title: "files" }), kind: "attachment", title: text(title, "title", 300, false) };
};

const LEFT_MS = 10_000; // After this a lock is one that a crash left.
const UNNAMED_MS = 24 * 3_600_000;

// --- The folder ---------------------------------------------------------------------------------

export const openStore = (folder = process.env.CHOREO_FOLDER ?? join(homedir(), ".local/share/choreo")) => {
  const posts = join(folder, "posts");
  const media = join(folder, "media");
  const replies = join(folder, "replies");
  const threads = join(folder, "threads.json");
  for (const each of [folder, posts, media, replies]) mkdirSync(each, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);

  const write = (path: string, value: unknown) => {
    const next = `${path}.${randomBytes(6).toString("hex")}.next`;
    writeFileSync(next, JSON.stringify(value, null, 2), { mode: 0o600, flag: "wx" });
    renameSync(next, path);
  };
  // Where a file names no workspace, its `project` is what the workspace was called. What was stored then stays as it is until it changes.
  const readFrom = <A>(path: string): A | null => {
    try {
      const { project = null, ...value } = JSON.parse(readFileSync(path, "utf8"));
      return value.workspace === undefined ? { ...value, workspace: project, project: null } : { ...value, project };
    } catch { return null; }
  };
  // The one place where a damaged post gets the lists that it lacks, which the page counts on, without entries that cannot be read, and
  // no `waits` where it has none that can be. It is never written so: `sweep` has to see in the file that something is missing.
  const mended = (post: Post): Post => {
    const listOf = (value: unknown): any[] => (Array.isArray(value) ? value.filter((each) => typeof each === "object" && each !== null) : []);
    const isWhole = typeof post.waits?.run === "string" && typeof post.waits.wait === "string";
    return { ...post, options: listOf(post.options), links: listOf(post.links), artifacts: listOf(post.artifacts).filter(isNamed).map(withShape), waits: isWhole ? post.waits : null };
  };
  // One from before its shape was kept gets it as its post is read, which `posts` does once while that stays as it is.
  const withShape = (artifact: Artifact): Artifact => {
    const { width, height } = artifact;
    const isKept = (width === null && height === null) || [width, height].every((each) => Number.isInteger(each) && each! > 0);
    return isKept ? artifact : { ...artifact, ...shapeOf(mediaPath(artifact), artifact.type) };
  };
  const isNamed = (artifact: Partial<Artifact> | null) => typeof artifact?.id === "string";
  const readPost = (path: string): Post | null => { const post = readFrom<Post>(path); return post && mended(post); };
  const projects = openProjects(folder);
  // With the id of its project, also where the file is from before that was made.
  type Placed = Pick<Post, "workspace" | "spec" | "project">;
  const placed = <A extends Placed>(value: A, idOf: (workspace: string, spec: string) => string | undefined): A =>
    (value.project !== null || value.spec === null ? value : { ...value, project: idOf(value.workspace, value.spec) ?? null });
  const withProject = <A extends Placed>(value: A): A => placed(value, (workspace, spec) => projects.ofSpec(workspace, spec)?.id);
  const allWithProject = <A extends Placed>(values: A[]): A[] => {
    const ids = new Map(projects.all().flatMap((each) => (each.spec === null ? [] : [[keyOf(each.workspace, each.spec), each.id]])));
    return values.map((value) => placed(value, (workspace, spec) => ids.get(keyOf(workspace, spec))));
  };
  const hashed = (name: string) => join(posts, `${createHash("sha256").update(name).digest("hex")}.json`);
  // Where a post is, or would be. Attachments have keys of their own, so one never takes a message's place. A file from when its
  // name held no workspace keeps that name, for the workspace it is of.
  const fileOf = ({ workspace, key }: PostName, kind = ""): string => {
    const isAttachment = kind === "attachment";
    const path = hashed(JSON.stringify([workspace, isAttachment ? "attachment" : "", key]));
    const old = hashed(isAttachment ? `attachment\n${key}` : key);
    return !existsSync(path) && readFrom<Post>(old)?.workspace === workspace ? old : path;
  };
  const placedOrNull = <A extends Placed>(value: A | null): A | null => value && withProject(value);
  const find = (name: PostName, kind = "") => placedOrNull(readPost(fileOf(name, kind)));
  const mediaPath = (artifact: { id: string }) => join(media, artifact.id);

  const keepArtifact = ({ path, caption }: { path: string; caption: string }): Artifact => {
    if (!isAbsolute(path)) wrong(`the artifact ${path} is not an absolute path`);
    const at = statSync(path, { throwIfNoEntry: false });
    if (!at?.isFile()) wrong(`there is no file ${path}`);
    if (at!.size > MAX_ARTIFACT_BYTES) wrong(`${path} is larger than ${MAX_ARTIFACT_BYTES / 1024 / 1024} MB`);
    const artifact = { id: randomBytes(16).toString("hex"), name: basename(path).slice(0, 200), caption };
    const copy = mediaPath(artifact);
    try {
      copyFileSync(path, copy, constants.COPYFILE_EXCL);
      chmodSync(copy, 0o600);
      utimesSync(copy, new Date(), new Date()); // Some systems copy the time too, and the sweep goes by it.
      // The copy is what is served, so the copy is what is looked at.
      const about = typeOf(readFileSync(copy), artifact.name);
      return { ...artifact, ...about, ...shapeOf(copy, about.type) };
    } catch (error) {
      rmSync(copy, { force: true });
      throw error;
    }
  };

  // Commands and the page change the same files, so a change that builds on what is there takes turns. The lock is a folder with
  // a file in it, because one cannot be renamed over another that is not empty: that makes both taking it and taking it over
  // something that only one can do.
  const inTurn = <A>(work: () => A): A => {
    const lock = join(folder, "lock");
    const own = join(folder, `lock-${randomBytes(6).toString("hex")}`);
    mkdirSync(own, { mode: 0o700 });
    writeFileSync(join(own, "held"), "");
    const lockNow = () => statSync(lock, { throwIfNoEntry: false });
    const moved = (from: string, to: string) => {
      try { renameSync(from, to); return true; } catch (error) {
        if (["EEXIST", "ENOTEMPTY", "ENOENT"].includes((error as NodeJS.ErrnoException).code!)) return false;
        throw error;
      }
    };
    // Some filesystems give a new folder the inode of one that is gone, so the time tells them apart too. A move keeps both.
    const isSame = (a: Stats | undefined, b: Stats | undefined) => a?.ino === b?.ino && a?.mtimeMs === b?.mtimeMs;
    // Moves away this lock and no other. One that took its place at the last moment is put back.
    const moveAway = (seen: Stats, to: string) => {
      if (isSame(lockNow(), seen) && moved(lock, to) && !isSame(statSync(to, { throwIfNoEntry: false }), seen)) moved(to, lock);
    };
    // Moves it to a name made from the lock that was seen. Whoever saw the same one but comes later finds that name taken, and so
    // cannot move away the lock of the one who was first.
    const takeOver = (seen: Stats) => {
      let left = seen;
      try {
        // Choreo's earlier versions left it empty. Filling it changes its time.
        if (readdirSync(lock).length === 0) { writeFileSync(join(lock, "held"), ""); left = statSync(lock); }
      } catch { return; }
      if (left.ino === seen.ino) moveAway(left, join(folder, `lock-left-${seen.ino}`));
    };
    try {
      // How long it has waited for the lock that is there: while others only go first, it does not give up.
      let waited: { lock?: Stats; since: number } = { since: Date.now() };
      let mine: Stats;
      for (;;) {
        const held = lockNow();
        if (!held) {
          utimesSync(own, new Date(), new Date()); // It counts as left by its age.
          mine = statSync(own);
          if (moved(own, lock)) break;
        } else if (!isSame(held, waited.lock)) waited = { lock: held, since: Date.now() };
        const isLeft = held !== undefined && Date.now() - held.mtimeMs > LEFT_MS;
        if (isLeft) takeOver(held);
        if (Date.now() - waited.since > 2 * LEFT_MS) throw new Error(`${lock} is held by another command`);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, held && !isLeft ? 50 : 1);
      }
      try { return work(); } finally { moveAway(mine, own); }
    } finally { rmSync(own, { recursive: true, force: true }); }
  };
  const sameQuestion = (a: PostInput, b: Post) =>
    a.kind === "question" && a.title === b.title && a.recommendation === b.recommendation && JSON.stringify(a.options) === JSON.stringify(b.options)
    // The same words for another wait are another question: that run still stands still.
    && JSON.stringify(a.waits) === JSON.stringify(b.waits);

  // Reads a folder again only where a file changed, and gives the same list while none did.
  const reader = <A>(of: string, read: (path: string) => A | null) => {
    let known = new Map<string, { at: number; value: A | null }>();
    let values: A[] = [];
    return (): A[] => {
      const next: typeof known = new Map();
      let isSame = true;
      for (const name of readdirSync(of)) {
        if (!name.endsWith(".json")) continue;
        const at = statSync(join(of, name), { throwIfNoEntry: false })?.mtimeMs;
        if (at === undefined) continue;
        const before = known.get(name);
        if (before?.at !== at) isSame = false;
        next.set(name, before?.at === at ? before : { at, value: read(join(of, name)) });
      }
      if (!isSame || next.size !== known.size) values = [...next.values()].flatMap(({ value }) => (value ? [value] : []));
      known = next;
      return values;
    };
  };
  const postsNow = reader(posts, readPost);
  // The files of the posts as they were last read, by their id.
  let files: { of: Post[]; byId: Map<string, Artifact> } = { of: [], byId: new Map() };
  const readPosts = (): Post[] => {
    const all = postsNow();
    if (files.of !== all) files = { of: all, byId: new Map(all.flatMap((post) => post.artifacts.map((each) => [each.id, each]))) };
    return all;
  };
  const readReplies = reader(replies, readFrom<Reply>);
  const readThreads = (): Record<string, string> => {
    if (!existsSync(threads)) return {};
    const value = JSON.parse(readFileSync(threads, "utf8"));
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${threads} is not a JSON object`);
    return value;
  };

  return {
    folder, projects,
    // Copies the artifacts, then puts the post in place of any earlier one with its key. The same question
    // posted again, as by a step that ran twice, keeps its answer.
    post: (input: PostInput, now = new Date()): Post => {
      const kept: Artifact[] = [];
      try {
        for (const artifact of input.artifacts) kept.push(keepArtifact(artifact));
        return inTurn(() => {
          const path = fileOf(input, input.kind);
          const before = readPost(path);
          const post: Post = { ...withProject({ ...input, project: null }), artifacts: kept, postedAt: now.toISOString(), answer: before && sameQuestion(input, before) ? before.answer : null };
          write(path, post);
          for (const artifact of before?.artifacts ?? []) rmSync(mediaPath(artifact), { force: true });
          return post;
        });
      } catch (error) {
        for (const artifact of kept) rmSync(mediaPath(artifact), { force: true });
        throw error;
      }
    },
    find: (name: PostName): Post | null => find(name),
    // Those of a kind with this key, of every workspace or only of one.
    withKey: (kind: Post["kind"], key: string, only: Workspace | null = null): Post[] =>
      (only ? [only] : WORKSPACES).flatMap(({ id }) => find({ workspace: id, key }) ?? []).filter((each) => each.kind === kind),
    // Changes a question's answer from what it is at that moment; null from `change` leaves it alone.
    answer: (name: PostName, change: (post: Post) => Answer | null): Post | null => inTurn(() => {
      const path = fileOf(name);
      const stored = placedOrNull(readFrom<Post>(path));
      if (stored?.kind !== "question") return null;
      const answer = change(mended(stored));
      if (answer === null) return null;
      const next = { ...stored, answer };
      write(path, next);
      return mended(next);
    }),
    // Newest first.
    posts: () => allWithProject(readPosts()).sort((a, b) => (a.postedAt < b.postedAt ? 1 : -1)),
    artifact(id: string): (Artifact & { path: string }) | null {
      // Its file goes with its post, and is there before it. So the posts are looked at only for one that was posted since they last were.
      // Where a post was removed by hand and its file was not, that is still given until the posts are next read.
      if (!existsSync(mediaPath({ id }))) return null;
      if (!files.byId.has(id)) readPosts();
      const found = files.byId.get(id);
      return found ? { ...found, path: mediaPath(found) } : null;
    },
    replies: () => allWithProject(readReplies()).sort((a, b) => (a.at < b.at ? 1 : -1)),
    reply: (to: Pick<Reply, "to" | "workspace" | "spec" | "text"> & Partial<Pick<Reply, "project">>, id = randomBytes(16).toString("hex"), now = new Date()): Reply => {
      const reply: Reply = { ...withProject({ project: null, ...to }), id, delivery: "sending", at: now.toISOString(), thread: null, problem: "" };
      write(join(replies, `${reply.id}.json`), reply);
      return reply;
    },
    hasReply: (id: string) => existsSync(join(replies, `${id}.json`)),
    // As `answer`, for a reply.
    changeReply: (id: string, change: (reply: Reply) => Reply | null): Reply | null => inTurn(() => {
      const path = join(replies, `${id}.json`);
      const reply = /^[0-9a-f]{32}$/.test(id) ? placedOrNull(readFrom<Reply>(path)) : null;
      const next = reply && change(reply);
      if (next) write(path, next);
      return next;
    }),
    // Removes the media that no post names, once they are a day old: a post copies its files before it is written. A post that
    // cannot be read may name any of them, so then all stay. Gives back how many went. What is left of old locks goes too, by
    // `ctime`, which is when they were moved: their `mtime` is when the lock was taken.
    sweep: (now = Date.now()): number => inTurn(() => {
      const isOld = (at: number | undefined) => at !== undefined && now - at > UNNAMED_MS;
      for (const name of readdirSync(folder)) {
        const path = join(folder, name);
        if (/^lock-/.test(name) && isOld(statSync(path, { throwIfNoEntry: false })?.ctimeMs)) rmSync(path, { recursive: true, force: true });
      }
      const all = readdirSync(posts).filter((name) => name.endsWith(".json")).map((name) => readFrom<Post>(join(posts, name)));
      const unread = all.filter((post) => !(Array.isArray(post?.artifacts) && post.artifacts.every(isNamed))).length;
      if (unread > 0) { console.error(`No file was removed from ${media}, since ${unread} of the posts cannot be read`); return 0; }
      const named = new Set(all.flatMap((post) => post!.artifacts.map(({ id }) => id)));
      const gone = readdirSync(media).filter((name) => /^[0-9a-f]{32}$/.test(name) && !named.has(name) && isOld(statSync(join(media, name), { throwIfNoEntry: false })?.mtimeMs));
      for (const name of gone) rmSync(join(media, name), { force: true });
      return gone.length;
    }),
    threads: readThreads,
    // Sends what a run tells `from` to `to`, and gives back who heard it before.
    follow: (from: string, to: string): string => inTurn(() => {
      const all = readThreads();
      const before = all[from] ?? from;
      if (to === from) delete all[from]; else all[from] = to;
      write(threads, all);
      return before;
    }),
  };
};

// The choice as the question allows it, or why it does not.
export const checkChoice = (post: Post, choice: string, reason: string): string | null => {
  if (reason.length > MAX_REASON) return `Keep the text under ${MAX_REASON} characters.`;
  if (choice === OTHER_ANSWER) return reason.trim() === "" ? "Write your answer in the text field." : null;
  return post.options.some((each) => each.label === choice) ? null : "That is not one of the question's options.";
};
export type Store = ReturnType<typeof openStore>;

export const heardBy = (store: Store): ((thread: string) => string) => {
  let all: Record<string, string> = {};
  try { all = store.threads(); } catch (error) { console.error(String((error as Error).message)); }
  return (thread) => all[thread] ?? thread;
};
