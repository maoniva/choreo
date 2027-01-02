// The types of what the server tells the page, and the limits and rules that both keep to. The page imports no other file of the server, and this one imports nothing.

// --- Workspaces, and what GitHub and Linear say

// What the page needs of each, which it gets with the state.
export type ShownWorkspace = { id: string; name: string; site: string; prefix: string; tracker: string };
export type PrInfo = { state: string; passed: number; failed: number; pending: number };
export type CheckState = "passed" | "failed" | "pending";
// One that is `waiting` is pending too, but does not run yet. `from` and `to` say how long it took, or without `to` since when it runs. Each is null where GitHub does not say, as is the link.
export type Check = { name: string; state: CheckState | "waiting"; url: string | null; from: string | null; to: string | null };
export type Pull = { draft: boolean; added: number; removed: number; files: number; from: string; into: string; checks: Check[] };
// `body` is null where Choreo cannot read it, as of a Linear organisation without a key.
export type Details = { url: string; title: string; state: string; body: string | null; at: string; pull: Pull | null };
// `author` is null where the tracker names nobody, as of an account that is gone.
export type Comment = { author: string | null; at: string; text: string };
// Null where Choreo cannot read them, as above.
export type Comments = { comments: Comment[] | null };

// --- Projects

export const MAX_TITLE = 200;
export const MAX_MESSAGE = 20_000;

// The id of a project or a message of the owner's, as the page makes them. A project that Choreo made for a spec has the spec's key as its id.
export const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{32}$/.test(id);
// Whether the owner made it, and not Choreo for a spec.
export const isOwners = ({ id }: Pick<Project, "id">) => isId(id);

export type Project = {
  id: string; workspace: string;
  title: string; // Empty while nobody gave it one.
  titleFrom: "owner" | "message" | null; // Whether the owner gave it, or it came from the first message. Null for a title of neither, such as a spec's.
  spec: string | null; // The spec that it builds, or null for none.
  specTitle: string | null; // What the spec is called by itself, also while the owner's title shows: as its issue was last read, or by its branch or number where it never was, as always in Linear. Null while neither is known.
  // Without a spec it is null too, unless Choreo made the project: that can only get the same spec back, and keeps what it is called.
  leadThread: string | null; madeAt: string;
  // When its last run ended and how, such as "done" or "cancelled", or null for both while it is not done.
  // One without a spec is "done" when the owner says so, until they write in it again.
  doneAt: string | null; ended: string | null;
  seenAt: string | null; // Until when the owner has seen what its agent finished or asked.
  // No run has its spec any more, such as where a chain was cancelled before it. It then shows nowhere, also while the runs cannot be read.
  // One that the owner made or wrote notes in is never gone: it is without a spec again.
  isGone: boolean;
};

// What a project's agent does: `waits` is for an answer of the owner's. `newsAt`: when it last finished, or last asked while a question is
// open, whichever came later, or null for neither.
export type AgentState = "works" | "waits" | "finished";
// `activeAt`: when anything last happened in the thread, or empty where that is not known.
export type Doing = { state: AgentState; newsAt: string | null; activeAt: string };
// These are only for one without a spec. `agent` is null where there is no thread or its state is not known, and `news` where the owner has seen the last.
// `activeAt` is when something last happened in it, which a spec has itself.
export type ShownProject = Project & { agent: AgentState | null; news: string | null; activeAt: string | null };

// The notes of a project, in Markdown. Each save of another text makes the next version, and 0 is that of a project without any.
export const MAX_NOTES = 400_000;
export type Notes = { text: string; version: number };
// A save is named by its draft and its number there, so that the last one stays, in whatever order they arrive and whether or not the page hears of it.
export type SaveName = { by: string; number: number };
// Not saved: something else was saved since the version that the text was made from, by another device or later by the same draft, and this is it.
export type SavedNotes = Notes & { saved: boolean };

// --- Specs

