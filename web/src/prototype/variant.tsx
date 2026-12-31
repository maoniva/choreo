// PROTOTYPE for issue #70, never to be merged: three ways for the details of a ticket, on the real page, picked with ?variant=.
import { ChevronLeftIcon, ChevronRightIcon, MoonIcon, SunIcon } from "lucide-react"
import { useEffect, useState, useSyncExternalStore } from "react"

export const VARIANTS = {
  A: "Five tabs", B: "Rounds in the timeline", C: "Overview, no tabs", now: "As it is now",
} as const
export type Variant = keyof typeof VARIANTS
const KEYS = Object.keys(VARIANTS) as Variant[]

const read = (): Variant => { const said = new URLSearchParams(location.search).get("variant"); return KEYS.find((key) => key.toLowerCase() === said?.toLowerCase()) ?? "A" }
const listeners = new Set<() => void>()
const change = (name: string, value: string) => {
  const query = new URLSearchParams(location.search)
  query.set(name, value)
  history.replaceState(history.state, "", `?${query}${location.hash}`)
  listeners.forEach((changed) => changed())
}
const subscribe = (changed: () => void) => { listeners.add(changed); return () => { listeners.delete(changed) } }
export const useVariant = () => useSyncExternalStore(subscribe, read)

export const themeAsked = () => new URLSearchParams(location.search).get("theme")
const step = (by: number) => change("variant", KEYS[(KEYS.indexOf(read()) + by + KEYS.length) % KEYS.length]!)

// Also within each sheet, since one that is open takes every press outside it as a wish to close.
export function PrototypeBar({ keys = false }: { keys?: boolean }) {
  const variant = useVariant()
  useEffect(() => {
    if (!keys) return
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || (event.target as Element).closest?.("input, textarea, [contenteditable=true], [role=tab], video")) return
      if (event.key === "ArrowLeft") step(-1)
      if (event.key === "ArrowRight") step(1)
    }
    addEventListener("keydown", press)
    return () => removeEventListener("keydown", press)
  }, [keys])
  const toTheme = () => { const dark = !document.documentElement.classList.contains("dark"); document.documentElement.classList.toggle("dark", dark); change("theme", dark ? "dark" : "light") }
  const button = "flex size-8 items-center justify-center rounded-full outline-none hover:bg-white/15 active:bg-white/25 focus-visible:ring-2 focus-visible:ring-white"
  return (
    <div data-prototype-bar className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+0.5rem)] z-40 flex justify-center select-none">
      <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-fuchsia-800 px-1 py-0.5 text-xs font-medium text-white shadow-lg">
        <button type="button" aria-label="Variant before" className={button} onClick={() => step(-1)}><ChevronLeftIcon className="size-4" /></button>
        <span className="min-w-40 text-center">{variant === "now" ? "" : `${variant} · `}{VARIANTS[variant]}</span>
        <button type="button" aria-label="Next variant" className={button} onClick={() => step(1)}><ChevronRightIcon className="size-4" /></button>
        <button type="button" aria-label="Light or dark" className={button} onClick={toTheme}><SunIcon className="size-4 dark:hidden" /><MoonIcon className="hidden size-4 dark:block" /></button>
      </div>
    </div>
  )
}

// A tab or a page stays open while a thread is read over it, and when the variant changes and comes back.
const kept = new Map<string, unknown>()
export function useKept<Of>(key: string, start: Of) {
  const [value, setValue] = useState<Of>(() => (kept.has(key) ? (kept.get(key) as Of) : start))
  return [value, (to: Of) => { kept.set(key, to); setValue(to) }] as const
}
