// PROTOTYPE: goes between the looks, light and dark, and a project with tickets and one without.
import { ChevronLeftIcon, ChevronRightIcon, MoonIcon, SunIcon } from "lucide-react"
import { useEffect } from "react"
import { useRoute } from "@/lib/route"
import { useParam } from "./params"

const LOOKS: Record<string, string> = { A: "Finder", B: "Photo wall", C: "Gallery", D: "A × B", now: "The list now" }
const WITH = "#/notebook-940/artifacts", WITHOUT = "#/0123456789abcdef0123456789abcdef/artifacts"

export function PrototypeBar() {
  const [variant, setVariant] = useParam("variant", "A")
  const [theme, setTheme] = useParam("theme", matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
  const { spec } = useRoute()
  const keys = Object.keys(LOOKS)
  const go = (by: number) => setVariant(keys.at((keys.indexOf(variant) + by) % keys.length)!)
  const hasTickets = spec !== WITHOUT.split("/")[1]
  useEffect(() => { if (location.hash === "") location.replace(WITH) }, [])
  const button = "flex h-8 items-center justify-center rounded-full px-2 outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
  return (
    <div role="toolbar" aria-label="Prototype" className="fixed bottom-[max(env(safe-area-inset-bottom),0.75rem)] left-1/2 md:top-1 md:bottom-auto z-40 flex -translate-x-1/2 items-center rounded-full bg-fuchsia-700 p-1 text-xs font-medium whitespace-nowrap text-white shadow-lg">
      <button type="button" aria-label="The look before" className={button} onClick={() => go(-1)}><ChevronLeftIcon className="size-4" /></button>
      <span className="w-24 text-center">{variant === "now" ? LOOKS.now : `${variant} · ${LOOKS[variant]}`}</span>
      <button type="button" aria-label="The next look" className={button} onClick={() => go(1)}><ChevronRightIcon className="size-4" /></button>
      <span className="mx-1 h-4 w-px bg-white/30" />
      <button type="button" className={button} onClick={() => location.replace(hasTickets ? WITHOUT : WITH)}>{hasTickets ? "With tickets" : "No tickets"}</button>
      <button type="button" aria-label={theme === "dark" ? "Light" : "Dark"} className={button} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}</button>
    </div>
  )
}
