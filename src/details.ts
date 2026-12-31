// The description of an issue and all of a pull request, read through `gh`, or with a key from Linear, once someone opens them.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { issueAt } from "./workspaces.ts";
import type { Check, Comment, CheckState, Details } from "./shared.ts";

const run = promisify(execFile);
const FRESH_MS = 45_000;

// How a check stands, from what `gh` gives of it. One that does not say is pending.
export const checkStateOf = (node: any): CheckState => {
  const result = String(node?.conclusion || node?.state || "PENDING");
  return ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result) ? "passed" : ["PENDING", "EXPECTED"].includes(result) ? "pending" : "failed";
};
const timeOf = (time: unknown) => (typeof time === "string" && !time.startsWith("0001") ? time : null);
const checkOf = (node: any): Check => ({ name: String(node?.name ?? node?.context ?? "Check"), state: checkStateOf(node), startedAt: timeOf(node?.startedAt), endedAt: timeOf(node?.completedAt), url: node?.detailsUrl ?? node?.targetUrl ?? null });
const commentOf = (each: any, index: number): Comment => ({ id: String(each?.id ?? index), by: String(each?.author?.login ?? ""), at: String(each?.createdAt ?? ""), body: String(each?.body ?? "") });
const ISSUE_FIELDS = "title,body,state,createdAt,comments";
const PULL_FIELDS = `${ISSUE_FIELDS},isDraft,additions,deletions,changedFiles,headRefName,baseRefName,statusCheckRollup`;

const LINEAR_QUERY = "query($id: String!) { issue(id: $id) { title description createdAt state { name } } }";
// Each workspace has a key of its own, in a file named as the workspace is in its addresses. Null without one. No message here may hold the key.
const readLinear = async (url: string, id: string, keyFile: string): Promise<Details | null> => {
  let key: string;
  try { key = readFileSync(keyFile, "utf8").trim(); } catch { return null; }
  const response = await fetch(process.env.LINEAR_API ?? "https://api.linear.app/graphql", {
    method: "POST", headers: { "content-type": "application/json", authorization: key },
    body: JSON.stringify({ query: LINEAR_QUERY, variables: { id } }), signal: AbortSignal.timeout(20_000),
  });
  const said = (await response.json().catch(() => null))?.data?.issue;
  if (!said) throw new Error(`Linear could not be read (${response.status})`);
  return { url, title: String(said.title), state: String(said.state?.name ?? ""), body: String(said.description ?? ""), at: String(said.createdAt), pull: null, comments: [] };
};

export const openDetails = (folder: string, cli = process.env.GH_CLI ?? "gh") => {
  const known = new Map<string, { at: number; details: Promise<Details> }>();
  const read = async (url: string): Promise<Details> => {
    const issue = issueAt(url);
    const linear = issue?.tracker.kind === "Linear" ? await readLinear(url, issue.id, join(folder, "linear-keys", issue.tracker.at)) : null;
    if (linear) return linear;
    const pullRequest = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/.exec(url);
    const pull = pullRequest !== null;
    const [repository, number] = pullRequest ? [pullRequest[1]!, pullRequest[2]!] : issue?.tracker.kind === "GitHub" ? [issue.tracker.at, issue.id] : [];
    if (!repository || !number) return { url, title: "", state: "", body: null, at: "", pull: null, comments: [] };
    const { stdout } = await run(cli, [pull ? "pr" : "issue", "view", number, "--repo", repository, "--json", pull ? PULL_FIELDS : ISSUE_FIELDS], { timeout: 20_000, maxBuffer: 1 << 24 });
    const said = JSON.parse(stdout);
    return {
      url, title: String(said.title), state: String(said.state), body: String(said.body ?? ""), at: String(said.createdAt), comments: (said.comments ?? []).map(commentOf),
      pull: pull ? {
        draft: said.isDraft === true, added: Number(said.additions), removed: Number(said.deletions), files: Number(said.changedFiles),
        from: String(said.headRefName), into: String(said.baseRefName), checks: (said.statusCheckRollup ?? []).map(checkOf),
      } : null,
    };
  };
  return (url: string): Promise<Details> => {
    const found = known.get(url);
    if (found && Date.now() - found.at < FRESH_MS) return found.details;
    const details = read(url);
    known.set(url, { at: Date.now(), details });
    details.catch(() => known.delete(url));
    return details;
  };
};
