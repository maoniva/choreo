import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import type { Heard } from "./notes-keeper"
import { grouped, specKeyOf, withOpen, type Groups } from "./posts"
import { isOwners } from "../../../src/shared.ts"
import type { Comments, Details, Notes, SavedNotes, SaveName, State, StepParts, Thread, TicketPage, TimelinePage, Usage } from "../../../src/shared.ts"
export type { Agent, Artifact, Delivery, Icon, Lane, Merge, OpenQuestion, Part, Reply, Row, ShownProject as Project, SpecActivity as Activity, Stage, Step, TicketRow, TimelinePage, TimelineRow, Turn, UsageWindow } from "../../../src/shared.ts"

export type Spec = State["specs"][number]
export type Ticket = Spec["tickets"][number]
export type Post = State["posts"][number]
export type { State, Thread }

const REFRESH_MS = 4000
const THREAD_MS = 2000
const USAGE_MS = 60_000
const CLOCK_MS = 15_000

// A restart or a phone waking up fails a read or two, which the next ones put right.
const GRACE_MS = 10_000
const SLOW_MS = 1000
export const TIMEOUT_MS = 30_000

export type Failure = { path: string; message: string; since: string; lasting: boolean; retry: () => Promise<void> }
class Refused extends Error {}
const refusal = async (response: Response) => new Refused(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? `Choreo is not answering (${response.status}).`)

// What the page shows but cannot bring up to date right now, for the mark in its header.
let behind: ReadonlyMap<string, Failure | "slow"> = new Map()
const listeners = new Set<() => void>()
const mark = (path: string, as: Failure | "slow" | null) => {
  if ((behind.get(path) ?? null) === as) return
  const next = new Map(behind)
  if (as) next.set(path, as); else next.delete(path)
  behind = next
  listeners.forEach((changed) => changed())
}
const subscribeToBehind = (changed: () => void) => { listeners.add(changed); return () => { listeners.delete(changed) } }
export const useBehind = () => [...useSyncExternalStore(subscribeToBehind, () => behind).values()]

// Reads a path now and every few seconds while the page is seen, or only until it was read. What it gives changes only when the answer did.
// `begins` is called as each read begins, and gives what is told its answer, also one that is as before.
// With `unmarked` the mark in the header says nothing of it.
function usePolled<A>(path: string | null, every: number | "once" = REFRESH_MS, { begins, unmarked = false }: { begins?: () => (value: A) => void; unmarked?: boolean } = {}) {
  const [read, setRead] = useState<{ path: string; text: string; value: A } | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [slow, setSlow] = useState(false)
  const newest = useRef(0)
  const reading = useRef(false)
  const done = useRef<string | null>(null)
  const atBegin = useRef(begins)
  useLayoutEffect(() => { atBegin.current = begins })
  const refresh = useCallback(async () => {
    if (path === null) return
    const turn = (newest.current += 1)
    const isNewest = () => turn === newest.current
    reading.current = true
    const heard = atBegin.current?.()
    const patience = setTimeout(() => { if (isNewest()) setSlow(true) }, SLOW_MS)
    try {
      const response = await fetch(path, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!response.ok) throw await refusal(response)
      const text = await response.text()
      const value = JSON.parse(text) as A
      if (!isNewest()) return // One that began later knows more.
      setRead((known) => (known?.path === path && known.text === text ? known : { path, text, value }))
      setFailure(null)
      done.current = path
      heard?.(value)
    } catch (problem) {
      if (!isNewest()) return
      const message = problem instanceof Refused ? problem.message : "Choreo is out of reach."
      setFailure((known) => {
        const since = known?.path === path ? known.since : new Date().toISOString()
        return { path, message, since, lasting: Date.now() - Date.parse(since) >= GRACE_MS, retry: refresh }
      })
    } finally {
      clearTimeout(patience)
      if (isNewest()) { reading.current = false; setSlow(false) }
    }
  }, [path])
  useEffect(() => {
    const look = () => { if (!document.hidden) void refresh() }
    look()
    const timer = setInterval(() => { if (!reading.current && !(every === "once" && done.current === path)) look() }, every === "once" ? REFRESH_MS : every)
    document.addEventListener("visibilitychange", look)
    return () => { newest.current += 1; clearInterval(timer); document.removeEventListener("visibilitychange", look) }
  }, [refresh, path, every])
  const failed = failure?.path === path ? failure : null
  const shown = read !== null
  useEffect(() => { if (path !== null) mark(path, shown && !unmarked ? (failed ?? (slow ? "slow" : null)) : null) }, [path, shown, unmarked, failed, slow])
  useEffect(() => () => { if (path !== null) mark(path, null) }, [path])
  return { value: read?.value ?? null, fresh: read?.path === path, failure: failed, refresh }
}

