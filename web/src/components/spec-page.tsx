import { useCallback, useEffect, useLayoutEffect, useRef } from "react"
import { ArtifactsTab } from "@/components/artifacts-tab"
import { Conversation } from "@/components/conversation"
import { Dock, useHasDock } from "@/components/dock"
import { LeadThread } from "@/components/lead-thread"
import { Age } from "@/components/links"
import { ChatCount } from "@/components/needs"
import { Notes } from "@/components/notes"
import { Pane } from "@/components/pane"
import { StageCounts } from "@/components/stage-bar"
import { TabRow } from "@/components/tab-row"
import { Tickets } from "@/components/tickets"
import { Timeline } from "@/components/timeline"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { projectOf, useLive, type Project, type Spec } from "@/lib/live"
import { hrefTo, replaceWith, SPEC, TABS, type Route, type Tab } from "@/lib/route"
import { innerScroller, useFits, useSummary } from "@/lib/screen"
import { cn } from "@/lib/utils"
import { EdgeBar, TicketsCount } from "@/prototype/progress"
import { useVariant } from "@/prototype/variants"

const BOARD_WIDTH = 1000 // Five columns of tickets that can still be read.
const wide = "mx-auto flex max-w-4xl flex-col pb-[calc(env(safe-area-inset-bottom)+2.5rem)] sm:gap-1 sm:px-4 sm:pt-3"

type Props = { spec: Spec; route: Route; small: boolean; setSmall: (to: boolean) => void }

// Thread and Notes are of the spec's project, which has its own row. That is missing only where the file of the projects cannot be read.
function OfProject({ spec, show }: { spec: Spec; show: (project: Project) => React.ReactNode }) {
  const { state } = useLive()
  const project = projectOf(state, spec.key)
  return project ? show(project) : <Empty><EmptyHeader><EmptyTitle>This cannot be shown</EmptyTitle><EmptyDescription>{state.projectsProblem ?? "Choreo does not know this project yet"}.</EmptyDescription></EmptyHeader></Empty>
}
const threadOf = (spec: Spec) => <OfProject spec={spec} show={(project) => <LeadThread key={project.id} project={project} />} />
const notesOf = (spec: Spec) => <OfProject spec={spec} show={(project) => <Notes key={project.id} project={project.id} />} />

export function SpecPage(props: Props) {
  return useHasDock() ? <DockedPage {...props} /> : <TabbedPage {...props} />
}

function DockedPage({ spec, route, setSmall }: Props) {
  const bar = useVariant("bar")
  useEffect(() => setSmall(false), [setSmall])
  const show = useCallback((tab: Tab) => {
    switch (tab) {
      case "chat": return <Conversation spec={spec} />
      case "tickets": return <TicketsPanel spec={spec} />
      case "timeline": return <Timeline spec={spec} />
      case "artifacts": return <div className="mx-auto flex w-full max-w-4xl flex-col px-4 pt-3 pb-10"><ArtifactsTab spec={spec} /></div>
      case "thread": return threadOf(spec)
      case "notes": return notesOf(spec)
    }
  }, [spec])
  return (
    <div className="flex h-[calc(100svh-var(--header))] flex-none flex-col">
      <div className="shrink-0"><Summary spec={spec} tab={route.tab} /></div>
      {bar === "b" && spec.tickets.length > 0 && <EdgeBar spec={spec} className="shrink-0" />}
      <Dock tabs={TABS} tab={route.tab} hrefOf={(tab) => hrefTo(spec.key, tab)} kept="layout" show={show} count={<ChatCount spec={spec} />} landed={<TicketsCount spec={spec} />} />
      <OpenTicket spec={spec} route={route} docked />
    </div>
  )
}

function TicketsPanel({ spec }: { spec: Spec }) {
  const room = useRef<HTMLDivElement>(null)
  const board = useFits(room, BOARD_WIDTH)
  // The board takes the room there is, so its columns scroll and the panel does not.
  const still = board && spec.tickets.length > 0
  return <div ref={room} className={cn("flex flex-col", still ? "min-h-0 flex-1" : "gap-1 px-4 pt-3 pb-10")}><Tickets spec={spec} board={board} /></div>
}

function Summary({ spec, tab }: { spec: Spec; tab: Tab }) {
  const bar = useVariant("bar")
  // A: the counts under the title. B: right on the bar, beside the title where there is room. C: no counts, which the header has.
  return (
    <div className={cn("flex gap-x-6 gap-y-2 px-4 pt-3", bar === "a" ? "flex-col pb-1" : bar === "b" ? "flex-col pb-2 md:flex-row md:items-end md:justify-between" : "items-baseline justify-between pb-1")}>
      <h1 className="min-w-0 font-heading text-lg leading-snug font-semibold text-balance wrap-anywhere">{spec.url ? <a className="underline-offset-4 hover:underline" href={hrefTo(spec.key, tab, SPEC)}>{spec.title}</a> : spec.title}</h1>
      {bar === "c" ? <span className="shrink-0 text-xs text-muted-foreground"><Age since={spec.startedAt} /></span> : <div className="flex shrink-0 gap-3 text-xs text-muted-foreground">
        <p className="flex flex-1 flex-wrap gap-x-3">{spec.url && <span>{spec.label}</span>}<StageCounts spec={spec} /></p>
        <Age since={spec.startedAt} />
      </div>}
    </div>
  )
}

