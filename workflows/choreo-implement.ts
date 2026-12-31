import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";

const { workflow, agent, ask, step, invoke, within, stop, title, issues, pullRequests } = T3;

// Choreo's own version of Notebook's implement.ts. It lives in Choreo's repository, and `tools/deploy.sh live` copies it to
// ~/.t3/workflows, where T3 Code reads it. `T3`, `Effect`, `Schema`, `Option` and `Schedule` are globals that T3 gives.

const HOME = homedir();
const PROJECT = `${HOME}/code/choreo`;
const REPO = "maoniva/choreo";
const INTEGRATION_FOLDER = "/var/tmp/choreo/integration";
const REVIEW_ROUNDS = 3;
const HEAVY_POOL = "choreo-heavy";
const HEAVY_LIMIT = 3;

const opusMedium = {
  instanceId: "claudeAgent",
  model: "claude-opus-5-6",
  options: [{ id: "effort", value: "medium" }],
};
const fableMedium = {
  instanceId: "claudeAgent",
  model: "claude-fable-5-2",
  options: [{ id: "effort", value: "medium" }],
};
const REVIEWERS = [
  { name: "fable", model: fableMedium },
  { name: "opus", model: opusMedium },
];
type Reviewer = (typeof REVIEWERS)[number];
// A ticket filed by fileOpenFindings fixes findings that two reviewers already named, so one
// reviewer is enough for it (owner, 2026-12-20). It keeps its usual step name. Opus is the one, since
// from 20 to 26 December it named 105 of the reviews' blocking bugs to Fable's 30 (owner, 2026-12-26).
const FOLLOW_UP_REVIEWERS: ReadonlyArray<Reviewer> = REVIEWERS.filter((reviewer) => reviewer.name === "opus");
const FOLLOW_UP_TITLE = /^Fix the review findings #\d+ merged with at /;
const reviewersSaid = (count: number) => (count === 1 ? "one reviewer" : "two reviewers");

const issueUrl = (number: number) => `https://github.com/${REPO}/issues/${number}`;

// A decision only the owner can make, which an agent hands back instead of asking a person itself.
// An AskUserQuestion inside a run is shown nowhere anyone looks, and the run waits on it unseen
// (one fixer waited 2¼ hours that way). See askingAgent.
const OwnerOption = Schema.Struct({ label: Schema.String, description: Schema.String });
const OwnerQuestion = Schema.Struct({
  question: Schema.String,
  options: Schema.Array(OwnerOption),
  recommendation: Schema.String,
  why: Schema.String,
});
type OwnerQuestionType = typeof OwnerQuestion.Type;

// A file for the owner, such as a screenshot, a video or a report, shown on Choreo, the web page of the runs. `path` is
// absolute and outside the checkout. A cloud agent gives the number of its upload link, and the file's `name`.
const Artifact = Schema.Struct({ path: Schema.String, caption: Schema.String, name: Schema.optional(Schema.String) });
type ArtifactType = typeof Artifact.Type;

const Finding = Schema.Struct({
  summary: Schema.String,
  place: Schema.String,
  blocking: Schema.Boolean,
});
const Review = Schema.Struct({
  findings: Schema.Array(Finding),
  owner: Schema.optional(OwnerQuestion),
  needsMac: Schema.optional(Schema.Boolean),
  artifacts: Schema.optional(Schema.Array(Artifact)),
  questions: Schema.optional(Schema.Array(OwnerQuestion)),
});

// A part of a ticket its implementer hands on as a ticket of its own. `after` holds the indexes of
// earlier slices in the same list that it waits for.
const Slice = Schema.Struct({
  title: Schema.String,
  body: Schema.String,
  after: Schema.Array(Schema.Number),
});
// A ticket that was split: the issues filed for its slices, and whether the run built part of the
// ticket before it split, which then needs a partial merge.
const SplitResult = Schema.Struct({
  slices: Schema.Array(Schema.Number),
  built: Schema.Boolean,
});
const TicketResult = Schema.Struct({
  branch: Schema.String,
  worktree: Schema.String,
  head: Schema.String,
  rounds: Schema.Number,
  notes: Schema.Array(Finding),
  split: Schema.optional(SplitResult),
  // What the agents said is left although they finished, one entry for each that said so.
  left: Schema.optional(Schema.Array(Schema.String)),
  // The newest files its agents made for the owner, at most ARTIFACTS_TOLD.
  artifacts: Schema.optional(Schema.Array(Artifact)),
  // The branch changed nothing beyond the base, so the ticket was closed as done, with nothing to merge.
  done: Schema.optional(Schema.Boolean),
});

// What an implementer or fixer returns at the end of each turn. A turn that ends is read as the
// agent's answer, so `finished: false` is how an agent that stopped early says so, and the
// workflow sends it back to work instead of on to review, unless it answered with a `split`.
const Answer = Schema.Struct({
  finding: Schema.String,
  accepted: Schema.Boolean,
  reason: Schema.String,
});
const Progress = Schema.Struct({
  branch: Schema.String,
  worktree: Schema.String,
  head: Schema.String,
  finished: Schema.Boolean,
  left: Schema.String,
  answers: Schema.Array(Answer),
  split: Schema.optional(Schema.Array(Slice)),
  owner: Schema.optional(OwnerQuestion),
  // The Mac did not answer: the run waits for it and sends the agent on (askingAgent).
  needsMac: Schema.optional(Schema.Boolean),
  artifacts: Schema.optional(Schema.Array(Artifact)),
  questions: Schema.optional(Schema.Array(OwnerQuestion)),
});
// Every finding so far, with the implementer's answer, so a later round neither repeats a
// declined suggestion nor loses track of an accepted one.
type LedgerEntry = typeof Finding.Type & { round: number; answer?: typeof Answer.Type };
const SUGGESTION_LIMIT = 8;
const CONTINUE_TURNS = 6;

const FOREGROUND_RULE = `
Run every build, test and check in the foreground: call Bash with \`timeout: 600000\` and leave out
\`run_in_background\`, Monitor and \`t3_background_wait\`. \`livetree task\` queues heavy work, so a
command may wait minutes before it starts; that wait belongs inside the Bash call. A command that
passes Bash's 10 minutes is moved to the background: wait for it with foreground Bash calls that
read its output file, as many as it takes, until it has finished. Your turn
ending is read as your answer, so end it only when the work asked of you is done.`;

// Added to the brief of every agent a run starts (askingAgent), so a continued thread has it already.
const QUESTION_RULE = `
Decide what you can yourself. The owner's standing rule: never block on their testing; test as far as you can, finish,
and file an issue for what is left. A question for them is rare: ask only
for a decision that is truly theirs, such as closing a spec with a criterion unmet or changing what a spec asks for.
A question has \`question\` (standing alone), \`options\` (2 to 4, each a short \`label\` and a \`description\`),
\`recommendation\` (the label you would pick) and \`why\`.
- As a rule, take your recommendation, finish, and return the question in \`questions\` (at most 3), once
  and never again in a later turn. If the owner chooses otherwise,
  the tickets are changed later.
- Only when going on would be wasted or hard to undo if they chose otherwise, end your turn with that one question as
  \`owner\` instead, the rest of the result saying where the work stands. The ticket waits, and the answer comes in this
  thread.
- Leave both out otherwise.
- Never call AskUserQuestion, \`request_secret\` or another tool that waits on a person: nobody sees it here.
- For what only a person can do, such as typing a password, find the open \`ready-for-human\` issue that holds it, or
  file one, blocking nothing and as no sub-issue of the spec, since the run would take it for a ticket. Name it in a comment on your ticket and finish the rest;
  \`finished\` does not wait for it.
Write every result, comment and message for its reader: what they must know or do, in as few words as are clear.`;

// Work on the owner's Mac, which only the apps in src-tauri need.
const DEVICE_RULE = `
Only the apps in \`src-tauri/\` need the Mac, through \`node tools/app.ts\` (docs/app.md). When it does not answer, do the
rest of your work first, then end your turn with \`needsMac: true\` and \`finished: false\` in your result: the workflow waits
for the Mac and sends you on. Never ask the owner whether the Mac is back. Leave \`needsMac\` out otherwise.`;

// Choreo reads and writes the T3 Code that runs this very workflow, and its page is what the owner follows it on.
const SAFETY_RULE = `
Test only on stand-ins, as \`test/fixture.ts\` and \`npm run test:browser\` make them: never send to a real T3 thread, answer
a real question, or touch the running Choreo, its folder or its service. \`tools/deploy.sh\` is the workflow's to run.
The repository is public, and so are its issues, branches and pull requests: write no name of a machine or tailnet, install
link, key, device id, or text from the owner's threads, notes or messages in any of them.`;

const ARTIFACT_LIMIT = 6;
const ARTIFACT_RULE = `
\`artifacts\`: files worth the owner's time, at most ${ARTIFACT_LIMIT}, each an absolute \`path\` outside the checkout and a short
\`caption\` saying what to look at. Screenshots when the work changes something a person sees, a short video when it moves,
or a report they need. Show the stand-in's data only, never the owner's. Leave it out otherwise.`;

const progressRule = (base: string) => `
End your turn by calling \`t3_submit_output\` with: \`branch\` (\`git branch --show-current\`),
\`worktree\` (\`git rev-parse --show-toplevel\`), \`head\` (\`git rev-parse HEAD\`), \`finished\` (true
only when every part of the work is committed, \`git status --porcelain\` prints nothing, and
\`livetree task precheck -- --base ${base}\` passed on that head), \`left\` (what is still to
do, or an empty string; when you are finished, only what someone else has to know or do, which is put on the
ticket and given to the agent that looks after the run), and \`answers\`: one entry for each finding you were given in this turn,
its \`finding\` copied from the finding's summary, \`accepted\`, and a one-line \`reason\` (what you
changed, or why the finding is wrong or not worth it); an empty list when you were given none.
Leave \`split\` out unless you split the ticket as described above.
${ARTIFACT_RULE}`;

// ---------------------------------------------------------------------------------------------
// GitHub and git, read and written in code.

const gh = (args: ReadonlyArray<string>) =>
  execFileSync("gh", [...args], {
    cwd: PROJECT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }).trim();

const ghLines = (args: ReadonlyArray<string>) => {
  const out = gh(args);
  return out === "" ? [] : out.split("\n");
};

const gitIn = (folder: string, args: ReadonlyArray<string>) =>
  execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();

const runGit = (args: ReadonlyArray<string>) => gitIn(PROJECT, args);

const gitSucceeds = (args: ReadonlyArray<string>) => {
  try {
    runGit(args);
    return true;
  } catch {
    return false;
  }
};

const openBlockers = (number: number) =>
  ghLines([
    "api",
    "--paginate",
    `repos/${REPO}/issues/${number}/dependencies/blocked_by?per_page=100`,
    "--jq",
    '.[] | select(.state == "open") | .number',
  ]).map(Number);

// The spec's own labels, such as spec-notes, which a slice filed under it carries too.
const specLabelsOf = (spec: number) =>
  spec === 0
    ? []
    : ghLines([
        "api",
        `repos/${REPO}/issues/${spec}`,
        "--jq",
        '.labels[].name | select(startswith("spec-"))',
      ]);

const issueNumberOf = (url: string) => {
  const found = /\/issues\/(\d+)/.exec(url);
  if (found === null) throw new Error(`gh printed no issue address: ${url}`);
  return Number(found[1]);
};

const GH_RETRY = { times: 2, schedule: Schedule.exponential("10 seconds") };

// ---------------------------------------------------------------------------------------------
// implement-ticket: implement one ticket, then up to three rounds of review and fixes, and a fourth while a blocking finding is open. An
// implementer may split a ticket too big for its turns: the slices are filed as tickets, and what
// it built is reviewed as a partial step.

const SPLIT_FORMAT = (ticket: number, base: string) => `
Write each slice's body in the repo's ticket format: a
\`## Parent\` section linking the spec, \`## What to build\` (opening with "Split out of
#${ticket}"), \`## Acceptance criteria\` as checkboxes, and the line "Built test first, in its own
worktree, on a branch off \`${base}\`. Only the tests of what it changes are run, then
\`livetree task precheck\`; GitHub runs the full checks on its pull request." Leave out a \`## Blocked by\` section: the workflow writes it, with the
blocking edges, when it files the slices.`;

const splitRule = (ticket: number, base: string) => `
As soon as you see that what is left of #${ticket} is more than about seven more turns of work,
split it instead of going on. Do not split off a sliver: a part built is merged on its own only
when it is a real piece of the ticket, not a few lines of preparation; keep such lines with the
slice that needs them, or build on. You may split at any turn, the first or a later one: something
the ticket needs may only show once part of it is built, and a split then is right.
- A ticket whose body says it was split out of another ticket is a slice. A slice is split only
  after part of it is built and committed: a split of a slice with nothing built is refused, and
  you are sent back to build. Build the first part that stands alone, then split off the rest.
- Before you answer, survey all of what is left, not only the first thing in your way: read the
  code the rest of the ticket touches and list everything it needs that is missing, such as a
  field the server does not give, so one split names every slice you can foresee and slices that do not
  depend on each other can be built at the same time. A later run may still split again for what
  could not be foreseen.
- Commit what is built so far, so \`git status --porcelain\` prints nothing and
  \`livetree task precheck -- --base ${base}\` passes on that head. What is built is reviewed and
  merged on its own, so it must stand alone: nothing half done, no check broken. If nothing is
  built yet, that is fine too.
- Answer with \`finished: false\`, \`left\` saying what stays in #${ticket} once the slices are
  taken out (the ticket keeps only that, and runs again after its slices merge), and \`split\`:
  the slices in the order they should be built, each with \`title\`, \`body\` and \`after\` (the
  indexes, counting from 0, of earlier slices in this list that it waits for; an empty list if
  none). Each slice is a vertical slice that one agent builds in one fresh worktree in about three
  turns. A slice whose work cannot be built and tested without the Mac, Apple's SDKs or this machine has the line
  \`Needs the Mac.\`, alone, at the top of its body.
${SPLIT_FORMAT(ticket, base)}`;

const implementBrief = (ticket: number, base: string) => `
Build GitHub issue #${ticket} of ${REPO} test first, with the tdd skill.

You are in a fresh worktree on a branch made from \`${base}\`, a local branch that may not exist on
origin. Read the ticket and the spec it is part of before you start, and each issue a ticket links
as you come to it. If the ticket opens with a note that it was split, an earlier run built part of
it and its slices took more: build only what the note says is left. If it was blocked by an issue outside its spec whose
work is in \`main\` and not in your branch, merge \`origin/main\` into your branch first. Run only the tests of
what you change until the end, then run \`livetree task precheck -- --base ${base}\` and fix what it
reports.

Commit your work. As the last step, merge \`${base}\` into your branch (it may have moved while
you worked), resolve any conflicts, and commit the merge.
${splitRule(ticket, base)}
${SAFETY_RULE}
${DEVICE_RULE}
${FOREGROUND_RULE}
${progressRule(base)}`;

const continueBrief = (ticket: number, left: string, base: string) => `
You are not finished${left === "" ? "" : `: ${left}`}. Carry on from where you are; do not start
over. Finish the work, commit it, and leave the worktree clean. If you answered with a split
before, answer with the same split once the worktree is clean.
${splitRule(ticket, base)}
${FOREGROUND_RULE}
${progressRule(base)}`;

const BLOCKING_RULE = `
A finding blocks the merge only when it is one of these, and says which:
- a bug: name the input or state and the wrong result it gives;
- a Done or acceptance criterion of the ticket left unmet: quote it;
- a test you ran to show a bug, and that fails: name it and what it prints;
- a broken rule written in AGENTS.md, README.md, docs/ or an ADR, or a word GLOSSARY.md says to avoid: quote it.
A criterion only a person can meet, such as one that needs a password typed, or one an open issue
labelled \`ready-for-human\` holds, never blocks: name it once, as a suggestion that gives that issue or
asks for one, and leave it out of later rounds.
Everything else is a suggestion, with \`blocking: false\`: naming, structure, a missing extra test,
a clearer comment, style. Return every blocking finding, and at most ${SUGGESTION_LIMIT} suggestions,
the most worthwhile first. The implementer reads every suggestion and may accept or decline it.`;

// Said to reviewers and the fixer when the work is the built part of a ticket that was split.
const partialNote = (ticket: number, slices: ReadonlyArray<typeof Slice.Type>) =>
  slices.length === 0
    ? ""
    : `
This is a partial step. The implementer of #${ticket} split the rest of the ticket into the slices
below, which are filed as tickets of their own and built later; #${ticket} keeps what they leave.
The work here must stand on its own: correct, tested, and passing the checks. An acceptance
criterion of #${ticket} that a slice takes over is not unmet, and is not a finding.

${JSON.stringify(slices.map((slice) => ({ title: slice.title, body: slice.body })), null, 2)}`;

const ledgerText = (ledger: ReadonlyArray<LedgerEntry>) =>
  ledger.length === 0
    ? ""
    : `
Earlier rounds' findings and the implementer's answers:

${JSON.stringify(ledger, null, 2)}

Check that each accepted finding was done. Do not raise again a finding the implementer declined,
unless you can show it is a bug, an unmet criterion, a failing check or a broken written rule;
then raise it as blocking and answer the implementer's reason.`;

// From round 2 on, a review covers only the commits since the last reviewed head and whether the
// earlier blocking findings were dealt with, so later rounds converge instead of finding afresh.
const laterRoundText = (since: string, head: string, base: string) =>
  since === ""
    ? ""
    : `
An earlier round reviewed the whole change at \`${since}\`. Review only what changed since:
\`git diff ${since}..${head}\` (it may include a merge of \`${base}\`; review the ticket's own
changes, not what the merge brought in). Check that each earlier blocking finding is fixed, or
declined with evidence that holds. Raise a new blocking finding only for something these changes
introduce or break; do not review the rest of the branch again.`;

const reviewBrief = (
  ticket: number,
  head: string,
  base: string,
  worktree: string,
  ledger: ReadonlyArray<LedgerEntry>,
  partial: string,
  since: string,
) => `
Review the work for GitHub issue #${ticket} of ${REPO}.

The work is commit \`${head}\`, checked out in \`${worktree}\`. Run every command there, and read
files there, not in the folder you start in. Use the code-review skill on
\`git diff ${base}...${head}\`, with issue #${ticket} as the originating ticket. If HEAD there is
not \`${head}\`, or \`git status --porcelain\` prints anything, the implementer is still working:
return a single blocking finding saying so, and review nothing.

Change no files and commit nothing, and leave HEAD on its branch: read other commits with
\`git show\`, never a checkout. Skip what a merge of \`origin/main\` brought in. Say that, in those words, in the brief of every sub-agent you
start. Do not run \`livetree task precheck\`, \`npm run check\` or \`npm run test:browser\` in full,
nor tell a sub-agent to: the implementer ran precheck on this head, and GitHub runs
the full checks on the pull request once review passes. Run a test only to show a bug you suspect,
or for this: when the change rebuilds a control a person uses, run one browser script on the base and on
the change that presses and releases it, presses and moves off it, cancels a touch on it, starts a drag on it,
hovers it and right-clicks it. A difference the ticket does not ask for is a bug. Write the script
and check out the base in copies under \`/var/tmp\`, never in \`${worktree}\`, and remove them after.
${SAFETY_RULE}
${partial}${laterRoundText(since, head, base)}
${BLOCKING_RULE}
${ledgerText(ledger)}
If you made screenshots or files that show the change or a finding, return them as \`artifacts\`: \`path\` (absolute,
outside the checkout) and a short \`caption\`.
${FOREGROUND_RULE}`;

const fixBrief = (
  findings: ReadonlyArray<typeof Finding.Type>,
  ticket: number,
  base: string,
  partial: string,
  reviewerCount: number,
) => `
${reviewerCount === 1 ? "A reviewer" : "Two reviewers"} reviewed your work. These findings block the merge:

${JSON.stringify(findings.filter((finding) => finding.blocking), null, 2)}

These are suggestions:

${JSON.stringify(findings.filter((finding) => !finding.blocking), null, 2)}
${
  partial === ""
    ? ""
    : `
You split the ticket, so this work is merged as a partial step: fix only what concerns the work
here, decline a finding that belongs to one of your slices, and answer \`finished: true\` once the
fixes are done. Do not split again.`
}${
  partial !== ""
    ? ""
    : `
If fixing a blocking finding is more than about two turns of work, split that work off instead of
leaving it half done: fix what is cheap, commit, and answer as the rule below says. What is built
is then reviewed and merged as a partial step, and the slice is filed as a ticket.
${splitRule(ticket, base)}
`
}
Fix each blocking finding, test first where it changes behaviour, unless you can show it is wrong:
then decline it and give the evidence (a command and what it prints, or the line that disproves
it). For each suggestion, accept it and make the change, or decline it with a one-line reason;
take the ones that make the work clearly better and are cheap, and decline the rest. Answer every
finding in \`answers\`. When the ticket asks for one commit per
finding, fold each fix into its finding's commit: \`git commit --fixup=<that commit>\`, then
\`GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash <the commit before your first one>\`, before
you run precheck. Run \`livetree task precheck -- --base ${base}\`. If \`${base}\` has moved, leave it:
the workflow merges it in.
${FOREGROUND_RULE}
${progressRule(base)}`;

// What `livetree task precheck` printed when it failed in `worktree`, or "" when it passed. Run
// after a fixer took only suggestions, in place of another review round.
const PRECHECK_TIMEOUT_MS = 45 * 60 * 1000;
const LIVETREE_FOLDER = `${HOME}/.nvm/versions/node/v24.21.0/bin`;
const precheckProblem = (worktree: string, base: string) =>
  Effect.promise(
    () =>
      new Promise<string>((resolve) => {
        execFile(
          "livetree",
          ["task", "precheck", "--", "--base", base],
          {
            cwd: worktree,
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
            timeout: PRECHECK_TIMEOUT_MS,
            env: { ...process.env, PATH: `${LIVETREE_FOLDER}:${process.env.PATH ?? ""}` },
          },
          (error, stdout, stderr) =>
            resolve(error === null ? "" : `${String(error)}\n${stdout}\n${stderr}`.slice(-4000)),
        );
      }),
  );

// Why a worktree is not ready to review or merge at `head`, or "" when it is.
const worktreeProblem = (worktree: string, head: string) =>
  Effect.sync(() => {
    try {
      const git = (args: ReadonlyArray<string>) => gitIn(worktree, args);
      const problems: Array<string> = [];
      const at = git(["rev-parse", "HEAD"]);
      if (!at.startsWith(head) && !head.startsWith(at)) {
        problems.push(`HEAD is ${at}, not the submitted ${head}`);
      }
      const dirty = git(["status", "--porcelain"]);
      if (dirty !== "") problems.push(`uncommitted changes:\n${dirty}`);
      return problems.join("; ");
    } catch (error) {
      return `could not read the worktree: ${String(error)}`;
    }
  });

// Checks out the ticket's branch again in a clean worktree that a reviewer left on another commit,
// when the branch still points at the reviewed head. Anything else is left for worktreeProblem.
const putBranchBack = (worktree: string, branch: string, head: string) =>
  Effect.sync(() => {
    try {
      if (branch === "" || gitIn(worktree, ["status", "--porcelain"]) !== "") return;
      const commitOf = (ref: string) => gitIn(worktree, ["rev-parse", "--verify", `${ref}^{commit}`]);
      if (gitIn(worktree, ["branch", "--show-current"]) === branch) return;
      if (commitOf(`refs/heads/${branch}`) === commitOf(head)) gitIn(worktree, ["checkout", "-q", branch]);
    } catch {
      // worktreeProblem says what is wrong
    }
  });

