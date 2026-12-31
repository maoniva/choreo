import { useSyncExternalStore } from "react"

// Small values this browser keeps, such as a draft: they outlast a refresh, and iOS closing the tab.
const listeners = new Set<() => void>()
const memory = new Map<string, string>() // Stands in where a private window keeps nothing.

export const read = (key: string) => {
  const own = memory.get(key)
  if (own !== undefined) return own
  try { return localStorage.getItem(key) ?? "" } catch { return "" }
}
export const store = (key: string, value: string) => {
  memory.set(key, value)
  try { if (value === "") localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* Kept until the page closes. */ }
  for (const listener of listeners) listener()
}
// Both do nothing where it holds something else by now. Space around it is nothing else to `drop`.
export const swap = (key: string, from: string, to: string) => { if (read(key) === from) store(key, to) }
export const drop = (key: string, value: string) => { if (read(key).trim() === value.trim()) store(key, "") }
// As a paragraph of its own after what is there.
export const append = (key: string, value: string) => store(key, [read(key).trimEnd(), value].filter(Boolean).join("\n\n"))
export const move = (from: string, to: string) => {
  const value = read(from)
  if (value === "") return
  if (read(to) === "") store(to, value)
  store(from, "")
}
// Another tab can answer the same question. What it keeps of that holds here too, over what was typed here before.
export const ANSWER_KEYS = "answer project " // How their keys start.
if (typeof window !== "undefined") window.addEventListener("storage", ({ key }) => {
  if (!key?.startsWith(ANSWER_KEYS)) return
  memory.delete(key)
  for (const listener of listeners) listener()
})
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
// Several at once, in the order of their keys.
export const useAllStored = (keys: string[]): string[] => JSON.parse(useSyncExternalStore(subscribe, () => JSON.stringify(keys.map(read))))
export function useStored(key: string): [string, (value: string) => void] {
  return [useSyncExternalStore(subscribe, () => read(key)), (value) => store(key, value)]
}
