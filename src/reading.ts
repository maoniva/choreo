// How what stands in a tracker is read: Linear with a key, and again only once it is old.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { issueAt } from "./workspaces.ts";

const FRESH_MS = 45_000;
export const TIMEOUT_MS = 20_000;

// What the tracker could not give, in words that the page can show: they hold neither a key nor what was read.
export class Unread extends Error {}

// What a read gave is given again for a while, unless it failed.
export const kept = <A>(read: (url: string) => Promise<A>) => {
  const known = new Map<string, { at: number; value: Promise<A> }>();
  return (url: string): Promise<A> => {
    const found = known.get(url);
    if (found && Date.now() - found.at < FRESH_MS) return found.value;
    const value = read(url);
    known.set(url, { at: Date.now(), value });
    value.catch(() => known.delete(url));
    return value;
  };
};

// The issue as `query` asks for it, by its `$id`. Each workspace has a key of its own, in a file named as the workspace is in its addresses. Null without one.
export const askLinear = async (folder: string, { tracker, id }: NonNullable<ReturnType<typeof issueAt>>, query: string, variables: object = {}): Promise<any> => {
  let key: string;
  try { key = readFileSync(join(folder, "linear-keys", tracker.at), "utf8").trim(); } catch { return null; }
  const response = await fetch(process.env.LINEAR_API ?? "https://api.linear.app/graphql", {
    method: "POST", headers: { "content-type": "application/json", authorization: key },
    body: JSON.stringify({ query, variables: { id, ...variables } }), signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => { throw new Unread("Linear could not be read"); }); // What `fetch` says can quote the key.
  const issue = (await response.json().catch(() => null))?.data?.issue;
  if (!issue) throw new Unread(`Linear could not be read (${response.status})`);
  return issue;
};
