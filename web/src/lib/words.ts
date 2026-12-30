import type { Agent, Spec, Stage, Ticket } from "./live"

export const STAGES: Record<Stage, string> = {
  blocked: "Blocked", queued: "Queued", building: "Building", review: "Review", fixing: "Fixing", checks: "Checks", merging: "Merging", landed: "Landed",
}

// The columns of the board and the sections of the list. A group has the colour and the icon of its stage `as`.
export type StageGroup = { name: string; as: Stage; stages: Stage[] }
export const STAGE_GROUPS: StageGroup[] = [
  { name: "To do", as: "queued", stages: ["queued", "blocked"] },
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
export const ago = (since: string, now: number) => (age(since, now) === "now" ? "just now" : `${age(since, now)} ago`)
export const clock = (time: string) => new Date(time).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
export const dayOf = (time: string, now: number) => {
  const day = (at: number) => new Date(at).toDateString()
  const at = Date.parse(time)
  if (day(at) === day(now)) return "Today"
  if (day(at) === day(now - 86_400_000)) return "Yesterday"
  return new Date(at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
}
export const times = (count: number) => (count === 1 ? "once" : `${count} times`)
export const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`
export const stateOf = (spec: Spec) => (spec.status === "past" ? spec.ended : spec.status === "stopped" ? "Stopped" : spec.phase || "Running")
export const landedIn = (spec: Spec) => spec.tickets.filter((ticket) => ticket.stage === "landed").length
// How many tickets landed, and what the run is at unless that is building them.
export const progressOf = (spec: Spec) => {
  const landed = landedIn(spec), all = spec.tickets.length
  return [(spec.status !== "running" || landed === all) && stateOf(spec), all > 0 && `${landed}/${all}`].filter(Boolean).join(" · ")
}
export const checksText = (pr: Ticket["pr"]) => {
  const { passed = 0, failed = 0, pending = 0 } = pr?.info ?? {}
  return [passed && `${passed} passed`, failed && `${failed} failed`, pending && `${pending} running`].filter(Boolean).join(", ")
}

// Notes of many kinds as how many there are of each, such as "1 blocking, 4 suggestions". Any others as their text.
const COUNTED: Record<string, (count: number) => string> = {
  Blocking: (count) => `${count} blocking`, Suggestion: (count) => plural(count, "suggestion"), Fixed: (count) => `${count} fixed`, "Not changed": (count) => `${count} not changed`,
}
export const inShort = (notes: { label: string; text: string }[], onlyCounts = false) => {
  const counts = Object.entries(COUNTED).flatMap(([label, say]) => { const count = notes.filter((note) => note.label === label).length; return count > 0 ? [say(count)] : [] })
  if (counts.length > 0 || onlyCounts) return counts.join(", ")
  return notes[0] ? `${notes[0].label && `${notes[0].label}: `}${notes[0].text}` : ""
}

// The groups that hold tickets, from landed back to what is to do.
export const stageCounts = (spec: Pick<Spec, "tickets">) =>
  STAGE_GROUPS.toReversed().map((group) => ({ stage: group.as, name: group.name, count: ticketsIn(spec, group).length })).filter(({ count }) => count > 0)

const QUIET_MS = 20 * 60_000
const CLOUD_QUIET_MS = 2 * 3_600_000
// Why a running agent may need a look, or null.
export const concernOf = (agent: Agent, now: number): string | null => {
  if (!agent.running) return null
  if (agent.asking) return "is waiting for an answer"
  if (agent.cloud) return now - Date.parse(agent.startedAt) > CLOUD_QUIET_MS ? `has been in the cloud for ${age(agent.startedAt, now)}` : null
  return agent.lastActivity && now - Date.parse(agent.lastActivity) > QUIET_MS ? `has been quiet for ${age(agent.lastActivity, now)}` : null
}
