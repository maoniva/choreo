// PROTOTYPE: what is picked stays in the address, so that a look can be linked to.
import { useSyncExternalStore } from "react"

const subscribe = (changed: () => void) => { addEventListener("params", changed); addEventListener("popstate", changed); return () => { removeEventListener("params", changed); removeEventListener("popstate", changed) } }
export const setParam = (name: string, value: string) => {
  const all = new URLSearchParams(location.search)
  all.set(name, value)
  history.replaceState(history.state, "", `?${all}${location.hash}`)
  dispatchEvent(new Event("params"))
}
export const useParam = (name: string, usual: string) =>
  [useSyncExternalStore(subscribe, () => new URLSearchParams(location.search).get(name) ?? usual), (value: string) => setParam(name, value)] as const
