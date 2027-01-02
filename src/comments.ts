// The comments of an issue, read through `gh`, or with a key from Linear, while someone has its tab open.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { askLinear, kept, TIMEOUT_MS, TrackerProblem, type Issue } from "./reading.ts";
import type { Comment } from "./shared.ts";
import { issueAt } from "./workspaces.ts";

const run = promisify(execFile);

// One comment on each line, whatever page it is from.
const FILTER = ".[] | {author: .user.login, at: .created_at, text: .body}";
const commentOf = ({ author, at, text }: any): Comment => ({ author: author ? String(author) : null, at: String(at), text: String(text ?? "") });
const readGitHub = async (cli: string, { tracker, id }: Issue): Promise<Comment[]> => {
  const { stdout } = await run(cli, ["api", "--paginate", `repos/${tracker.at}/issues/${id}/comments?per_page=100`, "--jq", FILTER], { timeout: TIMEOUT_MS, maxBuffer: 1 << 26 })
    .catch((error) => {
      const why = String(error.stderr ?? "").trim().split("\n")[0]!.slice(0, 120) || (error.killed ? "it took too long" : `gh ended with ${error.code}`);
      throw new TrackerProblem(`GitHub could not be read: ${why}`);
    });
  try { return stdout.split("\n").filter(Boolean).map((line) => commentOf(JSON.parse(line))); }
  catch { throw new TrackerProblem("GitHub could not be read: gh gave something else than comments"); }
};

const LINEAR_QUERY = `query($id: String!, $after: String) { issue(id: $id) { comments(first: 100, after: $after) {
  nodes { body createdAt user { name } externalUser { name } botActor { name } } pageInfo { hasNextPage endCursor } } } }`;
const readLinear = async (folder: string, issue: Issue, limitMs: number): Promise<Comment[] | null> => {
  const signal = AbortSignal.timeout(limitMs); // One for all pages, since the browser does not wait much longer.
  const comments: Comment[] = [];
  let after: string | null = null;
  do {
    const said = await askLinear(folder, issue, LINEAR_QUERY, { after }, signal);
    if (!said) return null;
    const { nodes, pageInfo } = said.comments;
    for (const { body, createdAt, user, externalUser, botActor } of nodes) comments.push(commentOf({ author: (user ?? externalUser ?? botActor)?.name, at: createdAt, text: body }));
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (after);
  return comments;
};

// Null where Choreo cannot read them, as of a Linear organisation without a key.
export const openComments = (folder: string, cli = process.env.GH_CLI ?? "gh", limitMs = TIMEOUT_MS) => kept(async (url): Promise<Comment[] | null> => {
  const issue = issueAt(url);
  const comments = issue && await (issue.tracker.kind === "Linear" ? readLinear(folder, issue, limitMs) : readGitHub(cli, issue));
  return comments && comments.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
});
