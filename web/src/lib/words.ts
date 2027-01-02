import type { AgentState, FinalStep, Round, RoundAgent, TicketRow } from "../../../src/shared.ts"
import type { Agent, Merge, Project, Spec, Stage, Ticket } from "./live"

export const STAGES: Record<Stage, string> = {
  blocked: "Blocked", queued: "Queued", building: "Building", review: "Review", fixing: "Fixing", checks: "Checks", merging: "Merging", landed: "Landed",
}

// The columns of the board and the sections of the list. A group has the colour and the icon of its stage `as`.
export type StageGroup = { name: string; as: Stage; stages: Stage[] }
export const STAGE_GROUPS: StageGroup[] = [
  { name: "Waiting", as: "queued", stages: ["queued", "blocked"] },
  { name: "Building", as: "building", stages: ["building"] },
  { name: "Review", as: "review", stages: ["review", "fixing"] },
  { name: "Merging", as: "merging", stages: ["checks", "merging"] },
  { name: "Landed", as: "landed", stages: ["landed"] },
]
const lastEnd = (ticket: Ticket) => ticket.agents.reduce((last, { endedAt }) => (endedAt && endedAt > last ? endedAt : last), "")
// What waits for others comes after what can start, and what landed last comes first.
export const ticketsIn = (spec: Pick<Spec, "tickets">, { as, stages }: StageGroup): Ticket[] => {
  const tickets = spec.tickets.filter((ticket) => stages.includes(ticket.stage))
  if (as === "queued") return tickets.toSorted((a, b) => stages.indexOf(a.stage) - stages.indexOf(b.stage))
  return as === "landed" ? tickets.toReversed().sort((a, b) => lastEnd(b).localeCompare(lastEnd(a))) : tickets
}
// The stage itself, with what its note adds: "Fixes 1", "Blocked · Waits for #12".
export const stageText = ({ stage, note }: Pick<Ticket, "stage" | "note">) => (note.toLowerCase().includes(stage) || note.startsWith("Fixes ") ? note : [STAGES[stage], note].filter(Boolean).join(" · "))