// The worktree's actual HEAD, and why it is not ready, or "". A HEAD that differs from the one an
// agent submitted is no problem here: an agent can mistype its own hash, and the HEAD of a clean
// worktree is what gets reviewed.
const WorktreeState = Schema.Struct({ head: Schema.String, problem: Schema.String });
const worktreeState = (worktree: string, submitted: string) =>
  Effect.sync(() => {
    try {
      const head = gitIn(worktree, ["rev-parse", "HEAD"]);
      const dirty = gitIn(worktree, ["status", "--porcelain"]);
      return { head, problem: dirty === "" ? "" : `uncommitted changes:\n${dirty}` };
    } catch (error) {
      return { head: submitted, problem: `could not read the worktree: ${String(error)}` };
    }
  });

const hasSplit = (progress: typeof Progress.Type) => (progress.split?.length ?? 0) > 0;

// Whether the ticket is a slice of another ticket and its branch has nothing built yet. Such a
// ticket may not split: slices of slices of slices cost a review and a merge each.
const sliceWithNothingBuilt = (ticket: number, worktree: string, base: string) =>
  Effect.try({
    try: () => {
      const body = gh(["issue", "view", String(ticket), "-R", REPO, "--json", "body", "--jq", ".body"]);
      if (!/Split out of\s+#\d+/.test(body)) return false;
      return gitIn(worktree, ["diff", "--name-only", `${base}...HEAD`]) === "";
    },
    catch: (error) => new Error(`could not tell whether #${ticket} is a slice: ${String(error)}`),
  });

const SLICE_MUST_BUILD =
  "this ticket is a slice of another ticket, so it is not split before part of it is built: build and commit the first part that stands alone, then split off the rest or finish";

// Sends an implementer back to work until it says it is finished, or, when `acceptSplit`, that it
// split the ticket, and its worktree agrees.
const settle = (
  place: QuestionPlace,
  name: string,
  thread: unknown,
  first: typeof Progress.Type,
  ticket: number,
  base: string,
  acceptSplit: boolean,
) =>
  Effect.gen(function* () {
    let progress = first;
    for (let turn = 1; ; turn++) {
      const state = yield* step(
        `${name}/check/${turn}`,
        { returns: WorktreeState },
        worktreeState(progress.worktree, progress.head),
      );
      if (state.problem === "") progress = { ...progress, head: state.head };
      const done = progress.finished || (acceptSplit && hasSplit(progress));
      const refused =
        !progress.finished && acceptSplit && hasSplit(progress) && state.problem === ""
          ? yield* step(
              `${name}/slice-split/${turn}`,
              { returns: Schema.Boolean, retry: GH_RETRY },
              sliceWithNothingBuilt(ticket, progress.worktree, beganFrom(thread, base)),
            )
          : false;
      if (done && state.problem === "" && !refused) {
        if (progress.finished) keepLeft(place, progress.left);
        return progress;
      }
      const left = [progress.finished ? "" : progress.left, state.problem, refused ? SLICE_MUST_BUILD : ""]
        .filter(Boolean)
        .join("; ");
      if (turn > CONTINUE_TURNS) {
        return yield* stop(
          `${name} did not finish after ${CONTINUE_TURNS} more turns: ${left || "no reason given"}`,
        );
      }
      const resumed = yield* askingAgent(
        place,
        `${name}/continue/${turn}`,
        { thread, brief: continueBrief(ticket, left, base), returns: Progress },
        true,
      );
      progress = resumed.value;
    }
  });

const GIT_ENV = {
  GIT_SSH_COMMAND: "ssh -o ServerAliveInterval=20 -o ServerAliveCountMax=30",
};
const PUSH_TIMEOUT_MS = 2 * 60 * 60 * 1000;

// Pushes `worktree`'s HEAD to origin as `branch`. GitHub runs the checks on the pull request, so
// the push itself runs nothing. "" when the push went through, else the end of its output.
const pushBranch = (worktree: string, branch: string, options: { replace: boolean }) =>
  Effect.promise(async () => {
    const flags = [options.replace ? "--force" : "", "--no-verify"].filter(Boolean).join(" ");
    const pushed = await runAsync(
      "bash",
      ["-lc", `git push ${flags} origin HEAD:refs/heads/${branch}`],
      worktree,
      { ...process.env, ...GIT_ENV },
      PUSH_TIMEOUT_MS,
    );
    return pushed.ok ? "" : pushed.output.slice(-6000);
  });

// The checks that GitHub requires on `main` and `spec-*`, read on each wait since other work adds to them; these are the
// fallback when they cannot be read.
const REQUIRED_CHECKS = ["check", "browser", "app", "public"];
const requiredChecks = async () => {
  try {
    const out = await ghAsync([
      "api",
      `repos/${REPO}/rules/branches/main`,
      "--jq",
      '.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context',
    ]);
    const names = out.split("\n").map((line) => line.trim()).filter(Boolean);
    return names.length > 0 ? [...new Set(names)] : REQUIRED_CHECKS;
  } catch {
    return REQUIRED_CHECKS;
  }
};
const CHECKS_WAIT_MS = 3 * 60 * 60 * 1000;
const CHECKS_POLL_MS = 60 * 1000;
const NO_CHECKS_MS = 20 * 60 * 1000;
const PASSING = new Set(["SUCCESS", "SKIPPED", "NEUTRAL"]);

const ghAsync = async (args: ReadonlyArray<string>) => {
  const result = await runAsync("gh", args, PROJECT, process.env, 10 * 60 * 1000);
  if (!result.ok) throw new Error(result.output.slice(-2000));
  return result.output;
};

const SETUP_STEP = "Set up the machine";
const SETUP_RERUNS = 2;
// Failures of GitHub's machine or of a download, not of the code. A job that failed this way runs once more before a fixer
// sees it or a red branch stops merging.
const MACHINE_FLAKES = [/npm error (network|code E(CONNRESET|TIMEDOUT|AI_AGAIN))/, /Failed to download (Chrom|WebKit)/, /The runner has received a shutdown signal/, /The action 'Set up the machine' has timed out/];
const FLAKE_RERUNS = 1;
const looksLikeFlake = (log: string) => MACHINE_FLAKES.some((pattern) => pattern.test(log));
const rerunFailedJobs = async (runIds: Iterable<string>) => {
  for (const runId of runIds) {
    try {
      await ghAsync(["run", "rerun", String(runId), "-R", REPO, "--failed"]);
    } catch {
      // a rerun already queued answers with an error; the next poll sees its jobs
    }
  }
};

const failedJobLogs = async (failing: ReadonlyArray<{ name: string; link: string }>) => {
  const parts: Array<string> = [];
  let flaky = false;
  for (const check of failing) {
    const job = /\/job\/(\d+)/.exec(check.link)?.[1];
    let log = "";
    if (job !== undefined) {
      try {
        log = await ghAsync(["run", "view", "-R", REPO, "--job", job, "--log-failed"]);
      } catch (error) {
        log = `(the log could not be read: ${String(error)})`;
      }
    }
    if (looksLikeFlake(log)) flaky = true;
    parts.push(`### ${check.name} (${check.link})\n${log.slice(-Math.floor(9000 / failing.length))}`);
  }
  return { logs: parts.join("\n\n"), flaky };
};

// Merges origin's `base` into the worktree's branch when the branch lacks it, so the pull request
// runs every check the base now has. The head after it, or a conflict (the merge is then undone).
const mergeBaseIn = (worktree: string, base: string) =>
  Effect.promise(async () => {
    const env = { ...process.env, ...GIT_ENV };
    const fetched = await fetchOrigin([base], worktree, PUSH_TIMEOUT_MS);
    if (!fetched.ok) return { head: "", conflict: `could not fetch ${base}: ${fetched.output.slice(-1500)}` };
    const merged = await runAsync("git", ["merge", "--no-edit", `origin/${base}`], worktree, env, 10 * 60 * 1000);
    if (!merged.ok) {
      await runAsync("git", ["merge", "--abort"], worktree, env, 60 * 1000);
      return {
        head: gitIn(worktree, ["rev-parse", "HEAD"]),
        conflict: `CONFLICT: merging origin/${base} into the branch conflicts:\n${merged.output.slice(-3000)}`,
      };
    }
    return { head: gitIn(worktree, ["rev-parse", "HEAD"]), conflict: "" };
  });

// After a merge: waits for the base branch's push run on its newest head, which holds the merge and
// is the only run that tests merged pull requests together. A run superseded by a newer push is
// followed to that one. "" once it passed, else what failed.
const BRANCH_RUN_WAIT_MS = 3 * 60 * 60 * 1000;
const branchRun = (base: string, commit: string) => Effect.promise(() => branchRunVerdict(base, commit));

const tipOf = async (base: string) => (await ghAsync(["api", `repos/${REPO}/commits/heads/${base}`, "--jq", ".sha"])).trim();

const branchRunVerdict = async (base: string, commit: string): Promise<string> => {
  const started = Date.now();
  const rerunForFlake = new Set<number>();
  for (;;) {
    if (Date.now() - started > BRANCH_RUN_WAIT_MS) return `${base}'s push run did not finish within 3 hours`;
    try {
      const tip = await tipOf(base);
      const runs = JSON.parse(
        await ghAsync(["run", "list", "-R", REPO, "-b", base, "-e", "push", "-L", "20", "--json", "databaseId,headSha,status,conclusion,url"]),
      ) as ReadonlyArray<{ databaseId: number; headSha: string; status: string; conclusion: string; url: string }>;
      const run = runs.find((candidate) => candidate.headSha === tip);
      if (run !== undefined && run.status === "completed") {
        if (run.conclusion === "success") return "";
        if (run.conclusion !== "cancelled" && run.conclusion !== "skipped") {
          let log = "";
          try {
            log = await ghAsync(["run", "view", String(run.databaseId), "-R", REPO, "--log-failed"]);
          } catch (error) {
            log = `(the log could not be read: ${String(error)})`;
          }
          if (looksLikeFlake(log) && !rerunForFlake.has(run.databaseId)) {
            rerunForFlake.add(run.databaseId);
            await rerunFailedJobs([String(run.databaseId)]);
            await new Promise((resolve) => setTimeout(resolve, 2 * CHECKS_POLL_MS));
            continue;
          }
          return `${base}'s push run at ${tip} (holding ${commit}) failed: ${run.url}\n${log.slice(-6000)}`;
        }
      }
    } catch {
      // a read that failed is tried again at the next poll
    }
    await new Promise((resolve) => setTimeout(resolve, CHECKS_POLL_MS));
  }
};

// A red base is put right by a pull request into it, which a person or another run makes, so a merge
// waits for that rather than stopping: every stop for a red base was followed by the same merge
// started again by hand. Waits for the push run on the base's newest head to pass, and
// after each failed one for the base to move, up to RED_BASE_WAIT_MS. "" once one passed, else what
// the last one said.
const RED_BASE_WAIT_MS = 12 * 60 * 60 * 1000;
const branchGreenAgain = (base: string) =>
  Effect.promise(async () => {
    const started = Date.now();
    for (;;) {
      const verdict = await branchRunVerdict(base, "a fix of the red branch");
      if (verdict === "") return "";
      let failedTip = "";
      try {
        failedTip = await tipOf(base);
      } catch {
        // compared with the next tip read, which then counts as a move
      }
      for (;;) {
        if (Date.now() - started > RED_BASE_WAIT_MS) return `${base} stayed red for ${RED_BASE_WAIT_MS / 3600000} hours: ${verdict}`;
        await new Promise((resolve) => setTimeout(resolve, CHECKS_POLL_MS));
        try {
          if ((await tipOf(base)) !== failedTip) break;
        } catch {
          // a read that failed is tried again at the next poll
        }
      }
    }
  });

// Whether the newest push run of `base` that finished with a verdict failed, at one look.
const branchLooksRed = (base: string) =>
  Effect.promise(async () => {
    try {
      const runs = JSON.parse(
        await ghAsync(["run", "list", "-R", REPO, "-b", base, "-e", "push", "-L", "20", "--json", "status,conclusion"]),
      ) as ReadonlyArray<{ status: string; conclusion: string }>;
      const newest = runs.find(
        (run) => run.status === "completed" && run.conclusion !== "cancelled" && run.conclusion !== "skipped",
      );
      return newest !== undefined && newest.conclusion !== "success";
    } catch {
      return true; // not known: the caller then waits for the branch's own run
    }
  });

// Whether the pull request's required checks have all passed on `head` and it merges cleanly, at
// one look, without waiting.
const greenNow = (url: string, head: string) =>
  Effect.promise(async () => {
    try {
      const required = await requiredChecks();
      const view = JSON.parse(await ghAsync(["pr", "view", url, "--json", "headRefOid,mergeable,state,statusCheckRollup"])) as {
        headRefOid: string;
        mergeable: string;
        state: string;
        statusCheckRollup: ReadonlyArray<{ name?: string; status?: string; conclusion?: string; startedAt?: string }>;
      };
      if (view.state !== "OPEN" || view.headRefOid !== head || view.mergeable !== "MERGEABLE") return false;
      const runs = view.statusCheckRollup.filter((run) => run.name !== undefined && required.includes(run.name));
      if (runs.some((run) => run.status !== "COMPLETED")) return false;
      const latest = new Map<string, (typeof runs)[number]>();
      for (const run of runs) {
        const seen = latest.get(run.name as string);
        if (seen === undefined || (run.startedAt ?? "") >= (seen.startedAt ?? "")) latest.set(run.name as string, run);
      }
      return latest.size === required.length && [...latest.values()].every((run) => PASSING.has(run.conclusion ?? ""));
    } catch {
      return false;
    }
  });

// Waits for the pull request's required checks on `head`. "" once every one passed; otherwise why
// not: the failing jobs' logs, a conflict with the base, or checks that never started.
const prChecks = (url: string, head: string) =>
  Effect.promise(async () => {
    const started = Date.now();
    let setupReruns = 0;
    let flakeReruns = 0;
    const required = await requiredChecks();
    for (;;) {
      let view: {
        headRefOid: string;
        mergeable: string;
        state: string;
        statusCheckRollup: ReadonlyArray<{
          name?: string;
          status?: string;
          conclusion?: string;
          detailsUrl?: string;
          startedAt?: string;
        }>;
      };
      try {
        view = JSON.parse(await ghAsync(["pr", "view", url, "--json", "headRefOid,mergeable,state,statusCheckRollup"]));
      } catch (error) {
        if (Date.now() - started > CHECKS_WAIT_MS) return `the pull request could not be read: ${String(error)}`;
        await new Promise((resolve) => setTimeout(resolve, CHECKS_POLL_MS));
        continue;
      }
      if (view.state !== "OPEN") return `the pull request is ${view.state.toLowerCase()}`;
      if (view.headRefOid === head) {
        if (view.mergeable === "CONFLICTING") {
          return "CONFLICT: the pull request conflicts with its base branch, so GitHub runs no checks on it.";
        }
        const runs = view.statusCheckRollup.filter((run) => run.name !== undefined && required.includes(run.name));
        // A check can be listed once per run of the workflow on this head: it is pending while any
        // of its runs is, and otherwise its newest run decides.
        const pending = runs.some((run) => run.status !== "COMPLETED");
        const latest = new Map<string, (typeof runs)[number]>();
        for (const run of runs) {
          const seen = latest.get(run.name as string);
          if (seen === undefined || (run.startedAt ?? "") >= (seen.startedAt ?? "")) latest.set(run.name as string, run);
        }
        const failing = [...latest.values()].filter((run) => !PASSING.has(run.conclusion ?? ""));
        if (!pending && latest.size === required.length) {
          if (failing.length === 0) return "";
          const { logs, flaky } = await failedJobLogs(failing.map((run) => ({ name: run.name as string, link: run.detailsUrl ?? "" })));
          // A job that failed while setting up the machine says nothing about the code: run it again.
          const setupOnly = logs
            .split("\n")
            .filter((line) => /\t\d{4}-\d\d-\d\dT.*##\[error\]/.test(line))
            .every((line) => line.includes(SETUP_STEP));
          const runIds = new Set(
            failing.map((run) => /\/runs\/(\d+)/.exec(run.detailsUrl ?? "")?.[1]).filter((id): id is string => id !== undefined),
          );
          if (setupOnly && logs.includes(SETUP_STEP) && setupReruns < SETUP_RERUNS) {
            setupReruns += 1;
            await rerunFailedJobs(runIds);
            await new Promise((resolve) => setTimeout(resolve, 2 * CHECKS_POLL_MS));
            continue;
          }
          if (flaky && flakeReruns < FLAKE_RERUNS) {
            flakeReruns += 1;
            await rerunFailedJobs(runIds);
            await new Promise((resolve) => setTimeout(resolve, 2 * CHECKS_POLL_MS));
            continue;
          }
          return logs;
        }
        if (latest.size === 0 && Date.now() - started > NO_CHECKS_MS) {
          return `no checks started on ${head} within ${NO_CHECKS_MS / 60000} minutes`;
        }
      }
      if (Date.now() - started > CHECKS_WAIT_MS) return `the checks on ${head} did not finish within 3 hours`;
      await new Promise((resolve) => setTimeout(resolve, CHECKS_POLL_MS));
    }
  });

const CHECK_FIXES = 3;
// Conflicts with a base that moved say nothing about the work, so they are counted on their own.
const CONFLICT_FIXES = 6;

const checksFixBrief = (failed: string, base: string) => `
Review passed, but your pull request's checks on GitHub did not pass (\`.github/workflows/check.yml\` has them). What they reported:

\`\`\`
${failed}
\`\`\`

${
  failed.startsWith("CONFLICT")
    ? `Merge \`origin/${base}\` into your branch (\`git fetch origin ${base}\` first), resolve the
conflicts keeping what both sides meant, run \`livetree task precheck -- --base ${base}\` and
commit the merge.`
    : `Find why and fix it, test first where it changes behaviour. Rerun locally only the test or
script that failed, for example \`node --test test/<file>.test.ts\` or \`npm run test:browser -- <file>\`. If a
check's expectation or a stored image is what is wrong rather than the code, say why in the
commit. Then \`livetree task precheck -- --base ${base}\`. If \`origin/${base}\` has moved, leave it: the
workflow merges it in.

If \`public\` failed, a private name or a secret is in a commit: take it out of the history with a non-interactive rebase,
not with a commit on top, and say in \`left\` that it was pushed.`
}
Do not change \`.github/workflows/\` unless the ticket asks for it: a check
that fails while setting up its machine is not yours to fix; say so in \`left\`, change nothing and answer
\`finished: true\`. Do the same for any failure that your branch cannot fix.
Do not split, and do not push: the workflow pushes.
${FOREGROUND_RULE}
${progressRule(base)}`;

// Opens a pull request from the ticket's pushed branch into the spec branch, or finds the open
// one. Returns its address.
const openTicketPr = (
  ticket: number,
  base: string,
  branch: string,
  rounds: number,
  notes: ReadonlyArray<typeof Finding.Type>,
  partial: boolean,
  reviewerCount: number,
) =>
  Effect.try({
    try: () => {
      const existing = gh(["pr", "list", "-R", REPO, "--head", branch, "--state", "open", "--json", "url", "--jq", ".[0].url // \"\""]);
      if (existing !== "") return existing;
      const title = gh(["issue", "view", String(ticket), "-R", REPO, "--json", "title", "--jq", ".title"]);
      const open = notes.filter((note) => note.blocking);
      const body = [
        `${partial ? "Part of the work for" : "The work for"} #${ticket}, into the spec branch \`${base}\`.`,
        "",
        `- Reviewed in ${rounds} round${rounds === 1 ? "" : "s"} by ${reviewersSaid(reviewerCount)}${open.length === 0 ? "." : `, with ${open.length} blocking finding${open.length === 1 ? "" : "s"} still open (listed on the ticket).`}`,
        "",
        "The implement workflow merges it once its checks pass. The work reaches `main` with the spec's pull request.",
        "",
        "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
      ].join("\n");
      return gh([
        "pr",
        "create",
        "-R",
        REPO,
        "--base",
        base,
        "--head",
        branch,
        "--title",
        `${partial ? "Part of " : ""}#${ticket}: ${title}`,
        "--body",
        body,
      ]);
    },
    catch: (error) => new Error(`no pull request for #${ticket}: ${String(error)}`),
  });

// Whether the branch in `worktree` changes anything beyond origin's `base`, which it may have merged
// since it began. The diff runs from where the two last met.
const changesBeyondOrigin = (worktree: string, base: string) =>
  Effect.tryPromise({
    try: async () => {
      const fetched = await fetchOrigin([base], worktree, PUSH_TIMEOUT_MS);
      if (!fetched.ok) throw new Error(fetched.output.slice(-1000));
      return gitIn(worktree, ["diff", "--name-only", `origin/${base}...HEAD`]) !== "";
    },
    catch: (error) => new Error(`could not compare ${worktree} with origin/${base}: ${String(error)}`),
  });

// Where implement-spec keeps the integration worktree of `base`, as integrationWorktree makes it,
// read without making it.
const integrationFolderOf = (base: string) => {
  const existing = runGit(["worktree", "list", "--porcelain"])
    .split("\n\n")
    .find((entry) => entry.split("\n").includes(`branch refs/heads/${base}`));
  return existing === undefined ? `${INTEGRATION_FOLDER}/${base}` : existing.split("\n")[0].slice("worktree ".length);
};

// Pushes the reviewed head, opens its pull request and waits for GitHub's checks; on a failure the
// implementer fixes it, up to CHECK_FIXES times (CONFLICT_FIXES for a conflict with the base), and the
// fixed head is pushed again. A fix that changes nothing ends it, unless the checks now pass. Returns the
// head whose checks passed.
const checksGate = (
  place: QuestionPlace,
  ticket: number,
  base: string,
  thread: unknown,
  worktree: string,
  submittedBranch: string,
  head: string,
  rounds: number,
  notes: ReadonlyArray<typeof Finding.Type>,
  partial: boolean,
  reviewerCount: number,
  // Added to the reason of a stop: what else the stop leaves undone, such as slices held back.
  stopNote = "",
) =>
  Effect.gen(function* () {
    let at = head;
    // A reviewer may have left HEAD detached, so the branch is put back at the reviewed head.
    if (gitIn(worktree, ["branch", "--show-current"]) === "") gitIn(worktree, ["checkout", "-q", "-B", submittedBranch, head]);
    const branch = gitIn(worktree, ["branch", "--show-current"]);
    // The work passed review, so a stop here leaves it to be put right and merged by hand.
    const stopWithMergeAgain = (reason: string) =>
      Effect.gen(function* () {
        const again = yield* step(
          "merge-again",
          { returns: Schema.String },
          Effect.flatMap(
            Effect.sync(() => integrationFolderOf(base)),
            (integration) => mergeAgainCommand({ ticket, branch, worktree, base, integration, notes, partial, notify: place.notify }),
          ),
        );
        yield* step.try(
          "merge-again/comment",
          { returns: Schema.Void },
          issues.comment(
            { project: PROJECT, url: issueUrl(ticket) },
            `This ticket's run stopped after review, at its pull request's checks. Once it is put right, this merges the reviewed work:\n\n\`\`\`\n${again}\n\`\`\`${leftBehind(place.left)}`,
          ),
        );
        return yield* stop(`${reason}${stopNote}${leftBehind(place.left)}\n\n${againLine(ticket, again)}`);
      });
    // A whole ticket whose branch changes nothing has nothing to merge: what it asks for is already
    // there. GitHub opens no pull request for it.
    if (!partial) {
      const beyond = yield* step("built-beyond-base", { returns: Schema.Boolean }, changesBeyondOrigin(worktree, base));
      if (!beyond) return { head: at, empty: true };
    }
    let checkFixes = 0;
    let conflictFixes = 0;
    for (let attempt = 1; ; attempt++) {
      const caught = yield* step(
        `base-in/${attempt}`,
        { returns: Schema.Struct({ head: Schema.String, conflict: Schema.String }) },
        mergeBaseIn(worktree, base),
      );
      if (caught.conflict === "") at = caught.head;
      const pushFailed = yield* step(`push/${attempt}`, { returns: Schema.String }, pushBranch(worktree, branch, { replace: true }));
      if (pushFailed !== "") return yield* stopWithMergeAgain(`the push of #${ticket}'s branch failed: ${pushFailed.slice(-1500)}`);
      const opened = yield* step.try(
        attempt === 1 ? "open-pr" : `open-pr/${attempt}`,
        { returns: Schema.String, retry: GH_RETRY },
        openTicketPr(ticket, base, branch, rounds, notes, partial, reviewerCount),
      );
      if (opened.outcome === "failed") return yield* stop(`${opened.reason}${stopNote}${leftBehind(place.left)}`);
      const failed =
        caught.conflict !== ""
          ? caught.conflict
          : yield* step(`pr-checks/${attempt}`, { returns: Schema.String }, prChecks(opened.value, at));
      if (failed === "") return { head: at, empty: false };
      const conflicts = failed.startsWith("CONFLICT");
      if (conflicts) conflictFixes += 1;
      else checkFixes += 1;
      if (checkFixes > CHECK_FIXES || conflictFixes > CONFLICT_FIXES) {
        return yield* stopWithMergeAgain(
          conflicts
            ? `#${ticket}'s branch still conflicts with ${base} after ${CONFLICT_FIXES} merges: ${failed.slice(-1500)}`
            : `#${ticket}'s pull request still fails its checks after ${CHECK_FIXES} fixes: ${failed.slice(-1500)}`,
        );
      }
      const fixed = yield* askingAgent(
        place,
        `checks-fix/${attempt}`,
        { thread, brief: checksFixBrief(failed, base), returns: Progress },
        true,
      );
      const settled = yield* settle(place, `checks-fix/${attempt}`, thread, fixed.value, ticket, base, false);
      if (settled.head === at) {
        const stillFailing = conflicts
          ? failed
          : yield* step(`pr-checks/${attempt}/unchanged`, { returns: Schema.String }, prChecks(opened.value, at));
        if (stillFailing === "") return { head: at, empty: false };
        const why = settled.left || fixed.value.left || "it gave no reason";
        return yield* stopWithMergeAgain(
          `#${ticket}'s pull request fails its checks and the implementer changed nothing: ${why}\n\n${stillFailing.slice(-1500)}`,
        );
      }
      at = settled.head;
    }
  });

// Review, then the pull request's checks on the head review passed, for the built part of a split ticket.
const reviewRounds = (
  place: QuestionPlace,
  ticket: number,
  base: string,
  thread: unknown,
  start: typeof Progress.Type,
  partial: string,
  reviewers: ReadonlyArray<Reviewer>,
  stopNote = "",
) =>
  Effect.gen(function* () {
    const reviewed = yield* reviewRoundsOnly(place, ticket, base, thread, start, partial, reviewers);
    const gate = yield* checksGate(place, ticket, base, thread, start.worktree, start.branch, reviewed.head, reviewed.rounds, reviewed.notes, partial !== "", reviewers.length, stopNote);
    return { ...reviewed, head: gate.head };
  });

// Up to REVIEW_ROUNDS rounds of the reviewers (two, or one for a follow-up) and the implementer's fixes. Step names are the same
// for a whole ticket and for the built part of a split one.
const reviewRoundsOnly = (
  place: QuestionPlace,
  ticket: number,
  base: string,
  thread: unknown,
  start: typeof Progress.Type,
  partial: string,
  reviewers: ReadonlyArray<Reviewer>,
) =>
  Effect.gen(function* () {
    let progress = start;
    let note = partial;
    let lateSplit: ReadonlyArray<typeof Slice.Type> = [];
    let lateLeft = "";
    const worktree = start.worktree;
    const ledger: Array<LedgerEntry> = [];
    let open: ReadonlyArray<typeof Finding.Type> = [];
    let rounds = REVIEW_ROUNDS;
    let lastReviewed = "";
    for (let round = 1; round <= rounds; round++) {
      const reviewed = progress.head;
      const reviews = yield* Effect.all(
        reviewers.map((reviewer) =>
          askingAgent(place, `review-${reviewer.name}/${round}`, {
            project: PROJECT,
            model: reviewer.model,
            title: `#${ticket} review ${reviewer.name} ${round}`,
            brief: reviewBrief(ticket, reviewed, beganFrom(thread, base), worktree, ledger, note, lastReviewed),
            returns: Review,
          }, isCloud(thread) ? "review" : false),
        ),
        { concurrency: "unbounded" },
      );
      open = reviews.flatMap((review) => review.value.findings);
      const moved = yield* step(
        `review/${round}/moved`,
        { returns: Schema.String },
        Effect.andThen(putBranchBack(worktree, start.branch, reviewed), worktreeProblem(worktree, reviewed)),
      );
      if (moved !== "") {
        return yield* stop(`#${ticket}'s worktree changed while it was reviewed: ${moved}`);
      }
      const blocking = open.filter((finding) => finding.blocking);
      if (open.length === 0) return { head: reviewed, rounds: round, notes: [], lateSplit, lateLeft };
      if (round === rounds) {
        if (blocking.length === 0 || rounds > REVIEW_ROUNDS) break;
        rounds += 1;
      }

      const fixed = yield* askingAgent(
        place,
        `fix/${round}`,
        { thread, brief: fixBrief(open, ticket, base, note, reviewers.length), returns: Progress },
        true,
      );
      progress = yield* settle(place, `fix/${round}`, thread, fixed.value, ticket, base, note === "");
      if (!progress.finished && hasSplit(progress)) {
        lateSplit = progress.split ?? [];
        lateLeft = progress.left;
        note = partialNote(ticket, lateSplit);
      }
      const answers = [...fixed.value.answers, ...progress.answers];
      open.forEach((finding, index) => {
        const answer =
          answers.find((given) => given.finding.trim() === finding.summary.trim()) ??
          fixed.value.answers[index];
        ledger.push({ ...finding, round, ...(answer === undefined ? {} : { answer }) });
      });
      if (blocking.length === 0 && progress.head === reviewed) {
        return { head: reviewed, rounds: round, notes: [], lateSplit, lateLeft };
      }
      if (blocking.length === 0) {
        // A cloud implementer ran precheck on its own machine, and GitHub's checks come next.
        const failed = isCloud(thread)
          ? ""
          : yield* step(
              `fix/${round}/precheck`,
              { returns: Schema.String },
              precheckProblem(worktree, base),
            );
        if (failed === "") return { head: progress.head, rounds: round, notes: [], lateSplit, lateLeft };
        ledger.push({
          summary: `livetree task precheck fails after the fixer took suggestions: ${failed}`,
          place: "livetree task precheck",
          blocking: true,
          round,
        });
      }
      lastReviewed = reviewed;
    }
    return { head: progress.head, rounds, notes: open, lateSplit, lateLeft };
  });

// Whether the branch in `worktree` changes anything beyond `base`. A merge of `base` alone is no
// change: the diff runs from where the branch last met `base`.
const builtBeyond = (worktree: string, base: string) =>
  Effect.try({
    try: () => gitIn(worktree, ["diff", "--name-only", `${base}...HEAD`]) !== "",
    catch: (error) => new Error(`could not compare ${worktree} with ${base}: ${String(error)}`),
  });

const removeEmptyWorktree = (worktree: string, branch: string) =>
  Effect.try({
    try: () => {
      runGit(["worktree", "remove", worktree]);
      runGit(["branch", "-D", branch]);
      if (branch.startsWith(CLOUD_BRANCH)) runGit(["push", "--no-verify", "-q", "origin", "--delete", branch]);
    },
    catch: (error) => new Error(`kept ${worktree}: ${String(error)}`),
  });

// The label of a ticket built on this machine and not in the cloud. Whoever files a ticket puts it there, and the
// coordinator adds or removes it (owner, 2026-12-29).
const LOCAL_LABEL = "build-locally";
const builtLocally = (ticket: number) =>
  Effect.try({
    try: () => ghLines(["issue", "view", String(ticket), "-R", REPO, "--json", "labels", "--jq", ".labels[].name"]).includes(LOCAL_LABEL),
    catch: (error) => new Error(`could not read #${ticket}'s labels: ${String(error)}`),
  });
// How an implementer marks a slice in its body, which becomes the label when the slice is filed.
const NEEDS_THE_MAC = /^Needs the Mac\.[ \t]*(?:\n+|$(?![\s\S]))/m;

// The spec a ticket is a sub-issue of, or 0 when it has none.
const specOf = (ticket: number) =>
  Effect.try({
    try: () => {
      try {
        return Number(gh(["api", `repos/${REPO}/issues/${ticket}/parent`, "--jq", ".number"]));
      } catch (error) {
        if (/404|Not Found/.test(String(error))) return 0;
        throw error;
      }
    },
    catch: (error) => new Error(`could not read #${ticket}'s parent: ${String(error)}`),
  });

// A slice's body with a `## Blocked by` section, placed before `## What to build`.
const withBlockedBy = (body: string, blockers: ReadonlyArray<number>) => {
  if (blockers.length === 0) return body;
  const section = `## Blocked by\n\n${blockers.map((number) => `- #${number}`).join("\n")}\n\n`;
  const at = body.indexOf("## What to build");
  return at === -1 ? `${body.trimEnd()}\n\n${section.trimEnd()}\n` : body.slice(0, at) + section + body.slice(at);
};

// A slice is filed outside the spec, with no parent, so that no run starts it before the built part
// of its ticket merges; attachSlices makes it a sub-issue of the spec after that.
const fileSlice = (
  slice: typeof Slice.Type,
  spec: number,
  blockers: ReadonlyArray<number>,
) =>
  Effect.try({
    try: () =>
      issueNumberOf(
        gh([
          "issue",
          "create",
          "-R",
          REPO,
          "--title",
          slice.title,
          "--body",
          withBlockedBy(slice.body.replace(NEEDS_THE_MAC, ""), blockers),
          "--label",
          "ready-for-agent",
          ...(NEEDS_THE_MAC.test(slice.body) ? ["--label", LOCAL_LABEL] : []),
          ...specLabelsOf(spec).flatMap((label) => ["--label", label]),
          ...(blockers.length === 0 ? [] : ["--blocked-by", blockers.join(",")]),
        ]),
      ),
    catch: (error) => new Error(`could not file the slice "${slice.title}": ${String(error)}`),
  });

const SPLIT_NOTE_MARK = "<!-- split by implement-ticket -->";

const splitNote = (slices: ReadonlyArray<number>, left: string) =>
  [
    SPLIT_NOTE_MARK,
    `> **Split.** A run of this ticket split it: ${slices.map((number) => `#${number}`).join(", ")} took`,
    "> part of it, and anything it built was merged as a partial step. This ticket waits for the",
    "> slices, and holds only what is left:",
    ">",
    ...left.split("\n").map((line) => `> ${line}`),
    ">",
    "> Where the text below asks for more, the slices or the merged part took it.",
    "",
  ].join("\n");

// Prepends the split note to the ticket's body. A second split puts its note above the first.
const noteSplit = (ticket: number, slices: ReadonlyArray<number>, left: string) =>
  Effect.try({
    try: () => {
      const body = gh(["issue", "view", String(ticket), "-R", REPO, "--json", "body", "--jq", ".body"]);
      gh(["issue", "edit", String(ticket), "-R", REPO, "--body", `${splitNote(slices, left)}\n${body}`]);
    },
    catch: (error) => new Error(`could not note the split on #${ticket}: ${String(error)}`),
  });

// The slices no other slice waits for: the ticket waits on these, and through them on the rest.
const lastSlices = (slices: ReadonlyArray<typeof Slice.Type>, filed: ReadonlyArray<number>) =>
  filed.filter((_, index) => !slices.some((slice) => slice.after.includes(index)));

// Files the slices as soon as a run splits its ticket, before the built part is reviewed and checked,
// so a later stop cannot lose them: one run stopped at its pull request's checks and its three
// slices were filed by hand from the agent's log.
const fileSplit = (
  ticket: number,
  slices: ReadonlyArray<typeof Slice.Type>,
) =>
  Effect.gen(function* () {
    const spec = yield* step("split/spec", { returns: Schema.Number, retry: GH_RETRY }, specOf(ticket));
    const ticketBlockers = yield* step(
      "split/blockers",
      { returns: Schema.Array(Schema.Number), retry: GH_RETRY },
      Effect.try({
        try: () => openBlockers(ticket),
        catch: (error) => new Error(`could not read #${ticket}'s blockers: ${String(error)}`),
      }),
    );
    const filed: Array<number> = [];
    for (const [index, slice] of slices.entries()) {
      const earlier = slice.after
        .filter((after) => Number.isInteger(after) && after >= 0 && after < index)
        .map((after) => filed[after]);
      const blockers = [...new Set([...ticketBlockers, ...earlier])];
      filed.push(yield* step(`split/slice/${index}`, { returns: Schema.Number }, fileSlice(slice, spec, blockers)));
    }
    return { spec, filed };
  });

// The commands that finish a split by hand, for a run that stops between filing the slices and
// attaching them.
const attachCommands = (ticket: number, spec: number, slices: ReadonlyArray<typeof Slice.Type>, filed: ReadonlyArray<number>) =>
  [
    ...(spec === 0 ? [] : filed.map((number) => `gh issue edit ${number} -R ${REPO} --parent ${spec}`)),
    `gh issue edit ${ticket} -R ${REPO} --add-blocked-by ${lastSlices(slices, filed).join(",")}`,
  ].join("\n");

const heldNote = (ticket: number, spec: number, slices: ReadonlyArray<typeof Slice.Type>, filed: ReadonlyArray<number>) =>
  `\n\n#${ticket} split into ${filed.map((number) => `#${number}`).join(", ")}, filed but held outside the spec until the built part merges. After merging it, these join them to the spec:\n${attachCommands(ticket, spec, slices, filed)}`;

// Joins the filed slices to the spec, once the built part has passed, and makes the ticket wait on them.
const attachSlices = (
  ticket: number,
  spec: number,
  slices: ReadonlyArray<typeof Slice.Type>,
  filed: ReadonlyArray<number>,
  left: string,
) =>
  Effect.gen(function* () {
    if (spec !== 0) {
      for (const [index, number] of filed.entries()) {
        yield* step(
          `split/attach/${index}`,
          { returns: Schema.Void, retry: GH_RETRY },
          Effect.try({
            try: () => {
              let parent = "";
              try {
                parent = gh(["api", `repos/${REPO}/issues/${number}/parent`, "--jq", ".number"]);
              } catch {
                // no parent yet
              }
              if (parent !== String(spec)) gh(["issue", "edit", String(number), "-R", REPO, "--parent", String(spec)]);
            },
            catch: (error) => new Error(`could not make #${number} a sub-issue of #${spec}: ${String(error)}`),
          }),
        );
      }
    }
    yield* step(
      "split/wait-on-slices",
      { returns: Schema.Void },
      Effect.try({
        try: () => {
          gh([
            "issue",
            "edit",
            String(ticket),
            "-R",
            REPO,
            "--add-blocked-by",
            lastSlices(slices, filed).join(","),
          ]);
        },
        catch: (error) => new Error(`could not make #${ticket} wait on its slices: ${String(error)}`),
      }),
    );
    yield* step("split/note", { returns: Schema.Void }, noteSplit(ticket, filed, left));
  });

const splitComment = (
  slices: ReadonlyArray<number>,
  built: boolean,
  head: string,
  rounds: number,
) =>
  [
    `Split into ${slices.map((number) => `#${number}`).join(", ")}, which take part of this ticket;`,
    "this ticket waits for them and runs again after they merge.",
    "",
    built
      ? `What was built, \`${head}\`, passed ${rounds} review round${rounds === 1 ? "" : "s"} as a partial step, and is merged with "Merge part of the work for issue".`
      : "Nothing was built before the split.",
  ].join("\n");

const implementTicket = workflow(
  "choreo-implement-ticket",
  {
    version: 1,
    // notify: the id of a thread told when an agent needs the owner's decision.
    // cloud: whether the ticket is built in a Claude Code cloud session (startCloudThread). Without it, it is
    // unless the ticket has the label LOCAL_LABEL.
    payload: Schema.Struct({
      ticket: Schema.Number,
      base: Schema.String,
      notify: Schema.optional(Schema.String),
      cloud: Schema.optional(Schema.Boolean),
    }),
    returns: TicketResult,
  },
  Effect.fn(function* ({ ticket, base, notify, cloud }, { id: run }) {
    yield* title(`#${ticket} on ${base}`);
    const place = ticketPlace("choreo-implement-ticket", ticket, base, run, notify);
    const followUp = yield* step(
      "follow-up",
      { returns: Schema.Boolean, retry: GH_RETRY },
      Effect.try({
        try: () => FOLLOW_UP_TITLE.test(gh(["issue", "view", String(ticket), "-R", REPO, "--json", "title", "--jq", ".title"])),
        catch: (error) => new Error(`could not read #${ticket}'s title: ${String(error)}`),
      }),
    );
    const reviewers = followUp ? FOLLOW_UP_REVIEWERS : REVIEWERS;

    const inCloud =
      cloud ?? !(yield* step("built-locally", { returns: Schema.Boolean, retry: GH_RETRY }, builtLocally(ticket)));
    const built = inCloud
      ? yield* askingAgent(place, "implement", {
          thread: (yield* startCloudThread(ticket, base, run)) as never,
          brief: `${implementBrief(ticket, base)}\n${QUESTION_RULE}`,
          returns: Progress,
        })
      : yield* askingAgent(
          place,
          "implement",
          {
            project: PROJECT,
            model: opusMedium,
            workspace: { type: "worktree", baseRef: base },
            title: `#${ticket} implement`,
            brief: implementBrief(ticket, base),
            returns: Progress,
          },
          true,
        );
    // Puts what the agents left on the ticket, and in the result for the spec's run.
    const withLeft = <A extends typeof TicketResult.Type>(result: A) =>
      Effect.gen(function* () {
        const shown = place.artifacts.length === 0 ? {} : { artifacts: place.artifacts.slice(-ARTIFACTS_TOLD) };
        if (place.left.length === 0) return { ...result, ...shown };
        yield* step.try(
          "left/comment",
          { returns: Schema.Void },
          issues.comment({ project: PROJECT, url: issueUrl(ticket) }, `Finished, and the agents that built it left this for someone else:\n\n${leftList(place.left)}`),
        );
        return { ...result, ...shown, left: [...place.left] };
      });
    const progress = yield* settle(place, "implement", built.thread, built.value, ticket, base, true);
    const { branch, worktree } = progress;

    if (progress.finished || !hasSplit(progress)) {
      const whole = yield* reviewRoundsOnly(place, ticket, base, built.thread, progress, "", reviewers);
      if (whole.lateSplit.length === 0) {
        const gate = yield* checksGate(place, ticket, base, built.thread, worktree, branch, whole.head, whole.rounds, whole.notes, false, reviewers.length);
        if (!gate.empty) return yield* withLeft({ branch, worktree, head: gate.head, rounds: whole.rounds, notes: whole.notes });
        return yield* withLeft(yield* closeAsDone(ticket, base, worktree, branch, gate.head, whole.rounds, whole.notes));
      }
      // A whole ticket may also split in a fix round: what is built is then a partial step, already
      // reviewed in the rounds that followed the split.
      const { spec, filed } = yield* fileSplit(ticket, whole.lateSplit);
      const held = heldNote(ticket, spec, whole.lateSplit, filed);
      const gate = yield* checksGate(place, ticket, base, built.thread, worktree, branch, whole.head, whole.rounds, whole.notes, true, reviewers.length, held);
      return yield* withLeft(yield* finishSplit(ticket, spec, whole.lateSplit, filed, whole.lateLeft, true, worktree, branch, {
        head: gate.head,
        rounds: whole.rounds,
        notes: whole.notes,
      }));
    }

    const slices = progress.split ?? [];
    const builtPart = yield* step("split/built", { returns: Schema.Boolean }, builtBeyond(worktree, beganFrom(built.thread, base)));
    const { spec, filed } = yield* fileSplit(ticket, slices);
    const reviewed = builtPart
      ? yield* reviewRounds(place, ticket, base, built.thread, progress, partialNote(ticket, slices), reviewers, heldNote(ticket, spec, slices, filed))
      : { head: progress.head, rounds: 0, notes: [] };
    return yield* withLeft(yield* finishSplit(ticket, spec, slices, filed, progress.left, builtPart, worktree, branch, {
      head: reviewed.head,
      rounds: reviewed.rounds,
      notes: reviewed.notes,
    }));
  }),
);

// The end of a split ticket's run, once its built part, if any, has passed review and its checks.
const finishSplit = (
  ticket: number,
  spec: number,
  slices: ReadonlyArray<typeof Slice.Type>,
  filed: ReadonlyArray<number>,
  left: string,
  builtPart: boolean,
  worktree: string,
  branch: string,
  reviewed: { head: string; rounds: number; notes: ReadonlyArray<typeof Finding.Type> },
) =>
  Effect.gen(function* () {
    yield* attachSlices(ticket, spec, slices, filed, left);
    yield* step(
      "split/comment",
      { returns: Schema.Void },
      issues.comment(
        { project: PROJECT, url: issueUrl(ticket) },
        splitComment(filed, builtPart, reviewed.head, reviewed.rounds),
      ),
    );
    if (!builtPart) {
      yield* step.try(
        "remove-empty-worktree",
        { returns: Schema.Void },
        removeEmptyWorktree(worktree, branch),
      );
    }
    return { branch, worktree, ...reviewed, notes: [...reviewed.notes], split: { slices: [...filed], built: builtPart } };
  });

// A reviewed ticket whose branch changes nothing beyond the base is closed as done; with a blocking
// finding still open it stops instead, since the reviewers found something missing that nobody built.
const closeAsDone = (
  ticket: number,
  base: string,
  worktree: string,
  branch: string,
  head: string,
  rounds: number,
  notes: ReadonlyArray<typeof Finding.Type>,
) =>
  Effect.gen(function* () {
    const blocking = notes.filter((note) => note.blocking);
    if (blocking.length > 0) {
      return yield* stop(
        `#${ticket}'s branch changes nothing beyond ${base}, but ${blocking.length} blocking finding${blocking.length === 1 ? " is" : "s are"} still open: ${blocking.map((note) => note.summary).join(" | ").slice(0, 1500)}`,
      );
    }
    const suggestions =
      notes.length === 0
        ? ""
        : `\n\nSuggestions left open:\n${notes.map((note) => `- ${note.summary} (${note.place})`).join("\n")}`;
    yield* step(
      "nothing-left/close",
      { returns: Schema.Void, retry: GH_RETRY },
      Effect.try({
        try: () => {
          if (gh(["issue", "view", String(ticket), "-R", REPO, "--json", "state", "--jq", ".state"]) === "CLOSED") return;
          gh([
            "issue",
            "close",
            String(ticket),
            "-R",
            REPO,
            "-c",
            `Closed as done: after ${rounds} review round${rounds === 1 ? "" : "s"} its branch changes nothing beyond \`${base}\`, which already holds what this ticket asks for, so there is nothing to merge.${suggestions}`,
          ]);
        },
        catch: (error) => new Error(`could not close #${ticket}: ${String(error)}`),
      }),
    );
    yield* step.try("nothing-left/remove-worktree", { returns: Schema.Void }, removeEmptyWorktree(worktree, branch));
    return { branch, worktree, head, rounds, notes: [...notes], done: true };
  });

const removeTicketWorktree = (worktree: string, branch: string, base: string) =>
  Effect.try({
    try: () => {
      runGit(["merge-base", "--is-ancestor", branch, base]);
      runGit(["worktree", "remove", worktree]);
      runGit(["branch", "-D", branch]);
    },
    catch: (error) => new Error(`kept ${worktree}: ${String(error)}`),
  });

// The command that starts merge-ticket again for a ticket whose merge did not happen, on the
// worktree's head as it is now. Resuming a stopped run replays its stop, so the supervisor started
// these by hand, building the input from the parent run each time.
type MergeInput = {
  ticket: number;
  branch: string;
  worktree: string;
  base: string;
  integration: string;
  notes: ReadonlyArray<typeof Finding.Type>;
  partial: boolean;
  notify: string | undefined;
};
const mergeAgainCommand = (input: MergeInput) =>
  Effect.sync(() => {
    let head = "<the worktree's HEAD>";
    try {
      head = gitIn(input.worktree, ["rev-parse", "HEAD"]);
    } catch {
      // the worktree is gone: the command names where to put it back
    }
    const { notify, partial, ...rest } = input;
    const payload = { ...rest, head, ...(partial ? { partial } : {}), ...(notify === undefined ? {} : { notify }) };
    return `t3 workflow start choreo-merge-ticket --key merge-${input.ticket}-again-${Date.now().toString(36)} --input ${shellQuoted(JSON.stringify(payload))}`;
  });
// A notify message is cut at 3000 characters, so a long command is left to the ticket's comment.
const againLine = (ticket: number, command: string) =>
  command.length <= 1200
    ? `Once it is put right, this merges it: ${command}`
    : `Once it is put right, the command in the last comment on #${ticket} merges it.`;

// ---------------------------------------------------------------------------------------------
// merge-ticket: merge one finished ticket, or the built part of a split one, into the
// integration branch. One run at a time.

// The subject of a full merge, which implement-spec reads to count a ticket as landed. A partial
// merge's subject must not match it.
const MERGED_SUBJECT = /^Merge the work for issue #(\d+)\b/;
const mergeSubject = (ticket: number, branch: string, partial: boolean) =>
  `${partial ? "Merge part of the work" : "Merge the work"} for issue #${ticket} (${branch})`;

const mergeBrief = (
  ticket: number,
  branch: string,
  head: string,
  base: string,
  integration: string,
  partial: boolean,
) => `
Merge the ${partial ? "built part of the work, a partial step of a ticket that was split," : "finished work"} for GitHub issue #${ticket} of ${REPO} into the integration branch.

Work only in \`${integration}\`, where \`${base}\` is checked out. Run
\`git merge --no-ff -m "${mergeSubject(ticket, branch, partial)}" ${head}\` there, with exactly
that message: that commit is the one the reviewers passed, so merge it and not the branch's tip.
If it conflicts, resolve each conflict keeping the intent of both sides and commit. Then run
\`livetree task precheck\` and fix what it reports, even when the failure is in a part this
ticket did not touch: the next ticket starts from this branch. Commit the fixes. Do not push.
${FOREGROUND_RULE}

If you cannot finish the merge, leave the worktree clean (\`git merge --abort\`), explain why,
and end without submitting a result. Otherwise return the hash of the integration branch's tip.`;

// Files the blocking findings a ticket merged with as one ticket under its spec, or finds the one an
// earlier try filed: the title names the merge, so it is filed once for each.
const fileOpenFindings = (
  ticket: number,
  spec: number,
  base: string,
  commit: string,
  findings: ReadonlyArray<typeof Finding.Type>,
) =>
  Effect.try({
    try: () => {
      const title = `Fix the review findings #${ticket} merged with at ${commit.slice(0, 8)}`;
      const filed = ghLines([
        "issue",
        "list",
        "-R",
        REPO,
        "--state",
        "all",
        "--limit",
        "100",
        "--json",
        "number,title",
        "--jq",
        `.[] | select(.title == ${JSON.stringify(title)}) | .number`,
      ]).map(Number);
      if (filed.length > 0) return filed[0];
      const body = `${spec === 0 ? "" : `## Parent\n\n#${spec}\n\n`}## What to build

#${ticket} merged into \`${base}\` at \`${commit}\` with these blocking findings still open after its
last review round. Reproduce each one with a failing test and fix it. If one is wrong, say so on
this ticket with the evidence and leave the code alone.

${findings.map((finding) => `- **${finding.place}**: ${finding.summary}`).join("\n")}

## Acceptance criteria

${findings.map((finding) => `- [ ] ${finding.place}: the finding above is fixed, or shown to be wrong.`).join("\n")}

Built test first, in its own worktree, on a branch off \`${base}\`. Only the tests of what it changes
are run, then \`livetree task precheck\`; GitHub runs the full checks on its pull request.
`;
      return issueNumberOf(
        gh([
          "issue",
          "create",
          "-R",
          REPO,
          "--title",
          title,
          "--body",
          body,
          "--label",
          "ready-for-agent",
          ...specLabelsOf(spec).flatMap((label) => ["--label", label]),
          ...(spec === 0 ? [] : ["--parent", String(spec)]),
        ]),
      );
    },
    catch: (error) => new Error(`could not file #${ticket}'s open findings: ${String(error)}`),
  });

const notesComment = (notes: ReadonlyArray<typeof Finding.Type>, followUp: string) => {
  const blocking = notes.filter((note) => note.blocking);
  const suggestions = notes.filter((note) => !note.blocking);
  const list = (findings: ReadonlyArray<typeof Finding.Type>) =>
    findings.map((finding) => `- **${finding.place}**: ${finding.summary}`);
  return [
    ...(blocking.length === 0
      ? []
      : [`Merged with these blocking findings still open after the last review round. ${followUp}`, "", ...list(blocking), ""]),
    ...(suggestions.length === 0
      ? []
      : [`The last review round's suggestions, not yet answered:`, "", ...list(suggestions)]),
  ].join("\n");
};

// ---------------------------------------------------------------------------------------------
// Commands, messages to threads, and files for Choreo.

const T3_CLI = `${HOME}/.local/bin/t3`;
const PUSH_WORKTREES = `${HOME}/.t3/worktrees/choreo`;

const runAsync = (file: string, args: ReadonlyArray<string>, cwd: string, env: NodeJS.ProcessEnv, timeout: number) =>
  new Promise<{ ok: boolean; output: string }>((resolve) => {
    execFile(
      file,
      [...args],
      { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout },
      (error, stdout, stderr) =>
        resolve({ ok: error === null, output: `${error === null ? "" : `${String(error)}\n`}${stdout}\n${stderr}` }),
    );
  });

// Fetches from origin, trying again when it fails: two fetches of one branch at once refuse each other.
const fetchOrigin = async (refspecs: ReadonlyArray<string>, cwd: string, timeout: number) => {
  for (let attempt = 1; ; attempt++) {
    const fetched = await runAsync("git", ["fetch", "-q", "origin", ...refspecs], cwd, { ...process.env, ...GIT_ENV }, timeout);
    if (fetched.ok || attempt === 6) return fetched;
    await new Promise((resolve) => setTimeout(resolve, attempt * 1000 + Math.random() * 4000));
  }
};

// The notify thread is a run's orchestrator: agents, the coordinator and the workflow report to it, and it alone decides
// what reaches the owner (owner, 2026-12-30). The skill `choreo` says how. `choreo follow` lets another thread take
// over from the one a run was started with, through THREADS_FILE.
const FOR_YOU = "For you, the orchestrator (skill `choreo`): you decide what of this reaches the owner. Nothing waits for an answer.";
const CHOREO_CLI = `${HOME}/.local/bin/choreo`;
const THREADS_FILE = `${HOME}/.local/share/choreo/threads.json`;

const listenerFor = (thread: string) => {
  try {
    const taken = (JSON.parse(readFileSync(THREADS_FILE, "utf8")) as Record<string, unknown>)[thread];
    return typeof taken === "string" && taken !== "" ? taken : thread;
  } catch {
    return thread;
  }
};

// Puts files on their ticket or spec in Choreo, the owner's web page of the runs. It notifies nobody.
type Attachment = {
  key: string;
  run: string;
  spec?: string;
  ticket?: string;
  from: string;
  artifacts: ReadonlyArray<ArtifactType>;
};
const attachToChoreo = (attachment: Attachment) =>
  Effect.tryPromise({
    try: async () => {
      const artifacts = attachment.artifacts.filter(({ path }) => existsSync(path)).map(({ path, caption }) => ({ path, caption }));
      if (artifacts.length === 0) return;
      await new Promise<void>((resolve, reject) => {
        const child = execFile(CHOREO_CLI, ["attach"], { encoding: "utf8", timeout: 2 * 60 * 1000 }, (error, _stdout, stderr) =>
          error === null ? resolve() : reject(new Error(stderr.trim().slice(-500) || String(error))),
        );
        child.stdin?.on("error", () => {});
        child.stdin?.end(JSON.stringify({ project: "choreo", ...attachment, artifacts }));
      });
    },
    catch: (error) => new Error(`could not attach to Choreo: ${String(error)}`),
  });
const filesSaid = (artifacts: ReadonlyArray<ArtifactType>) =>
  artifacts.length === 0 ? "" : `Files, on Choreo too:\n${artifacts.map(({ path, caption }) => `- ${path} (${caption.slice(0, 80)})`).join("\n")}`;

// Sends a message to a T3 thread. A busy thread gets it as its next turn.
const sendToThread = (thread: string, message: string) =>
  Effect.tryPromise({
    try: async () => {
      const sent = await runAsync(T3_CLI, ["thread", "send", listenerFor(thread), message.slice(0, 3000)], PROJECT, process.env, 2 * 60 * 1000);
      if (!sent.ok) throw new Error(sent.output.slice(-1000));
    },
    catch: (error) => new Error(`could not tell thread ${thread}: ${String(error)}`),
  });

// ---------------------------------------------------------------------------------------------
// Questions for the owner. An agent that needs the owner's decision ends its turn with `owner`
// set. The run tells the notify thread, holds at the question `question/<about>/<step>/<n>` (listed
// by `t3 workflow questions`), and sends the answer to the same agent, which carries on.

type QuestionPlace = {
  // The middle of the question's name: the ticket's number, or `spec-<n>`.
  about: string;
  workflow: string;
  run: string;
  notify: string | undefined;
  links: ReadonlyArray<{ label: string; url: string }>;
  // Where the question comes from, for people: "ticket #12 of spec #10, on `spec-notes`".
  subject: (wait: string) => Effect.Effect<string, unknown, unknown>;
  // What agents of this run said is left although they finished, in order.
  left: Array<string>;
  // The screenshots they took, in order.
  artifacts: Array<ArtifactType>;
  // What each agent thread has asked, since one may give its questions again in a later turn.
  asked: Map<string, Set<string>>;
};
const ARTIFACTS_TOLD = 4;
const keepLeft = (place: QuestionPlace, said: string) => {
  const left = said.trim();
  if (left !== "" && !place.left.includes(left)) place.left.push(left);
};
const leftBehind = (left: ReadonlyArray<string>) =>
  left.length === 0 ? "" : `\n\nIts agents finished and left this for someone else:\n${leftList(left)}`;
const leftList = (left: ReadonlyArray<string>) => left.map((said) => `- ${said.replace(/\n+/g, "\n  ")}`).join("\n");

type AgentOptions<A> = Parameters<typeof agent<A>>[1];

const OTHER_ANSWER = "Something else";

const shellQuoted = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

const ownerChoices = (question: OwnerQuestionType) => {
  const seen = new Set<string>();
  const offered = question.options
    .filter((option) => {
      const label = option.label.trim();
      if (label === "" || label === OTHER_ANSWER || seen.has(label)) return false;
      seen.add(label);
      return true;
    })
    .slice(0, 4)
    .map((option) => ({ value: option.label.trim().slice(0, 100), description: option.description.slice(0, 300) }));
  return [
    ...offered,
    { value: OTHER_ANSWER, description: "Put the answer in your own words in the reason", requireReason: true },
  ];
};

const ownerQuestionMessage = (
  place: QuestionPlace,
  subject: string,
  step: string,
  wait: string,
  question: OwnerQuestionType,
) => {
  const choices = ownerChoices(question);
  const recommended =
    choices.find((choice) => choice.value === question.recommendation.trim())?.value ?? choices[0].value;
  const signal = (json: string) => `t3 workflow signal --run ${place.run} --wait ${wait} ${shellQuoted(json)}`;
  return `
An agent needs the owner's decision, and its run waits for the answer.

Where: ${subject} (${place.workflow} run ${place.run}, step \`${step}\`).

Question: ${question.question.slice(0, 600)}

Options:
${choices
  .filter((choice) => choice.value !== OTHER_ANSWER)
  .map((choice) => `- **${choice.value}**: ${choice.description.slice(0, 160)}`)
  .join("\n")}

Recommendation: **${question.recommendation.slice(0, 100)}**, because ${question.why.slice(0, 400)}

This is the owner's decision: put it to them now, as a question on Choreo with \`"waits":{"run":"${place.run}","wait":"${wait}"}\`,
and answer only with their word. \`t3 workflow questions\` lists it as \`${wait}\`. To answer with the recommended option:

\`\`\`
${signal(`{"choice":${JSON.stringify(recommended)}}`)}
\`\`\`

Another option goes in "choice" the same way. An answer in other words:
\`{"choice":"${OTHER_ANSWER}","reason":"<the answer>"}\`. The agent then carries on with the answer.`;
};

const ownerAnswerBrief = (
  question: OwnerQuestionType,
  answer: { choice: string; reason?: string } | undefined,
) => {
  const asked = `You asked the owner: "${question.question.slice(0, 600)}"`;
  if (answer === undefined) {
    return `${asked}\nNo answer came. Take your recommendation (${question.recommendation}) and carry on with the work. End your turn as before, with the same kind of result.`;
  }
  const said =
    answer.choice === OTHER_ANSWER
      ? `in their own words: ${answer.reason ?? ""}`
      : `${answer.choice}${answer.reason ? `, adding: ${answer.reason}` : ""}`;
  return `${asked}\nThe owner answered ${said}\nCarry on with the work from where you stopped, following that answer. End your turn as before, with the same kind of result.`;
};

// ---------------------------------------------------------------------------------------------
// Cloud implementers. With `cloud`, a ticket is built in a Claude Code cloud session with a machine of
// its own, so no slot of this machine is taken and every ticket that waits on nothing starts at once
// (owner, 2026-12-29). The session is started by firing the scheduled task "Choreo ticket builder" and
// each later turn is a message to it. Nothing here can read a session, so the agent ends a turn by pushing
// its branch, and its result as the message of a commit on a branch named for the turn. The reviewers run
// here, in a worktree that follows the branch.

const CLAUDE_CLI = `${HOME}/.local/bin/claude`;
// The address and token of the scheduled task's API trigger: {"url": ..., "token": ...}.
const CLOUD_FIRE = `${HOME}/.config/choreo-cloud/fire.json`;
const CLOUD_BRANCH = "claude/issue-";
const REVIEW_POOL = "choreo-ticket-reviews";
const REVIEW_LIMIT = 4;
const CLOUD_FIRE_WAIT_MS = 24 * 60 * 60 * 1000;
const CLOUD_POLL_MS = 30 * 1000;
// A session stopped by a usage limit, or one that forgot its result, is told to carry on this often.
const CLOUD_NUDGE_MS = 2 * 60 * 60 * 1000;
const CLOUD_NUDGES = 18;
const CLOUD_REREADS = 3;
const CLOUD_ARTIFACTS = "/var/tmp/choreo/cloud-artifacts";

type CloudThread = { cloud: true; session: string; base: string; branch: string; worktree: string; key: string };
const isCloud = (thread: unknown): thread is CloudThread =>
  typeof thread === "object" && thread !== null && (thread as { cloud?: unknown }).cloud === true;

// A cloud branch is made from origin's base, which the local one may trail; followCloudBranch fetches it.
const beganFrom = (thread: unknown, base: string) => (isCloud(thread) ? `origin/${base}` : base);

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Starts a session and returns its id. Waits while the hourly limit on starts, or the owner's usage
// limit, refuses one.
const fireCloudSession = (text: string) =>
  Effect.tryPromise({
    try: async () => {
      const { url, token: kept } = JSON.parse(readFileSync(CLOUD_FIRE, "utf8")) as { url: string; token: string };
      const token = kept.trim();
      if (!/^[\x21-\x7e]+$/.test(token)) throw new Error(`the token in ${CLOUD_FIRE} is malformed`);
      const started = Date.now();
      for (;;) {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "anthropic-version": "2026-10-21",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text }),
        }).catch((error) => String(error));
        const body = typeof response === "string" ? response : await response.text().catch(String);
        if (typeof response !== "string" && response.ok) {
          const id = (JSON.parse(body) as { claude_code_session_id?: string }).claude_code_session_id;
          if (id === undefined) throw new Error(`no session id in ${body.slice(0, 500)}`);
          return id;
        }
        const status = typeof response === "string" ? 0 : response.status;
        const later = status === 0 || status === 429 || status >= 500;
        if (!later || Date.now() - started > CLOUD_FIRE_WAIT_MS) {
          throw new Error(`${status}: ${body.slice(0, 500)}`);
        }
        const seconds = Number(typeof response === "string" ? "60" : (response.headers.get("retry-after") ?? "300"));
        await pause(Math.min(Math.max(Number.isFinite(seconds) ? seconds : 300, 60), 3600) * 1000);
      }
    },
    catch: (error) => new Error(`no cloud session started: ${String(error)}`),
  });

