import { useSyncExternalStore } from "react"

export const TABS = ["chat", "tickets", "timeline", "artifacts", "thread", "notes"] as const
export type Tab = (typeof TABS)[number]
export type Route = { spec: string | null; tab: Tab; ticket: string | null; pull: boolean }

const isTab = (part: string | undefined): part is Tab => TABS.includes(part as Tab)
const decode = (part: string) => { try { return decodeURIComponent(part) } catch { return part } }
// What tabs were called before.
const RENAMED: Record<string, Tab> = { activity: "timeline", messages: "chat" }
const renamed = (part: string, index: number) => (index === 1 && Object.hasOwn(RENAMED, part) ? RENAMED[part]! : part)

// In place of a ticket: the spec itself.
export const SPEC = "spec"

const partsOf = (hash: string) => hash.replace(/\?.*$/, "").replace(/^#\/?/, "").split("/").filter(Boolean).map(decode)
// `spec` is a spec's key, or the id of a project that no workflow builds, whose tab `projectTabIn` gives.
// #/<spec>[/<tab>[/<ticket>[/pull]]][?thread=<thread>]
export const parseRoute = (hash: string): Route => {
  const [first, ...rest] = partsOf(hash).map(renamed)
  // The last two were pages of every spec before.
  if (first === undefined || first === "messages" || first === "feed") return { spec: null, tab: "chat", ticket: null, pull: false }
  // Addresses from before the tabs have a ticket right after the spec.
  const tab = isTab(rest[0]) ? rest[0] : rest.length > 0 ? "tickets" : "chat"
  const [ticket = null, view] = isTab(rest[0]) ? rest.slice(1) : rest
  return { spec: first, tab, ticket, pull: view === "pull" }
}
export const hrefTo = (spec: string, tab: Tab = "chat", ticket?: string | null, pull = false) =>
  `#/${[spec, ...(tab === "chat" && !ticket ? [] : [tab]), ...(ticket ? [ticket] : []), ...(ticket && pull ? ["pull"] : [])].map(encodeURIComponent).join("/")}`

// The tabs of a project that no workflow builds: #/<project>[/notes]
export const PROJECT_TABS = ["thread", "notes"] as const satisfies Tab[]
export type ProjectTab = (typeof PROJECT_TABS)[number]
export const projectHref = (project: string, tab: ProjectTab = "thread") => `#/${encodeURIComponent(project)}${tab === "thread" ? "" : `/${tab}`}`
export const projectTabIn = (hash: string): ProjectTab => PROJECT_TABS.find((tab) => tab === partsOf(hash)[1]) ?? "thread"

// Going between tabs, or back out of a ticket opened by its address, leaves no step for the back gesture to undo.
export const replaceWith = (hash: string) => location.replace(hash)

const subscribe = (changed: () => void) => {
  addEventListener("hashchange", changed)
  return () => removeEventListener("hashchange", changed)
}
export const useRoute = () => parseRoute(useSyncExternalStore(subscribe, () => location.hash))
export const useProjectTab = () => projectTabIn(useSyncExternalStore(subscribe, () => location.hash))

// --- The thread that is read over the page, whatever that shows. Each one opened is a step for the back gesture to undo, and
// `threads` in the history's state counts those steps.
export const threadIn = (hash: string): string | null => new URLSearchParams(/\?(.*)$/.exec(hash)?.[1] ?? "").get("thread") || null
const withoutThread = (hash: string) => hash.replace(/\?.*$/, "") || "#/"
export const threadHref = (thread: string, hash = location.hash) => `${withoutThread(hash)}?${new URLSearchParams({ thread })}`
const threadsOpened = () => ((history.state as { threads?: number } | null)?.threads ?? 0)
const changed = () => dispatchEvent(new Event("hashchange")) // The history's own functions do not say it.
// The same page under its newer address, with the thread that is read over it.
export const renameTo = (hash: string) => {
  const thread = threadIn(location.hash)
  history.replaceState(history.state, "", thread === null ? hash : threadHref(thread, hash))
  changed()
}
export const openThread = (thread: string) => {
  // Not by going there, which would close what is opened below (`useOpened`).
  history.pushState({ ...(history.state as object | null), threads: threadsOpened() + 1 }, "", threadHref(thread))
  changed()
}
const dropThread = () => { history.replaceState(null, "", withoutThread(location.hash)); changed() }
export const closeThread = ({ all }: { all: boolean }) => {
  const steps = threadsOpened()
  if (steps === 0) return dropThread() // It was opened by its address.
  if (all) addEventListener("popstate", () => { if (threadIn(location.hash)) dropThread() }, { once: true })
  history.go(all ? -steps : -1)
}
// Goes from a thread to what it is about, which closes back to the thread. By going there, so that what was opened below the thread closes.
export const goFromThread = (hash: string) => { location.hash = hash; history.replaceState({ fromThread: true }, "") }
export const isFromThread = () => (history.state as { fromThread?: boolean } | null)?.fromThread === true
export const hasThreadBelow = () => threadsOpened() > 1
export const useThreadRoute = () => threadIn(useSyncExternalStore(subscribe, () => location.hash))
