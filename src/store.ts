// What Choreo keeps itself: posts, their pictures, and which thread hears from a run. Only the owner can
// read the folder, because install links are secret: no message here may name a link.
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync, closeSync, constants, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync,
  renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { extname, isAbsolute, join } from "node:path";

export class InputError extends Error {}
const wrong = (reason: string): never => { throw new InputError(reason); };

export type Picture = { id: string; type: string; caption: string };
export type Link = { label: string; url: string };
export type Post = {
  key: string; project: string; spec: string | null; ticket: string | null; run: string | null;
  kind: "build" | "pictures" | "note"; title: string; whatsNew: string; whatToTry: string[];
  links: Link[]; pictures: Picture[]; postedAt: string;
};
export type PostInput = Omit<Post, "pictures" | "postedAt"> & { pictures: { path: string; caption: string }[] };

// --- Checking a post ----------------------------------------------------------------------------

const PROJECTS: Record<string, string> = { notebook: "notebook", ecos: "ecos", ecosconnect: "ecos" };
const KINDS = ["build", "pictures", "note"] as const;
const FIELDS = ["key", "project", "spec", "ticket", "run", "kind", "title", "whatsNew", "whatToTry", "links", "pictures"];
const MAX_PICTURES = 40;
const MAX_PICTURE_BYTES = 300 * 1024 * 1024;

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
export const issueId = (project: string, value: string, name: string): string => {
  const id = project === "ecos" ? value.toUpperCase() : value.replace(/^#/, "");
  if (!(project === "ecos" ? /^[A-Z]+-\d+$/ : /^\d+$/).test(id)) wrong(`"${name}" is not an issue of ${project}, such as "${project === "ecos" ? "AVH-26" : "940"}"`);
  return id;
};

export const checkPost = (value: unknown): PostInput => {
  const input = object(value, "the post", FIELDS);
  const key = text(input.key, "key", 300, true);
  const named = text(input.project, "project", 40, true).toLowerCase();
  const project = Object.hasOwn(PROJECTS, named) ? PROJECTS[named]! : wrong('"project" must be "notebook" or "ecos"');
  const kind = KINDS.find((each) => each === input.kind) ?? wrong(`"kind" must be ${KINDS.map((each) => `"${each}"`).join(", ")}`);
  const id = (name: "spec" | "ticket") => (input[name] === undefined || input[name] === null ? null : issueId(project, text(input[name], name, 40, true), name));
  const whatToTry = list(input.whatToTry, "whatToTry", 30).map((each, index) => text(each, `whatToTry[${index}]`, 1000, true));
  if (kind === "build" && whatToTry.length === 0) wrong('a build needs "whatToTry", a list with at least one entry');
  const pictures = list(input.pictures, "pictures", MAX_PICTURES).map((each, index) => {
    const picture = object(each, `pictures[${index}]`, ["path", "caption"]);
    return { path: text(picture.path, `pictures[${index}].path`, 4096, true), caption: text(picture.caption, `pictures[${index}].caption`, 500, false) };
  });
  if (kind === "pictures" && pictures.length === 0) wrong('a post of kind "pictures" needs "pictures"');
  const links = list(input.links, "links", 20).map((each, index) => {
    const link = object(each, `links[${index}]`, ["label", "url"]);
    const url = text(link.url, `links[${index}].url`, 4000, true);
    if (!URL.canParse(url) || !["https:", "http:", "itms-services:"].includes(new URL(url).protocol)) wrong(`links[${index}].url is not a web address`);
    return { label: text(link.label, `links[${index}].label`, 80, true), url };
  });
  return {
    key, project, kind, spec: id("spec"), ticket: id("ticket"), run: text(input.run, "run", 100, false) || null,
    title: text(input.title, "title", 300, true), whatsNew: text(input.whatsNew, "whatsNew", 8000, kind === "build"), whatToTry, links, pictures,
  };
};

// --- Pictures -----------------------------------------------------------------------------------

export const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime",
};
// HEIC and AVIF pictures share the MP4 container, so its brand decides.
const MP4_BRANDS = /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash|f4v )$/;