// Sends a message to a session, once. The answer is "" or why it was refused.
const messageCloud = (session: string, message: string) =>
      new Promise<string>((resolve) => {
        const child = spawn(CLAUDE_CLI, ["-p", "--cloud", session, "--output-format", "json"], {
          cwd: PROJECT,
          timeout: 5 * 60 * 1000,
        });
        let output = "";
        child.stdout.on("data", (data) => (output += String(data)));
        child.stderr.on("data", (data) => (output += String(data)));
        child.stdin.on("error", () => {});
        child.on("error", (error) => resolve(String(error)));
        child.on("close", (code) =>
          resolve(code === 0 && /"ok":\s*true/.test(output) ? "" : output.slice(-1000) || `exit ${code}`),
        );
        child.stdin.end(message);
      });

// Sends a message to a session. A usage limit refuses one, so with `waits` it is tried for CLOUD_FIRE_WAIT_MS.
const sendToCloud = (session: string, message: string, waits = true) =>
  Effect.tryPromise({
    try: async () => {
      const started = Date.now();
      for (let attempt = 1; ; attempt++) {
        const refused = await messageCloud(session, message);
        if (refused === "") return;
        if (attempt >= 3 && (!waits || Date.now() - started > CLOUD_FIRE_WAIT_MS)) throw new Error(refused);
        await pause(attempt < 3 ? 20 * 1000 : 20 * 60 * 1000);
      }
    },
    catch: (error) => new Error(`the cloud session ${session} took no message: ${String(error)}`),
  });

