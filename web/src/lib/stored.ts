import { useSyncExternalStore } from "react"

// Small values this browser keeps, such as a draft: they outlast a refresh, and iOS closing the tab.
const listeners = new Set<() => void>()
const memory = new Map<string, string>() // Stands in where a private window keeps nothing.

const read = (key: string) => {
  const own = memory.get(key)
  if (own !== undefined) return own
  try { return localStorage.getItem(key) ?? "" } catch { return "" }
}
export const store = (key: string, value: string) => {
  memory.set(key, value)
  try { if (value === "") localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* Kept until the page closes. */ }
  for (const listener of listeners) listener()
}
// Changes it, or empties it, unless it holds something else by now.
export const swap = (key: string, from: string, to: string) => { if (read(key) === from) store(key, to) }
export const drop = (key: string, value: string) => swap(key, value, "")
export const move = (from: string, to: string) => {
  const value = read(from)
  if (value === "") return
  if (read(to) === "") store(to, value)
  store(from, "")
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
// Several at once, in the order of their keys.
export const useAllStored = (keys: string[]): string[] => JSON.parse(useSyncExternalStore(subscribe, () => JSON.stringify(keys.map(read))))
export function useStored(key: string): [string, (value: string) => void] {
  return [useSyncExternalStore(subscribe, () => read(key)), (value) => store(key, value)]
}
