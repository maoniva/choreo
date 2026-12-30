import type { Agent, Spec, Stage, Ticket } from "./live"

export const STAGES: Record<Stage, string> = {
  blocked: "Blocked", queued: "Queued", building: "Building", review: "Review", fixing: "Fixing", checks: "Checks", merging: "Merging", landed: "Landed",
}
export const STAGE_ORDER = Object.keys(STAGES) as Stage[]

export const age = (since: string, now: number) => {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000))
  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes}m`
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h ${minutes < 600 && minutes % 60 ? `${minutes % 60}m` : ""}`.trim()
  return `${Math.floor(minutes / 1440)}d`
}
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

// The stages that hold tickets, from landed back to blocked.
export const stageCounts = (spec: Pick<Spec, "tickets">) =>
  STAGE_ORDER.toReversed().map((stage) => ({ stage, name: STAGES[stage], count: spec.tickets.filter((ticket) => ticket.stage === stage).length })).filter(({ count }) => count > 0)

const QUIET_MS = 20 * 60_000
const CLOUD_QUIET_MS = 2 * 3_600_000
// Why a running agent may need a look, or null.
export const concernOf = (agent: Agent, now: number): string | null => {
  if (!agent.running) return null
  if (agent.asking) return "is waiting for an answer"
  if (agent.cloud) return now - Date.parse(agent.startedAt) > CLOUD_QUIET_MS ? `has been in the cloud for ${age(agent.startedAt, now)}` : null
  return agent.lastActivity && now - Date.parse(agent.lastActivity) > QUIET_MS ? `has been quiet for ${age(agent.lastActivity, now)}` : null
}