// The message of the commit on `branch`, once origin has it, or "" after CLOUD_NUDGE_MS.
const cloudResult = (branch: string) =>
  Effect.promise(async () => {
    const env = { ...process.env, ...GIT_ENV };
    const ref = `refs/cloud-turns/${branch}`;
    const started = Date.now();
    for (;;) {
      const fetched = await runAsync("git", ["fetch", "-q", "origin", `+refs/heads/${branch}:${ref}`], PROJECT, env, 5 * 60 * 1000);
      if (fetched.ok) return gitIn(PROJECT, ["log", "-1", "--format=%B", ref]).trim() || "(an empty message)";
      if (Date.now() - started > CLOUD_NUDGE_MS) return "";
      await pause(CLOUD_POLL_MS);
    }
  });

// Artifacts from cloud agents pass through a private R2 bucket, never the repository. A brief carries one upload
// link for each, so the session holds no key; the files are fetched here and deleted there after the turn.
// Without ARTIFACT_STORE no agent in the cloud is asked for artifacts.
const ARTIFACT_STORE = `${HOME}/.config/choreo/r2.json`;
const CLOUD_ARTIFACT_LIMIT = 4;
const UPLOAD_LINK_SECONDS = 7 * 24 * 60 * 60;
type ArtifactStore = { accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string };
const artifactStore = (): ArtifactStore | undefined => {
  try {
    return JSON.parse(readFileSync(ARTIFACT_STORE, "utf8")) as ArtifactStore;
  } catch {
    return undefined;
  }
};

