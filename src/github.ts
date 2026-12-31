// Issue titles and states, and pull request checks, read through the `gh` CLI in the background.
// The board shows without them, so a failure only leaves them out.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { IssueInfo, PrInfo } from "./model.ts";
import type { Workspace } from "./workspaces.ts";

const run = promisify(execFile);
const BATCH = 40;
const FRESH_MS = 45_000;
const CLOSED_MS = 60 * 60_000; // What is closed is seldom reopened. What is merged never is.

type CheckResult = "passed" | "failed" | "pending";
// Null is a check that was not read. One that is done without saying how is pending, or not read where gh gave an error.
const resultOf = (node: any, hadError: boolean): CheckResult | null => {
  if (node === null || (hadError && node.status === "COMPLETED" && !node.conclusion)) return null;
  const result = node.conclusion || node.state || null;
  if (result === null || result === "PENDING" || result === "EXPECTED") return "pending";
  return ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result) ? "passed" : "failed";
};

// The checks of a pull request's last commit, by name and suite. More than one can have the same of both.
type Checks = { commit: string | undefined; results: Map<string, CheckResult[]> };
const WORST_FIRST: CheckResult[] = ["failed", "pending", "passed"];
// Of checks that are called the same, those that were known and are not among the ones read now. Which those are is not said,
// so they are taken to be the ones with another result, the worst first.
const notRead = (known: CheckResult[], read: CheckResult[]): CheckResult[] => {
  const others = [...known];
  for (const result of read) if (others.includes(result)) others.splice(others.indexOf(result), 1);
  return others.sort((a, b) => WORST_FIRST.indexOf(a) - WORST_FIRST.indexOf(b)).slice(0, Math.max(0, known.length - read.length));
};
// Every check that was read counts as it is now. One that gh could not read, which is null or missing where gh gave
// an error for the pull request (`hadError`), keeps what was known of it on the same commit.
const checksOf = (before: Checks | undefined, pullRequest: any, hadError: boolean): Checks => {
  const commits = pullRequest.commits?.nodes;
  const commit = commits?.[0]?.commit;
  if (!commit) return before && commits?.length !== 0 ? before : { commit: undefined, results: new Map() };
  const rollup = commit.statusCheckRollup;
  const nodes: any[] | null = rollup ? (rollup.contexts?.nodes ?? null) : []; // A commit without checks has no rollup.
  const results = new Map<string, CheckResult[]>();
  let whole = !hadError && nodes !== null;
  nodes?.forEach((node, index) => {
    const result = resultOf(node, hadError);
    if (result === null) { whole = false; return; }
    const key = JSON.stringify([node.name ?? node.context ?? index, node.checkSuite?.id]);
    results.set(key, [...(results.get(key) ?? []), result]);
  });
  if (!whole && before && commit.oid && before.commit === commit.oid)
    for (const [key, known] of before.results) { const read = results.get(key) ?? []; results.set(key, [...read, ...notRead(known, read)]); }
  return { commit: commit.oid, results };
};
const counted = ({ results }: Checks) => {
  const count = { passed: 0, failed: 0, pending: 0 };
  for (const result of [...results.values()].flat()) count[result] += 1;
  return count;
};

const answerIn = (output: unknown): { data: Record<string, any>; errors: any[] } | null => {
  try {
    const { data, errors } = JSON.parse(String(output));
    return data ? { data, errors: Array.isArray(errors) ? errors : [] } : null;
  } catch { return null; }
};

export const openGitHub = () => {
  const issues = new Map<string, IssueInfo>();
  const prs = new Map<string, PrInfo>();
  const checks = new Map<string, Checks>();
  const dueAt = new Map<string, number>();
  const wanted = new Set<string>();
  let busy = false;
  let problem: string | null = null;

  const want = (key: string) => {
    if (Date.now() > (dueAt.get(key) ?? 0)) wanted.add(key);
  };

  const field = (key: string, index: number) => {
    const [, owner, name, kind, number] = /^([\w.-]+)\/([\w.-]+)\/(issue|pull)\/(\d+)$/.exec(key)!;
    const body = kind === "issue"
      ? `issue(number: ${number}) { title state }`
      : `pullRequest(number: ${number}) { state commits(last: 1) { nodes { commit { oid statusCheckRollup { contexts(first: 100) {
          nodes { ... on CheckRun { name status conclusion checkSuite { id } } ... on StatusContext { context state } } } } } } } }`;
    return `q${index}: repository(owner: "${owner}", name: "${name}") { ${body} }`;
  };

  const refresh = async () => {
    if (busy || wanted.size === 0) return;
    busy = true;
    const keys = [...wanted].slice(0, BATCH);
    for (const key of keys) { wanted.delete(key); dueAt.set(key, Date.now() + FRESH_MS); }
    try {
      const query = `query { ${keys.map(field).join("\n")} }`;
      // gh exits 1 when one of the numbers is missing or may not be read, and still prints the rest, with null for what is not there.
      const { stdout } = await run(process.env.GH_CLI ?? "gh", ["api", "graphql", "-f", `query=${query}`], { timeout: 20_000, maxBuffer: 1 << 24 })
        .catch((error) => { if (answerIn(error.stdout)) return error; throw error; });
      const answer = answerIn(stdout);
      if (!answer) throw new Error("gh gave no data");
      const { data, errors } = answer;
      keys.forEach((key, index) => {
        const { issue, pullRequest } = data[`q${index}`] ?? {};
        if (issue) {
          issues.set(key, { title: issue.title, closed: issue.state === "CLOSED" });
          if (issue.state === "CLOSED") dueAt.set(key, Date.now() + CLOSED_MS);
        }
        if (pullRequest) {
          const hadError = errors.some((each) => Array.isArray(each?.path) && each.path[0] === `q${index}` && each.path.length > 2);
          const read = checksOf(checks.get(key), pullRequest, hadError);
          checks.set(key, read);
          prs.set(key, { state: pullRequest.state, ...counted(read) });
          if (pullRequest.state !== "OPEN") dueAt.set(key, pullRequest.state === "MERGED" ? Infinity : Date.now() + CLOSED_MS);
        }
      });
      problem = null;
    } catch (error) {
      problem = `GitHub could not be read: ${String((error as Error).message).split("\n")[0]!.slice(0, 120)}`;
      console.error(problem);
    } finally { busy = false; }
  };
  setInterval(() => void refresh(), 1500).unref();

  return {
    // Reads all that has been asked for so far.
    settle: async () => { while (wanted.size > 0 && problem === null) { await refresh(); await new Promise((done) => setTimeout(done, 20)); } },
    problem: () => problem,
    issue: ({ tracker, valid }: Workspace, id: string) => {
      if (tracker.kind !== "GitHub" || !valid(id)) return undefined;
      const key = `${tracker.at}/issue/${id}`;
      want(key);
      return issues.get(key);
    },
    pr: (url: string) => {
      const key = url.replace("https://github.com/", "");
      want(key);
      return prs.get(key);
    },
  };
};
