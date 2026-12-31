// The pictures that a thread shows, served by an id as an artifact is. Only what the server itself found in a thread gets one, only
// from the folders that the thread may show, and only when its content is a picture's. So no path comes from the page.
import { createHash } from "node:crypto";
import { closeSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, sep } from "node:path";
import { typeOf } from "./artifact.ts";
import type { Artifact } from "./shared.ts";

const MOST = 5000;
const HEAD = 65_536;
const known = new Map<string, Artifact & { path: string }>();
const realOf = (path: string) => { try { return realpathSync(path); } catch { return null; } };
// Its path was real when it was found, so another one by now leads elsewhere.
export const pictureById = (id: string) => { const found = known.get(id); return found && realOf(found.path) === found.path ? found : null; };

const headOf = (path: string) => {
  const file = openSync(path, "r");
  try { const head = Buffer.alloc(HEAD); return head.subarray(0, readSync(file, head, 0, HEAD, 0)); } finally { closeSync(file); }
};

// The id of a picture that text names, by its path or as `file://`, or null for anything else. A path can start from `folder`, and must
// lead into one of `within`, wherever links take it.
export const pictureAt = (source: string, folder: string | null, within: string[]): string | null => {
  try {
    if (/^(?!file:)[a-z][a-z\d+.-]*:/i.test(source) || source.startsWith("//")) return null;
    const named = decodeURIComponent(source.startsWith("file://") ? new URL(source).pathname : source);
    const at = isAbsolute(named) ? named : folder ? join(folder, named) : null;
    const path = at && realOf(at);
    if (!path || !within.some((each) => { const real = realOf(each); return real !== null && path.startsWith(real.endsWith(sep) ? real : real + sep); })) return null;
    const about = statSync(path);
    if (!about.isFile()) return null; // Opening a pipe would wait for its other end, and the whole server with it.
    const { mtimeMs, size } = about;
    // Another picture put in its place gets another id, since a browser keeps one for good.
    const id = createHash("sha256").update(`${path}\n${mtimeMs}\n${size}`).digest("hex").slice(0, 32);
    if (known.has(id)) return id;
    const name = basename(at);
    const { type, shown } = typeOf(headOf(path), name);
    if (shown !== "image") return null;
    if (known.size >= MOST) known.delete(known.keys().next().value!);
    known.set(id, { id, path, name, type, shown, caption: "", width: null, height: null } as Artifact & { path: string });
    return id;
  } catch { return null; }
};