// A link that allows one method on one object for `seconds`: AWS Signature Version 4 in the query, which R2 takes.
const artifactLink = (store: ArtifactStore, method: "PUT" | "GET" | "DELETE", key: string, seconds: number, now = new Date()) => {
  const host = `${store.accountId}.r2.cloudflarestorage.com`;
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope = `${time.slice(0, 8)}/auto/s3/aws4_request`;
  const path = `/${store.bucket}/${key}`;
  const query = Object.entries({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${store.accessKeyId}/${scope}`,
    "X-Amz-Date": time,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": "host",
  })
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join("&");
  const request = `${method}\n${path}\n${query}\nhost:${host}\n\nhost\nUNSIGNED-PAYLOAD`;
  const signed = `AWS4-HMAC-SHA256\n${time}\n${scope}\n${createHash("sha256").update(request).digest("hex")}`;
  const hmac = (secret: string | Buffer, text: string) => createHmac("sha256", secret).update(text).digest();
  const signingKey = [time.slice(0, 8), "auto", "s3", "aws4_request"].reduce<string | Buffer>(hmac, `AWS4${store.secretAccessKey}`);
  return `https://${host}${path}?${query}&X-Amz-Signature=${hmac(signingKey, signed).toString("hex")}`;
};

const artifactKey = (result: string, number: string) => `${result}/${number}`;
const ARTIFACT_BYTES = 50 * 1024 * 1024;

const cloudArtifactRule = (result: string) => {
  const store = artifactStore();
  if (store === undefined) return "";
  const links = Array.from({ length: CLOUD_ARTIFACT_LIMIT }, (_, index) => {
    const number = String(index + 1);
    return `   ${number}: ${artifactLink(store, "PUT", artifactKey(result, number), UPLOAD_LINK_SECONDS)}`;
  });
  return `
   \`artifacts\`: files worth the owner's time, at most ${CLOUD_ARTIFACT_LIMIT} and 50 MB each: screenshots when the work changes something a
   person sees, a short video when it moves, or a report they need. Upload each with \`curl -sSf -T <file> "<link>"\` to
   a link of its own below, and list its number as \`path\` ("1"), its file name with the ending as \`name\`, and a short
   \`caption\` saying what to look at. Show the stand-in's data only. The links are secret: keep them out of files, commits
   and comments. If an upload fails, go on without it. Leave \`artifacts\` out otherwise.
${links.join("\n")}`;
};

// Fetches a turn's artifacts and deletes them from the store. One that cannot be had is left out.
const cloudArtifacts = (result: string, artifacts: ReadonlyArray<ArtifactType>) =>
  Effect.promise(async () => {
    const store = artifactStore();
    const saved: Array<ArtifactType> = [];
    if (store === undefined) return saved;
    const folder = `${CLOUD_ARTIFACTS}/${result.replace(/[^\w-]+/g, "-")}`;
    try {
      mkdirSync(folder, { recursive: true });
    } catch {
      return saved;
    }
    for (const { path: number, caption, name } of artifacts.slice(0, CLOUD_ARTIFACT_LIMIT)) {
      if (!/^[1-9]$/.test(number)) continue;
      const ending = /\.[a-z0-9]{1,8}$/i.exec(name ?? "")?.[0] ?? "";
      const file = `${folder}/${number}${ending.toLowerCase()}`;
      const link = (method: "GET" | "DELETE") => artifactLink(store, method, artifactKey(result, number), 600);
      try {
        // Fetched already when the server restarted during this step, which may have deleted it from the store.
        if (!existsSync(file)) {
          const got = await fetch(link("GET"), { signal: AbortSignal.timeout(2 * 60 * 1000) });
          if (!got.ok || Number(got.headers.get("content-length") ?? 0) > ARTIFACT_BYTES) continue;
          writeFileSync(`${file}.part`, Buffer.from(await got.arrayBuffer()));
          renameSync(`${file}.part`, file);
        }
        saved.push({ path: file, caption });
        await fetch(link("DELETE"), { method: "DELETE", signal: AbortSignal.timeout(60 * 1000) });
      } catch {
        // The ticket does not wait for an artifact.
      }
    }
    return saved;
  });

const deleteCloudResult = (branch: string) =>
  Effect.tryPromise({
    try: async () => {
      const env = { ...process.env, ...GIT_ENV };
      await runAsync("git", ["update-ref", "-d", `refs/cloud-turns/${branch}`], PROJECT, env, 60 * 1000);
      const deleted = await runAsync("git", ["push", "--no-verify", "-q", "origin", "--delete", branch], PROJECT, env, 5 * 60 * 1000);
      if (!deleted.ok) throw new Error(deleted.output.slice(-500));
    },
    catch: (error) => new Error(`kept ${branch} on origin: ${String(error)}`),
  });

// A turn's result as the agent wrote it, or what is wrong with it.
const readProgress = (said: string): { progress: typeof Progress.Type } | { wrong: string } => {
  try {
    const given = JSON.parse(said.slice(said.indexOf("{"), said.lastIndexOf("}") + 1)) as Record<string, unknown>;
    const text = (from: Record<string, unknown>, field: string) => {
      if (typeof from[field] !== "string") throw new Error(`\`${field}\` is not a string`);
      return from[field] as string;
    };
    const truth = (from: Record<string, unknown>, field: string) => {
      if (typeof from[field] !== "boolean") throw new Error(`\`${field}\` is not true or false`);
      return from[field] as boolean;
    };
    const list = (from: Record<string, unknown>, field: string) => {
      if (!Array.isArray(from[field])) throw new Error(`\`${field}\` is not a list`);
      return from[field] as ReadonlyArray<Record<string, unknown>>;
    };
    const split = given.split === undefined || given.split === null ? [] : list(given, "split");
    // One that is written wrong is left out: it is no reason to send the agent back.
    const artifacts = (Array.isArray(given.artifacts) ? (given.artifacts as ReadonlyArray<Record<string, unknown> | null>) : [])
      .filter((artifact) => artifact !== null && typeof artifact === "object" && artifact.path !== undefined)
      .map((artifact) => ({ path: String(artifact?.path), caption: String(artifact?.caption ?? ""), name: String(artifact?.name ?? "") }));
    const owner = given.owner as Record<string, unknown> | undefined | null;
    const questions = Array.isArray(given.questions) ? (given.questions as ReadonlyArray<Record<string, unknown>>) : [];
    const asked = questions.flatMap((from) => {
      try {
        return [question(from)];
      } catch {
        // Nothing waits for it, so one written wrong is no reason to send the agent back.
        return [];
      }
    });
    function question(from: Record<string, unknown>) {
      return {
      question: text(from, "question"),
      options: list(from, "options").map((option) => ({ label: text(option, "label"), description: text(option, "description") })),
      recommendation: text(from, "recommendation"),
      why: text(from, "why"),
      };
    }
    return {
      progress: {
        branch: text(given, "branch"),
        worktree: "",
        head: text(given, "head"),
        finished: truth(given, "finished"),
        left: text(given, "left"),
        answers: list(given, "answers").map((answer) => ({
          finding: text(answer, "finding"),
          accepted: truth(answer, "accepted"),
          reason: text(answer, "reason"),
        })),
        ...(artifacts.length === 0
          ? {}
          : { artifacts }),
        ...(split.length === 0
          ? {}
          : {
              split: split.map((slice, index) => ({
                title: text(slice, "title"),
                body: text(slice, "body"),
                after: list(slice, "after").map((before) => {
                  const at = Number(before);
                  if (!Number.isInteger(at) || at < 0 || at >= index) throw new Error("`after` names no earlier slice");
                  return at;
                }),
              })),
            }),
        ...(owner === undefined || owner === null ? {} : { owner: question(owner) }),
        ...(asked.length === 0 ? {} : { questions: asked }),
      },
    };
  } catch (error) {
    return { wrong: String(error) };
  }
};

// Puts the local worktree at the tip of the ticket's branch on origin, making it on the first turn.
// Every commit made here is pushed before the agent's next turn, so the reset drops none.
const CloudWorktree = Schema.Struct({ head: Schema.String, problem: Schema.String });
const followCloudBranch = (thread: CloudThread) =>
  Effect.promise(async () => {
    const env = { ...process.env, ...GIT_ENV };
    const { base, branch, worktree } = thread;
    const based = await fetchOrigin([base], PROJECT, 10 * 60 * 1000);
    if (!based.ok) throw new Error(`could not fetch ${base}: ${based.output.slice(-1000)}`);
    const fetched = await fetchOrigin([`+refs/heads/${branch}:refs/remotes/origin/${branch}`], PROJECT, 10 * 60 * 1000);
    if (!fetched.ok) {
      const listed = await runAsync("git", ["ls-remote", "--heads", "origin", `refs/heads/${branch}`], PROJECT, env, 5 * 60 * 1000);
      if (listed.ok && listed.output.trim() === "") {
        return { head: "", problem: `origin has no branch ${branch}: push it, even with nothing built` };
      }
      throw new Error(`could not fetch ${branch}: ${fetched.output.slice(-1000)}`);
    }
    const placed = existsSync(worktree)
      ? await runAsync("git", ["reset", "-q", "--hard", `origin/${branch}`], worktree, env, 5 * 60 * 1000)
      : await runAsync("git", ["worktree", "add", "-B", branch, worktree, `origin/${branch}`], PROJECT, env, 5 * 60 * 1000);
    if (!placed.ok) throw new Error(`could not place ${worktree}: ${placed.output.slice(-1000)}`);
    await runAsync("git", ["clean", "-qfd"], worktree, env, 5 * 60 * 1000);
    // For the reviewers, who may run a test there.
    await runAsync("tools/packages.sh", [], worktree, { ...env, PATH: `${LIVETREE_FOLDER}:${process.env.PATH ?? ""}` }, 10 * 60 * 1000);
    return { head: gitIn(worktree, ["rev-parse", "HEAD"]), problem: "" };
  });

const cloudRules = ({ base, branch }: CloudThread) => `
You are in a virtual machine of your own in Claude Code's cloud, and your work is reviewed, checked and
merged elsewhere by a workflow. Where AGENTS.md or the text below says otherwise, this holds:
- Your branch is \`${branch}\`. At the start of each turn run \`git fetch origin main ${base}\`, and
  \`git fetch origin ${branch}\` in case origin has it. If it does, be on your branch and merge \`origin/${branch}\`
  into it before you change anything: the workflow may have merged \`${base}\` into it since your last turn, and a new
  machine starts from a fresh clone. Keep every commit and edit of yours that is not pushed yet. If origin does not
  have it, carry on with your local branch, or on the first turn make it from \`origin/${base}\`. Wherever the text says \`${base}\`, use \`origin/${base}\`.
- Use no \`livetree\`: where \`livetree task <name>\` is named, run the command behind it in \`.ltconf\`. \`tools/cloud-setup.sh\`
  gets the machine ready, with Node, the packages and the browsers of the tests: run it once before the first command, and
  source the file it names in each Bash call that needs Node.
- A message may reach you twice, or a reminder just after you finished: when the result it asks for is already
  pushed, do nothing.
- Run every build, test and check in the foreground, with a Bash timeout of 600000 ms.
- There is no T3 Code, no Mac and no Apple SDK here: say in your result's \`left\`, or in a comment on the ticket, what only
  those can show.
- Read and write GitHub issues with your GitHub tools or \`gh api\`. Where a skill is named that you do not have, work
  as its name says: test first is one failing test, then the code that passes it, then the next.
- End every commit message, after a blank line, with
  \`Co-Authored-By: Claude Code <noreply@anthropic.com>\`.
- Open no pull request, merge nothing into another branch, close no issue, and push only the branches
  named here.
`;

const cloudProgressRule = ({ base, branch }: CloudThread, result: string) => `
End your turn by pushing your branch and then your result, in that order, and only when the work asked of you is
done, since the workflow reads the result as your answer:
1. \`git push origin HEAD:refs/heads/${branch}\`, with \`--force-with-lease\` if you rewrote commits. Push it
   even when nothing is built.
2. Write the result as one JSON object, and nothing else, to a file outside the checkout, such as
   \`/tmp/result.json\`: \`branch\` ("${branch}"), \`head\` (\`git rev-parse HEAD\`), \`finished\` (true only
   when every part of the work is committed and pushed, \`git status --porcelain\` prints nothing, and
   \`tools/precheck.sh --base origin/${base}\` passed on that head), \`left\` (what is
   still to do, or an empty string; when you are finished, only what someone else has to know or do), and \`answers\`: a list with one entry for each finding you were given in this
   turn, its \`finding\` copied from the finding's summary, \`accepted\` (true or false), and a one-line
   \`reason\` (what you changed, or why the finding is wrong or not worth it); an empty list when you were
   given none. Leave \`split\` out unless you split the ticket as described above, and \`questions\` and \`owner\` out
   unless you ask the owner.${cloudArtifactRule(result)}
3. \`git push origin "$(git commit-tree "$(git mktree </dev/null)" -F /tmp/result.json)":refs/heads/${result}\``;

const cloudBrief = (brief: string, thread: CloudThread, result: string) => {
  const { base } = thread;
  const own = brief
    .replace(FOREGROUND_RULE, "")
    .replace(DEVICE_RULE, "")
    .replace(progressRule(base), "")
    .replaceAll(`livetree task precheck -- --base ${base}`, `tools/precheck.sh --base origin/${base}`)
    .replace(/You are in a fresh worktree on a branch made from `[^`]*`, a local branch that may not exist on\norigin\. /, "")
    .replace("Do not split, and do not push: the workflow pushes.", "Do not split.");
  return `${cloudRules(thread)}\n${own}\n${cloudProgressRule(thread, result)}`;
};

const startCloudThread = (ticket: number, base: string, run: string) =>
  Effect.gen(function* () {
    const key = `${ticket}-${run.slice(0, 8)}`;
    const branch = `${CLOUD_BRANCH}${key}`;
    const session = yield* step(
      "cloud-session",
      { returns: Schema.String },
      fireCloudSession(`Ticket #${ticket}, on the branch ${branch}, from ${base}.`),
    );
    const thread: CloudThread = { cloud: true, session, base, branch, worktree: `${PUSH_WORKTREES}/cloud-${key}`, key };
    return thread;
  });

// One turn of a cloud implementer: sends the brief, waits for the result, and brings the local worktree
// to the branch. The value has the shape a local agent submits.
const cloudTurn = (name: string, thread: CloudThread, brief: string) =>
  Effect.gen(function* () {
    const turn = `claude/turn-${thread.key}-${name.replace(/[^a-z0-9]+/gi, "-")}`;
    yield* step(`${name}/cloud/send`, { returns: Schema.Void }, sendToCloud(thread.session, cloudBrief(brief, thread, turn)));
    let result = turn;
    let rereads = 0;
    let nudges = 0;
    for (let look = 1; ; look++) {
      const said = yield* step(`${name}/cloud/wait/${look}`, { returns: Schema.String }, cloudResult(result));
      const read = said === "" ? undefined : readProgress(said);
      if (read !== undefined && "progress" in read) {
        const taken = read.progress.artifacts ?? [];
        const artifacts =
          taken.length === 0
            ? []
            : yield* step(`${name}/cloud/artifacts/${look}`, { returns: Schema.Array(Artifact) }, cloudArtifacts(result, taken));
        yield* step.try(`${name}/cloud/forget/${look}`, { returns: Schema.Void }, deleteCloudResult(result));
        const at = yield* step(`${name}/cloud/worktree`, { returns: CloudWorktree }, followCloudBranch(thread));
        const { split, artifacts: _named, ...given } = read.progress;
        const rest = { ...given, ...(artifacts.length === 0 ? {} : { artifacts }) };
        const named = rest.head.length >= 7 && at.head.startsWith(rest.head);
        const wrong =
          at.problem !== ""
            ? at.problem
            : named
              ? ""
              : `origin's ${thread.branch} is at ${at.head} and your result names ${rest.head}: push every commit, and name the head you pushed`;
        const placed = { ...rest, branch: thread.branch, worktree: thread.worktree, head: at.head };
        return {
          thread,
          value: wrong === "" ? { ...placed, ...(split === undefined ? {} : { split }) } : { ...placed, finished: false, left: wrong },
        };
      }
      if (read !== undefined) {
        rereads += 1;
        if (rereads > CLOUD_REREADS) return yield* stop(`${name}: the cloud session ${thread.session} gave no readable result: ${read.wrong}`);
        yield* step.try(`${name}/cloud/forget/${look}`, { returns: Schema.Void }, deleteCloudResult(result));
        result = `${turn}-${rereads + 1}`;
        yield* step(
          `${name}/cloud/reread/${rereads}`,
          { returns: Schema.Void },
          sendToCloud(thread.session, `Your result could not be read: ${read.wrong}. Put it right and end your turn with it again, on another branch:\n${cloudProgressRule(thread, result)}`),
        );
        continue;
      }
      nudges += 1;
      if (nudges > CLOUD_NUDGES) {
        return yield* stop(`${name}: the cloud session https://claude.ai/code/${thread.session} gave no result in ${(CLOUD_NUDGES * CLOUD_NUDGE_MS) / 3600000} hours`);
      }
      // A usage limit may refuse the message too; the next one comes CLOUD_NUDGE_MS later.
      yield* step.try(
        `${name}/cloud/nudge/${nudges}`,
        { returns: Schema.Void },
        sendToCloud(thread.session, `Your result has not arrived. If you have pushed it by now, do nothing. If you stopped, carry on from where you were. If you are still working, go on. End your turn as asked:\n${cloudProgressRule(thread, result)}`, false),
      );
    }
  });

// The Mac, which sleeps and leaves the house. An agent whose result says `needsMac` is sent on once the
// Mac answers, so nobody is asked whether it is back. On battery it is used too (owner, 2026-12-30).
// Its name for ssh, which stays out of this public repository.
const macHost = () => readFileSync(`${HOME}/.config/choreo-app/mac-host`, "utf8").trim();
const MAC_POLL_MS = 2 * 60 * 1000;
const MAC_WAIT_MS = 24 * 60 * 60 * 1000;
const MAC_TURNS = 5;

// "" when the Mac can run a check now, else what it needs.
const macTrouble = async () => {
  const asked = await runAsync(
    "ssh",
    ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", macHost(), "pmset -g batt"],
    PROJECT,
    process.env,
    60 * 1000,
  );
  return asked.ok ? "" : "does not answer: it may be asleep or away";
};

const macBack = Effect.promise(async () => {
  const started = Date.now();
  for (;;) {
    if ((await macTrouble()) === "") return true;
    if (Date.now() - started > MAC_WAIT_MS) return false;
    await pause(MAC_POLL_MS);
  }
});

const waitForTheMac = (place: QuestionPlace, name: string, turn: number) =>
  Effect.gen(function* () {
    const wait = `mac/${place.about}/${name}/${turn}`;
    const trouble = yield* step(`${wait}/look`, { returns: Schema.String }, Effect.promise(macTrouble));
    if (trouble === "") return true;
    if (place.notify !== undefined) {
      const subject = yield* place.subject(wait);
      yield* step.try(
        `notify/${wait}`,
        { returns: Schema.Void },
        sendToThread(
          place.notify,
          `${FOR_YOU} The Mac ${trouble}, and ${subject} waits for it. The run looks every few minutes and goes on by itself, so nobody has to say that the Mac is back.`,
        ),
      );
    }
    return yield* step(`${wait}/back`, { returns: Schema.Boolean }, macBack);
  });

const macBrief = (back: boolean) =>
  back
    ? "The Mac answers, and the owner lets you use it on battery. Carry on with what needed it, and end your turn as before, with the same kind of result."
    : `The Mac stayed away for ${MAC_WAIT_MS / 3600000} hours. Finish without it, name in your result what it still has to show, and leave \`needsMac\` out.`;

const whereOnChoreo = (place: QuestionPlace) =>
  /^\d+$/.test(place.about) ? { ticket: place.about } : { spec: place.about.replace("spec-", "") };

// Questions nothing waits for: the agent went on with its recommendation. The orchestrator decides whether the owner is asked.
const QUESTION_LIMIT = 3;
const postQuestions = (place: QuestionPlace, stepName: string, thread: string, questions: ReadonlyArray<OwnerQuestionType>) =>
  Effect.gen(function* () {
    const asked = place.asked.get(thread) ?? new Set<string>();
    place.asked.set(thread, asked);
    for (const [index, given] of questions.slice(0, QUESTION_LIMIT).entries()) {
      const { question, why } = given;
      if (asked.has(question.trim())) continue;
      asked.add(question.trim());
      const recommendation = given.recommendation.trim();
      const options = given.options.slice(0, 4).map(({ label, description }) => ({ label: label.trim(), description }));
      const name = `${stepName}/asks/${index + 1}`;
      if (place.notify === undefined) {
        const url = place.links[0]?.url;
        if (url !== undefined) {
          yield* issues.comment(
            { project: PROJECT, url },
            `A question for the owner, answered for now with **${recommendation}**, because ${why}\n\n${question}\n\n${options.map(({ label, description }) => `- **${label}**: ${description}`).join("\n")}`,
          );
        }
        continue;
      }
      const subject = yield* place.subject(name);
      yield* step.try(
        `notify/${name}`,
        { returns: Schema.Void },
        sendToThread(
          place.notify,
          [
            `${FOR_YOU} A question from ${subject}, already answered for now with its recommendation, and the work goes on.`,
            question.slice(0, 1000),
            options.map(({ label, description }) => `- **${label}**: ${description.slice(0, 160)}`).join("\n"),
            `Taken: **${recommendation}**, because ${why.slice(0, 400)}`,
            "Settle it yourself where you know the owner's mind. Any other answer than the one taken needs a change: an open ticket, or a sub-issue of the spec.",
          ].join("\n\n"),
        ),
      );
    }
  });

// Runs an agent, and while its result holds a question for the owner, asks it and gives the agent
// the answer on its thread. A `heavy` agent takes a slot of the heavy pool for each turn, never while
// it waits on the owner, and a `review` of a cloud ticket one of the review pool. An agent in the cloud
// takes none.
const askingAgent = <
  A extends {
    readonly owner?: OwnerQuestionType | undefined;
    readonly needsMac?: boolean | undefined;
    readonly artifacts?: ReadonlyArray<ArtifactType> | undefined;
    readonly questions?: ReadonlyArray<OwnerQuestionType> | undefined;
  },
>(
  place: QuestionPlace,
  name: string,
  options: AgentOptions<A>,
  pool: boolean | "review" = false,
) =>
  Effect.gen(function* () {
    const local = (stepName: string, turnOptions: AgentOptions<A>) =>
      pool === "review"
        ? within(REVIEW_POOL, { limit: REVIEW_LIMIT }, agent(stepName, turnOptions))
        : pool
          ? within(HEAVY_POOL, { limit: HEAVY_LIMIT }, agent(stepName, turnOptions))
          : agent(stepName, turnOptions);
    // Only an implementer runs in the cloud, so the result there is always a Progress.
    const turn = (stepName: string, turnOptions: AgentOptions<A>) =>
      Effect.gen(function* () {
        const thread: unknown = turnOptions.thread;
        const ended = yield* isCloud(thread)
          ? (cloudTurn(stepName, thread, String(turnOptions.brief)) as unknown as ReturnType<typeof local>)
          : local(stepName, turnOptions);
        const artifacts = (ended.value.artifacts ?? []).slice(0, ARTIFACT_LIMIT);
        if (artifacts.length > 0) {
          place.artifacts.push(...artifacts);
          yield* step.try(
            `${stepName}/artifacts`,
            { returns: Schema.Void },
            attachToChoreo({
              key: `${place.run}/${stepName}/artifacts`,
              run: place.run,
              ...whereOnChoreo(place),
              from: stepName,
              artifacts,
            }),
          );
        }
        yield* postQuestions(place, stepName, JSON.stringify(ended.thread), ended.value.questions ?? []);
        return ended;
      });
    const brief = options.thread === undefined ? `${options.brief}\n${QUESTION_RULE}` : options.brief;
    let result = yield* turn(name, { ...options, brief });
    let asked = 0;
    let macTurns = 0;
    for (;;) {
      if (result.value.owner === undefined) {
        if (result.value.needsMac !== true || macTurns === MAC_TURNS) return result;
        macTurns += 1;
        const back = yield* waitForTheMac(place, name, macTurns);
        result = yield* turn(`${name}/mac/${macTurns}`, { thread: result.thread, brief: macBrief(back), returns: options.returns });
        continue;
      }
      asked += 1;
      const question: OwnerQuestionType = result.value.owner;
      const wait = `question/${place.about}/${name}/${asked}`;
      const subject = yield* place.subject(wait);
      if (place.notify !== undefined) {
        yield* step.try(
          `notify/${wait}`,
          { returns: Schema.Void },
          sendToThread(place.notify, ownerQuestionMessage(place, subject, name, wait, question)),
        );
      }
      const answer = yield* ask(wait, {
        title: `For the owner: ${subject} asks: ${question.question}`.slice(0, 500),
        choices: ownerChoices(question),
        links: place.links,
      });
      result = yield* turn(`${name}/answer/${asked}`, {
        thread: result.thread,
        brief: ownerAnswerBrief(question, Option.getOrUndefined(answer)),
        returns: options.returns,
      });
    }
  });

const ticketPlace = (
  workflowName: string,
  ticket: number,
  base: string,
  run: string,
  notify: string | undefined,
): QuestionPlace => ({
  about: String(ticket),
  workflow: workflowName,
  run,
  notify,
  links: [{ label: `#${ticket}`, url: issueUrl(ticket) }],
  left: [],
  artifacts: [],
  asked: new Map(),
  subject: (wait) =>
    Effect.map(
      step.try(`${wait}/spec`, { returns: Schema.Number, retry: GH_RETRY }, specOf(ticket)),
      (spec) =>
        `ticket #${ticket}${spec.outcome === "done" && spec.value !== 0 ? ` of spec #${spec.value}` : ""}, on \`${base}\``,
    ),
});

// Moves the integration worktree on to origin's `base`. "" once it is there, else why not.
const catchUp = (integration: string, base: string) =>
  Effect.promise(async () => {
    const fetched = await fetchOrigin([base], integration, PUSH_TIMEOUT_MS);
    if (!fetched.ok) return fetched.output.slice(-3000);
    const result = await runAsync(
      "bash",
      ["-lc", `git merge --ff-only origin/${base}`],
      integration,
      { ...process.env, ...GIT_ENV },
      PUSH_TIMEOUT_MS,
    );
    return result.ok ? "" : result.output.slice(-3000);
  });