export type Choice = { value: string; description: string; requireReason: boolean };
export type Question = { run: string; wait: string; text: string; choices: Choice[]; recommendation: string; why: string; askedAt: string };
// `hearer`: the thread that the run which asks tells, itself or through the runs above it, or null for none. Nobody then knows of
// the question, so it is the owner's at once, though an answer to a post about it still goes to the spec's lead thread.
export type OpenQuestion = Question & { hearer: string | null };
export type Stage = "blocked" | "queued" | "building" | "review" | "fixing" | "checks" | "merging" | "landed";
export type Agent = {
  role: string; cloud: boolean; running: boolean; threadId: string | null; url: string | null;
  model: string | null; startedAt: string; endedAt: string | null; lastActivity: string | null; asking: boolean;
};
export type Ticket = {
  order: number | null; // The number of the order in which the tickets of its spec started, which it keeps. Null before it starts, and while no number can be kept for it.
  id: string; label: string; title: string; url: string; stage: Stage; note: string; since: string | null;
  stopped: string | null; questions: OpenQuestion[]; paused: string | null; cloud: boolean; failedChecks: number;
  blockedBy: string[]; pr: { url: string; label: string; info: PrInfo | null } | null;
  agents: Agent[]; runs: number;
  // From the start of its first run to the end of its merge, once it landed.
  took: { from: string; to: string } | null;
};
// What a run does once its tickets have landed. `before`: it has not come there yet.
export type FinalStep = "before" | "review" | "fixes" | "checks";
// Its status is `unknown` where the runs cannot be read and its project is not done.
export type Spec = {
  key: string; id: string; label: string; title: string; url: string | null; branch: string; workspace: string;
  status: "running" | "stopped" | "past" | "next" | "unknown"; ended: string; phase: string; finalStep: FinalStep | null; reason: string | null;
  startedAt: string; endedAt: string | null; questions: OpenQuestion[]; paused: string | null;
  // When a stage last changed, an agent began, did something or ended, or something was posted, asked, answered or written.
  activeAt: string;
  leadThread: { threadId: string; title: string } | null;
  pr: { url: string; label: string } | null; agents: Agent[]; tickets: Ticket[];
  // Issues outside the spec that its run waits for, with nothing for anyone to do here.
  waitsFor: { label: string; title: string; url: string }[];
  // What the coordinator step of its run said the last time it looked, if it found the spec off track.
  offTrack: { text: string; at: string } | null;
};
// Whether its run only waits for another spec, which its phase says.
export const waitsOnOthers = ({ phase }: Pick<Spec, "phase">) => phase.startsWith("Waiting for");
// `asks`: a question of it is open, also one that shows only as its orchestrator put it.
export type ShownSpec = Omit<Spec, "tickets"> & { tickets: (Ticket & { asks: boolean })[] };

// --- What is posted, and what the owner wrote

// What the owner wrote in a project, for its lead thread. The first one starts that thread.
export type Message = { id: string; project: string; text: string } & Delivery;

// How an artifact is shown.
export type Shown = "image" | "video" | "open" | "download";
// In pixels, as it is seen: both or neither. Only a picture or a video has them, where its content says so.
export type Shape = { width: number; height: number } | { width: null; height: null };
export type Artifact = { id: string; name: string; type: string; shown: Shown; caption: string } & Shape;
export type Link = { label: string; url: string };
export type Option = { label: string; description: string };
// How far what the owner wrote has come on its way to the orchestrator thread. `unsure`: nobody heard whether it arrived.
export type Delivery = { delivery: "sending" | "sent" | "failed" | "unsure"; at: string; thread: string | null; problem: string };
// An answer given in chat was heard by the orchestrator itself, so it has no delivery.
export type Answer = { choice: string; reason: string } & (({ by: "page" } & Delivery) | { by: "chat"; at: string });
// What the owner wrote back: on a message, which `to` names by its key, or on the spec as a whole.
export type Reply = { id: string; to: string | null; workspace: string; project: string | null; spec: string | null; text: string } & Delivery;
export type Waits = { run: string; wait: string };
// `project` is the id of its project, or null for a spec that has none yet.
export type Post = {
  key: string; workspace: string; project: string | null; spec: string | null; ticket: string | null; run: string | null;
  kind: "message" | "question" | "attachment"; title: string; text: string; from: string;
  options: Option[]; recommendation: string; why: string;
  // The blocking question of a run that this one puts to the owner.
  waits: Waits | null;
  links: Link[]; artifacts: Artifact[]; postedAt: string; answer: Answer | null;
};
// `over`: its run goes on, since the question was answered elsewhere.
export type ShownPost = Post & { over: boolean };

// --- What happened on a spec

