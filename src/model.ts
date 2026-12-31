// Turns T3 Code's workflow rows into specs, tickets, stages and agents. Pure: no database, no clock.

export type RunRow = {
  run_id: string; workflow: string; title: string; status: string; detail: string | null;
  input_json: string | null; result_json: string | null; parent_run_id: string | null;
  parent_wait: string | null; started_at: string; ended_at: string | null;
};
export type StepRow = {
  run_id: string; name: string; kind: string; status: string; detail: string | null;
  thread_id: string | null; started_at: string; ended_at: string | null; result_json: string | null;
};
export type ThreadRow = { title: string; updatedAt: string; model: string | null; asking: boolean };
export type IssueInfo = { title: string; closed: boolean };
export type PrInfo = { state: string; passed: number; failed: number; pending: number };

export type Choice = { value: string; description: string; requireReason: boolean };
export type Question = { run: string; wait: string; text: string; choices: Choice[]; recommendation: string; why: string; askedAt: string };
// `hearer`: the thread that the run which asks tells, itself or through the runs above it, or null for none. Nobody then knows of
// the question, so it is the owner's at once, though an answer to a post about it still goes to the spec's lead thread.
export type OpenQuestion = Question & { hearer: string | null };

export type Sources = {
  runs: RunRow[];
  stepsOf: (runId: string) => StepRow[];
  thread: (id: string) => ThreadRow | undefined;
  question: (runId: string, step: string) => Question | null;
  heardBy: (thread: string) => string;
  issue: (key: string) => IssueInfo | undefined;
  pr: (url: string) => PrInfo | undefined;
  // What a step returned, or null: a text, or an object that some agents hand back as text.
  result?: (run: string, step: string) => any;
};

export const STAGES = ["blocked", "queued", "building", "review", "fixing", "checks", "merging", "landed"] as const;
export type Stage = (typeof STAGES)[number];

export type Agent = {
  role: string; cloud: boolean; running: boolean; threadId: string | null; url: string | null;
  model: string | null; startedAt: string; endedAt: string | null; lastActivity: string | null; asking: boolean;
};
export type Ticket = {
  id: string; label: string; title: string; url: string; stage: Stage; note: string; since: string | null;
  stopped: string | null; questions: OpenQuestion[]; paused: string | null; cloud: boolean; round: number; failedChecks: number;
  blockedBy: string[]; pr: { url: string; label: string; info: PrInfo | null } | null;
  agents: Agent[]; runs: number;
  // From the start of its first run to the end of its merge, once it landed.
  took: { from: string; to: string } | null;
};
export type Spec = {
  key: string; id: string; label: string; title: string; url: string | null; branch: string; project: string;
  status: "running" | "stopped" | "past" | "next"; ended: string; phase: string; reason: string | null;
  startedAt: string; endedAt: string | null; questions: OpenQuestion[]; paused: string | null;
  coordinator: { threadId: string; title: string } | null;
  pr: { url: string; label: string } | null; agents: Agent[]; tickets: Ticket[];
  // Issues outside the spec that its run waits for, with nothing for anyone to do here.
  waitsFor: { label: string; title: string; url: string }[];
  // What the coordinator said the last time it looked, if it found the spec off track.
  offTrack: { text: string; at: string } | null;
};

const LIVE = new Set(["running", "waiting", "paused"]);
export const isLive = (run: RunRow) => LIVE.has(run.status);

export const parse = (text: string | null | undefined): any => {
  if (text == null) return null;
  try { return JSON.parse(text); } catch { return null; }
};
const minute = (time: string) => `${time.slice(0, 16)}:00.000Z`;
export const kindOf = (run: RunRow) => run.workflow.replace(/^(ecos|choreo)-/, "");
const byStart = (a: { started_at: string }, b: { started_at: string }) =>
  a.started_at < b.started_at ? -1 : a.started_at > b.started_at ? 1 : 0;