const mergeTicket = workflow(
  "choreo-merge-ticket",
  {
    version: 1,
    concurrency: 1,
    returns: Schema.Struct({ commit: Schema.String, left: Schema.Array(Schema.String) }),
    payload: Schema.Struct({
      ticket: Schema.Number,
      branch: Schema.String,
      worktree: Schema.String,
      head: Schema.String,
      base: Schema.String,
      integration: Schema.String,
      notes: Schema.Array(Finding),
      partial: Schema.optional(Schema.Boolean),
      // notify: the id of a thread told when an agent needs the owner's decision.
      notify: Schema.optional(Schema.String),
    }),
  },
  Effect.fn(function* ({ ticket, branch, worktree, head, base, integration, notes, partial = false, notify }, { id: run }) {
    yield* title(`#${ticket}${partial ? " (part)" : ""} into ${base}`);
    const place = ticketPlace("choreo-merge-ticket", ticket, base, run, notify);
    // A stopped run replays its stop when resumed, so every stop says how to start the merge again.
    const stopMerge = (reason: string) =>
      Effect.gen(function* () {
        const again = yield* step(
          "merge-again",
          { returns: Schema.String },
          mergeAgainCommand({ ticket, branch, worktree, base, integration, notes, partial, notify }),
        );
        yield* step.try(
          "merge-again/comment",
          { returns: Schema.Void },
          issues.comment(
            { project: PROJECT, url: issueUrl(ticket) },
            `This merge stopped. Once it is put right, this starts it again:\n\n\`\`\`\n${again}\n\`\`\``,
          ),
        );
        return yield* stop(`${reason}\n\n${againLine(ticket, again)}`);
      });
    const unsettled = yield* step(
      "ticket-unchanged",
      { returns: Schema.String },
      worktreeProblem(worktree, head),
    );
    if (unsettled !== "") {
      return yield* stop(`#${ticket}'s worktree moved after its last review: ${unsettled}`);
    }
    const found = yield* step.try(
      "find-pr",
      { returns: Schema.String, retry: GH_RETRY },
      Effect.try({
        try: () => {
          const found = gh(["pr", "list", "-R", REPO, "--head", branch, "--state", "open", "--json", "url", "--jq", ".[0].url // \"\""]);
          if (found === "") throw new Error(`no open pull request from ${branch}`);
          return found;
        },
        catch: (error) => new Error(String(error)),
      }),
    );
    if (found.outcome === "failed") return yield* stopMerge(`#${ticket} has no pull request to merge: ${found.reason}`);
    const url = found.value;
    let at = head;
    // A pull request already green on this head merges as it is: the ruleset does not ask for the
    // base to be merged in, and doing so would run every check again.
    const alreadyGreen = yield* step("already-green", { returns: Schema.Boolean }, greenNow(url, head));
    const caught = alreadyGreen
      ? { head, conflict: "" }
      : yield* step(
          "base-in",
          { returns: Schema.Struct({ head: Schema.String, conflict: Schema.String }) },
          mergeBaseIn(worktree, base),
        );
    let green = caught.conflict;
    if (alreadyGreen) {
      green = "";
    } else if (green === "") {
      at = caught.head;
      const pushed = yield* step("base-in/push", { returns: Schema.String }, pushBranch(worktree, branch, { replace: true }));
      if (pushed !== "") return yield* stopMerge(`the push of #${ticket}'s branch failed: ${pushed.slice(-1500)}`);
      green = yield* step("pr-checks", { returns: Schema.String }, prChecks(url, at));
    }
    for (let attempt = 1; green !== "" && attempt <= CHECK_FIXES; attempt++) {
      const fixed = yield* askingAgent(
        place,
        `merge-fix/${attempt}`,
        {
          project: PROJECT,
          title: `#${ticket} fix checks ${attempt}`,
          brief: `Work only in \`${worktree}\`, on branch \`${branch}\`, the reviewed work for #${ticket}.\n${checksFixBrief(green, base)}`,
          returns: Progress,
        },
        true,
      );
      if (fixed.value.finished && fixed.value.left.trim() !== "") {
        keepLeft(place, fixed.value.left);
        yield* step.try(
          `merge-fix/${attempt}/left`,
          { returns: Schema.Void },
          issues.comment({ project: PROJECT, url: issueUrl(ticket) }, `The agent that fixed the checks before the merge left this:\n\n${leftList([fixed.value.left.trim()])}`),
        );
      }
      const problem = yield* step(
        `merge-fix/${attempt}/check`,
        { returns: Schema.String },
        Effect.sync(() => {
          const now = gitIn(worktree, ["rev-parse", "HEAD"]);
          if (gitIn(worktree, ["status", "--porcelain"]) !== "") return "the worktree has uncommitted changes";
          return now === at ? "the fix made no commit" : "";
        }),
      );
      if (problem !== "") break;
      at = yield* step(`merge-fix/${attempt}/head`, { returns: Schema.String }, Effect.sync(() => gitIn(worktree, ["rev-parse", "HEAD"])));
      const pushFailed = yield* step(`merge-fix/${attempt}/push`, { returns: Schema.String }, pushBranch(worktree, branch, { replace: true }));
      if (pushFailed !== "") return yield* stopMerge(`the push of #${ticket}'s fixed branch failed: ${pushFailed.slice(-1500)}`);
      green = yield* step(`merge-fix/${attempt}/pr-checks`, { returns: Schema.String }, prChecks(url, at));
    }
    if (green !== "") {
      yield* step(
        "report",
        { returns: Schema.Void },
        issues.comment(
          { project: PROJECT, url: issueUrl(ticket) },
          `The pull request ${url} is not ready to merge into \`${base}\`, so this ticket has not landed. Its branch and worktree are kept:\n\n\`\`\`\n${green.slice(-3000)}\n\`\`\``,
        ),
      );
      return yield* stopMerge(`#${ticket}'s pull request is not green at ${at}: ${green.slice(-1500)}`);
    }
    // No merge waits for the branch's own run on it: each merge's run goes in parallel (owner,
    // 2026-12-10). Merging stops here once one has gone red. A newer run that is still going is
    // waited for, so a branch that has been fixed merges again.
    const looksRed = yield* step("branch-looks-red", { returns: Schema.Boolean }, branchLooksRed(base));
    const redBefore = looksRed
      ? yield* step("branch-run-before", { returns: Schema.String }, branchRun(base, "an earlier merge"))
      : "";
    if (redBefore !== "") {
      const waitHours = RED_BASE_WAIT_MS / 3600000;
      yield* step(
        "branch-red-before-report",
        { returns: Schema.Void },
        issues.comment(
          { project: PROJECT, url: issueUrl(ticket) },
          `This ticket waits to merge: \`${base}\` is red. It merges once a fix makes \`${base}\` green again, for up to ${waitHours} hours:\n\n\`\`\`\n${redBefore.slice(-3000)}\n\`\`\``,
        ),
      );
      if (notify !== undefined) {
        yield* step.try(
          "notify/branch-red",
          { returns: Schema.Void },
          sendToThread(
            notify,
            `${base} is red, so #${ticket}'s merge waits, for up to ${waitHours} hours, until a pull request into ${base} makes it green again; then it merges ${base} in, waits for the checks and merges. Nothing needs starting again.\n\n${redBefore.slice(-2000)}`,
          ),
        );
      }
      const stillRed = yield* step("branch-green-again", { returns: Schema.String }, branchGreenAgain(base));
      if (stillRed !== "") return yield* stopMerge(`${base} is red, so #${ticket} did not merge: ${stillRed.slice(-1500)}`);
      // The fix moved the base, so the pull request is checked again on top of it.
      const recaught = yield* step(
        "base-in/after-red",
        { returns: Schema.Struct({ head: Schema.String, conflict: Schema.String }) },
        mergeBaseIn(worktree, base),
      );
      if (recaught.conflict !== "") {
        return yield* stopMerge(`#${ticket} conflicts with ${base} after ${base} was fixed: ${recaught.conflict.slice(-1500)}`);
      }
      at = recaught.head;
      const repushed = yield* step("base-in/after-red/push", { returns: Schema.String }, pushBranch(worktree, branch, { replace: true }));
      if (repushed !== "") return yield* stopMerge(`the push of #${ticket}'s branch failed: ${repushed.slice(-1500)}`);
      const rechecked = yield* step("pr-checks/after-red", { returns: Schema.String }, prChecks(url, at));
      if (rechecked !== "") {
        return yield* stopMerge(`#${ticket}'s pull request is not green at ${at} after ${base} was fixed: ${rechecked.slice(-1500)}`);
      }
    }
    const mergedPr = yield* step.try(
      "merge-pr",
      { returns: Schema.Struct({ commit: Schema.String }), retry: GH_RETRY },
      Effect.tryPromise({
        try: async () => {
          const state = (await ghAsync(["pr", "view", url, "--json", "state", "--jq", ".state"])).trim();
          if (state !== "MERGED") {
            await ghAsync([
              "pr",
              "merge",
              url,
              "--merge",
              "--match-head-commit",
              at,
              "--subject",
              mergeSubject(ticket, branch, partial),
              "--body",
              `${partial ? "Part of the work" : "The work"} for #${ticket}, reviewed, with GitHub's checks passing on ${at}.`,
            ]);
          }
          const commit = (await ghAsync(["pr", "view", url, "--json", "mergeCommit", "--jq", ".mergeCommit.oid"])).trim();
          if (commit === "") throw new Error(`${url} shows no merge commit`);
          return { commit };
        },
        catch: (error) => new Error(`could not merge ${url}: ${String(error)}`),
      }),
    );
    if (mergedPr.outcome === "failed") return yield* stopMerge(mergedPr.reason.slice(-1500));
    const merged = mergedPr.value;
    const caughtUp = yield* step(
      "catch-up-with-origin",
      { returns: Schema.String },
      catchUp(integration, base),
    );
    if (caughtUp !== "") {
      return yield* stop(`#${ticket} merged at ${merged.commit}, but ${integration} cannot fast-forward to origin/${base}: ${caughtUp}`);
    }
    if (notes.length > 0) {
      const blocking = notes.filter((note) => note.blocking);
      let followUp = "";
      if (blocking.length > 0) {
        const filed = yield* step.try(
          "file-open-findings",
          { returns: Schema.Number, retry: GH_RETRY },
          Effect.flatMap(specOf(ticket), (spec) => fileOpenFindings(ticket, spec, base, merged.commit, blocking)),
        );
        followUp = filed.outcome === "failed" ? `They are not filed yet: ${filed.reason}` : `#${filed.value} is filed to fix them.`;
      }
      yield* step(
        "notes",
        { returns: Schema.Void },
        issues.comment({ project: PROJECT, url: issueUrl(ticket) }, notesComment(notes, followUp)),
      );
    }
    if (!partial) {
      yield* step.try(
        "close-ticket",
        { returns: Schema.Void },
        Effect.try({
          try: () => {
            gh([
              "issue",
              "close",
              String(ticket),
              "-R",
              REPO,
              "-c",
              `Landed on the spec branch \`${base}\` at \`${merged.commit}\` through ${url}, whose checks passed on GitHub. The work reaches \`main\` with the spec's pull request.`,
            ]);
          },
          catch: (error) => new Error(`#${ticket} stays open: ${String(error)}`),
        }),
      );
    }
    yield* step.try(
      "delete-pushed-ticket-branch",
      { returns: Schema.Void },
      Effect.tryPromise({
        try: async () => {
          const deleted = await runAsync(
            "git",
            ["-C", integration, "push", "origin", "--delete", branch],
            PROJECT,
            { ...process.env, ...GIT_ENV },
            10 * 60 * 1000,
          );
          if (!deleted.ok) throw new Error(deleted.output.slice(-1000));
        },
        catch: (error) => new Error(`kept ${branch} on origin: ${String(error)}`),
      }),
    );
    yield* step.try(
      "remove-ticket-worktree",
      { returns: Schema.Void },
      removeTicketWorktree(worktree, at, base),
    );
    return { commit: merged.commit, left: [...place.left] };
  }),
);

// ---------------------------------------------------------------------------------------------
// implement-spec: every open ticket of a spec, each as soon as its blockers have landed, read from
// the live graph after every ticket that ends.

// The spec's open sub-issues with their open blockers, and the tickets whose work has fully merged
// into the integration branch. merge-ticket closes a ticket after its full merge, so a landed
// ticket is open only when that close failed or an older run merged it.
const SpecTicket = Schema.Struct({
  number: Schema.Number,
  title: Schema.String,
  blockedBy: Schema.Array(Schema.Number),
});
const SpecGraph = Schema.Struct({
  tickets: Schema.Array(SpecTicket),
  landed: Schema.Array(Schema.Number),
});
type SpecGraph = typeof SpecGraph.Type;

const readSpecGraph = (spec: number, integration: string) =>
  Effect.tryPromise({
    try: () => specGraph(spec, integration),
    catch: (error) => new Error(`could not read the graph of spec #${spec}: ${String(error)}`),
  });

const jsonLines = <A,>(output: string) =>
  output
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as A);

// What still holds an issue back: its open blockers, and for a closed one that is a ticket of another spec, that spec
// while it is open, since a ticket closes when it lands on its own spec's branch and not in `main`.
const holdersOf = async (issue: number, spec: number, specOpen: Map<number, Promise<boolean>>) => {
  const blockers = jsonLines<{ number: number; open: boolean; parent: string | null }>(
    await ghAsync([
      "api",
      "--paginate",
      `repos/${REPO}/issues/${issue}/dependencies/blocked_by?per_page=100`,
      "--jq",
      '.[] | {number, open: (.state == "open"), parent: .parent_issue_url}',
    ]),
  );
  const isOpen = (other: number) => {
    const known =
      specOpen.get(other) ??
      ghAsync(["api", `repos/${REPO}/issues/${other}`, "--jq", "{state}"]).then(
        (said) => jsonLines<{ state: string }>(said)[0]?.state !== "closed",
      );
    specOpen.set(other, known);
    return known;
  };
  const holders = new Set<number>();
  for (const { number, open, parent } of blockers) {
    const other = Number(parent?.split("/").pop() ?? 0);
    // A spec and its own tickets never wait for each other: only its run closes either.
    if (number === spec || (issue === spec && other === spec)) continue;
    if (open) holders.add(number);
    else if (other !== 0 && other !== spec && (await isOpen(other))) holders.add(other);
  }
  return [...holders];
};

const specGraph = async (spec: number, integration: string) => {
  const open = jsonLines<{ number: number; title: string; blockers: number }>(
    await ghAsync([
      "api",
      "--paginate",
      `repos/${REPO}/issues/${spec}/sub_issues?per_page=100`,
      "--jq",
      '.[] | select(.state == "open") | {number, title, blockers: (.issue_dependencies_summary.total_blocked_by // -1)}',
    ]),
  );
  const specOpen = new Map<number, Promise<boolean>>();
  const tickets: Array<{ number: number; title: string; blockedBy: ReadonlyArray<number> }> = [];
  for (let at = 0; at < open.length; at += 8) {
    tickets.push(
      ...(await Promise.all(
        open.slice(at, at + 8).map(async ({ number, title, blockers }) => ({
          number,
          title,
          blockedBy: blockers === 0 ? [] : await holdersOf(number, spec, specOpen),
        })),
      )),
    );
  }
  const landed = gitIn(integration, ["log", "--format=%s", "HEAD"])
    .split("\n")
    .flatMap((subject) => {
      const found = MERGED_SUBJECT.exec(subject);
      return found === null ? [] : [Number(found[1])];
    });
  return { tickets, landed: [...new Set(landed)] };
};

// A ticket's pull request needs its spec branch on origin, so a new branch is pushed before any
// ticket starts. One already there is left alone.
const putOnOrigin = (branch: string) => {
  if (runGit(["ls-remote", "--heads", "origin", `refs/heads/${branch}`]).trim() !== "") return;
  runGit(["push", "--no-verify", "origin", `refs/heads/${branch}:refs/heads/${branch}`]);
};

const integrationWorktree = (branch: string) =>
  Effect.try({
    try: () => {
      const existing = runGit(["worktree", "list", "--porcelain"])
        .split("\n\n")
        .find((entry) => entry.split("\n").includes(`branch refs/heads/${branch}`));
      if (existing !== undefined) {
        putOnOrigin(branch);
        return existing.split("\n")[0].slice("worktree ".length);
      }

      runGit(["fetch", "origin"]);
      if (!gitSucceeds(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])) {
        const onRemote = gitSucceeds([
          "rev-parse",
          "--verify",
          "--quiet",
          `refs/remotes/origin/${branch}`,
        ]);
        runGit(["branch", branch, onRemote ? `origin/${branch}` : "origin/main"]);
      }
      const folder = `${INTEGRATION_FOLDER}/${branch}`;
      runGit(["worktree", "add", folder, branch]);
      putOnOrigin(branch);
      return folder;
    },
    catch: (error) => new Error(`could not prepare the integration worktree: ${String(error)}`),
  });

const removeIntegrationWorktree = (folder: string) =>
  Effect.try({
    try: () => {
      runGit(["worktree", "remove", folder]);
    },
    catch: (error) => new Error(`could not remove ${folder}: ${String(error)}`),
  });

// Turns: the moments after a ticket ends, handled one at a time in the order they first happened.
// A run's body is replayed from the start whenever it wakes, and concurrent tickets then reach
// their turn in any order. The step `turn/<k>` journals which ticket took turn k, so a replay
// hands each turn to the same ticket, with the same state before it, and every name inside a turn
// (`coordinate/<k>`, `graph/<k>`) gets the same stored result.
const makeTurns = () => {
  const newSignal = () => {
    let resolve = () => {};
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  };
  let tail: Promise<void> = Promise.resolve();
  let next = 1;
  let advanced = newSignal();
  const owners = new Map<number, string>();

  const locked = <A, E, R>(body: Effect.Effect<A, E, R>) =>
    Effect.suspend(() => {
      const previous = tail;
      let release = () => {};
      const held = new Promise<void>((done) => {
        release = done;
      });
      tail = previous.then(() => held);
      return Effect.promise(() => previous).pipe(
        Effect.andThen(body),
        Effect.ensuring(Effect.sync(() => release())),
      );
    });

  return <A, E, R>(key: string, body: (turn: number) => Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      for (;;) {
        const outcome = yield* locked(
          Effect.gen(function* () {
            const turn = next;
            let owner = owners.get(turn);
            if (owner === undefined) {
              owner = yield* step(`turn/${turn}`, { returns: Schema.String }, Effect.sync(() => key));
              owners.set(turn, owner);
            }
            if (owner !== key) return { taken: false as const, wait: advanced.promise };
            const value = yield* body(turn);
            next = turn + 1;
            const passed = advanced;
            advanced = newSignal();
            passed.resolve();
            return { taken: true as const, value };
          }),
        );
        if (outcome.taken) return outcome.value;
        yield* Effect.promise(() => outcome.wait);
      }
    });
};

const LOG_HEADING = "## Coordinator log";
const LOG_ENTRIES = 30;
const LOG_INTRO =
  `Kept by the implement-spec workflow: one entry for each ticket that ended, oldest first, the last ${LOG_ENTRIES} kept. Each coordinator reads it before it acts.`;

// The id of the spec's Coordinator log comment, made on first use.
const openLog = (spec: number) =>
  Effect.try({
    try: () => {
      const found = ghLines([
        "api",
        "--paginate",
        `repos/${REPO}/issues/${spec}/comments?per_page=100`,
        "--jq",
        `.[] | select(.body | startswith("${LOG_HEADING}")) | .id`,
      ])[0];
      if (found !== undefined) return found;
      return gh([
        "api",
        "--method",
        "POST",
        `repos/${REPO}/issues/${spec}/comments`,
        "-f",
        `body=${LOG_HEADING}\n\n${LOG_INTRO}\n`,
        "--jq",
        ".id",
      ]);
    },
    catch: (error) => new Error(`could not open the Coordinator log on #${spec}: ${String(error)}`),
  });