export type Note = { text: string; label: string };
export type Activity = {
  id: string; at: string; ticket: { id: string; label: string } | null; stage: Stage | null;
  kind: "stage" | "stopped" | "question" | "warning" | "run"; title: string; notes: Note[];
  link: { label: string; url: string } | null; now: boolean;
};
// Each event says which spec it is of.
export type SpecActivity = Activity & { spec: string };
export type Merge = {
  endedAt: string | null; // Null while it goes on.
  outcome: "landed" | "part" | "stopped" | "waiting" | "nothing" | null;
  // `failed` has the names of what failed, once for each time the checks did. `endedAt` is null while they run.
  checks: { startedAt: string; endedAt: string | null; passed: boolean; failed: string[] } | null;
};
// Lane 0 is the run's own line, so tickets have those from 1 up. The stage is what the `ticket` is at there.
export type Lane = { lane: number; ticket: string; stage: Stage | null };
// What an agent did from one start to its end. The same thread can work more than once.
export type Turn = { id: string; ticket: { id: string; label: string } | null; stage: Stage | null; agent: Agent; notes: Note[] };
export type TimelineRow = {
  id: string; at: string;
  passing: Lane[]; // The lines of other tickets, from the row before to the one after.
  ending: Lane[]; // From the row before, or from this row's own dot, back to the run's line.
  // The line this is on, unless it is the run's: what its ticket is at from here on, and was `before`, or null where the line starts.
  // It is `cut` where it goes on but is not drawn from its last dot or until its next one, because too many others are.
  on: (Lane & { before: Lane | null; cut: { before: boolean; after: boolean } }) | null;
} & ({ event: SpecActivity; merge: Merge | null; turn: null } | { event: null; merge: null; turn: Turn });
export type TimelinePage = { total: number; width: number; rows: TimelineRow[] }; // The newest of them, the oldest first.
// What a review found, in full. `text` and `place` are empty where the review did not say them, and `answer` is null until it is known what was done about it.
export type Finding = { id: string; blocking: boolean; text: string; place: string; answer: { accepted: boolean; reason: string } | null };
// `found`: how many findings a reviewer gave, or how many one who fixes was given. Null where that is not known: a reviewer still works, not all it gave can be read, or another did its work anew.
// `fixed`: how many of them it fixed, or null for a reviewer and until each has its answer.
export type RoundAgent = Agent & { isFixer: boolean; found: number | null; fixed: number | null };
// A review with the fixes of what it found, which is one step of a ticket. `findings`: what blocks first. `notes`: the answers that are of no finding for sure, and what the fixes left.
// `endedAt` is null while an agent works on it. It `isSettled` once its fixes are reported, or a later review or attempt went on from them.
export type Round = { title: string; stage: Stage; agents: RoundAgent[]; endedAt: string | null; isSettled: boolean; findings: Finding[]; notes: Note[] };
export type TicketRow = { id: string; at: string } & (
  | { event: SpecActivity; merge: Merge | null; turn: null; round: null }
  | { event: null; merge: null; turn: Turn; round: null }
  | { event: null; merge: null; turn: null; round: Round }
);
export type TicketPage = { rows: TicketRow[] }; // The oldest first.

// --- One thread