type Live = { state: State; groups: Groups; refresh: () => Promise<void> }
const LiveContext = createContext<Live | null>(null)
export function LiveProvider({ children, waiting }: { children: ReactNode; waiting: (failure: Failure | null) => ReactNode }) {
  const { value: state, failure, refresh } = usePolled<State>("/api/state")
  const live = useMemo(() => state && { state, groups: grouped(state), refresh }, [state, refresh])
  return live ? <LiveContext value={live}>{children}</LiveContext> : waiting(failure)
}
export function useLive() {
  const live = use(LiveContext)
  if (!live) throw new Error("useLive needs a LiveProvider")
  return live
}

// Those that no workflow builds, the newest first.
export const projectsIn = (state: State) => state.projects.filter((each) => each.spec === null).reverse()

// The one that a spec builds, by the spec's key, which is known before the spec itself is read.
export const projectOf = (state: State, key: string | null) => state.projects.find((each) => each.spec !== null && specKeyOf(each) === key) ?? null

// The spec's own title, and never the owner's in its place. Empty where it is not known.
export const specTitleOf = (state: State, spec: Spec) => { const project = projectOf(state, spec.key); return project ? project.specTitle : spec.title }

// One that a chain has yet to start has nothing to show, except where it is the owner's project, with its thread and notes.
export const hasPage = (state: State, spec: Spec) => { const project = projectOf(state, spec.key); return spec.status !== "next" || !spec.url || (project !== null && isOwners(project)) }

// The key of the spec that a project became, by the project's id, which its address had before. Null for any other.
export const keySince = (state: State, id: string | null) => { const project = state.projects.find((each) => each.id === id); return project ? specKeyOf(project) : null }

// A spec by its key. The state holds past ones without their tickets, so those are read on their own, which can fail by itself.
// `own` is what was read so, which also has its posts.
type Own = { key: string; state: State; refresh: () => Promise<void> }
export function useSpec(key: string | null): { spec: Spec | null; missing: boolean; failure: Failure | null; runnerProblem: string | null; own: Own | null } {
  const { state } = useLive()
  const known = state.specs.find((spec) => spec.key === key) ?? null
  const { value, fresh, failure, refresh } = usePolled<State>(key === null || known ? null : `/api/state?spec=${encodeURIComponent(key)}`)
  const own = useMemo(() => (key !== null && !known && fresh && value ? { key, state: value, refresh } : null), [key, known, fresh, value, refresh])
  if (known) return { spec: known, missing: false, failure: null, runnerProblem: state.runnerProblem, own }
  const past = fresh ? ([...(value?.specs ?? []), ...(value?.past ?? [])][0] ?? null) : null
  return { spec: past, missing: fresh && value !== null && past === null, failure, runnerProblem: (fresh ? value?.runnerProblem : null) ?? state.runnerProblem, own }
}
// Adds what the open spec says of itself to what everything inside takes from `useLive`.
export function OpenSpec({ own, children }: { own: Own | null; children: ReactNode }) {
  const live = useLive()
  const value = useMemo(() => own ? {
    ...live, groups: withOpen(live.groups, own.key, own.state), refresh: async () => { await Promise.all([live.refresh(), own.refresh()]) },
  } : live, [live, own])
  return <LiveContext value={value}>{children}</LiveContext>
}

export const useTicketTimeline = (spec: string, ticket: string) => usePolled<TicketPage>(`/api/ticket?${new URLSearchParams({ spec, ticket })}`)
export const useTimeline = (spec: string, limit: number, lanes: number) => usePolled<TimelinePage>(`/api/timeline?${new URLSearchParams({ spec, limit: String(limit), lanes: String(lanes) })}`)