const appendLog = (logId: string, entry: string) =>
  Effect.try({
    try: () => {
      const body = gh(["api", `repos/${REPO}/issues/comments/${logId}`, "--jq", ".body"]);
      const [, ...entries] = body.split(/\n(?=### )/);
      const kept = [...entries.map((text) => text.trim()), entry].slice(-LOG_ENTRIES);
      gh([
        "api",
        "--method",
        "PATCH",
        `repos/${REPO}/issues/comments/${logId}`,
        "-f",
        `body=${[`${LOG_HEADING}\n\n${LOG_INTRO}`, ...kept].join("\n\n")}\n`,
        "--silent",
      ]);
    },
    catch: (error) => new Error(`could not write the Coordinator log: ${String(error)}`),
  });

const Coordination = Schema.Struct({
  healthy: Schema.Boolean,
  actions: Schema.Array(Schema.String),
  concern: Schema.String,
  tellOwner: Schema.optional(Schema.String),
  whatsNew: Schema.optional(Schema.String),
  whatToTry: Schema.optional(Schema.Array(Schema.String)),
  questions: Schema.optional(Schema.Array(OwnerQuestion)),
  owner: Schema.optional(OwnerQuestion),
});

// Every later coordinator reads the log, so a line that runs long is cut; the ticket's comment has the rest.
const LOG_LINE = 300;
const logLine = (text: string) => {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length <= LOG_LINE ? line : `${line.slice(0, LOG_LINE - 1)}…`;
};

const logEntry = (turn: number, ended: string, coordination: typeof Coordination.Type) =>
  [
    `### ${turn}. ${ended}: ${coordination.healthy ? "healthy" : "not healthy"}`,
    "",
    ...(coordination.actions.length === 0
      ? ["- No action."]
      : coordination.actions.map((action) => `- ${logLine(action)}`)),
    ...(coordination.concern.trim() === "" ? [] : ["", `Concern: ${logLine(coordination.concern)}`]),
    ...(forOwner(coordination) === "" ? [] : ["", `Reported to the orchestrator: ${logLine(forOwner(coordination))}`]),
  ].join("\n");

const forOwner = (coordination: typeof Coordination.Type) => (coordination.tellOwner ?? "").trim();

// News for the owner that nothing waits on, unlike a question (askingAgent).
const ownerNewsMessage = (spec: number, branch: string, endedShort: string, news: string) => `
${FOR_YOU} The coordinator thinks the owner should know this. The run of spec #${spec} on ${branch} goes on and waits for no answer; if
the owner wants a change, edit the open tickets or stop the run.

The coordinator, after ${endedShort}: ${news}`;

// What a merge changed, on the preview: a second Choreo on the tailnet, with its own copy of Choreo's folder.
const DEPLOY = `${HOME}/.local/share/choreo-live/current/tools/deploy.sh`;
const DEPLOY_MS = 60 * 60 * 1000;
const OwnerBuild = Schema.Struct({
  // The turns whose merge this build tells, none when a newer merge is built in its place, and the turns it shows,
  // which include those of earlier builds that failed.
  tells: Schema.Array(Schema.Number),
  shows: Schema.Array(Schema.Number),
  problem: Schema.String,
  url: Schema.String,
});
// Its last line is JSON: {"url": "<address on the tailnet>", "said": "<what else happened>"}.
const deploy = async (place: "preview" | "live", commit: string) => {
  const ran = await runAsync(DEPLOY, [place, commit], PROJECT, process.env, DEPLOY_MS);
  const last = ran.output.trim().split("\n").findLast((line) => line.startsWith('{"url"'));
  if (!ran.ok || last === undefined) throw new Error(`the ${place} of ${commit} failed: ${ran.output.trim().slice(-600)}`);
  return JSON.parse(last) as { url: string; said: string };
};

const coordinateBrief = (
  spec: number,
  branch: string,
  integration: string,
  logId: string,
  ended: string,
  state: string,
) => `
You coordinate the run that builds spec #${spec} of ${REPO}. Its tickets are the spec's
sub-issues; each is built in its own worktree and merged into the integration branch \`${branch}\`,
checked out in \`${integration}\`, one at a time. A ticket has just ended:

${ended}

The run now: ${state}

Read first:
- the Coordinator log, comment ${logId} on #${spec}
  (\`gh api repos/${REPO}/issues/comments/${logId} --jq .body\`): what earlier coordinators found
  and did. Do not undo an earlier entry's decision unless you say why, in the comment you leave
  and in \`actions\`;
- spec #${spec}, and docs/agents/issue-tracker.md for how tickets, sub-issues and blocking edges
  are recorded;
- the live graph: \`gh api --paginate 'repos/${REPO}/issues/${spec}/sub_issues?per_page=100'\`,
  and each open ticket's \`gh api repos/${REPO}/issues/<n>/dependencies/blocked_by\`;
- the ticket that ended with its comments, where the review notes are posted
  (\`gh issue view <n> -R ${REPO} --json title,body,comments\`), and what its merge brought
  (\`git -C ${integration} log\` and \`git -C ${integration} show\`).

Check that the spec is on track:
- no open ticket is made obsolete, or partly done, by what merged;
- no two open tickets that can run at the same time would change the same code in conflicting
  ways without a blocking edge between them;
- no slice duplicates another ticket or slice;
- nothing its agents left for someone else, listed above, is lost: for each, file a ticket, add it to an open
  ticket or to the spec's closing checks, or say in \`actions\` why it needs nothing. A failure that may be only a
  scenario's own gets a ticket of its own, so that no ticket of the spec waits for it;
- nothing drifts from the spec: the open tickets together still build what it asks, and no more;
- each open ticket that is not running is built in the right place. Tickets are built in the cloud, and
  one with the label \`${LOCAL_LABEL}\` on this machine: \`gh issue edit <n> -R ${REPO} --add-label ${LOCAL_LABEL}\`, or
  \`--remove-label\`. The cloud is the rule. Use the label for work that cannot be built and tested without the Mac,
  Apple's SDKs or this machine's own T3 Code, such as a change of \`src-tauri/\` that needs an app built, and where the cloud has
  shown that it cannot do the work; say why in a comment on the ticket. Where only a last look on a device is missing, leave
  the label off and move that look to the spec's closing checks, saying so in both tickets.

Where something is off, you may edit an open ticket's body, add or remove a blocking edge
(\`gh issue edit <n> -R ${REPO} --add-blocked-by <m>\` or \`--remove-blocked-by <m>\`), file a
missing ticket as a sub-issue of #${spec} in the format of its other tickets
(\`gh issue create -R ${REPO} --parent ${spec} --label ready-for-agent --blocked-by ...\`), or
close a ticket made obsolete. Leave a comment on each ticket you change saying why. Leave the
tickets that are running now as they are; if one of them is wrong, say so in \`concern\`. Do not
change code, branches or worktrees, do not merge, and do not edit the Coordinator log: the workflow
adds your entry.

Return \`healthy\` (false only when the spec cannot go on well without a person: the spec is
contradicted, or something is wrong that the changes above cannot put right), \`actions\` (one
line of at most 25 words for each change you made, naming the ticket; the reasons and details go in your comment on
that ticket; an empty list if none), \`concern\` (a problem that is still open and that a later coordinator must
act on, in at most 40 words, or why the spec is not healthy; an empty string otherwise, which is the usual case. It
goes in the log, which the owner does not read), and
\`tellOwner\` when there is something the owner should know now: above all a result that falls short
of what the spec was written for, or a reason the tickets still open may not be worth building. Say
in it what was found, with the numbers, which tickets it touches and what you would do. It goes to
the orchestrator, which speaks with the owner, while the run goes on, so use it, not \`owner\` or \`healthy: false\`, for news the run
need not wait on. Leave it out otherwise, and when the log shows it was reported already and
nothing has changed.

When what merged changes something the owner can see or try in Choreo, also return \`whatsNew\` (one or
two plain sentences on what is different for someone using the app) and \`whatToTry\` (1 to 4 short steps, each naming
what to do, on a phone or a computer, and what should happen). The workflow then puts it on the preview for them, so leave both out when
there is nothing to see: tests, tools, docs, inner changes, or a part nothing uses yet. Build nothing yourself.
${FOREGROUND_RULE}`;

const finalReviewBrief = (axis: "standards" | "spec", spec: number, integration: string) => `
Review the whole of the integration branch for spec #${spec} of ${REPO}, checked out in
\`${integration}\`, against \`origin/main\`.

${
  axis === "standards"
    ? "Review it against AGENTS.md, README.md, GLOSSARY.md, docs/ and the ADRs, and for bugs, security and structure."
    : `Review it against spec #${spec} and its tickets: what is missing, wrong, or built beyond them.`
}

Read only; change no files. Return every finding, and mark blocking those that must be fixed
before the spec merges into main.
${FOREGROUND_RULE}`;

const verifiedRule = `
End your turn by calling \`t3_submit_output\` with: \`branch\`, \`worktree\`, \`head\` (\`git rev-parse
HEAD\`), \`finished\` (true only when \`git status --porcelain\` prints nothing and
\`livetree task precheck\` passed on that head, run in the foreground in this turn), \`left\`
(what is still to do, or an empty string; when you are finished, only what someone else has to know or do), and \`answers\`: one entry per finding you were given
in this turn (\`finding\` its summary, \`accepted\`, and a one-line \`reason\`), or an empty list.`;

const finalFixBrief = (findings: ReadonlyArray<unknown>, integration: string, found = "Two final reviews found:") => `
Work only in \`${integration}\`, the integration branch of a spec. ${found}

${JSON.stringify(findings, null, 2)}

Fix every blocking finding, and the others where the fix is clear and small. After each fix run
\`livetree task precheck\` and commit; run only the browser tests a fix touches: GitHub runs them all on the
pull request. Do not push.
${SAFETY_RULE}
${DEVICE_RULE}
${FOREGROUND_RULE}
${verifiedRule}`;

const finalContinueBrief = (left: string) => `
You are not finished${left === "" ? "" : `: ${left}`}. Carry on from where you are; do not start
over.
${FOREGROUND_RULE}
${verifiedRule}`;

const finalFixReviewBrief = (
  spec: number,
  branch: string,
  integration: string,
  head: string,
  since: string,
  asked: ReadonlyArray<typeof Finding.Type>,
  ledger: ReadonlyArray<LedgerEntry>,
  landing: string,
) => `
Review the fixes made at the end of spec #${spec} of ${REPO}, checked out in \`${integration}\` at \`${head}\`. Everything
else on \`${branch}\` has been reviewed: review only \`git diff origin/${branch}...${head}\`${since === "" ? "" : since === head ? ". There is no new change: judge only the answers below" : `, and of that only what changed since \`${since}\` (where it merges a branch in, only how conflicts were resolved)`}. The final
reviews asked for this:

${JSON.stringify(asked, null, 2)}

${landing === "" ? "" : `The newest change was made so that the pull request could merge, which reported:\n\n\`\`\`\n${landing.slice(-3000)}\n\`\`\`\n\n`}Check that each blocking one is fixed, or declined with evidence that holds, and that the fixes break nothing.
${BLOCKING_RULE}
${ledgerText(ledger)}

Change no files and commit nothing, and leave HEAD where it is. Do not run \`livetree task precheck\` or
\`npm run test:browser\` in full: GitHub runs them once this review passes.
${FOREGROUND_RULE}`;

const finalChecksBrief = (failed: string, integration: string) => `
The pull request that brings your final fixes into the spec branch cannot merge yet. Work only in \`${integration}\`:

\`\`\`
${failed}
\`\`\`

Find why and put it right, keeping what both sides meant where a merge conflicts. Rerun only the test or script that
failed, run \`livetree task precheck\`, and commit. Leave a check that fails while setting up its machine alone, and say
so in \`left\`. Do not push.
${FOREGROUND_RULE}
${verifiedRule}`;

const beyondOrigin = (integration: string, branch: string) =>
  Effect.tryPromise({
    try: async () => {
      const fetched = await fetchOrigin([branch], integration, PUSH_TIMEOUT_MS);
      if (!fetched.ok) throw new Error(fetched.output.slice(-1000));
      return {
        head: gitIn(integration, ["rev-parse", "HEAD"]),
        commits: Number(gitIn(integration, ["rev-list", "--count", `origin/${branch}..HEAD`])),
      };
    },
    catch: (error) => new Error(`could not compare ${integration} with origin/${branch}: ${String(error)}`),
  });

const openFinalFixPr = (spec: number, branch: string, fixBranch: string) =>
  Effect.try({
    try: () => {
      const existing = gh(["pr", "list", "-R", REPO, "--head", fixBranch, "--base", branch, "--state", "open", "--json", "url", "--jq", ".[0].url // \"\""]);
      if (existing !== "") return existing;
      return gh([
        "pr", "create", "-R", REPO, "--base", branch, "--head", fixBranch,
        "--title", `Fix what the final reviews of spec #${spec} found`,
        "--body",
        `The final fixes of #${spec}, into the spec branch \`${branch}\`. They were reviewed on their own, and the implement workflow merges this once its checks pass.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)`,
      ]);
    },
    catch: (error) => new Error(`no pull request for the final fixes of #${spec}: ${String(error)}`),
  });

const mergeFinalFixPr = (spec: number, url: string, head: string) =>
  Effect.tryPromise({
    try: async () => {
      const state = (await ghAsync(["pr", "view", url, "--json", "state", "--jq", ".state"])).trim();
      if (state === "MERGED") return;
      await ghAsync([
        "pr", "merge", url, "--merge", "--delete-branch", "--match-head-commit", head,
        "--subject", `Merge the final fixes of spec #${spec}`,
        "--body", `Reviewed, with GitHub's checks passing on ${head}.`,
      ]);
    },
    catch: (error) => new Error(`could not merge ${url}: ${String(error)}`),
  });

const shipBrief = (spec: number, branch: string, integration: string, tickets: Array<number>) => `
In \`${integration}\`, run \`git fetch origin\` and \`git rev-list --count origin/${branch}..HEAD\`.
GitHub refuses a direct push to \`${branch}\`, so when the count is not 0, push HEAD to a branch
\`t3/spec-${spec}-final-fix\` with \`--no-verify\`, open a pull request from it into \`${branch}\`, do not merge it,
and end your turn with that pull request's URL and \`verified\` false.

When the count is 0, open a pull request from \`${branch}\` into \`main\` with \`gh pr create\`, its body written
with the pr skill, or find the open one. The body closes the spec and every ticket:
Closes #${spec}${tickets.map((ticket) => `, closes #${ticket}`).join("")}.
${FOREGROUND_RULE}

Return the pull request's URL, the head (\`git rev-parse HEAD\`), and \`verified\`: true
when the pull request into \`main\` is open.`;

const listed = (numbers: Iterable<number>) => {
  const all = [...numbers].sort((left, right) => left - right).map((number) => `#${number}`);
  return all.length === 0 ? "none" : all.join(", ");
};

// Why each ticket left open at the end could not land.
const leftoverReason = (
  graph: SpecGraph,
  landed: ReadonlySet<number>,
  stopped: ReadonlyMap<number, string>,
) => {
  const inSpec = new Set(graph.tickets.map((ticket) => ticket.number));
  const lines = [...stopped].map(([number, reason]) => `#${number} stopped (${reason})`);
  for (const ticket of graph.tickets) {
    if (landed.has(ticket.number) || stopped.has(ticket.number)) continue;
    const waiting = ticket.blockedBy.filter((number) => !landed.has(number));
    const why = waiting.map((number) =>
      stopped.has(number)
        ? `#${number}, which stopped`
        : inSpec.has(number)
          ? `#${number}, which never landed`
          : `#${number}, outside the spec`,
    );
    lines.push(
      why.length === 0
        ? `#${ticket.number} never started`
        : `#${ticket.number} waits on ${why.join(" and ")}`,
    );
  }
  return lines.join("; ");
};

const MERGE = "Merge into main";
const LEAVE = "Leave it on its branch";
const MERGEABLE_READS = 20;

// How a pull request stands when the owner says to merge it, which may be days after its checks
// passed: "" when it can merge, "merged" when it already has, otherwise what is in the way.
const mergeStanding = (url: string) =>
  Effect.tryPromise({
    try: async () => {
      for (let read = 1; ; read++) {
        const view = JSON.parse(await ghAsync(["pr", "view", url, "--json", "state,mergeable"])) as {
          state: string;
          mergeable: string;
        };
        if (view.state === "MERGED") return "merged";
        if (view.state !== "OPEN") return `the pull request is ${view.state.toLowerCase()}`;
        if (view.mergeable === "MERGEABLE") return "";
        if (view.mergeable === "CONFLICTING") return "the pull request conflicts with main";
        if (read === MERGEABLE_READS) return "GitHub did not say whether the pull request can merge";
        await new Promise((resolve) => setTimeout(resolve, 15_000));
      }
    },
    catch: (error) => new Error(`could not read ${url}: ${String(error)}`),
  });

const mergeQuestionMessage = (run: string, spec: number, branch: string, url: string, wait: string, problem: string) => `
${problem === "" ? `Spec #${spec} is finished on \`${branch}\`, and the checks of ${url} pass.` : `The owner said to merge spec #${spec}, and it cannot merge yet: ${problem}. Put that right on \`${branch}\` through a pull request into it.`}

It is kept on its branch until the owner says to merge it into \`main\`. ${problem === "" ? "Ask them now" : "Once that is right, ask them"}, as a question on Choreo
with \`"waits":{"run":"${run}","wait":"${wait}"}\`.
Only the owner decides this: do not answer the question \`${wait}\` or merge ${url} without their word.
Once they say so, this answers it:

\`\`\`
t3 workflow signal --run ${run} --wait ${wait} '{"choice":"${MERGE}"}'
\`\`\``;

// The spec's issue closes as its pull request merges. Another spec may wait for that (lookUntil).
const SPEC_CLOSES_MS = 10 * 60 * 1000;
const SPEC_POLL_MS = 15 * 1000;

// Whether the spec's issue is closed, which its pull request into main does as it merges. Looks
// until it is, or `waitMs` has passed.
const specClosed = (spec: number, waitMs: number) =>
  Effect.tryPromise({
    try: async () => {
      const started = Date.now();
      for (;;) {
        const state = (
          await ghAsync(["issue", "view", String(spec), "-R", REPO, "--json", "state", "--jq", ".state"])
        ).trim();
        if (state === "CLOSED") return true;
        if (Date.now() - started >= waitMs) return false;
        await new Promise((resolve) => setTimeout(resolve, SPEC_POLL_MS));
      }
    },
    catch: (error) => new Error(`could not read spec #${spec}: ${String(error)}`),
  });

// Waiting for issues outside a run. A spec whose issue is blocked by another starts once that one closes, which is how
// specs are put in order (owner, 2026-12-30), and a ticket held from outside the spec is waited for once the rest is built.
const BLOCKER_POLL = "5 minutes";
const FAILED_LOOKS = 12;
// "" once `look` says so, or what is wrong when it failed FAILED_LOOKS times in a row.
const lookUntil = (look: () => Promise<boolean>) =>
  Effect.gen(function* () {
    for (let failed = 0; ; ) {
      const seen = yield* Effect.promise(() => look().catch((error: unknown) => String(error)));
      if (seen === true) return "";
      failed = seen === false ? 0 : failed + 1;
      if (failed === FAILED_LOOKS) return String(seen).slice(0, 500);
      yield* Effect.sleep(BLOCKER_POLL);
    }
  });

