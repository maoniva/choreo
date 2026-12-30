import { useSyncExternalStore } from "react"

export const TABS = ["chat", "tickets", "timeline", "artifacts"] as const
export type Tab = (typeof TABS)[number]
export type Route = { spec: string | null; tab: Tab; ticket: string | null; pull: boolean; all: "feed" | "messages" | null }

const isTab = (part: string | undefined): part is Tab => TABS.includes(part as Tab)
const decode = (part: string) => { try { return decodeURIComponent(part) } catch { return part } }
// What tabs were called before.
const RENAMED: Record<string, Tab> = { activity: "timeline", messages: "chat" }
const renamed = (part: string, index: number) => (index === 1 && Object.hasOwn(RENAMED, part) ? RENAMED[part]! : part)

// In place of a ticket: the spec itself.
export const SPEC = "spec"

// #/<spec>[/<tab>[/<ticket>[/pull]]], or #/feed and #/messages for those of every spec.
export const parseRoute = (hash: string): Route => {
  const [first, ...rest] = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decode).map(renamed)
  if (first === undefined) return { spec: null, tab: "chat", ticket: null, pull: false, all: null }
  if (first === "messages" || first === "feed") return { spec: null, tab: "chat", ticket: null, pull: false, all: first }
  // Addresses from before the tabs have a ticket right after the spec.
  const tab = isTab(rest[0]) ? rest[0] : rest.length > 0 ? "tickets" : "chat"
  const [ticket = null, view] = isTab(rest[0]) ? rest.slice(1) : rest
  return { spec: first, tab, ticket, pull: view === "pull", all: null }
}
export const hrefTo = (spec: string, tab: Tab = "chat", ticket?: string | null, pull = false) =>
  `#/${[spec, ...(tab === "chat" && !ticket ? [] : [tab]), ...(ticket ? [ticket] : []), ...(ticket && pull ? ["pull"] : [])].map(encodeURIComponent).join("/")}`

// Going between tabs, or back out of a ticket opened by its address, leaves no step for the back gesture to undo.
export const replaceWith = (hash: string) => location.replace(hash)

const subscribe = (changed: () => void) => {
  addEventListener("hashchange", changed)
  return () => removeEventListener("hashchange", changed)
}
export const useRoute = () => parseRoute(useSyncExternalStore(subscribe, () => location.hash))
