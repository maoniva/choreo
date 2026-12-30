// The description of an issue and all of a pull request, read through `gh` once someone opens them.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const FRESH_MS = 45_000;

export type Check = { name: string; state: "passed" | "failed" | "pending" };
export type Pull = { draft: boolean; added: number; removed: number; files: number; from: string; into: string; checks: Check[] };
// `body` is null where Choreo cannot read it, as in Linear.
export type Details = { url: string; title: string; state: string; body: string | null; at: string; pull: Pull | null };

const checkOf = (node: any): Check => {
  const result = String(node?.conclusion || node?.state || "PENDING");
  return {
    name: String(node?.name ?? node?.context ?? "Check"),
    state: ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result) ? "passed" : ["PENDING", "EXPECTED"].includes(result) ? "pending" : "failed",
  };
};
const ISSUE_FIELDS = "title,body,state,createdAt";
const PULL_FIELDS = `${ISSUE_FIELDS},isDraft,additions,deletions,changedFiles,headRefName,baseRefName,statusCheckRollup`;

export const openDetails = () => {
  const known = new Map<string, { at: number; details: Promise<Details> }>();
  const read = async (url: string): Promise<Details> => {
    const [, repository, kind, number] = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(issues|pull)\/(\d+)$/.exec(url) ?? [];
    if (!repository) return { url, title: "", state: "", body: null, at: "", pull: null };
    const pull = kind === "pull";
    const { stdout } = await run(process.env.GH_CLI ?? "gh", [pull ? "pr" : "issue", "view", number!, "--repo", repository, "--json", pull ? PULL_FIELDS : ISSUE_FIELDS], { timeout: 20_000, maxBuffer: 1 << 24 });
    const said = JSON.parse(stdout);
    return {
      url, title: String(said.title), state: String(said.state), body: String(said.body ?? ""), at: String(said.createdAt),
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