export type Project = { name: string; label: (id: string) => string; url: (id: string) => string; valid: (id: string) => boolean };
const onGitHub = (name: string, repository: string): Project => ({
  name, label: (id) => `#${id}`, url: (id) => `https://github.com/${repository}/issues/${id}`, valid: (id) => /^\d+$/.test(id),
});
const NOTEBOOK = onGitHub("Notebook", "maoniva/notebook");
const CHOREO = onGitHub("Choreo", "maoniva/choreo");
const ECOS: Project = {
  name: "Ecos", label: (id) => id, url: (id) => `https://linear.app/avhenig-ecos/issue/${id}`,
  valid: (id) => /^[A-Z]+-\d+$/.test(id),
};
export const projectOf = (run: RunRow) => (run.workflow.startsWith("ecos-") ? ECOS : run.workflow.startsWith("choreo-") ? CHOREO : NOTEBOOK);

const PULL_REQUEST = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)/;
export const pullRequestIn = (text: string | null | undefined) => {
  const found = PULL_REQUEST.exec(text ?? "");
  return found === null ? null : { url: found[0], label: `PR #${found[1]}` };
};

// --- Stages -------------------------------------------------------------------------------------

type At = { stage: Stage; note: string; round: number };

// The stage a step belongs to, or null for a step that says nothing about it.
export const stageOfStep = (merging: boolean, name: string): At | null => {
  const inner = /^question\/[^/]+\/(.+?)(?:\/\d+)?(?:\/spec)?$/.exec(name);
  const step = inner ? inner[1]! : name;
  if (/^(notify|@pool)/.test(step)) return null;
  if (merging) {
    if (/^merge-fix/.test(step) && !/pr-checks|push/.test(step)) return { stage: "merging", note: "Fixing the merge", round: 0 };
    if (/checks|branch-green|branch-run/.test(step)) return { stage: "merging", note: "Checks before the merge", round: 0 };
    return { stage: "merging", note: "Merging", round: 0 };
  }
  const review = /^review(?:-\w+)?\/(\d+)/.exec(step);
  if (review) return { stage: "review", note: `Review ${review[1]}`, round: Number(review[1]) };
  const failed = /^(?:checks-fix|gate\/fix)\/(\d+)/.exec(step);
  if (failed) return { stage: "fixing", note: "Fixing failed checks", round: 0 };
  const fix = /^fix\/(\d+)/.exec(step);
  if (fix) return { stage: "fixing", note: `Fixes ${fix[1]}`, round: Number(fix[1]) };
  if (/^(built-beyond-base|base-in|push|open-pr|pr-checks|gate)(\/|$)/.test(step)) return { stage: "checks", note: "Running checks", round: 0 };
  if (/^split\//.test(step)) return { stage: "building", note: "Splitting into smaller tickets", round: 0 };
  if (/^(implement|follow-up|cloud-session|started)(\/|$)/.test(step)) return { stage: "building", note: "Building", round: 0 };
  return null;
};

export const stageOfRun = (run: RunRow, steps: StepRow[]): At & { since: string } => {
  const merging = kindOf(run) === "merge-ticket";
  let at: At = { stage: merging ? "merging" : "queued", note: merging ? "Merging" : "Starting", round: 0 };
  let since = run.started_at;
  let rounds = 0;
  for (const step of steps) {
    let next = stageOfStep(merging, step.name);
    if (next === null) {
      if (step.kind === "queue") {
        if (step.status !== "running") continue;
        next = { ...at, note: merging ? "Waiting its turn to merge" : "Waiting for an agent slot" };
      } else if (/^(notify|@pool)/.test(step.name)) continue;
      else next = { ...at, note: step.name }; // A step this app has not met: show its own name.
    }
    rounds = Math.max(rounds, next.round);
    if (next.stage !== at.stage || next.round !== at.round) since = step.started_at;
    at = next;
  }
  return { ...at, round: rounds, since };
};

// The tickets a run split its own into.
export const slicesOf = (run: RunRow, stepsOf: Sources["stepsOf"], result: (run: string, step: string) => unknown): string[] =>
  stepsOf(run.run_id).filter((step) => /^split\/slice\/\d+$/.test(step.name)).map((step) => String(result(run.run_id, step.name) ?? "")).filter((id) => /^([A-Z]+-)?\d+$/.test(id));

// --- Agents -------------------------------------------------------------------------------------

export const roleOf = (name: string) => {
  const coordinate = /^coordinate\/(\d+)/.exec(name);
  if (coordinate) return `Coordinator, turn ${coordinate[1]}`;
  const review = /^review-\w+\/(\d+)/.exec(name);
  if (review) return `Review ${review[1]}`;
  const final = /^final-review\/(\w+)/.exec(name);
  if (final) return `Final review: ${final[1]}`;
  if (/^(final-fix|final\/fix)/.test(name)) return "Final fixes";
  if (/^ship/.test(name)) return "Opens the pull request";
  if (/^merge-fix/.test(name)) return "Merge fix";
  if (/^ios-check/.test(name)) return "iOS check";
  if (/^implement/.test(name)) return "Build";
  const fix = /^fix\/(\d+)/.exec(name);
  if (fix) return `Fix ${fix[1]}`;
  if (/^(checks-fix|gate\/fix)\//.test(name)) return "Fix failed checks";
  return name;
};

// A review names its model, for a thread that is no longer there to ask.
export const modelOf = (name: string, model: string | null | undefined) => model ?? /^review-(\w+)\//.exec(name)?.[1] ?? null;
export const cloudUrl = (session: string) => `https://claude.ai/code/${session.replace(/^cse_/, "session_")}`;

export const agentsOf = (runs: RunRow[], from: Sources): Agent[] => {
  const agents = new Map<string, Agent>();
  for (const run of runs) {
    const live = isLive(run);
    const steps = from.stepsOf(run.run_id);
    for (const step of steps) {
      if (step.name === "cloud-session") {
        const session = parse(step.result_json);
        if (typeof session !== "string") continue;
        const turns = steps.filter((each) => /\/cloud\/wait\//.test(each.name));
        const waiting = live && turns.some((each) => each.status === "running");
        agents.set(session, {
          role: "Build", cloud: true, running: waiting, threadId: null, url: cloudUrl(session), model: null,
          startedAt: step.started_at, endedAt: waiting ? null : (turns.at(-1)?.ended_at ?? step.ended_at),
          lastActivity: null, asking: false,
        });
      }
      if (step.kind !== "agent" || step.thread_id === null) continue;
      const running = live && step.status === "running";
      const known = agents.get(step.thread_id);
      if (known) {
        known.running ||= running;
        known.endedAt = known.running ? null : step.ended_at;
        continue;
      }
      const thread = from.thread(step.thread_id);
      agents.set(step.thread_id, {
        role: roleOf(step.name), cloud: false, running, threadId: step.thread_id, url: null,
        model: modelOf(step.name, thread?.model), startedAt: step.started_at, endedAt: running ? null : step.ended_at,
        lastActivity: null, asking: false,
      });
    }
  }
  for (const agent of agents.values()) {
    const thread = agent.running && agent.threadId ? from.thread(agent.threadId) : undefined;
    if (!thread) continue;
    agent.lastActivity = minute(thread.updatedAt);
    agent.asking = thread.asking;
  }
  return [...agents.values()].sort((a, b) => Number(b.running) - Number(a.running) || (a.startedAt < b.startedAt ? 1 : -1));
};

export const notifyOf = (run: RunRow | undefined): string | null => {
  const notify = parse(run?.input_json)?.notify;
  return typeof notify === "string" ? notify : null;
};
// The thread that a run tells, by itself or through the run that started it.
export const inheritedNotifyOf = (id: string, runs: RunRow[]): string | null => {
  let run = runs.find((each) => each.run_id === id);
  while (run && notifyOf(run) === null && run.parent_run_id) { const parent = run.parent_run_id; run = runs.find((each) => each.run_id === parent); }
  return notifyOf(run);
};

const openQuestions = (runs: RunRow[], from: Sources): OpenQuestion[] =>
  runs.filter(isLive).flatMap((run) =>
    from.stepsOf(run.run_id).filter((step) => step.kind === "ask" && step.status === "running")
      .flatMap((step) => {
        const question = from.question(run.run_id, step.name);
        if (!question) return [];
        const notify = inheritedNotifyOf(run.run_id, from.runs);
        return [{ ...question, hearer: notify === null ? null : from.heardBy(notify) }];
      }));

const pausedReason = (runs: RunRow[]): string | null => {
  const paused = runs.find((run) => run.status === "paused");
  return paused ? (paused.detail ?? "a step failed") : null;
};

// --- Tickets ------------------------------------------------------------------------------------

type Graph = { tickets: { id: string; title: string; blockedBy: string[] }[]; landed: string[] };
const graphIn = (step: StepRow): Graph | null => {
  const value = parse(step.result_json);
  if (!Array.isArray(value?.tickets)) return null;
  return {
    tickets: value.tickets.map((each: any) => ({
      id: String(each.number ?? each.ticket), title: String(each.title ?? ""), blockedBy: (each.blockedBy ?? []).map(String),
    })),
    landed: (value.landed ?? []).map(String),
  };
};

const ticketOf = (
  id: string, project: Project, runs: RunRow[], graph: Graph | null, landed: Set<string>, title: string, from: Sources,
): Ticket => {
  const last = runs.at(-1);
  const issue = from.issue(`${project.name}/${id}`);
  const open = graph?.tickets.find((each) => each.id === id);
  const blockedBy = (open?.blockedBy ?? []).filter((each) => !landed.has(each));
  const live = runs.some(isLive);
  let stage: Stage = "queued";
  let note = "";
  let since: string | null = null;
  let stopped: string | null = null;

  const rest = () => {
    if (landed.has(id)) { stage = "landed"; note = "Landed"; since = null; }
    else if (blockedBy.length > 0) { stage = "blocked"; note = `Waits for ${blockedBy.map(project.label).join(", ")}`; since = null; }
    else { stage = "queued"; note = "Ready to start"; since = null; }
  };

  if (last === undefined) rest();
  else if (isLive(last)) ({ stage, note, since } = stageOfRun(last, from.stepsOf(last.run_id)));
  else if (landed.has(id)) rest();
  else if (last.status !== "completed") {
    ({ stage } = stageOfRun(last, from.stepsOf(last.run_id)));
    since = last.ended_at;
    note = last.status === "cancelled" ? "Cancelled" : "Stopped";
    stopped = last.detail ?? note;
  } else {
    const result = parse(last.result_json);
    const split = kindOf(last) === "merge-ticket" ? parse(last.input_json)?.partial === true : result?.split && !result.split.built;
    if (split) rest();
    else if (kindOf(last) === "merge-ticket" || result?.done === true) { stage = "landed"; note = "Landed"; }
    else { stage = "merging"; note = "Built, waiting to merge"; since = last.ended_at; }
  }
  if (!live && stage !== "landed" && issue?.closed) { stage = "landed"; note = "Closed"; since = null; stopped = null; }

  const latestBuild = runs.filter((run) => kindOf(run) === "implement-ticket").at(-1);
  const buildSteps = latestBuild ? from.stepsOf(latestBuild.run_id) : [];
  const cloud = parse(latestBuild?.input_json)?.cloud === true || buildSteps.some((step) => step.name === "cloud-session");
  // Only the newest attempt's pull request: an earlier one merged a part of the ticket.
  const current = latestBuild ? runs.slice(runs.indexOf(latestBuild)) : runs;
  let pr: Ticket["pr"] = null;
  for (const run of current)
    for (const step of from.stepsOf(run.run_id))
      if (/^(open-pr|find-pr)/.test(step.name)) {
        const found = pullRequestIn(step.result_json);
        if (found) pr = { ...found, info: from.pr(found.url) ?? null };
      }
  const took = stage === "landed" && note === "Landed" && last?.ended_at ? { from: runs[0]!.started_at, to: last.ended_at } : null;
  return {
    id, label: project.label(id), title: title || issue?.title || "", url: project.url(id), stage, note, since, stopped,
    questions: openQuestions(runs, from), paused: pausedReason(runs), cloud, blockedBy: blockedBy.map(project.label), pr,
    round: latestBuild ? stageOfRun(latestBuild, buildSteps).round : 0,
    failedChecks: buildSteps.filter((step) => step.kind !== "queue" && /^(checks-fix|gate\/fix)\/\d+(\/cloud\/send)?$/.test(step.name)).length,
    agents: agentsOf(runs, from), runs: runs.filter((run) => kindOf(run) === "implement-ticket").length, took,
  };
};

// --- Specs --------------------------------------------------------------------------------------

export type Group = { key: string; id: string; project: Project; branch: string; specRuns: RunRow[]; ticketRuns: RunRow[]; others: RunRow[] };

// A spec's name in addresses and in what the browser keeps.
export const keyOf = (project: string, id: string) => `${project.toLowerCase()}-${id}`;
const lastRunOf = (group: Group) => group.specRuns.at(-1) ?? group.ticketRuns.at(-1);

export const groupRuns = (runs: RunRow[]): Group[] => {
  const sorted = [...runs].sort(byStart);
  const groups = new Map<string, Group>();
  const specOfRun = new Map<string, Group>();
  const group = (project: Project, id: string, branch: string) => {
    const key = keyOf(project.name, id);
    let found = groups.get(key);
    if (!found) groups.set(key, (found = { key, id, project, branch, specRuns: [], ticketRuns: [], others: [] }));
    return found;
  };
  for (const run of sorted) {
    if (kindOf(run) !== "implement-spec") continue;
    const input = parse(run.input_json);
    const project = projectOf(run);
    if (!project.valid(String(input?.spec))) continue;
    const found = group(project, String(input.spec), String(input.branch));
    found.branch = String(input.branch);
    found.specRuns.push(run);
    specOfRun.set(run.run_id, found);
  }
  for (const run of sorted) {
    const kind = kindOf(run);
    if (kind === "implement-spec" || kind === "implement-specs") continue;
    const input = parse(run.input_json);
    const project = projectOf(run);
    const isTicket = kind === "implement-ticket" || kind === "merge-ticket";
    const parent = run.parent_run_id ? specOfRun.get(run.parent_run_id) : undefined;
    const named = [...groups.values()].filter((each) => each.project === project);
    const found = parent
      ?? (isTicket ? named.find((each) => each.branch === input?.base) : named.find((each) => each.id === String(input?.spec)));
    if (isTicket) {
      if (!project.valid(String(input?.ticket))) continue;
      (found ?? group(project, `on:${input.base}`, String(input.base))).ticketRuns.push(run);
    } else found?.others.push(run);
  }
  return [...groups.values()];
};

const STOPPED_SHOWN_MS = 14 * 24 * 3600 * 1000;

const statusOf = (group: Group, from: Sources, now: number): Spec["status"] => {
  if ([...group.specRuns, ...group.ticketRuns, ...group.others].some(isLive)) return "running";
  const last = group.specRuns.at(-1);
  if (last?.status !== "stopped" || from.issue(`${group.project.name}/${group.id}`)?.closed) return "past";
  return now - Date.parse(last.ended_at ?? last.started_at) > STOPPED_SHOWN_MS ? "past" : "stopped";
};

// The issues a step waits for: `waits-for/940-941/2`, or `waits-for/940/end/2` for the last tickets. The step
// that looks for them, `waits-for/2` or `waits-for/end/2`, only counts.
export const waitedFor = (name: string): string[] => {
  const ids = /^waits-for\/((?:[A-Z]+-)?\d+(?:-(?:[A-Z]+-)?\d+)*)(?:\/end)?\/\d+$/.exec(name)?.[1];
  return ids?.match(/(?:[A-Z]+-)?\d+/g) ?? [];
};

const phaseOf = (group: Group, from: Sources): string => {
  const run = group.specRuns.at(-1);
  if (!run || !isLive(run)) return "";
  const steps = from.stepsOf(run.run_id).filter((step) => !step.name.startsWith("notify/"));
  const now = steps.filter((step) => step.status === "running").at(-1) ?? steps.at(-1);
  const name = now?.name ?? "";
  const waited = waitedFor(name);
  if (waited.length > 0 && now?.status === "running") return `Waiting for ${waited.map(group.project.label).join(", ")}`;
  if (/^waits-for\//.test(name)) return name.includes("/end/") ? "Building tickets" : "Starting";
  if (/^(ticket|merge)\//.test(name) || /^(turn|coordinate|graph)\//.test(name))
    return steps.some((step) => step.kind === "agent" && step.status === "running" && /^coordinate/.test(step.name)) ? "Coordinating" : "Building tickets";
  if (/^(question\/[^/]+\/)?final-review/.test(name)) return "Final review";
  if (/^(question\/[^/]+\/)?final-fix/.test(name)) return "Final fixes";
  if (/^merge-into-main/.test(name)) return "Ready to merge into main";
  if (/^ship/.test(name)) return "Opening the pull request";
  if (/^final|^fetch-main|^ready/.test(name)) return "Final checks";
  if (/^ios/.test(name)) return "iOS check";
  return name || "Starting";
};

const COORDINATED = /^coordinate\/(\d+)$/;
// What the coordinator warned of at each turn, or null for a turn that found all well.
export const offTrackIn = (run: RunRow, from: Pick<Sources, "stepsOf" | "result">) =>
  from.stepsOf(run.run_id).flatMap((step) => {
    const turn = COORDINATED.exec(step.name)?.[1];
    if (!turn || step.kind !== "agent" || step.status !== "completed" || step.ended_at === null) return [];
    const said = from.result?.(run.run_id, step.name);
    const text = said?.healthy === false && typeof said.concern === "string" ? said.concern.trim() : "";
    return [text === "" ? null : { text, at: step.ended_at, turn }];
  });

const specOf = (group: Group, groups: Group[], from: Sources, now: number, full: boolean): Spec => {
  const { project, id } = group;
  const loose = id.startsWith("on:");
  const last = lastRunOf(group)!;
  const status = statusOf(group, from, now);
  const spec: Spec = {
    key: group.key, id, label: loose ? group.branch : project.label(id),
    title: loose ? "Tickets started on their own" : (from.issue(`${project.name}/${id}`)?.title ?? group.branch),
    url: loose ? null : project.url(id), branch: group.branch, project: project.name,
    status, ended: from.issue(`${project.name}/${id}`)?.closed || last.status === "completed" ? "done" : last.status, phase: phaseOf(group, from), reason: status === "stopped" ? last.detail : null,
    startedAt: group.specRuns[0]?.started_at ?? last.started_at, endedAt: last.ended_at, questions: [], paused: null,
    coordinator: leadThreadOf(group.key, groups, from),
    pr: null, agents: [], tickets: [], waitsFor: [], offTrack: null,
  };
  if (!full) return spec;

  const own = [...group.specRuns, ...group.others].sort(byStart);
  spec.questions = openQuestions(own, from);
  spec.paused = pausedReason(own);
  spec.agents = agentsOf(own, from);
  spec.offTrack = isLive(last) ? (offTrackIn(last, from).at(-1) ?? null) : null;
  const waited = own.filter(isLive).flatMap((run) => from.stepsOf(run.run_id).filter((step) => step.status === "running").flatMap((step) => waitedFor(step.name)));
  spec.waitsFor = [...new Set(waited)].map((each) => ({ label: project.label(each), title: from.issue(`${project.name}/${each}`)?.title ?? "", url: project.url(each) }));
  let graph: Graph | null = null;
  const titles = new Map<string, string>();
  for (const run of group.specRuns)
    for (const step of from.stepsOf(run.run_id)) {
      if (/^graph\//.test(step.name)) {
        const read = graphIn(step);
        if (read) { graph = read; for (const each of read.tickets) titles.set(each.id, each.title); }
      }
      if (/^ship/.test(step.name)) spec.pr = pullRequestIn(step.result_json) ?? spec.pr;
    }
  for (const run of group.others) if (kindOf(run) === "spec-pr") spec.pr = pullRequestIn(run.result_json) ?? spec.pr;

  const landed = new Set(graph?.landed ?? []);
  const runsOf = new Map<string, RunRow[]>();
  for (const run of group.ticketRuns) {
    const input = parse(run.input_json);
    const ticket = String(input.ticket);
    runsOf.set(ticket, [...(runsOf.get(ticket) ?? []), run]);
    if (kindOf(run) === "merge-ticket" && run.status === "completed" && input.partial !== true) landed.add(ticket);
    if (kindOf(run) === "implement-ticket" && run.status === "completed" && parse(run.result_json)?.done === true) landed.add(ticket);
  }
  // `landed` also names tickets of earlier specs that the branch grew from, so it adds no ticket here.
  const ids = new Set([...titles.keys(), ...runsOf.keys()]);
  spec.tickets = [...ids].map((each) => ticketOf(each, project, runsOf.get(each) ?? [], graph, landed, titles.get(each) ?? "", from))
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  return spec;
};

const chainsIn = (runs: RunRow[]) => runs.filter((run) => kindOf(run) === "implement-specs" && isLive(run));

// Where a chain (implement-specs) stands: the run of the spec it ran last or, before its first, the id of the spec that comes next.
export const chainAt = (chain: RunRow, runs: RunRow[]): { last: RunRow | undefined; next: string | undefined } => {
  const last = runs.filter((run) => run.parent_run_id === chain.run_id && kindOf(run) === "implement-spec").sort(byStart).at(-1);
  const first = parse(chain.input_json)?.specs?.[0]?.spec;
  return { last, next: last || first === undefined ? undefined : String(first) };
};

const nextKeyOf = (chain: RunRow, runs: RunRow[]) => {
  const { next } = chainAt(chain, runs);
  return next === undefined ? undefined : keyOf(projectOf(chain).name, next);
};

// The lead thread of a spec, as its runs name it, both for what the page shows and for what the owner writes: that of its last
// run while it is live, or else of a chain that is about to start the spec, or else of that last run.
export const leadNotifyOf = (key: string, groups: Group[], runs: RunRow[]): string | null => {
  const group = groups.find((each) => each.key === key);
  const last = group && lastRunOf(group);
  const own = notifyOf(last);
  if (last && isLive(last) && own !== null) return own;
  return chainsIn(runs).filter((chain) => nextKeyOf(chain, runs) === key).map(notifyOf).find((notify) => notify !== null) ?? own;
};
const leadThreadOf = (key: string, groups: Group[], from: Sources): Spec["coordinator"] => {
  const notify = leadNotifyOf(key, groups, from.runs);
  if (notify === null) return null;
  const threadId = from.heardBy(notify);
  return { threadId, title: from.thread(threadId)?.title ?? "Coordinator" };
};

// The specs a chain has yet to start.
const upNext = (runs: RunRow[], groups: Group[], from: Sources): Spec[] =>
  chainsIn(runs).flatMap((run) => {
    const input = parse(run.input_json);
    const project = projectOf(run);
    return (input?.specs ?? [])
      .filter((each: any) => !groups.some((group) => group.project === project && group.id === String(each.spec)))
      .map((each: any): Spec => {
        const id = String(each.spec);
        const key = keyOf(project.name, id);
        return {
          key, id, label: project.label(id), title: from.issue(`${project.name}/${id}`)?.title ?? each.branch, url: project.url(id),
          branch: each.branch, project: project.name, status: "next", ended: "", phase: "Up next", reason: null,
          startedAt: run.started_at, endedAt: null, questions: [], paused: null, coordinator: leadThreadOf(key, groups, from), pr: null, agents: [], tickets: [], waitsFor: [], offTrack: null,
        };
      });
  });

// A chain waits for an answer of its own between specs, so its question goes on the last spec it ran, or the first it will.
const chainQuestions = (runs: RunRow[], from: Sources) =>
  chainsIn(runs).flatMap((chain) => {
    const questions = openQuestions([chain], from);
    if (questions.length === 0) return [];
    return [{ specRun: chainAt(chain, runs).last?.run_id, nextKey: nextKeyOf(chain, runs), questions }];
  });

export const build = (from: Sources, now: number, only?: string): { specs: Spec[]; past: Spec[] } => {
  const groups = groupRuns(from.runs);
  const held = chainQuestions(from.runs, from);
  const specs: Spec[] = [];
  const past: Spec[] = [];
  const hold = (spec: Spec, asked: typeof held) => {
    if (asked.length === 0) return;
    spec.questions.push(...asked.flatMap(({ questions }) => questions));
    if (spec.status === "past" || spec.status === "next") spec.status = "stopped";
  };
  for (const group of groups) {
    if (only !== undefined && group.key !== only) continue;
    const asked = held.filter((each) => each.nextKey === group.key || group.specRuns.some((run) => run.run_id === each.specRun));
    const status = asked.length > 0 ? "stopped" : statusOf(group, from, now);
    const spec = specOf(group, groups, from, now, only !== undefined || status !== "past");
    hold(spec, asked);
    (spec.status === "past" ? past : specs).push(spec);
  }
  for (const spec of upNext(from.runs, groups, from)) {
    // Two chains can name the same spec.
    if ((only !== undefined && spec.key !== only) || specs.some((each) => each.key === spec.key)) continue;
    hold(spec, held.filter((each) => each.nextKey === spec.key));
    specs.push(spec);
  }
  const rank = { running: 0, stopped: 1, next: 2, past: 3 };
  const idle = (spec: Spec) => Number(spec.phase.startsWith("Waiting for"));
  specs.sort((a, b) => rank[a.status] - rank[b.status] || idle(a) - idle(b) || (a.startedAt < b.startedAt ? 1 : -1));
  past.sort((a, b) => ((a.endedAt ?? a.startedAt) < (b.endedAt ?? b.startedAt) ? 1 : -1));
  return { specs, past };
};