export const typeOf = (head: Buffer): string | null => {
  const ascii = (from: number, to: number) => head.toString("latin1", from, to);
  if (head.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "png";
  if (head.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "jpg";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (/^GIF8[79]a$/.test(ascii(0, 6))) return "gif";
  if (ascii(4, 8) === "ftyp") return ascii(8, 12) === "qt  " ? "mov" : MP4_BRANDS.test(ascii(8, 12)) ? "mp4" : null;
  return null;
};
const headOf = (path: string) => {
  const file = openSync(path, "r");
  try { const head = Buffer.alloc(16); readSync(file, head, 0, 16, 0); return head; } finally { closeSync(file); }
};

// --- The folder ---------------------------------------------------------------------------------

export const openStore = (folder = process.env.CHOREO_FOLDER ?? join(homedir(), ".local/share/choreo")) => {
  const posts = join(folder, "posts");
  const media = join(folder, "media");
  const threads = join(folder, "threads.json");
  for (const each of [folder, posts, media]) mkdirSync(each, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);

  const write = (path: string, value: unknown) => {
    const next = `${path}.${randomBytes(6).toString("hex")}.next`;
    writeFileSync(next, JSON.stringify(value, null, 2), { mode: 0o600, flag: "wx" });
    renameSync(next, path);
  };
  const fileOf = (key: string) => join(posts, `${createHash("sha256").update(key).digest("hex")}.json`);
  const readPost = (path: string): Post | null => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };
  const mediaPath = (picture: Picture) => join(media, `${picture.id}.${Object.keys(TYPES).find((each) => TYPES[each] === picture.type)}`);

  const keepPicture = ({ path, caption }: { path: string; caption: string }): Picture => {
    if (!isAbsolute(path)) wrong(`the picture ${path} is not an absolute path`);
    if (!/^\.(png|jpe?g|webp|gif|mp4|mov)$/i.test(extname(path))) wrong(`${path} is not a png, jpg, webp, gif, mp4 or mov`);
    const at = statSync(path, { throwIfNoEntry: false });
    if (!at?.isFile()) wrong(`there is no file ${path}`);
    if (at!.size > MAX_PICTURE_BYTES) wrong(`${path} is larger than ${MAX_PICTURE_BYTES / 1024 / 1024} MB`);
    const id = randomBytes(16).toString("hex");
    const copy = join(media, `${id}.next`);
    try {
      copyFileSync(path, copy, constants.COPYFILE_EXCL);
      // The copy is what is served, so the copy is what is checked.
      const type = typeOf(headOf(copy)) ?? wrong(`the content of ${path} is not a png, jpg, webp, gif, mp4 or mov`);
      chmodSync(copy, 0o600);
      renameSync(copy, join(media, `${id}.${type}`));
      return { id, type: TYPES[type]!, caption };
    } catch (error) {
      rmSync(copy, { force: true });
      throw error;
    }
  };

  let known = new Map<string, { at: number; post: Post | null }>();
  const readThreads = (): Record<string, string> => {
    if (!existsSync(threads)) return {};
    const value = JSON.parse(readFileSync(threads, "utf8"));
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${threads} is not a JSON object`);
    return value;
  };

  return {
    folder,
    // Copies the pictures, then puts the post in place of any earlier one with its key.
    post: (input: PostInput, now = new Date()): Post => {
      const path = fileOf(input.key);
      const before = readPost(path);
      const kept: Picture[] = [];
      try {
        for (const picture of input.pictures) kept.push(keepPicture(picture));
        const post: Post = { ...input, pictures: kept, postedAt: now.toISOString() };
        write(path, post);
        for (const picture of before?.pictures ?? []) rmSync(mediaPath(picture), { force: true });
        return post;
      } catch (error) {
        for (const picture of kept) rmSync(mediaPath(picture), { force: true });
        throw error;
      }
    },
    // Newest first.
    posts: (): Post[] => {
      const next: typeof known = new Map();
      for (const name of readdirSync(posts)) {
        if (!name.endsWith(".json")) continue;
        const path = join(posts, name);
        const at = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
        if (at === undefined) continue;
        const before = known.get(name);
        next.set(name, before?.at === at ? before : { at, post: readPost(path) });
      }
      known = next;
      return [...next.values()].flatMap(({ post }) => (post ? [post] : [])).sort((a, b) => (a.postedAt < b.postedAt ? 1 : -1));
    },
    picture: (id: string): { path: string; type: string } | null => {
      if (!/^[0-9a-f]{32}$/.test(id)) return null;
      for (const [extension, type] of Object.entries(TYPES)) {
        const path = join(media, `${id}.${extension}`);
        if (existsSync(path)) return { path, type };
      }
      return null;
    },
    threads: readThreads,
    // Sends what a run tells `from` to `to`, and gives back who heard it before.
    follow: (from: string, to: string): string => {
      const lock = `${threads}.lock`;
      for (let tries = 0; ; tries += 1) {
        try { mkdirSync(lock); break; } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          const since = statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
          if (Date.now() - since > 10_000) rmSync(lock, { recursive: true, force: true });
          else if (tries > 100) throw new Error(`${lock} is held by another command`);
          else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        }
      }
      try {
        const all = readThreads();
        const before = all[from] ?? from;
        if (to === from) delete all[from]; else all[from] = to;
        write(threads, all);
        return before;
      } finally { rmSync(lock, { recursive: true, force: true }); }
    },
  };
};
export type Store = ReturnType<typeof openStore>;

export const heardBy = (store: Store): ((thread: string) => string) => {
  let all: Record<string, string> = {};
  try { all = store.threads(); } catch (error) { console.error(String((error as Error).message)); }
  return (thread) => all[thread] ?? thread;
};
