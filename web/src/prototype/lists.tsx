// PROTOTYPE, throwaway (issue #73). Four ways to group and sort the projects in the sidebar.
import { ArrowUpDownIcon, CheckIcon, ChevronRightIcon, CircleHelpIcon, FolderIcon } from "lucide-react"
import { useRef, useState, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SidebarGroup, SidebarGroupLabel, SidebarMenu } from "@/components/ui/sidebar"
import { useLive, useNow } from "@/lib/live"
import { useStored } from "@/lib/stored"
import { cn } from "@/lib/utils"
import { dayOf } from "@/lib/words"
import { byName } from "@/lib/workspace"

export type Entry = {
  key: string; workspace: string; title: string
  at: string // When something last happened. An agent that works is at it now.
  is: "needs" | "finished" | "going" | "quiet" | "done"
  unread: number
  row: (more: { time?: boolean; dim?: boolean }) => ReactNode
}
const RANK = { needs: 0, finished: 1, going: 2, quiet: 3, done: 4 }
const byTime = (a: Entry, b: Entry) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)
const byNeed = (a: Entry, b: Entry) => RANK[a.is] - RANK[b.is] || byTime(a, b)
const byTitle = (a: Entry, b: Entry) => a.title.localeCompare(b.title)
const isOver = (each: Entry) => each.is === "done"

const Needs = ({ count }: { count: number }) => count > 0 && <span className="flex items-center gap-0.5 text-xs font-medium text-destructive tabular-nums" aria-label={`${count} need you`}><CircleHelpIcon className="size-3.5!" />{count}</span>
const New = ({ count }: { count: number }) => count > 0 && <Badge className="h-5 min-w-5 bg-blue-600 px-1.5 text-white tabular-nums" aria-label={`${count} new`}>{count}</Badge>
const newIn = (entries: Entry[]) => entries.filter((each) => each.unread > 0).length
const Rows = ({ of, time, dim }: { of: Entry[]; time?: boolean; dim?: boolean }) => <SidebarMenu>{of.map((each) => each.row({ time, dim }))}</SidebarMenu>
const Section = ({ name, red, children }: { name: string; red?: boolean; children: ReactNode }) => (
  <SidebarGroup className="py-1"><SidebarGroupLabel className={cn("h-7", red && "text-destructive")}>{name}</SidebarGroupLabel>{children}</SidebarGroup>
)

// What is folded, by this browser.
function Fold({ of, name, open: first, inside }: { of: string; name: ReactNode; open: boolean; inside: ReactNode }) {
  const [kept, keep] = useStored(`prototype fold ${of}`)
  const open = kept === "" ? first : kept === "open"
  return (
    <Collapsible open={open} onOpenChange={(to) => keep(to ? "open" : "shut")}>
      <SidebarGroupLabel className="w-full gap-1.5 hover:bg-sidebar-accent" render={<CollapsibleTrigger />}>{name}<ChevronRightIcon className={cn("transition-transform", open && "rotate-90")} /></SidebarGroupLabel>
      <CollapsibleContent>{inside}</CollapsibleContent>
    </Collapsible>
  )
}
// At the foot of the sidebar, as it is now.
export function DoneFold({ entries }: { entries: Entry[] }) {
  const done = entries.filter(isOver).sort(byTime)
  return done.length > 0 && <Fold of="done" open={false} name={<>Done ({done.length})<span className="ml-auto" /><New count={newIn(done)} /></>} inside={<div className="max-h-[45svh] overflow-y-auto overscroll-contain"><Rows of={done} /></div>} />
}

// A: by what they want of the owner. Each project moves by itself as that changes.
const NEED_NAMES = { needs: "Needs you", finished: "Finished, not seen yet", going: "Going on", quiet: "Quiet" } as const
export function NeedsFirst({ entries }: { entries: Entry[] }) {
  return (Object.keys(NEED_NAMES) as (keyof typeof NEED_NAMES)[]).map((is) => {
    const own = entries.filter((each) => each.is === is).sort(byTime)
    return own.length > 0 && <Section key={is} name={`${NEED_NAMES[is]} (${own.length})`} red={is === "needs"}><Rows of={own} /></Section>
  })
}

