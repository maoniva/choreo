// The description of an issue and all of a pull request, read through `gh`, or with a key from Linear, once someone opens them.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { askLinear, kept, TIMEOUT_MS } from "./reading.ts";
import { issueAt } from "./workspaces.ts";
import type { Check, CheckState, Details } from "./shared.ts";

const run = promisify(execFile);

// How a check stands, from what `gh` gives of it. One that does not say is pending.
export const checkStateOf = (node: any): CheckState => {
  const result = String(node?.conclusion || node?.state || "PENDING");
  return ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result) ? "passed" : ["PENDING", "EXPECTED"].includes(result) ? "pending" : "failed";
};
const checkOf = (node: any): Check => ({ name: String(node?.name ?? node?.context ?? "Check"), state: checkStateOf(node) });
const ISSUE_FIELDS = "title,body,state,createdAt";
const PULL_FIELDS = `${ISSUE_FIELDS},isDraft,additions,deletions,changedFiles,headRefName,baseRefName,statusCheckRollup`;

const LINEAR_QUERY = "query($id: String!) { issue(id: $id) { title description createdAt state { name } } }";

export const openDetails = (folder: string, cli = process.env.GH_CLI ?? "gh") => {
  const read = async (url: string): Promise<Details> => {
    const issue = issueAt(url);
    const linear = issue?.tracker.kind === "Linear" ? await askLinear(folder, issue, LINEAR_QUERY) : null;
    if (linear) return { url, title: String(linear.title), state: String(linear.state?.name ?? ""), body: String(linear.description ?? ""), at: String(linear.createdAt), pull: null };
    const pullRequest = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/.exec(url);
    const pull = pullRequest !== null;
    const [repository, number] = pullRequest ? [pullRequest[1]!, pullRequest[2]!] : issue?.tracker.kind === "GitHub" ? [issue.tracker.at, issue.id] : [];
    if (!repository || !number) return { url, title: "", state: "", body: null, at: "", pull: null };
    const { stdout } = await run(cli, [pull ? "pr" : "issue", "view", number, "--repo", repository, "--json", pull ? PULL_FIELDS : ISSUE_FIELDS], { timeout: TIMEOUT_MS, maxBuffer: 1 << 24 });
    const said = JSON.parse(stdout);
    return {
      url, title: String(said.title), state: String(said.state), body: String(said.body ?? ""), at: String(said.createdAt),
      pull: pull ? {
        draft: said.isDraft === true, added: Number(said.additions), removed: Number(said.deletions), files: Number(said.changedFiles),
        from: String(said.headRefName), into: String(said.baseRefName), checks: (said.statusCheckRollup ?? []).map(checkOf),
      } : null,
    };
  };
  return kept(read);
};
