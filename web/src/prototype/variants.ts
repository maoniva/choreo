// PROTOTYPE, throwaway (issue #73). Two sets of variants on the real page, apart from each other in the address: ?list=a|b|c|d&bar=a|b|c, and ?theme=light|dark.
import { useSyncExternalStore } from "react"

export const LISTS = { a: "Needs first", b: "By workspace", c: "By day", d: "Own choice" } as const
export const BARS = { a: "Under the header", b: "On the tabs", c: "In the header" } as const
export const THEMES = { auto: "Auto", light: "Light", dark: "Dark" } as const
const SETS = { list: LISTS, bar: BARS, theme: THEMES }
type Sets = typeof SETS
const CHOSEN = { list: "b", bar: "c", theme: "auto" } // By the owner, so what opens without a choice in the address.

const listeners = new Set<() => void>()
const subscribe = (changed: () => void) => {
  listeners.add(changed); addEventListener("popstate", changed)
  return () => { listeners.delete(changed); removeEventListener("popstate", changed) }
}
export const variantNow = <S extends keyof Sets>(set: S): keyof Sets[S] & string => {
  const asked = new URLSearchParams(location.search).get(set) ?? ""
  return (Object.hasOwn(SETS[set], asked) ? asked : CHOSEN[set]) as keyof Sets[S] & string
}
export const useVariant = <S extends keyof Sets>(set: S) => useSyncExternalStore(subscribe, () => variantNow(set))
export const step = (set: keyof Sets, by: number) => {
  const keys = Object.keys(SETS[set])
  const query = new URLSearchParams(location.search)
  query.set(set, keys.at((keys.indexOf(variantNow(set)) + by) % keys.length)!)
  history.replaceState(history.state, "", `?${query}${location.hash}`)
  listeners.forEach((changed) => changed())
}
export const onVariant = subscribe
