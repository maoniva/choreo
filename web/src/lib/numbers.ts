// PROTOTYPE of issue 71, throwaway. Which variant shows, and what a ticket is called in it.
import { useSyncExternalStore } from "react"
import type { Spec, Ticket } from "./live"

export const VARIANTS = { A: "Icon on the line", B: "Icon in a circle", C: "Number on the line" } as const
export type Variant = keyof typeof VARIANTS

const asked = () => new URLSearchParams(location.search)
const variantIn = (): Variant => { const said = asked().get("variant") ?? ""; return Object.hasOwn(VARIANTS, said) ? said as Variant : "A" }
const listeners = new Set<() => void>()
const subscribe = (changed: () => void) => { listeners.add(changed); return () => { listeners.delete(changed) } }
const tell = () => listeners.forEach((each) => each())
export const useVariant = () => useSyncExternalStore(subscribe, variantIn)
export const setAsked = (name: string, value: string) => {
  const all = asked()
  all.set(name, value)
  history.replaceState(history.state, "", `?${all}${location.hash}`)
  tell()
}

// The tickets of the open spec by id, with the number each got when it first started. One that starts again keeps it.
export type Known = Ticket & { order: number | null }
let known = new Map<string, Known>()
let key = ""
export const learn = (spec: Spec) => {
  key = spec.key
  const order = new Map(spec.tickets.filter((each) => each.firstAt).toSorted((a, b) => a.firstAt!.localeCompare(b.firstAt!)).map((each, index) => [each.id, index + 1]))
  known = new Map(spec.tickets.map((each) => [each.id, { ...each, order: order.get(each.id) ?? null }]))
}
export const knownTicket = (id: string | null | undefined) => (id ? known.get(id) ?? null : null)
export const openKey = () => key
export const LETTERS = ["", "", "b", "c", "d"]
// The short name: 6, or #1203 before it started. In C the second time it is built is 6b.
export const shortName = (id: string, variant: Variant, times = 1) => {
  const ticket = known.get(id)
  if (!ticket) return `#${id}`
  return ticket.order === null ? ticket.label : `${ticket.order}${variant === "C" ? LETTERS[times] ?? "" : ""}`
}
// The numbers of the tracker in a sentence, as the variant calls them.
export const renamed = (text: string, variant: Variant) => text.replace(/#(\d+)\b/g, (whole, id: string) => {
  const ticket = known.get(id)
  if (!ticket || ticket.order === null) return whole
  return variant === "B" ? `${ticket.order} (${whole})` : shortName(id, variant, ticket.runs)
})

// The ticket that is pointed at, by the mouse or a finger, and the one that a press keeps.
type Focus = { over: string | null; kept: string | null; x: number; y: number; tip: boolean }
let focus: Focus = { over: null, kept: null, x: 0, y: 0, tip: false }
export const useFocus = () => useSyncExternalStore(subscribe, () => focus)
export const setFocus = (to: Partial<Focus>) => {
  if (to.over === focus.over && to.over === null && to.kept === undefined) return
  focus = { ...focus, ...to }
  tell()
}
export const keep = (id: string | null) => setFocus({ kept: id === focus.kept ? null : id, over: null, tip: false })
