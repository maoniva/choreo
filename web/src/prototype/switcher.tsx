// PROTOTYPE, throwaway (issue #73). The bar that goes through the variants. ← and → change the list, with Shift the progress bar.
import { ChevronLeftIcon, ChevronRightIcon, MoonIcon, SunIcon, SunMoonIcon } from "lucide-react"
import { useEffect } from "react"
import { BARS, LISTS, step, useVariant } from "./variants"

function Set({ name, set, now, label }: { name: string; set: "list" | "bar"; now: string; label: string }) {
  const button = "flex h-full w-7 shrink-0 items-center justify-center rounded-full hover:bg-white/20 [&>svg]:size-4"
  return (
    <div role="group" aria-label={name} className="flex h-8 min-w-0 flex-1 items-center md:w-52 md:flex-none">
      <button className={button} aria-label={`${name}: the one before`} onClick={() => step(set, -1)}><ChevronLeftIcon /></button>
      <span className="min-w-0 flex-1 text-center leading-tight"><b className="block text-[11px]">{name} {now.toUpperCase()}</b><span className="block truncate text-[10px] opacity-80">{label}</span></span>
      <button className={button} aria-label={`${name}: the next`} onClick={() => step(set, 1)}><ChevronRightIcon /></button>
    </div>
  )
}

export function Switcher() {
  const list = useVariant("list"), bar = useVariant("bar"), theme = useVariant("theme")
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || event.metaKey || event.ctrlKey || event.altKey) return
      if ((event.target as Element).closest?.("input, textarea, [contenteditable], [role=tab], [role=menu], [role=separator]")) return
      step(event.shiftKey ? "bar" : "list", event.key === "ArrowLeft" ? -1 : 1)
    }
    addEventListener("keydown", press)
    return () => removeEventListener("keydown", press)
  }, [])
  const Theme = { auto: SunMoonIcon, light: SunIcon, dark: MoonIcon }[theme]
  return (
    <div data-prototype className="fixed z-40 flex items-center gap-1 bg-fuchsia-800 px-2 text-white select-none max-md:inset-x-0 max-md:bottom-0 max-md:h-(--prototype) max-md:pb-[env(safe-area-inset-bottom)] md:top-1.5 md:right-24 md:h-9 md:rounded-full md:shadow-lg">
      <Set name="List" set="list" now={list} label={LISTS[list]} />
      <i className="h-5 w-px bg-white/30" />
      <Set name="Bar" set="bar" now={bar} label={BARS[bar]} />
      <i className="h-5 w-px bg-white/30" />
      <button className="flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-white/20 [&>svg]:size-4" aria-label={`Theme: ${theme}`} title={`Theme: ${theme}`} onClick={() => step("theme", 1)}><Theme /></button>
    </div>
  )
}