// The ticket, or the spec itself, that the address names after the tab.
function OpenTicket({ spec, route, docked = false }: { spec: Spec; route: Route; docked?: boolean }) {
  // The back gesture closes a ticket, so closing it otherwise goes back too. In the dock it may come from a tab beside its own.
  const before = useRef(route)
  const canGoBack = useRef(false)
  useEffect(() => { canGoBack.current = route.ticket !== null && before.current.ticket === null && (docked || before.current.tab === route.tab); before.current = route }, [route.ticket, route.tab, docked])
  const closeTicket = () => { if (canGoBack.current) history.back(); else replaceWith(hrefTo(spec.key, route.tab)) }
  const ticket = spec.tickets.find((each) => each.id === route.ticket) ?? null
  const subject = ticket || (route.ticket === SPEC && spec.url) ? { ticket, event: null, view: route.pull ? "pull" as const : "issue" as const } : null
  return <Pane spec={spec} subject={subject} onClose={closeTicket} />
}

function TabbedPage({ spec, route, setSmall }: Props) {
  const bar = useVariant("bar")
  // Once its title and counts are scrolled away, only a small version stays.
  const summary = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // It can be scrolled away to the pixel, and what only touches the edge would still count as seen: hence one more.
    const above = parseFloat(getComputedStyle(tabs.current!).top) + 1
    const seen = new IntersectionObserver(([entry]) => setSmall(!entry!.isIntersecting), { root: innerScroller(), rootMargin: `-${above}px 0px 0px 0px` })
    seen.observe(summary.current!)
    return () => seen.disconnect()
  }, [setSmall])
  const page = useRef<HTMLDivElement>(null)
  const board = useFits(page, BOARD_WIDTH)
  const { fills, pinned, press } = useSummary(summary, route.tab, board)
  // What sticks at the top, for what sticks below it, as the toolbar of the notes does.
  useLayoutEffect(() => {
    const measure = () => page.current!.style.setProperty("--stuck", `${tabs.current!.offsetHeight + (pinned ? summary.current!.offsetHeight : 0)}px`)
    const resized = new ResizeObserver(measure)
    for (const each of [tabs, summary]) resized.observe(each.current!)
    measure()
    return () => resized.disconnect()
  }, [pinned])
  // The board takes what the screen has left, so its columns scroll and the page does not.
  const still = board && route.tab === "tickets" && spec.tickets.length > 0
  const panel = fills && !board ? "min-h-[calc(100lvh-var(--header)-2.5rem-1px)]" : ""
  return (
    <Tabs ref={page} value={route.tab} onValueChange={(to) => replaceWith(hrefTo(spec.key, to as Tab))} className={cn("gap-0", still ? "h-[calc(100svh-var(--header))] flex-none" : "flex-1", pinned && "[--pinned:6rem]")}>
      <div className={pinned ? "sticky top-(--top) z-10 shrink-0" : "contents"}>
      <div ref={summary} className="relative z-10 shrink-0 bg-background"><Summary spec={spec} tab={route.tab} /></div>
      <div ref={tabs} className="sticky top-(--top) z-10 shrink-0 border-b bg-background">
        {bar === "b" && spec.tickets.length > 0 && <EdgeBar spec={spec} className="absolute inset-x-0 top-0" />}
        <TabRow tabs={TABS} open={route.tab} onPress={press} count={<ChatCount spec={spec} />} landed={<TicketsCount spec={spec} />} className="justify-between gap-5 sm:justify-start sm:gap-7" />
      </div>
      </div>
      <TabsContent data-panel="chat" value="chat" className={cn("flex flex-col", panel)}><Conversation spec={spec} /></TabsContent>
      <TabsContent data-panel="tickets" value="tickets" className={cn(still ? "min-h-0" : "flex-none", panel)}><div className={cn(wide, "max-w-none", still && "h-full pb-0 sm:gap-0 sm:px-0 sm:pt-0")}><Tickets spec={spec} board={board} /></div></TabsContent>
      <TabsContent data-panel="artifacts" value="artifacts" className={cn("flex-none", panel)}><div className={wide}><ArtifactsTab spec={spec} /></div></TabsContent>
      <TabsContent data-panel="timeline" value="timeline" className={cn("flex flex-col", panel)}><Timeline spec={spec} /></TabsContent>
      <TabsContent data-panel="thread" value="thread" className={cn("flex flex-col", panel)}>{threadOf(spec)}</TabsContent>
      <TabsContent data-panel="notes" value="notes" className={cn("flex flex-col", panel)}>{notesOf(spec)}</TabsContent>
      <OpenTicket spec={spec} route={route} />
    </Tabs>
  )
}