// What is between the round brackets of a Markdown link: where it leads, which can have brackets of its own or be in angle ones, and its title in quotes.
// It has one capture group, which those who build a pattern with it read by its position and give to `addressIn`. `LINK` in the page's numbers.ts has the
// title once more, for one that was cut off.
export const LINK_TO = String.raw`\s*([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*`;
// How many signs the words of a link can have on the page, or a text with many brackets that nothing closes would be read to its end for each of them.
export const MOST_WORDS = 1000;
// The address without the angle brackets around it.
export const addressIn = (to: string) => to.replace(/^<(.+)>$/, "$1");
export type Icon = "command" | "read" | "edit" | "web" | "search" | "browser" | "device" | "t3" | "pull" | "tool" | "mixed" | "thought" | "agent" | "list" | "question" | "alert" | "check";
// `isWords`: the label is words, and not a command, a file or what was searched for.
export type Step = { id: string; at: string; label: string; isWords: boolean; icon: Icon; failed: boolean; running: boolean; opens: boolean };
export type Subagent = { id: string; title: string; status: string; thread: string | null; startedAt: string | null; endedAt: string | null };
// `thought` is one line of it without Markdown but for its links, as `[words](address)`: the address can say what a number in the words is of.
// `pictures` has the id under which each picture the text names is served. One that is `held` has not reached the agent, and goes with the next message.
export type Row = { id: string; at: string; in: string | null } & (
  | { kind: "message"; from: "user" | "agent"; by: string | null; text: string; pictures: Record<string, string>; attached: { id: string; name: string }[]; last: boolean; held: boolean }
  | { kind: "fold"; label: string }
  | { kind: "group"; label: string; isWords: boolean; icon: Icon; failed: boolean; live: boolean; thought: string; steps: Step[] }
  | { kind: "step"; step: Step }
  | { kind: "agents"; agents: Subagent[] }
  | { kind: "mark"; label: string }
  | { kind: "failure"; label: string; text: string; mild: boolean }
  | { kind: "working" }
  | { kind: "thinking" }
);
export type Part = { name: string; kind: "code" | "diff" | "words" | "picture"; text: string; pictures?: Record<string, string> };
// What a thread's agent asks, which can have several parts that are answered at once. `takesWords`: also something else than an option answers it.
// `least` and `most` are how many options can be picked where `several` can. `required` is null where the agent did not say.
export type QuestionPart = {
  id: string; header: string; text: string; options: { value: string; label: string; description: string }[];
  several: boolean; least: number; most: number | null; takesWords: boolean; required: boolean | null; initial: string;
};
export type ThreadQuestion = { id: string; parts: QuestionPart[] };
// What the owner has picked and written for one part so far.
export type AnswerDraft = { picked: string[]; words: string };
export type PartAnswer = string | string[];
// What that comes to, or null while it is no answer yet. Words beside an option go along with its label, since the agent gets either an option or words.
export const answerTo = ({ options, several, least, most, takesWords, required }: QuestionPart, { picked, words }: AnswerDraft): { is: PartAnswer } | "skipped" | null => {
  const chosen = options.filter((option) => picked.includes(option.value));
  const said = takesWords ? words.trim() : "";
  if (said !== "") return { is: chosen.length > 0 ? `${chosen.map((option) => option.label).join(", ")}: ${said}` : said };
  if (chosen.length > 0) {
    if (!several) return { is: chosen[0]!.value };
    return chosen.length >= least && (most === null || chosen.length <= most) ? { is: chosen.map((option) => option.value) } : null;
  }
  if (required === false) return several ? { is: [] } : options.length === 0 ? { is: "" } : "skipped";
  return several && !takesWords && required === null ? { is: [] } : null; // None of them, which nothing else could say.
};
// A thread's rows, without what its steps put out: `/api/step` gives that for one. Only of a thread that belongs to the board.
// `run` is the one that goes on and can be stopped. `question` is the oldest open one, or null where only T3 Code can take what it is `asking` for.
export type Thread = { title: string; model: string | null; running: boolean; asking: boolean; run: string | null; question: ThreadQuestion | null; rows: Row[] };
export type StepParts = { parts: Part[] };

// --- How much of Claude's limits is used

// `used` is in percent, and `minutes` is how long the window lasts, up to `resetsAt`.
export type UsageWindow = { used: number; resetsAt: string; minutes: number };
// The week for all models and the one for Fable, each null where it is not known. `checkedAt`: when the runner itself heard of them.
export type Usage = { checkedAt: string; week: UsageWindow | null; fable: UsageWindow | null };

// --- All of it at once

export type State = {
  page: string[]; // The names of the page's files, which tell a page or an app that it is no longer the newest, as `apps` does.
  apps: { mac: number | null; ios: number | null };
  preview: boolean; environmentId: string;
  problem: string | null; runnerProblem: string | null; projectsProblem: string | null; // Why GitHub, the runner or the projects cannot be read.
  workspaces: ShownWorkspace[];
  // Of the specs that go on, or of the one that was asked for, with the few posts of others that these name.
  posts: ShownPost[]; replies: Reply[];
  saidAt: Record<string, string[]>; // When each post of a spec that is over was made, by the spec's key.
  specs: ShownSpec[]; past: ShownSpec[];
  messages: Message[]; // Those that the runner does not have yet, the oldest first.
  projects: ShownProject[]; // All of them, also those without a spec and those that are gone, which `specs` and `past` do not have.
};
