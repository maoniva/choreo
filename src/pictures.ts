// The pictures that a thread shows, served by an id as an artifact is. Only what the server itself found in a thread gets one, and
// only when its content is a picture's, so no path comes from the page.
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { typeOf } from "./artifact.ts";
import type { Artifact } from "./store.ts";

const MOST = 5000;
const HEAD = 65_536;
const known = new Map<string, Artifact & { path: string }>();
export const pictureById = (id: string) => { const found = known.get(id); return found && existsSync(found.path) ? found : null; };

const headOf = (path: string) => {
  const file = openSync(path, "r");
  try { const head = Buffer.alloc(HEAD); return head.subarray(0, readSync(file, head, 0, HEAD, 0)); } finally { closeSync(file); }
};

// The id of a picture that text names, by its path or as `file://`, or null for anything else.
export const pictureAt = (source: string, folder: string | null): string | null => {
  try {
    if (/^(?!file:)[a-z][a-z\d+.-]*:/i.test(source) || source.startsWith("//")) return null;
    const named = decodeURIComponent(source.startsWith("file://") ? new URL(source).pathname : source);
    const path = isAbsolute(named) ? named : folder ? join(folder, named) : null;
    if (!path) return null;
    const about = statSync(path);
    if (!about.isFile()) return null; // Opening a pipe would wait for its other end, and the whole server with it.
    const { mtimeMs, size } = about;
    // Another picture put in its place gets another id, since a browser keeps one for good.
    const id = createHash("sha256").update(`${path}\n${mtimeMs}\n${size}`).digest("hex").slice(0, 32);
    if (known.has(id)) return id;
    const name = basename(path);
    const { type, shown } = typeOf(headOf(path), name);
    if (shown !== "image") return null;
    if (known.size >= MOST) known.delete(known.keys().next().value!);
    known.set(id, { id, path, name, type, shown, caption: "" } as Artifact & { path: string });
    return id;
  } catch { return null; }
};

const ENDINGS = ["png", "jpg", "jpeg", "webp", "gif"];
export const attachmentAt = (id: string, t3Folder: string): string | null => {
  if (!/^[\w-]+$/.test(id)) return null;
  for (const ending of ENDINGS) { const found = pictureAt(join(t3Folder, "attachments", `${id}.${ending}`), null); if (found) return found; }
  return null;
};
