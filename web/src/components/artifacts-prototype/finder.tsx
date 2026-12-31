// PROTOTYPE, variant A: as in the Finder. Every artifact is a tile of the same size, whole and with its name below, in groups.
import { LayoutGridIcon, ListIcon } from "lucide-react"
import { useRef } from "react"
import { Age } from "@/components/links"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useNow } from "@/lib/live"
import { cn } from "@/lib/utils"
import { dayOf } from "@/lib/words"
import { KINDS, Name, nameOf, type Entry, type Kind } from "./entries"
import type { Looks } from "./index"
import { useParam } from "./params"
import { Thumb } from "./thumb"
import { view } from "./viewer"

type Group = { name: string; entries: Entry[] }
// In the order in which the first of each comes.
export const inGroups = (entries: Entry[], nameOf: (entry: Entry) => string): Group[] => [...Map.groupBy(entries, nameOf)].map(([name, all]) => ({ name, entries: all }))
export const ticketOf = (tickets: Looks["tickets"]) => (entry: Entry) => (entry.ticket === null ? "The whole spec" : tickets?.get(entry.ticket) ?? entry.label)
export const stuck = "sticky top-[calc(var(--top)+var(--stuck))] z-5 bg-background"

const SIZES: Record<string, string> = { S: "minmax(5.5rem,1fr)", M: "minmax(9.5rem,1fr)", L: "minmax(15rem,1fr)" }

export function Finder({ entries, tickets }: Looks) {
  const now = useNow()
  const box = useRef<HTMLDivElement>(null)
  const [asked, setBy] = useParam("group", tickets ? "ticket" : "day")
  const [size, setSize] = useParam("size", "M")
  const [as, setAs] = useParam("as", "grid")
  const choices = { ...(tickets ? { ticket: "Ticket" } : {}), kind: "Kind", day: "Day", none: "Nothing" } as Record<string, string>
  const by = asked in choices ? asked : "day"
  const groups = by === "none" ? [{ name: "", entries }]
    : by === "kind" ? (Object.keys(KINDS) as Kind[]).map((kind) => ({ name: KINDS[kind].many, entries: entries.filter((each) => each.kind === kind) })).filter((group) => group.entries.length > 0)
    : inGroups(entries, by === "day" ? (entry) => dayOf(entry.at, now) : ticketOf(tickets))
  const order = groups.flatMap((group) => group.entries)
  const open = (entry: Entry) => view(order, entry, ({ id }) => box.current!.querySelector(`[data-entry="${id}"]`))
  const pressed = "aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm dark:aria-pressed:bg-input rounded-md px-2 h-6 text-xs font-medium text-muted-foreground flex items-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
  return (
    <div ref={box} className="flex w-full flex-col px-4 pt-3 pb-20">
      <div className="@container"><div className="flex items-center gap-2 pb-1 text-xs text-muted-foreground">
        <span className="mr-auto tabular-nums">{entries.length}<span className="@max-md:hidden"> artifacts</span></span>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="font-normal" />}>Grouped by <b className="font-medium">{by === "none" ? "nothing" : choices[by]!.toLowerCase()}</b></DropdownMenuTrigger>
          <DropdownMenuContent align="end"><DropdownMenuRadioGroup value={by} onValueChange={(to) => setBy(String(to))}>{Object.entries(choices).map(([key, name]) => <DropdownMenuRadioItem key={key} value={key}>{name}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup></DropdownMenuContent>
        </DropdownMenu>
        {as === "grid" && <div role="group" aria-label="Size" className="flex rounded-lg bg-muted p-0.5">{Object.keys(SIZES).map((each) => <button key={each} type="button" aria-pressed={size === each} onClick={() => setSize(each)} className={pressed}>{each}</button>)}</div>}
        <div role="group" aria-label="Shown as" className="flex rounded-lg bg-muted p-0.5">
          <button type="button" aria-label="Grid" aria-pressed={as === "grid"} onClick={() => setAs("grid")} className={pressed}><LayoutGridIcon className="size-3.5" /></button>
          <button type="button" aria-label="List" aria-pressed={as === "list"} onClick={() => setAs("list")} className={pressed}><ListIcon className="size-3.5" /></button>
        </div>
      </div></div>
      {groups.map(({ name, entries: all }) => (
        <section key={name} aria-label={name || "All"}>
          {name && <h2 className={cn(stuck, "-mx-4 flex gap-2 px-4 py-2 text-sm font-medium")}><span className="truncate">{name}</span><span className="font-normal text-muted-foreground tabular-nums">{all.length}</span></h2>}
          <div className={as === "list" ? "flex flex-col divide-y pb-4" : "grid gap-x-3 gap-y-4 pb-6"} style={as === "list" ? {} : { gridTemplateColumns: `repeat(auto-fill,${SIZES[size] ?? SIZES.M})` }}>
            {all.map((entry) => (
              <button key={entry.id} type="button" data-entry={entry.id} aria-label={`Open ${nameOf(entry)}`} onClick={() => open(entry)} className={cn("group/tile min-w-0 text-left outline-none", as === "list" ? "flex items-center gap-3 py-2" : "flex flex-col gap-1.5")}>
                <span className={cn("relative block shrink-0 overflow-hidden bg-muted/70 transition-colors group-hover/tile:bg-muted group-focus-visible/tile:ring-3 group-focus-visible/tile:ring-ring/50 dark:bg-muted/50", as === "list" ? "size-12 rounded-md" : "aspect-square w-full rounded-xl")}><Thumb entry={entry} whole={as !== "list"} /></span>
                <span className={cn("flex min-w-0 flex-col", as === "list" ? "flex-1 text-sm" : "px-0.5 text-[13px] leading-snug")}>
                  <Name entry={entry} lines={size === "S" && as === "grid" ? "line-clamp-1" : "line-clamp-2"} />
                  {(size !== "S" || as === "list") && <span className="truncate text-xs text-muted-foreground">{as === "list" && `${KINDS[entry.kind].one} · `}{by !== "ticket" && entry.label && `${entry.label} · `}<Age since={entry.at} past /></span>}
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