export const age = (since: string, now: number) => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000))
  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes}m`
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h ${minutes < 600 && minutes % 60 ? `${minutes % 60}m` : ""}`.trim()
  return `${Math.floor(minutes / 1440)}d`
}
export const lasting = ({ from, to }: { from: string; to: string }) => age(from, Date.parse(to)).replace("now", "under 1m")
// To the second, for what is often short: "41s", "4m 10s", "1h 5m".
export const took = ({ from, to }: { from: string; to: string }) => {
  const all = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))
  const [big, small, units] = all < 3600 ? [Math.floor(all / 60), all % 60, "ms"] : [Math.floor(all / 3600), Math.floor((all % 3600) / 60), "hm"]
  return [big && `${big}${units[0]}`, (small || !big) && `${small}${units[1]}`].filter(Boolean).join(" ")
}
export const ago = (since: string, now: number) => (age(since, now) === "now" ? "just now" : `${age(since, now)} ago`)
export const clock = (time: string) => new Date(time).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
// With its "am" or "pm" by itself, in small letters, where the reader's clock has one behind it.
export const clockParts = (at: string) => {
  const [, time = "", half = ""] = /^(.*?)(?:\s*([ap]\.?\s?m\.?))?$/i.exec(clock(at)) ?? []
  return { time, half: half.replaceAll(/[.\s]/g, "").toLowerCase() }
}
// How long a video is, as "1:05".
export const playingTime = (seconds: number) => { const all = Math.round(seconds); return `${Math.floor(all / 60)}:${String(all % 60).padStart(2, "0")}` }
const TODAY = "Today"
export const dayOf = (time: string, now: number) => {
  const day = (at: number) => new Date(at).toDateString()
  const at = Date.parse(time)
  if (day(at) === day(now)) return TODAY
  if (day(at) === day(now - 86_400_000)) return "Yesterday"
  return new Date(at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
}
// Within a sentence.
export const dayAndClock = (time: string, now: number) => { const day = dayOf(time, now); return `${day === TODAY ? "today" : day}, ${clock(time)}` }
export const times = (count: number) => (count === 1 ? "once" : `${count} times`)
export const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`
const capital = (word: string) => word.replace(/^[a-z]/, (first) => first.toUpperCase())
export const stateOf = (spec: Spec) => (spec.status === "past" ? capital(spec.ended) : spec.status === "stopped" ? "Stopped" : spec.status === "unknown" ? "State not known" : spec.phase || "Running")
// What the agent of a project without a run does.
export const AGENT_STATES: Record<AgentState, string> = { works: "Working", waits: "Waits for you", finished: "Finished" }
// The state of a project without a run, or null while it has no thread and is not done.
export const projectState = (project: Pick<Project, "agent" | "leadThread" | "doneAt">) => (project.doneAt !== null ? "Done" : project.agent ? AGENT_STATES[project.agent] : project.leadThread === null ? null : "State not known")
// Nobody has to give a project a title.
export const titleOf = ({ title }: Pick<Project, "title">) => title || "New project"
export const landedIn = (spec: Spec) => spec.tickets.filter((ticket) => ticket.stage === "landed").length
// What a run is at, or null while it builds its tickets, which the bar beside it says.
export const headerState = (spec: Spec) => (spec.status === "running" && landedIn(spec) < spec.tickets.length ? null : stateOf(spec))
export const checksText = (pr: Ticket["pr"]) => {
  const { passed = 0, failed = 0, pending = 0 } = pr?.info ?? {}
  return [passed && `${passed} passed`, failed && `${failed} failed`, pending && `${pending} running`].filter(Boolean).join(", ")
}

// How a merge went, with what its checks said. `now` is what they say while they run.
export const mergeText = ({ checks, outcome, endedAt }: Merge, now: string) => {
  const names = [...new Set(checks?.failed.filter(Boolean))].join(", ")
  const failed = checks && checks.failed.length > 0 && `failed ${times(checks.failed.length)}${names && ` (${names})`}`
  const said = checks && (checks.passed ? `checks ${failed ? `${failed}, then passed` : "passed"}` : failed ? `checks ${failed}` : endedAt ? "checks not done" : `checks: ${now || "running"}`)
  const ended = { landed: "landed", part: "a part of it landed", stopped: "stopped", waiting: "waits to merge", nothing: "nothing to merge" }
  return [said, outcome && ended[outcome]].filter(Boolean).join(" · ")
}
// "claude-opus-5-6" as "Opus 5.6".
export const modelName = (model: string | null) =>
  model && model.replace(/^claude-/, "").replace(/-(\d+)-(\d+)$/, " $1.$2").replace(/^[a-z]/, (first) => first.toUpperCase())

// Notes of many kinds as how many there are of each, such as "4 fixed, 1 not changed". Any others as their text. A review's
// findings are counted with icons instead.
const COUNTED: Record<string, (count: number) => string> = {
  Fixed: (count) => `${count} fixed`, "Not changed": (count) => `${count} not changed`,
}
export const findingsIn = (notes: { label: string }[]) => ({ blocking: notes.filter(({ label }) => label === "Blocking").length, suggestions: notes.filter(({ label }) => label === "Suggestion").length })
export const inShort = (notes: { label: string; text: string }[], onlyCounts = false) => {
  const counts = Object.entries(COUNTED).flatMap(([label, say]) => { const count = notes.filter((note) => note.label === label).length; return count > 0 ? [say(count)] : [] })
  if (counts.length > 0 || onlyCounts) return counts.join(", ")
  return notes[0] ? `${notes[0].label && `${notes[0].label}: `}${notes[0].text}` : ""
}

// How much a round found, and what was done about it, such as "1 blocking, 2 suggestions · 3 fixed".
export const answersInShort = ({ findings, notes }: Round) => inShort([...findings.flatMap(({ answer }) => (answer ? [{ label: answer.accepted ? "Fixed" : "Not changed", text: "" }] : [])), ...notes], true)
export const roundInShort = (round: Round) => {
  const blocking = round.findings.filter((each) => each.blocking).length, suggestions = round.findings.length - blocking
  return [[blocking > 0 && `${blocking} blocking`, suggestions > 0 && plural(suggestions, "suggestion")].filter(Boolean).join(", "), answersInShort(round)].filter(Boolean).join(" · ")
}
// The same for one agent of it: what a reviewer found, or how much one who fixes has fixed. What is not known is left out.
const findingsOfAgent = ({ isFixer, found, fixed }: RoundAgent) => {
  if (found === null || (isFixer && found === 0)) return ""
  if (found === 0) return "no findings"
  return fixed === null ? plural(found, "finding") : `${fixed} of ${plural(found, "finding")} fixed`
}
// What a thread does now for its ticket or did last, with its findings in words, or null where none of the ticket's steps are its own.
export const workIn = (rows: TicketRow[], thread: string): { agent: Agent; findings: string } | null => {
  const works = rows.flatMap(({ turn, round }) => (round ? round.agents.map((agent) => ({ agent, findings: findingsOfAgent(agent) })) : turn ? [{ agent: turn.agent, findings: "" }] : []))
  return works.filter(({ agent }) => agent.threadId === thread).reduce<(typeof works)[number] | null>((last, each) => (last && last.agent.startedAt > each.agent.startedAt ? last : each), null)
}
export const isBeingFixed = ({ stage, agents }: Round) => stage === "fixing" && agents.some(({ running }) => running)

const REVIEW = { name: "final review", stage: "review" } as const
// Before them, the review is what comes next.
const FINAL_STEPS: Record<FinalStep, { name: string; stage: Stage }> = { before: REVIEW, review: REVIEW, fixes: { name: "final fixes", stage: "fixing" }, checks: { name: "final checks", stage: "checks" } }
// The parts of the progress bar, from done to waiting: how many tickets each group holds, and the end of the run once all have
// landed, which takes a quarter. `size` is how wide a part is beside the others.
export type BarPart = { stage: Stage; name: string; count: number | null; text: string; size: number; moves: boolean; failed: boolean }
// As the groups, but with the two at the ends changed over.
const BAR_GROUPS = [STAGE_GROUPS.at(-1)!, ...STAGE_GROUPS.slice(1, -1), STAGE_GROUPS[0]!]
export const barOf = (spec: Pick<Spec, "tickets" | "status" | "finalStep" | "paused" | "agents">): BarPart[] => {
  const parts = BAR_GROUPS.flatMap((group): BarPart[] => {
    const count = ticketsIn(spec, group).length, name = group.name.toLowerCase()
    return count > 0 ? [{ stage: group.as, name, count, text: `${count} ${name}`, size: count, moves: false, failed: false }] : []
  })
  const failed = spec.status === "stopped" || spec.paused !== null
  // One that failed before its end has none.
  if (!spec.finalStep || (spec.finalStep === "before" && failed) || parts.length !== 1 || parts[0]!.stage !== "landed") return parts
  return [...parts, { ...FINAL_STEPS[spec.finalStep], count: null, text: FINAL_STEPS[spec.finalStep].name, size: parts[0]!.size / 3, moves: !failed && spec.agents.some(({ running, asking }) => running && !asking), failed }]
}

const QUIET_MS = 20 * 60_000
const CLOUD_QUIET_MS = 2 * 3_600_000
// Why a running agent may need a look, or null.
export const concernOf = (agent: Agent, now: number): string | null => {
  if (!agent.running) return null
  if (agent.asking) return "is waiting for an answer"
  if (agent.cloud) return now - Date.parse(agent.startedAt) > CLOUD_QUIET_MS ? `has been in the cloud for ${age(agent.startedAt, now)}` : null
  return agent.lastActivity && now - Date.parse(agent.lastActivity) > QUIET_MS ? `has been quiet for ${age(agent.lastActivity, now)}` : null
}