workflow(
  "choreo-implement-spec",
  {
    version: 1,
    // landed: tickets an earlier run brought into the branch by hand, with no "Merge the work for
    // issue #N" commit to show it. Merged tickets are otherwise read from the branch.
    // notify: the id of a thread told when a ticket finishes or stops, and when the run does.
    // mergeIntoMain: true merges the spec's pull request into main once its checks pass. Without it
    // the run asks the owner first, and waits as long as that takes.
    // cloud: false builds every ticket on this machine. Without it each has a cloud session of its own, but one
    // with the label LOCAL_LABEL (owner, 2026-12-29).
    payload: Schema.Struct({
      spec: Schema.Number,
      branch: Schema.String,
      landed: Schema.optional(Schema.Array(Schema.Number)),
      notify: Schema.optional(Schema.String),
      mergeIntoMain: Schema.optional(Schema.Boolean),
      cloud: Schema.optional(Schema.Boolean),
    }),
  },
  Effect.fn(function* ({ spec, branch, landed = [], notify, cloud = true, mergeIntoMain = false }, { id: run }) {
    yield* title(`Spec #${spec} on ${branch}`);
    const place: QuestionPlace = {
      about: `spec-${spec}`,
      workflow: "choreo-implement-spec",
      run,
      notify,
      links: [{ label: `Spec #${spec}`, url: issueUrl(spec) }],
      left: [],
      artifacts: [],
      asked: new Map(),
      subject: () => Effect.succeed(`spec #${spec}, on \`${branch}\``),
    };

    const tell = (name: string, message: string) =>
      notify === undefined
        ? Effect.void
        : step.try(`notify/${name}`, { returns: Schema.Void }, sendToThread(notify, message));
    const stopAndTell = (name: string, reason: string) =>
      Effect.gen(function* () {
        yield* tell(name, `The run of spec #${spec} on ${branch} stopped: ${reason}`);
        return yield* stop(reason);
      });

    const lostMessage = (lost: string) =>
      `${FOR_YOU} Spec #${spec} waits, and GitHub could not be read ${FAILED_LOOKS} times in a row: ${lost}\nPut that right. If the run is paused then, \`t3 workflow resume ${run}\` sends it on.`;
    for (let look = 1; ; look++) {
      const blockers = yield* step(
        `blockers/${look}`,
        { returns: Schema.Array(Schema.Number), retry: GH_RETRY },
        Effect.tryPromise({ try: () => holdersOf(spec, spec, new Map()), catch: (error) => new Error(`could not read #${spec}'s blockers: ${String(error)}`) }),
      );
      if (blockers.length === 0) break;
      yield* title(`Spec #${spec} waits for ${listed(blockers)}`);
      yield* tell(
        `waits-for/${look}`,
        `${FOR_YOU} Spec #${spec} is blocked by ${listed(blockers)}. Its run sits idle, looks every few minutes, and starts by itself once they are closed. To start it sooner, remove the "blocked by" link. If the two wait for each other, or a blocker is a holder of landed tickets, put that right.`,
      );
      const lost = yield* step(`waits-for/${blockers.join("-")}/${look}`, { returns: Schema.String }, lookUntil(async () => (await holdersOf(spec, spec, new Map())).length === 0));
      if (lost !== "") yield* tell(`waits-for/${look}/lost`, lostMessage(lost));
    }
    yield* title(`Spec #${spec} on ${branch}`);

    const integration = yield* step(
      "integration-branch",
      { returns: Schema.String },
      integrationWorktree(branch),
    );
    const readGraph = (name: string) =>
      step(name, { returns: SpecGraph, retry: GH_RETRY }, readSpecGraph(spec, integration));

    // What the run knows of each ticket. A ticket that split is neither running nor finished: it
    // waits for its slices and runs again as its next attempt.
    const running = new Set<number>();
    const finished = new Set<number>();
    const stopped = new Map<number, string>();
    const attempts = new Map<number, number>();
    let lastLanded = new Set<number>(landed);

    const landedIn = (graph: SpecGraph) => new Set([...landed, ...graph.landed, ...finished]);
    const startable = (graph: SpecGraph) => {
      const done = landedIn(graph);
      return graph.tickets
        .filter(
          (ticket) =>
            !done.has(ticket.number) &&
            !running.has(ticket.number) &&
            !stopped.has(ticket.number) &&
            ticket.blockedBy.every((number) => done.has(number)),
        )
        .map((ticket) => ticket.number);
    };
    const titles = new Map<number, string>();
    const start = (graph: SpecGraph) => {
      lastLanded = landedIn(graph);
      for (const ticket of graph.tickets) titles.set(ticket.number, ticket.title);
      const numbers = startable(graph);
      for (const number of numbers) {
        running.add(number);
        attempts.set(number, (attempts.get(number) ?? 0) + 1);
      }
      return numbers;
    };
    const runState = () =>
      `running ${listed(running)}; finished in this run ${listed(finished)}; landed ${listed(lastLanded)}; stopped ${listed(stopped.keys())}.`;

    const takeTurn = makeTurns();

    // Merges the owner can see, in order. One build runs at a time, and a merge that a newer one has passed by the
    // time its build could start is told and shown with the newer one.
    type Visible = { turn: number; number: number; commit: string; key: string; whatsNew: string; whatToTry: ReadonlyArray<string>; artifacts: ReadonlyArray<ArtifactType> };
    const visible: Array<Visible> = [];
    const toldTurns = new Set<number>();
    const shownTurns = new Set<number>();
    let builds: Promise<unknown> = Promise.resolve();
    // News of merges the owner has not been told, by ticket run. A run that stops tells what is left of it.
    const untold = new Map<string, { line: string; left: string }>();
    // A message is cut at 3000 characters, so what agents left is shortened, never the line that names a merge.
    const newsOf = (keys: ReadonlyArray<string>, room: number) =>
      keys
        .flatMap((key) => untold.get(key) ?? [])
        .map(({ line, left }) => `${line}${left.length <= room / keys.length ? left : `${left.slice(0, room / keys.length)}… (the rest is on the ticket)`}`)
        .join("\n");
    const tellingAtAStop = <A, E, R>(body: Effect.Effect<A, E, R>) =>
      body.pipe(
        Effect.tapError(() =>
          untold.size === 0
            ? Effect.void
            : tell("merged-before-the-stop", `${FOR_YOU} These merged before the run stopped.\n${newsOf([...untold.keys()], 1500)}`),
        ),
      );
    const showOwner = (merge: Visible) =>
      Effect.gen(function* () {
        const { tells, shows, problem, url } = yield* step(
          `build/${merge.turn}`,
          { returns: OwnerBuild },
          Effect.promise(() => {
            const mine = builds.then(async () => {
              const none = { tells: [], shows: [], problem: "", url: "" };
              if (visible.some(({ turn }) => turn > merge.turn)) return none;
              const waiting = (done: ReadonlySet<number>) => visible.map(({ turn }) => turn).filter((turn) => !done.has(turn));
              const result = { ...none, tells: waiting(toldTurns), shows: waiting(shownTurns) };
              result.tells.forEach((turn) => toldTurns.add(turn));
              try {
                const { url } = await deploy("preview", merge.commit);
                result.shows.forEach((turn) => shownTurns.add(turn));
                return { ...result, url };
              } catch (error) {
                return { ...result, problem: String(error).slice(0, 1000) };
              }
            });
            builds = mine;
            return mine;
          }),
        );
        if (shows.length === 0) return;
        tells.forEach((turn) => toldTurns.add(turn));
        const newlyTold = visible.filter(({ turn }) => tells.includes(turn));
        const news = newsOf(newlyTold.map(({ key }) => key), 600);
        const tellBuild = (parts: ReadonlyArray<string>) =>
          Effect.gen(function* () {
            // Before the send, which ends even when the run stops during it: after it, the stop would tell them again.
            newlyTold.forEach(({ key }) => untold.delete(key));
            yield* tell(`build/${merge.turn}`, parts.filter((part) => part !== "").join("\n\n"));
          });
        if (problem !== "") {
          yield* tellBuild([
            `${FOR_YOU} The preview for the owner failed: look into it and put it right.`,
            news,
            `To try again: \`${DEPLOY} preview ${merge.commit}\`\n${problem}`,
          ]);
          return;
        }
        shows.forEach((turn) => shownTurns.add(turn));
        const merges = visible.filter(({ turn }) => shows.includes(turn));
        const whatsNew = merges.map((each) => each.whatsNew).join("\n");
        const whatToTry = merges.flatMap((each) => each.whatToTry);
        const artifacts = merges.flatMap((each) => each.artifacts).slice(-ARTIFACTS_TOLD);
        yield* tellBuild([
          `${FOR_YOU} The preview for the owner is new, usually worth a message on Choreo, with its link in \`links\`. The link belongs only there and in this thread.`,
          `Preview: ${url}`,
          news,
          `What's new: ${whatsNew.slice(0, 600)}`,
          `What to try:\n${whatToTry.map((each) => `- ${each}`).join("\n").slice(0, 600)}`,
          filesSaid(artifacts),
        ]);
      });

    const coordinate = (turn: number, ended: string, endedShort: string) =>
      Effect.gen(function* () {
        const logId = yield* step(
          `coordinate/${turn}/log`,
          { returns: Schema.String, retry: GH_RETRY },
          openLog(spec),
        );
        const coordinated = yield* askingAgent(place, `coordinate/${turn}`, {
          project: PROJECT,
          model: opusMedium,
          title: `Spec #${spec} coordinate ${turn}`,
          brief: coordinateBrief(spec, branch, integration, logId, ended, runState()),
          returns: Coordination,
        });
        yield* step(
          `coordinate/${turn}/record`,
          { returns: Schema.Void, retry: GH_RETRY },
          appendLog(logId, logEntry(turn, endedShort, coordinated.value)),
        );
        const news = forOwner(coordinated.value);
        if (news !== "") {
          yield* tell(`coordinate/${turn}/owner`, ownerNewsMessage(spec, branch, endedShort, news));
        }
        if (!coordinated.value.healthy) {
          return yield* stopAndTell(
            `coordinate/${turn}`,
            `the coordinator after ${endedShort} found the spec off track: ${coordinated.value.concern}`,
          );
        }
        return coordinated.value;
      });

    const runTicket = (number: number): Effect.Effect<void, unknown, unknown> =>
      Effect.gen(function* () {
        const attempt = attempts.get(number) ?? 1;
        const key = attempt === 1 ? `${number}` : `${number}/${attempt}`;
        const inCloud =
          cloud &&
          !(yield* step(`ticket/${key}/built-locally`, { returns: Schema.Boolean, retry: GH_RETRY }, builtLocally(number)));
        const ended = yield* invoke(`ticket/${key}`, implementTicket, {
          ticket: number,
          base: branch,
          ...(notify === undefined ? {} : { notify }),
          cloud: inCloud,
        });
        if (ended.outcome !== "completed") {
          running.delete(number);
          stopped.set(number, `${ended.outcome}: ${ended.reason}`);
          yield* tell(`ticket/${key}`, `#${number} of spec #${spec} stopped (${ended.outcome}): ${ended.reason}\n\nThe run goes on with the tickets that do not wait for it.`);
          return;
        }
        const result = ended.value;
        const split = result.split;
        const done = result.done === true;
        let commit = "";
        const left = [...(result.left ?? [])];
        if (!done && (split === undefined || split.built)) {
          const merged = yield* invoke(`merge/${key}`, mergeTicket, {
            ticket: number,
            branch: result.branch,
            worktree: result.worktree,
            head: result.head,
            base: branch,
            integration,
            notes: result.notes,
            partial: split !== undefined,
            ...(notify === undefined ? {} : { notify }),
          });
          if (merged.outcome !== "completed") {
            running.delete(number);
            stopped.set(number, `merge ${merged.outcome}: ${merged.reason}`);
            yield* tell(`merge/${key}`, `#${number} of spec #${spec} did not merge (${merged.outcome}): ${merged.reason}\n\nThe run goes on with the tickets that do not wait for it.`);
            return;
          }
          commit = merged.value.commit;
          left.push(...merged.value.left);
        }
        const endedShort = done
          ? `#${number} closed as done`
          : split === undefined
            ? `#${number} merged`
            : `#${number} split into ${listed(split.slices)}`;
        const endedLong = done
          ? `#${number} (run ${attempt}) had nothing left to build: after ${result.rounds} review round(s) its branch changed nothing beyond ${branch}, so it was closed as done.`
          : split === undefined
            ? `#${number} (run ${attempt}) merged at \`${commit}\` after ${result.rounds} review round(s).` +
              (result.notes.length === 0
                ? ""
                : ` Findings still open when it merged: ${JSON.stringify(result.notes)}`)
            : `#${number} (run ${attempt}) split into ${listed(split.slices)}. ` +
              (split.built
                ? `Its built part merged as a partial step at \`${commit}\` after ${result.rounds} review round(s); findings still open: ${JSON.stringify(result.notes)}.`
                : "Nothing was built before the split.") +
              ` #${number} now waits on the slices and runs again after them.`;
        const leftText = leftBehind(left);
        const blocking = result.notes.filter((note) => note.blocking).length;

        const line = `Spec #${spec}: ${endedShort}${titles.has(number) ? ` ("${titles.get(number)}")` : ""}${blocking === 0 ? "" : `, with ${blocking} blocking finding${blocking === 1 ? "" : "s"} still open and filed`}.`;
        untold.set(key, { line, left: leftText });

        const { next, merge } = yield* takeTurn(key, (turn) =>
          Effect.gen(function* () {
            running.delete(number);
            if (split === undefined) finished.add(number);
            const coordinated = yield* coordinate(turn, `${endedLong}${leftText}`, endedShort);
            const whatsNew = (coordinated.whatsNew ?? "").trim();
            const whatToTry = (coordinated.whatToTry ?? []).filter((each) => each.trim() !== "");
            const merge: Visible | undefined =
              commit === "" || whatsNew === ""
                ? undefined
                : {
                    turn,
                    number,
                    commit,
                    key,
                    whatsNew,
                    whatToTry: whatToTry.length === 0 ? [`See for yourself: ${whatsNew}`] : whatToTry,
                    artifacts: result.artifacts ?? [],
                  };
            // A merge the owner can see is told with its build, and any other now.
            if (merge === undefined) {
              untold.delete(key);
              yield* tell(`finished/${key}`, [`${FOR_YOU} ${line}${leftText.slice(0, 1800)}`, filesSaid(result.artifacts ?? [])].filter((part) => part !== "").join("\n\n"));
            } else visible.push(merge);
            return { next: start(yield* readGraph(`graph/${turn}`)), merge };
          }),
        );
        yield* Effect.all([...next.map(runTicket), ...(merge === undefined ? [] : [showOwner(merge)])], { concurrency: "unbounded" });
      });

    const first = yield* readGraph("graph/start");
    if (first.tickets.length === 0 && landed.length === 0) {
      const ahead = yield* step(
        "commits-beyond-main",
        { returns: Schema.Number },
        Effect.try({
          try: () => {
            runGit(["fetch", "-q", "origin", "main"]);
            return Number(gitIn(integration, ["rev-list", "--count", "origin/main..HEAD"]));
          },
          catch: (error) => new Error(`could not compare ${branch} with main: ${String(error)}`),
        }),
      );
      if (ahead === 0) return yield* stopAndTell("nothing-to-do", "the spec has no open tickets, and its branch has nothing main lacks");
    }
    yield* tellingAtAStop(Effect.all(start(first).map(runTicket), { concurrency: "unbounded" }));

    // A ticket that stopped may since have been put right and closed by hand, which settles it: what waited
    // for it starts, and only one still open holds the spec.
    const readEnd = (read: number) =>
      Effect.gen(function* () {
        const behind = yield* step(`graph/end/${read}/catch-up`, { returns: Schema.String }, catchUp(integration, branch));
        if (behind !== "") return yield* stopAndTell("behind", `${integration} cannot fast-forward to origin/${branch}: ${behind}`);
        return yield* readGraph(read === 1 ? "graph/end" : `graph/end/${read}`);
      });
    let end = yield* readEnd(1);
    // The tickets left that only issues outside the spec hold back, none while a stopped one is still open.
    const heldOutside = (graph: SpecGraph) => {
      const done = landedIn(graph);
      const inSpec = new Set(graph.tickets.map((ticket) => ticket.number));
      const left = graph.tickets.filter((ticket) => !done.has(ticket.number));
      if (left.some((ticket) => stopped.has(ticket.number))) return [];
      return left
        .map(({ number, blockedBy }) => ({ number, blockers: blockedBy.filter((blocker) => !done.has(blocker)) }))
        .filter(({ blockers }) => blockers.length > 0 && blockers.every((blocker) => !inSpec.has(blocker)));
    };
    for (let read = 2; ; read++) {
      if (startable(end).length > 0) {
        yield* tellingAtAStop(Effect.all(start(end).map(runTicket), { concurrency: "unbounded" }));
      } else {
        const held = heldOutside(end);
        if (held.length === 0) break;
        const blockers = [...new Set(held.flatMap((ticket) => ticket.blockers))].sort((left, right) => left - right);
        yield* title(`Spec #${spec} waits for ${listed(blockers)}`);
        yield* tell(
          `waits-for/end/${read}`,
          `${FOR_YOU} Spec #${spec}: everything that can be built is. ${held.map((ticket) => `#${ticket.number} waits for ${listed(ticket.blockers)}`).join("; ")}, outside the spec. The run sits idle, looks every few minutes, and goes on by itself once they are closed. If two specs wait for each other, take one link away.`,
        );
        const lost = yield* step(
          `waits-for/${blockers.join("-")}/end/${read}`,
          { returns: Schema.String },
          // The whole spec each time: a ticket may be added, closed or freed meanwhile.
          lookUntil(async () => {
            const now = await specGraph(spec, integration);
            return startable(now).length > 0 || heldOutside(now).length === 0;
          }),
        );
        if (lost !== "") yield* tell(`waits-for/end/${read}/lost`, lostMessage(lost));
        yield* title(`Spec #${spec} on ${branch}`);
      }
      end = yield* readEnd(read);
    }
    const landedAtEnd = landedIn(end);
    if (end.tickets.some((ticket) => !landedAtEnd.has(ticket.number))) {
      const open = new Set(end.tickets.map((ticket) => ticket.number));
      const stillStopped = new Map([...stopped].filter(([number]) => open.has(number) && !landedAtEnd.has(number)));
      return yield* stopAndTell(
        "not-landed",
        `not every ticket of the spec landed: ${leftoverReason(end, landedAtEnd, stillStopped)}`,
      );
    }

    const finalReviews = yield* Effect.all(
      ([["standards", fableMedium], ["spec", opusMedium]] as const).map(([axis, model]) =>
        askingAgent(place, `final-review/${axis}`, {
          project: PROJECT,
          model,
          title: `Spec #${spec} final review ${axis}`,
          brief: finalReviewBrief(axis, spec, integration),
          returns: Review,
        }),
      ),
      { concurrency: "unbounded" },
    );
    const fixedAtFirst = yield* askingAgent(
      place,
      "final-fix",
      {
        project: PROJECT,
        title: `Spec #${spec} final fix`,
        brief: finalFixBrief(
          finalReviews.flatMap((review) => review.value.findings),
          integration,
        ),
        returns: Progress,
      },
      true,
    );
    const fixThread = fixedAtFirst.thread;
    // Sends the fixer on until its work is committed and clean.
    const stopWithLeft = (name: string, reason: string) => stopAndTell(name, `${reason}${leftBehind(place.left)}`);
    const settleFinal = (name: string, first: typeof Progress.Type) =>
      Effect.gen(function* () {
        let fix = first;
        for (let turn = 1; ; turn++) {
          const problem = yield* step(`${name}/check/${turn}`, { returns: Schema.String }, worktreeProblem(integration, fix.head));
          if (fix.finished && problem === "") {
            keepLeft(place, fix.left);
            return fix;
          }
          const left = [fix.finished ? "" : fix.left, problem].filter(Boolean).join("; ");
          if (turn > CONTINUE_TURNS) {
            return yield* stopWithLeft(name, `the final fix did not finish: ${left || "no reason given"}`);
          }
          const resumed = yield* askingAgent(
            place,
            `${name}/continue/${turn}`,
            { thread: fixThread, brief: finalContinueBrief(left), returns: Progress },
            true,
          );
          fix = resumed.value;
        }
      });
    const fixFinal = (name: string, brief: string) =>
      Effect.gen(function* () {
        const fixed = yield* askingAgent(place, name, { thread: fixThread, brief, returns: Progress }, true);
        const settled = yield* settleFinal(name, fixed.value);
        return { ...settled, answers: [...fixed.value.answers, ...settled.answers] };
      });
    const settledFirst = yield* settleFinal("final-fix", fixedAtFirst.value);

    // Only what the fixes changed is reviewed: the rest was reviewed ticket by ticket and as a whole.
    const beyond = (name: string) =>
      step(name, { returns: Schema.Struct({ head: Schema.String, commits: Schema.Number }) }, beyondOrigin(integration, branch));
    const finalLedger: Array<LedgerEntry> = [];
    const record = (findings: ReadonlyArray<typeof Finding.Type>, answers: ReadonlyArray<typeof Answer.Type>, round: number) =>
      findings.forEach((finding, index) => {
        const answer = answers.find((given) => given.finding.trim() === finding.summary.trim()) ?? answers[index];
        finalLedger.push({ ...finding, round, ...(answer === undefined ? {} : { answer }) });
      });
    const firstFindings = finalReviews.flatMap((given) => given.value.findings);
    record(firstFindings, [...fixedAtFirst.value.answers, ...settledFirst.answers], 0);
    const suggested: Array<string> = [];
    // Reviews what the fixer changed, from `reviewed` on, and sends back what blocks. A finding it declined is
    // judged by the next review, also when nothing changed.
    const reviewFixes = (name: string, reviewed: string, toJudge: boolean, landing = "") =>
      Effect.gen(function* () {
        let since = reviewed;
        for (let round = 1; ; round++) {
          const at = yield* beyond(`${name}/beyond/${round}`);
          if (at.commits === 0 && round === 1 && !toJudge) return;
          const review = yield* askingAgent(place, `${name}/review/${round}`, {
            project: PROJECT,
            model: opusMedium,
            title: `Spec #${spec} review of the final fixes ${round}`,
            brief: finalFixReviewBrief(spec, branch, integration, at.head, at.commits === 0 ? at.head : since, firstFindings, finalLedger, landing),
            returns: Review,
          });
          const moved = yield* step(`${name}/review/${round}/moved`, { returns: Schema.String }, worktreeProblem(integration, at.head));
          if (moved !== "") return yield* stopWithLeft(`${name}/moved`, `${integration} changed while the final fixes were reviewed: ${moved}`);
          const findings = review.value.findings;
          const blocking = findings.filter((finding) => finding.blocking);
          if (blocking.length === 0) {
            suggested.push(...findings.map((finding) => `${finding.summary} (${finding.place})`));
            return;
          }
          if (round > REVIEW_ROUNDS) {
            return yield* stopWithLeft(
              `${name}/review`,
              `after ${round} reviews the final fixes in ${integration} still have blocking findings: ${blocking.map((finding) => `${finding.summary} (${finding.place})`).join(" | ").slice(0, 1500)}`,
            );
          }
          const fixed = yield* fixFinal(`${name}/again/${round}`, finalFixBrief(findings, integration, "A review of your fixes found:"));
          record(findings, fixed.answers, round);
          since = at.head;
        }
      });
    yield* reviewFixes("final-fix", "", firstFindings.some((finding) => finding.blocking));

    // The fixes reach the spec branch as every change does, through a pull request whose checks pass, with
    // main merged in, so that the spec's own pull request can merge.
    const fixBranch = `t3/spec-${spec}-final-fix`;
    let checkFixes = 0;
    let conflictFixes = 0;
    for (let attempt = 1; ; attempt++) {
      let failed = "";
      let openPr = "";
      for (const from of [branch, "main"]) {
        const caught = yield* step(
          `final-land/${attempt}/base-in/${from}`,
          { returns: Schema.Struct({ head: Schema.String, conflict: Schema.String }) },
          mergeBaseIn(integration, from),
        );
        if (caught.conflict !== "") {
          failed = `${caught.conflict}\n\nMerge \`origin/${from}\` in and resolve it.`;
          break;
        }
      }
      if (failed === "") {
        const at = yield* beyond(`final-land/${attempt}/beyond`);
        if (at.commits === 0) break;
        const pushFailed = yield* step(`final-land/${attempt}/push`, { returns: Schema.String }, pushBranch(integration, fixBranch, { replace: true }));
        if (pushFailed !== "") return yield* stopWithLeft("final-land/push", `the push of the final fixes failed: ${pushFailed.slice(-1500)}`);
        const url = yield* step(
          `final-land/${attempt}/open-pr`,
          { returns: Schema.String, retry: GH_RETRY },
          openFinalFixPr(spec, branch, fixBranch),
        );
        openPr = url;
        failed = yield* step(`final-land/${attempt}/pr-checks`, { returns: Schema.String }, prChecks(url, at.head));
        if (failed === "") {
          const landedFix = yield* step.try(
            "final-land/merge-pr",
            { returns: Schema.Void, retry: GH_RETRY },
            mergeFinalFixPr(spec, url, at.head),
          );
          if (landedFix.outcome === "failed") return yield* stopWithLeft("final-land/merge", `${url} passed its checks and did not merge: ${landedFix.reason.slice(-1500)}`);
          const behind = yield* step("final-land/catch-up", { returns: Schema.String }, catchUp(integration, branch));
          if (behind !== "") return yield* stopWithLeft("final-land/behind", `the final fixes merged, but ${integration} cannot fast-forward to origin/${branch}: ${behind}`);
          break;
        }
      }
      const conflicts = failed.startsWith("CONFLICT");
      if (conflicts) conflictFixes += 1;
      else checkFixes += 1;
      if (checkFixes > CHECK_FIXES || conflictFixes > CONFLICT_FIXES) {
        return yield* stopWithLeft("final-land/checks", `the final fixes, on ${fixBranch}, still cannot merge into ${branch}: ${failed.slice(-1500)}`);
      }
      const before = yield* beyond(`final-land/${attempt}/before-fix`);
      const fixed = yield* fixFinal(`final-land/${attempt}/fix`, finalChecksBrief(failed, integration));
      const after = yield* beyond(`final-land/${attempt}/after-fix`);
      if (after.head === before.head) {
        // A failure that was not the fixer's, such as one of GitHub's machine, may have passed since.
        if (!conflicts && openPr !== "" && (yield* step(`final-land/${attempt}/pr-checks/unchanged`, { returns: Schema.String }, prChecks(openPr, after.head))) === "") {
          continue;
        }
        return yield* stopWithLeft("final-land/unchanged", `the final fixes cannot merge into ${branch} and the fixer changed nothing: ${fixed.left || "it gave no reason"}\n\n${failed.slice(-1500)}`);
      }
      yield* reviewFixes(`final-land/${attempt}`, before.head, true, failed);
    }

    if (place.left.length + suggested.length > 0) {
      yield* step.try(
        "final-fix/left",
        { returns: Schema.Void },
        issues.comment(
          { project: PROJECT, url: issueUrl(spec) },
          `The final fixes are merged into \`${branch}\`.${leftBehind(place.left)}${suggested.length === 0 ? "" : `\n\nSuggestions of their review, not taken up:\n${leftList(suggested)}`}`,
        ),
      );
    }
    if (place.left.length > 0) {
      yield* tell("final-fix/left", `${FOR_YOU} Spec #${spec} is built.${leftBehind(place.left)}`);
    }

    const shipped = yield* askingAgent(
      place,
      "ship",
      {
        project: PROJECT,
        title: `Spec #${spec} open PR`,
        brief: shipBrief(
          spec,
          branch,
          integration,
          [...new Set([...landed, ...end.tickets.map((ticket) => ticket.number)])],
        ),
        returns: Schema.Struct({
          url: Schema.String,
          head: Schema.String,
          verified: Schema.Boolean,
          owner: Schema.optional(OwnerQuestion),
          questions: Schema.optional(Schema.Array(OwnerQuestion)),
        }),
      },
      true,
    );
    if (!shipped.value.verified) return yield* stopAndTell("unverified", `the final fixes wait for review and a merge into the spec branch: ${shipped.value.url}${mergeIntoMain ? "" : `. After that merge, start choreo-implement-spec again, which asks the owner about main: do not merge ${branch} into main without their word`}`);
    const pushedHead = yield* step(
      "pushed-head",
      { returns: Schema.String },
      Effect.sync(() => {
        try {
          return runGit(["ls-remote", "origin", `refs/heads/${branch}`]).split(/\s/)[0] ?? "";
        } catch (error) {
          return `unreadable: ${String(error)}`;
        }
      }),
    );
    if (!pushedHead.startsWith(shipped.value.head) && !shipped.value.head.startsWith(pushedHead)) {
      return yield* stopAndTell("pushed-head", `origin's ${branch} is ${pushedHead}, not the pushed ${shipped.value.head}`);
    }
    const pullRequest = { project: PROJECT, url: shipped.value.url };

    const standing = yield* pullRequests.wait("checks", pullRequest, {
      until: "checks",
      timeout: "2 hours",
    });
    if (Option.isNone(standing)) return yield* stopAndTell("checks-unsettled", "the pull request's checks did not settle");
    if (standing.value.state !== "open") {
      return yield* stopAndTell("pr-state", `the pull request is ${standing.value.state}`);
    }
    if (standing.value.checks === "failing") {
      return yield* stopAndTell("checks-failing", "the pull request's checks are failing");
    }

    let merged = false;
    let problem = "";
    for (let attempt = 1; !mergeIntoMain; attempt++) {
      const wait = `merge-into-main/${attempt}`;
      yield* tell(wait, mergeQuestionMessage(run, spec, branch, shipped.value.url, wait, problem));
      const answer = yield* ask(wait, {
        title: `For the owner only: merge spec #${spec} into main?${problem === "" ? "" : ` Last time: ${problem}.`}`,
        choices: [
          { value: MERGE, description: "Its checks are read again first" },
          { value: LEAVE, description: "End the run and leave the pull request open" },
        ],
        links: [
          { label: "Pull request", url: shipped.value.url },
          { label: `Spec #${spec}`, url: issueUrl(spec) },
        ],
      });
      if (Option.isNone(answer) || answer.value.choice !== MERGE) {
        return yield* stop(`spec #${spec} is finished and stays on ${branch}: ${shipped.value.url}`);
      }
      const now = yield* step(
        `merge-standing/${attempt}`,
        { returns: Schema.String, retry: GH_RETRY },
        mergeStanding(shipped.value.url),
      );
      merged = now === "merged";
      if (merged) break;
      problem = now;
      if (problem !== "") continue;
      const checks = yield* pullRequests.wait(`checks-before-merge/${attempt}`, pullRequest, {
        until: "checks",
        timeout: "2 hours",
      });
      if (Option.isNone(checks)) problem = "its checks did not settle";
      else if (checks.value.checks === "failing") problem = "its checks are failing";
      else break;
    }

    if (!merged) yield* step("merge-pr", { returns: Schema.Void }, pullRequests.act(pullRequest, "merge"));
    yield* step("remove-integration-worktree", { returns: Schema.Void }, removeIntegrationWorktree(integration));
    const closed = yield* step("spec-closed", { returns: Schema.Boolean, retry: GH_RETRY }, specClosed(spec, SPEC_CLOSES_MS));
    // The live page comes after everything else: the copy of this file that it brings has T3 Code read its workflows again.
    const live = yield* step.try(
      "deploy-live",
      { returns: Schema.String },
      Effect.tryPromise({
        try: async () => {
          const main = await fetchOrigin(["main"], PROJECT, PUSH_TIMEOUT_MS);
          if (!main.ok) throw new Error(main.output.slice(-600));
          return (await deploy("live", runGit(["rev-parse", "origin/main"]))).said;
        },
        catch: (error) => new Error(String(error)),
      }),
    );
    yield* tell(
      "done",
      `${FOR_YOU} Spec #${spec} is finished and in \`main\`: ${shipped.value.url}\n${live.outcome === "failed" ? `The live page was not updated, so put that right: ${live.reason.slice(-800)}` : live.value}${closed ? "" : `\n\nIts issue is still open, and a spec blocked by it waits until it is closed: close it if nothing is left to do.`}`,
    );
    return shipped.value.url;
  }),
);
