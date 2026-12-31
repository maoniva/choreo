import { ChevronRightIcon, CircleHelpIcon, FolderIcon } from "lucide-react"
import { useRef, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { SidebarGroupLabel, SidebarMenu } from "@/components/ui/sidebar"
import { useStored } from "@/lib/stored"
import { cn } from "@/lib/utils"
import { foldKey } from "@/lib/workspace"
import type { ShownWorkspace } from "../../../src/shared.ts"

// A project in the sidebar. `at` is when something last happened in it or, of one that is done, when that was.
export type Entry = { workspace: string; is: "needs" | "finished" | "going" | "rest" | "done"; at: string; isNew: boolean; item: ReactNode }

const ORDER = { needs: 0, finished: 1, going: 2, rest: 3, done: 4 }
const inOrder = (a: Entry, b: Entry) => ORDER[a.is] - ORDER[b.is] || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)
const LINE = "border-sidebar-foreground/15"
const LABEL = "w-full gap-1.5 rounded-none px-4 focus-visible:ring-inset"

// The projects of a workspace under its heading, which stays at the top while they scroll by, and those that are done folded below them.
export function WorkspaceFold({ workspace: { id, name }, entries }: { workspace: ShownWorkspace; entries: Entry[] }) {
  const group = useRef<HTMLElement>(null)
  const [kept, keep] = useStored(foldKey(id))
  const [keptDone, keepDone] = useStored(`${foldKey(id)} done`)
  const isOpen = kept !== "folded", isDoneOpen = keptDone === "open"
  const sorted = entries.toSorted(inOrder)
  const own = sorted.filter((each) => each.is !== "done"), done = sorted.filter((each) => each.is === "done")
  const needs = own.filter((each) => each.is === "needs").length, isNew = newIn(entries)
  const turn = (to: boolean) => {
    // Folded from far down in it, its heading would else be scrolled away.
    const scroller = group.current?.closest("[data-slot=sidebar-content]")
    if (!to && scroller) scroller.scrollTop -= Math.max(0, scroller.getBoundingClientRect().top - group.current!.getBoundingClientRect().top)
    keep(to ? "" : "folded")
  }
  return (
    <Collapsible open={isOpen} onOpenChange={turn} render={<section ref={group} aria-label={name} />} className="shrink-0">
      <h2 className="sticky top-0 z-10">
        <SidebarGroupLabel className={cn(LABEL, LINE, "h-10 border-b bg-[light-dark(oklch(0.94_0_0),oklch(0.24_0_0))] max-md:h-12")} render={<CollapsibleTrigger />}>
          <FolderIcon /><span className="truncate text-sm font-semibold text-sidebar-foreground">{name}</span>
          <span aria-hidden className="font-normal tabular-nums">{own.length}</span>
          <span className="sr-only">{[`${own.length} not done`, needs > 0 && `${needs} need${needs === 1 ? "s" : ""} you`, isNew > 0 && `${isNew} new`].filter(Boolean).join(", ")}</span>
          <span className="ml-auto" />
          {needs > 0 && <span aria-hidden className="flex items-center gap-0.5 font-medium text-destructive tabular-nums"><CircleHelpIcon className="size-3.5" />{needs}</span>}
          <New count={isNew} /><Chevron isOpen={isOpen} />
        </SidebarGroupLabel>
      </h2>
      <CollapsibleContent className={cn(LINE, "border-b")}>
        <Rows of={own} />
        {done.length > 0 && (
          <Collapsible open={isDoneOpen} onOpenChange={(to) => keepDone(to ? "open" : "")} className={cn(own.length > 0 && [LINE, "border-t"])}>
            <SidebarGroupLabel className={cn(LABEL, "h-10 hover:bg-sidebar-accent max-md:h-11")} render={<CollapsibleTrigger />}>
              Done ({done.length}){newIn(done) > 0 && <span className="sr-only">{newIn(done)} new</span>}<span className="ml-auto" /><New count={newIn(done)} /><Chevron isOpen={isDoneOpen} />
            </SidebarGroupLabel>
            <CollapsibleContent className={cn(LINE, "border-t")}><Rows of={done} /></CollapsibleContent>
          </Collapsible>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

const newIn = (entries: Entry[]) => entries.filter((each) => each.isNew).length
// Both are only to be seen: the words beside them say the same.
const New = ({ count }: { count: number }) => count > 0 && <Badge aria-hidden className="h-5 min-w-5 bg-blue-600 px-1.5 text-white tabular-nums">{count}</Badge>
const Chevron = ({ isOpen }: { isOpen: boolean }) => <ChevronRightIcon className={cn("transition-transform motion-reduce:transition-none", isOpen && "rotate-90")} />

const Rows = ({ of }: { of: Entry[] }) => of.length > 0 && <SidebarMenu className="gap-0 divide-y divide-sidebar-foreground/15">{of.map(({ item }) => item)}</SidebarMenu>
