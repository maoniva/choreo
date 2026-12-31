// Issue titles and states, and pull request checks, read through the `gh` CLI in the background.
// The board shows without them, so a failure only leaves them out.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { IssueInfo, PrInfo } from "./model.ts";

const run = promisify(execFile);
const BATCH = 40;
const FRESH_MS = 45_000;
const CLOSED_MS = 60 * 60_000; // What is closed is seldom reopened. What is merged never is.

type Result = "passed" | "failed" | "pending";
const resultOf = (node: any): Result => {
  const result = node.conclusion ?? node.state ?? null;
  if (result === null || result === "PENDING" || result === "EXPECTED") return "pending";
  return ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result) ? "passed" : "failed";
};

// The checks of a pull request's last commit, by name.
type Checks = { commit: string | undefined; results: Map<string, Result> };
// What gh may not read is null, or has an error (`gap`). A check that is missing so keeps what was known of it, as long as the
// commit is the same. Every check that was read counts as it is now.
const checksOf = (before: Checks | undefined, pullRequest: any, gap: boolean): Checks => {
  const commit = pullRequest.commits?.nodes?.[0]?.commit;
  if (!commit) return !before || pullRequest.commits?.nodes?.length === 0 ? { commit: undefined, results: new Map() } : before;
  const rollup = commit.statusCheckRollup;
  const nodes: any[] | null = rollup ? (rollup.contexts?.nodes ?? null) : []; // A commit without checks has no rollup.
  const missing = gap || nodes === null || nodes.includes(null);
  const results = new Map(missing && before?.commit === commit.oid ? before?.results : []);
  const seen = new Map<string, number>();
  nodes?.forEach((node, index) => {
    if (node === null) return;
    const name = String(node.name ?? node.context ?? index);
    const same = seen.get(name) ?? 0; // Checks of two workflows can have one name.
    seen.set(name, same + 1);
    results.set(`${name} ${same}`, resultOf(node));
  });
  return { commit: commit.oid, results };
};
const counted = ({ results }: Checks) => {
  const count = { passed: 0, failed: 0, pending: 0 };
  for (const result of results.values()) count[result] += 1;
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
          nodes { ... on CheckRun { name status conclusion } ... on StatusContext { context state } } } } } } } }`;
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
          const gap = errors.some((each) => Array.isArray(each?.path) && each.path[0] === `q${index}` && each.path.length > 2);
          const now = checksOf(checks.get(key), pullRequest, gap);
          checks.set(key, now);
          prs.set(key, { state: pullRequest.state, ...counted(now) });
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
    issue: (name: string) => {
      const [, project, number] = /^(Notebook|Choreo)\/(\d+)$/.exec(name) ?? [];
      if (!project) return undefined;
      const key = `maoniva/${project.toLowerCase()}/issue/${number}`;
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