// B, chosen: a fold for each workspace, always in the same place, with its own Done. Its heading stays at the top while its projects scroll by.
const LINED = "gap-0 divide-y divide-sidebar-foreground/15 [&_[data-slot=sidebar-menu-button]]:rounded-none [&_[data-slot=sidebar-menu-button]]:px-4 [&_[data-slot=sidebar-menu-button]]:py-3"
const Lined = ({ of, dim }: { of: Entry[]; dim?: boolean }) => <SidebarMenu className={LINED}>{of.map((each) => each.row({ dim }))}</SidebarMenu>
export function ByWorkspace({ entries }: { entries: Entry[] }) {
  const { state } = useLive()
  return state.workspaces.toSorted(byName).map(({ id, name }) => {
    const all = entries.filter((each) => each.workspace === id)
    return all.length > 0 && <WorkspaceFold key={id} id={id} name={name} own={all.filter((each) => !isOver(each)).sort(byNeed)} done={all.filter(isOver).sort(byTime)} />
  })
}
function WorkspaceFold({ id, name, own, done }: { id: string; name: string; own: Entry[]; done: Entry[] }) {
  const group = useRef<HTMLDivElement>(null)
  const [kept, keep] = useStored(`prototype fold ${id}`)
  const [keptDone, keepDone] = useStored(`prototype fold ${id} done`)
  const open = kept !== "shut", doneOpen = keptDone === "open"
  const turn = (to: boolean) => {
    keep(to ? "open" : "shut")
    // Folded from far down in it, its heading would else be scrolled away.
    if (!to) requestAnimationFrame(() => group.current?.scrollIntoView({ block: "nearest" }))
  }
  const label = "w-full gap-1.5 rounded-none px-4 focus-visible:ring-inset"
  return (
    <Collapsible ref={group} open={open} onOpenChange={turn} className="shrink-0">
      <SidebarGroupLabel className={cn(label, "sticky top-0 z-10 h-10 border-b border-sidebar-foreground/15 bg-[light-dark(oklch(0.94_0_0),oklch(0.24_0_0))] max-md:h-12")} render={<CollapsibleTrigger />}>
        <FolderIcon /><span className="truncate text-sm font-semibold text-sidebar-foreground">{name}</span><span className="font-normal tabular-nums">{own.length}</span><span className="ml-auto" />
        <Needs count={own.filter((each) => each.is === "needs").length} /><New count={newIn(own)} /><ChevronRightIcon className={cn("transition-transform", open && "rotate-90")} />
      </SidebarGroupLabel>
      <CollapsibleContent className="border-b border-sidebar-foreground/15">
        <Lined of={own} />
        {done.length > 0 && (
          <Collapsible open={doneOpen} onOpenChange={(to) => keepDone(to ? "open" : "shut")} className={cn(own.length > 0 && "border-t border-sidebar-foreground/15")}>
            <SidebarGroupLabel className={cn(label, "h-10 hover:bg-sidebar-accent")} render={<CollapsibleTrigger />}>Done ({done.length})<span className="ml-auto" /><New count={newIn(done)} /><ChevronRightIcon className={cn("transition-transform", doneOpen && "rotate-90")} /></SidebarGroupLabel>
            <CollapsibleContent className="border-t border-sidebar-foreground/15"><Lined of={done} dim /></CollapsibleContent>
          </Collapsible>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

// C: one list by when something last happened, the done ones in it too, and a row of filters over it.
const FILTERS = { all: "All", needs: "Needs you", unread: "New", done: "Done" } as const
export function ByDay({ entries }: { entries: Entry[] }) {
  const now = useNow()
  const [only, setOnly] = useState<keyof typeof FILTERS>("all")
  const fits = (each: Entry, filter: keyof typeof FILTERS) => filter === "all" || (filter === "unread" ? each.unread > 0 : each.is === filter)
  const shown = entries.filter((each) => fits(each, only)).sort(byTime)
  const days = Map.groupBy(shown, (each) => { const day = dayOf(each.at, now); return day === "Today" || day === "Yesterday" ? day : now - Date.parse(each.at) < 7 * 86_400_000 ? "The last seven days" : "Before that" })
  return (
    <>
      <div className="sticky top-0 z-10 flex shrink-0 gap-1 overflow-x-auto bg-sidebar px-2 py-1.5 [scrollbar-width:none]" role="group" aria-label="Show">
        {(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((each) => (
          <button key={each} aria-pressed={only === each} onClick={() => setOnly(each)} className="h-7 shrink-0 rounded-full border px-2 text-xs font-medium whitespace-nowrap text-muted-foreground aria-pressed:border-transparent aria-pressed:bg-primary aria-pressed:text-primary-foreground max-md:h-9 max-md:px-3.5">
            {FILTERS[each]}{each !== "all" && ` ${entries.filter((entry) => fits(entry, each)).length}`}
          </button>
        ))}
      </div>
      {[...days].map(([day, own]) => <Section key={day} name={day}><SidebarMenu>{own.map((each) => each.row({ time: true, dim: isOver(each) }))}</SidebarMenu></Section>)}
      {shown.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nothing here now.</p>}
    </>
  )
}

// D: one plain list, and a menu that says how it is grouped and sorted, which this browser keeps.
const GROUPS = { none: "Not grouped", need: "By need", workspace: "By workspace" } as const
const SORTS = { need: "What needs you first", time: "Last activity", title: "Title" } as const
const SORT_BY = { need: byNeed, time: byTime, title: byTitle }
export function OwnChoice({ entries }: { entries: Entry[] }) {
  const { state } = useLive()
  const [keptGroup, setGroup] = useStored("prototype group"), [keptSort, setSort] = useStored("prototype sort")
  const group = (Object.hasOwn(GROUPS, keptGroup) ? keptGroup : "none") as keyof typeof GROUPS
  const sort = (Object.hasOwn(SORTS, keptSort) ? keptSort : "need") as keyof typeof SORTS
  const own = entries.filter((each) => !isOver(each)).sort(SORT_BY[sort])
  const groups: [string, Entry[]][] = group === "none" ? [["", own]]
    : group === "workspace" ? state.workspaces.toSorted(byName).map(({ id, name }) => [name, own.filter((each) => each.workspace === id)])
    : (Object.keys(NEED_NAMES) as (keyof typeof NEED_NAMES)[]).map((is) => [NEED_NAMES[is], own.filter((each) => each.is === is)])
  const choices = <K extends string>(name: string, all: Record<K, string>, now: K, set: (to: string) => void) => (
    <DropdownMenuGroup><DropdownMenuLabel>{name}</DropdownMenuLabel>
      {(Object.keys(all) as K[]).map((each) => <DropdownMenuItem key={each} onClick={() => set(each)}>{all[each]}{each === now && <CheckIcon className="ml-auto" />}</DropdownMenuItem>)}
    </DropdownMenuGroup>
  )
  return (
    <>
      <div className="sticky top-0 z-10 bg-sidebar px-2 pt-1">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring">
            <ArrowUpDownIcon className="size-3.5" /><span className="truncate">{group === "none" ? SORTS[sort] : `${GROUPS[group]} · ${SORTS[sort]}`}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-(--anchor-width)">{choices("Group", GROUPS, group, setGroup)}<DropdownMenuSeparator />{choices("Sort", SORTS, sort, setSort)}</DropdownMenuContent>
        </DropdownMenu>
      </div>
      {groups.map(([name, all]) => all.length > 0 && (name === "" ? <SidebarGroup key="all" className="pt-1"><Rows of={all} /></SidebarGroup> : <Section key={name} name={`${name} (${all.length})`}><Rows of={all} /></Section>))}
    </>
  )
}

// Where the round usage meter comes. It is no part of this prototype.
export const MeterRoom = () => (
  <div className="flex h-9 items-center gap-2 px-2 text-xs text-muted-foreground"><i aria-hidden className="size-6 shrink-0 rounded-full border-2 border-dashed border-muted-foreground/50" />Room for the usage meter</div>
)
