// Issue titles and states, and pull request checks, read through the `gh` CLI in the background.
// The board shows without them, so a failure only leaves them out.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { IssueInfo, PrInfo } from "./model.ts";

const run = promisify(execFile);
const BATCH = 40;
const FRESH_MS = 45_000;
const CLOSED_MS = 60 * 60_000; // What is closed is seldom reopened. What is merged never is.

const dataIn = (output: unknown): Record<string, any> | null => {
  try { return JSON.parse(String(output)).data ?? null; } catch { return null; }
};

export const openGitHub = () => {
  const issues = new Map<string, IssueInfo>();
  const prs = new Map<string, PrInfo>();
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
      : `pullRequest(number: ${number}) { state commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) {
          nodes { ... on CheckRun { status conclusion } ... on StatusContext { state } } } } } } } }`;
    return `q${index}: repository(owner: "${owner}", name: "${name}") { ${body} }`;
  };

  const counts = (nodes: any[]) => {
    const count = { passed: 0, failed: 0, pending: 0 };
    for (const node of nodes) {
      const result = node.conclusion ?? node.state ?? null;
      if (result === null || result === "PENDING" || result === "EXPECTED") count.pending += 1;
      else if (["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result)) count.passed += 1;
      else count.failed += 1;
    }
    return count;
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
        .catch((error) => { if (dataIn(error.stdout)) return error; throw error; });
      const data = dataIn(stdout);
      if (!data) throw new Error("gh gave no data");
      keys.forEach((key, index) => {
        const { issue, pullRequest } = data[`q${index}`] ?? {};
        if (issue) {
          issues.set(key, { title: issue.title, closed: issue.state === "CLOSED" });
          if (issue.state === "CLOSED") dueAt.set(key, Date.now() + CLOSED_MS);
        }
        if (pullRequest) {
          const nodes = pullRequest.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes ?? [];
          prs.set(key, { state: pullRequest.state, ...counts(nodes.filter((node: unknown) => node !== null)) });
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
