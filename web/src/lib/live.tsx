import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import type { ActivityPage } from "../../../src/activity.ts"
import type { State } from "../../../src/server.ts"

export type { Activity } from "../../../src/activity.ts"
import type { Details } from "../../../src/details.ts"
export type { Agent, Question, Stage } from "../../../src/model.ts"
export type { Artifact, Delivery, Reply } from "../../../src/store.ts"
export type Spec = State["specs"][number]
export type Ticket = Spec["tickets"][number]
export type Post = State["posts"][number]
export type { State }

const REFRESH_MS = 4000
const CLOCK_MS = 15_000

// Reads a path now and every few seconds while the page is seen. What it gives changes only when the answer did.
function usePolled<A>(path: string | null) {
  const [read, setRead] = useState<{ path: string; text: string; value: A } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const newest = useRef(0)
  const refresh = useCallback(async () => {
    if (path === null) return
    const turn = (newest.current += 1)
    try {
      const response = await fetch(path)
      if (!response.ok) throw new Error(`Choreo could not read T3 Code (${response.status}).`)
      const text = await response.text()
      if (turn !== newest.current) return // One that began later knows more.
      setRead((known) => (known?.path === path && known.text === text ? known : { path, text, value: JSON.parse(text) as A }))
      setError(null)
    } catch (problem) {
      if (turn === newest.current) setError(problem instanceof TypeError ? "Choreo is out of reach. Trying again…" : (problem as Error).message)
    }
  }, [path])
  useEffect(() => {
    const look = () => { if (!document.hidden) void refresh() }
    look()
    const timer = setInterval(look, REFRESH_MS)
    document.addEventListener("visibilitychange", look)
    return () => { newest.current += 1; clearInterval(timer); document.removeEventListener("visibilitychange", look) }
  }, [refresh])
  return { value: read?.value ?? null, fresh: read?.path === path, error, refresh }
}

type Live = { state: State; error: string | null; refresh: () => Promise<void> }
const LiveContext = createContext<Live | null>(null)
export function LiveProvider({ children, waiting }: { children: ReactNode; waiting: (error: string | null) => ReactNode }) {
  const { value: state, error, refresh } = usePolled<State>("/api/state")
  const live = useMemo(() => state && { state, error, refresh }, [state, error, refresh])
  return live ? <LiveContext value={live}>{children}</LiveContext> : waiting(error)
}
export function useLive() {
  const live = use(LiveContext)
  if (!live) throw new Error("useLive needs a LiveProvider")
  return live
}

// A spec by its key. The state holds past ones without their tickets, so those are read on their own.
export function useSpec(key: string | null): { spec: Spec | null; missing: boolean } {
  const { state } = useLive()
  const known = state.specs.find((spec) => spec.key === key) ?? null
  const { value, fresh } = usePolled<State>(key === null || known ? null : `/api/state?spec=${encodeURIComponent(key)}`)
  if (known) return { spec: known, missing: false }
  const past = fresh ? ([...(value?.specs ?? []), ...(value?.past ?? [])][0] ?? null) : null
  return { spec: past, missing: fresh && value !== null && past === null }
}

export const useActivity = (spec: string, ticket: string | null, limit: number) =>
  usePolled<ActivityPage>(`/api/activity?${new URLSearchParams({ spec, limit: String(limit), ...(ticket ? { ticket } : {}) })}`)

export const useDetails = ({ spec, ticket, view }: { spec: string; ticket: string | null; view: "issue" | "pull" }) =>
  usePolled<Details>(`/api/details?${new URLSearchParams({ spec, view, ...(ticket ? { ticket } : {}) })}`)

// Null once it went through, and otherwise what went wrong, in words for the page.
export async function send(path: "answer" | "answer-post" | "reply", body: object): Promise<string | null> {
  try {
    const response = await fetch(`/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    if (response.ok) return null
    return ((await response.json().catch(() => ({}))) as { error?: string }).error ?? "It did not go through."
  } catch { return "Choreo is out of reach. Nothing was sent." }
}

let now = Date.now()
const subscribeToClock = (changed: () => void) => {
  const timer = setInterval(() => { now = Date.now(); changed() }, CLOCK_MS)
  return () => clearInterval(timer)
}
export const useNow = () => useSyncExternalStore(subscribeToClock, () => now)
