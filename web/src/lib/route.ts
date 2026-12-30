import { useSyncExternalStore } from "react"

export const TABS = ["tickets", "messages", "activity", "artifacts"] as const
export type Tab = (typeof TABS)[number]
export type Route = { spec: string | null; tab: Tab; ticket: string | null; everything: boolean }

const isTab = (part: string | undefined): part is Tab => TABS.includes(part as Tab)
const decode = (part: string) => { try { return decodeURIComponent(part) } catch { return part } }

// #/<spec>[/<tab>][/<ticket>], or #/messages for those of every spec.
export const parseRoute = (hash: string): Route => {
  const [first, ...rest] = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decode)
  if (first === undefined) return { spec: null, tab: "tickets", ticket: null, everything: false }
  if (first === "messages" || first === "feed") return { spec: null, tab: "messages", ticket: null, everything: true }
  const tab = isTab(rest[0]) ? rest[0] : "tickets"
  return { spec: first, tab, ticket: (isTab(rest[0]) ? rest[1] : rest[0]) ?? null, everything: false }
}
export const hrefTo = (spec: string, tab: Tab = "tickets", ticket?: string | null) =>
  `#/${[spec, ...(tab === "tickets" ? [] : [tab]), ...(ticket ? [ticket] : [])].map(encodeURIComponent).join("/")}`

// Going between tabs, or back out of a ticket opened by its address, leaves no step for the back gesture to undo.
export const replaceWith = (hash: string) => location.replace(hash)

const subscribe = (changed: () => void) => {
  addEventListener("hashchange", changed)
  return () => removeEventListener("hashchange", changed)
}
export const useRoute = () => parseRoute(useSyncExternalStore(subscribe, () => location.hash))