export function useDetails({ spec, ticket, view }: { spec: string; ticket: string | null; view: "issue" | "pull" }) {
  const { value, fresh, failure } = usePolled<Details>(`/api/details?${new URLSearchParams({ spec, view, ...(ticket ? { ticket } : {}) })}`)
  return { value: fresh ? value : null, failure }
}

export function useComments({ spec, ticket }: { spec: string; ticket: string }) {
  const { value, fresh, failure } = usePolled<Comments>(`/api/comments?${new URLSearchParams({ spec, ticket })}`)
  return { value: fresh ? value : null, failure }
}

export function useThread(thread: string | null, begins?: () => (value: Thread) => void) {
  const { value, fresh, failure, refresh } = usePolled<Thread>(thread === null ? null : `/api/thread?${new URLSearchParams({ thread })}`, THREAD_MS, { begins })
  return { value: fresh ? value : null, failure, refresh }
}
// What a step put in and out, which changes only while it runs.
export function useStep(thread: string, item: string, running: boolean) {
  const { value, fresh, failure } = usePolled<StepParts>(`/api/step?${new URLSearchParams({ thread, item })}`, running ? THREAD_MS : "once")
  return { value: fresh ? value : null, failure }
}

// How much of Claude's limits is used, or null where that is not known. The rest of the page does not notice when it cannot be read.
export function useUsage() {
  const { value, refresh } = usePolled<Usage | null>("/api/usage", USAGE_MS, { unmarked: true })
  useEffect(() => { usageReads.add(refresh); return () => { usageReads.delete(refresh) } }, [refresh])
  return value
}
const usageReads = new Set<() => Promise<void>>()
const USAGE_WAIT_MS = 10_000
// Has it read again now, and not only once the server finds it old. Where that takes too long, the page gets it with a later read.
export async function refreshUsage() {
  await fetch("/api/usage?now", { signal: AbortSignal.timeout(USAGE_WAIT_MS) }).catch(() => {})
  await Promise.all([...usageReads].map((read) => read()))
}

export function useNotesRead(project: string) {
  const { value, fresh, failure } = usePolled<Notes>(`/api/notes?${new URLSearchParams({ project })}`)
  return { value: fresh ? value : null, failure }
}
const KEEPALIVE = 60_000 // The most bytes that a browser still sends for a page that is left, of all requests on their way together. Longer notes, or two saves of long ones, may then wait in this browser until Choreo is opened in it again.
export async function saveNotes(notes: { project: string; save: SaveName } & Notes): Promise<Heard> {
  const body = new TextEncoder().encode(JSON.stringify(notes))
  try {
    const response = await fetch("/api/notes/save", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: body.length < KEEPALIVE, signal: AbortSignal.timeout(TIMEOUT_MS) })
    return response.ok ? ((await response.json()) as SavedNotes) : { problem: (await refusal(response)).message, status: response.status }
  } catch { return { problem: "Choreo is out of reach." } }
}

// Null once it went through, and otherwise what went wrong, in words for the page. `limitMs`: how long an answer is waited for, where others wait for this one.
export async function send(path: "answer" | "answer-posts" | "reply" | "project/add" | "project/rename" | "project/seen" | "project/done" | "project/delete" | "project/message" | "project/message-again" | "project/message-drop" | "project/answer" | "project/stop", body: object, limitMs?: number): Promise<string | null> {
  try {
    const response = await fetch(`/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: limitMs === undefined ? undefined : AbortSignal.timeout(limitMs) })
    if (response.ok) return null
    return ((await response.json().catch(() => ({}))) as { error?: string }).error ?? "It did not go through."
  } catch { return "Choreo is out of reach, so this may not have been sent." }
}

let now = Date.now()
const subscribeToClock = (changed: () => void) => {
  const timer = setInterval(() => { now = Date.now(); changed() }, CLOCK_MS)
  return () => clearInterval(timer)
}
export const useNow = () => useSyncExternalStore(subscribeToClock, () => now)
