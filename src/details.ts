// The description of an issue and all of a pull request, read through `gh`, or with a key from Linear, once someone opens them.
import { askGitHub, askLinear, kept } from "./reading.ts";
import { issueAt } from "./workspaces.ts";
import type { Check, CheckState, Details } from "./shared.ts";

// How a check stands, from what `gh` gives of it. One that does not say is pending.
export const checkStateOf = (node: any): CheckState => {
  const result = String(node?.conclusion || node?.state || "PENDING");
  return ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result) ? "passed" : ["PENDING", "EXPECTED"].includes(result) ? "pending" : "failed";
};
// `gh` gives the year 1 for a time that there is not.
const timeOf = (time: unknown) => (Date.parse(String(time)) > 0 ? String(time) : null);
// GitHub has two kinds: a run, and a status that something else set, which has other names for the same and no end.
const checkOf = (node: any): Check => {
  const url = String(node?.detailsUrl || node?.targetUrl || "");
  const from = timeOf(node?.startedAt);
  const to = timeOf(node?.completedAt);
  const runs = node?.status === "IN_PROGRESS" || node?.state === "PENDING";
  const isTimed = from !== null && (runs || (to !== null && node?.conclusion !== "SKIPPED"));
  const state = checkStateOf(node);
  return { name: String(node?.name ?? node?.context ?? "Check"), state: state === "pending" && !runs && to === null ? "waiting" : state, url: /^https?:\/\//.test(url) ? url : null, from: isTimed ? from : null, to: isTimed && !runs ? to : null };
};
// With its workflow before the name, where one of another workflow has the same.
const checksOf = (nodes: any[]): Check[] => {
  const all = nodes.map((node) => ({ check: checkOf(node), workflow: node?.workflowName }));
  return all.map(({ check, workflow }) => (workflow && all.some((other) => other.check.name === check.name && other.workflow !== workflow) ? { ...check, name: `${workflow} / ${check.name}` } : check));
};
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
    const said = await askGitHub(cli, [pull ? "pr" : "issue", "view", number, "--repo", repository, "--json", pull ? PULL_FIELDS : ISSUE_FIELDS], "details", JSON.parse);
    return {
      url, title: String(said.title), state: String(said.state), body: String(said.body ?? ""), at: String(said.createdAt),
      pull: pull ? {
        draft: said.isDraft === true, added: Number(said.additions), removed: Number(said.deletions), files: Number(said.changedFiles),
        from: String(said.headRefName), into: String(said.baseRefName), checks: checksOf(said.statusCheckRollup ?? []),
      } : null,
    };
  };
  return kept(read);
};
