import { useEffect, useRef } from "react"
import { ArtifactsTab } from "@/components/artifacts-tab"
import { Conversation } from "@/components/conversation"
import { BOARD_WIDTH, Dock } from "@/components/dock"
import { Age } from "@/components/links"
import { ChatCount } from "@/components/needs"
import { Pane } from "@/components/pane"
import { StageBar, StageCounts } from "@/components/stage-bar"
import { Tickets } from "@/components/tickets"
import { Timeline } from "@/components/timeline"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useIsMobile } from "@/hooks/use-mobile"
import { app } from "@/lib/app"
import type { Spec } from "@/lib/live"
import { hrefTo, replaceWith, SPEC, type Route, type Tab } from "@/lib/route"
import { innerScroller, useFits, useSummary } from "@/lib/screen"
import { cn } from "@/lib/utils"

const tab = "h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-1px]"
const wide = "mx-auto flex max-w-4xl flex-col pb-[calc(env(safe-area-inset-bottom)+2.5rem)] sm:gap-1 sm:px-4 sm:pt-3"

type Props = { spec: Spec; route: Route; small: boolean; setSmall: (to: boolean) => void }

// On a wide screen its tabs can be arranged beside each other. A phone has them in one row, and so has the iPad's app, whose keyboard needs
// the page to scroll as a whole.
export function SpecPage(props: Props) {
  const mobile = useIsMobile()
  return mobile || app?.keyboard ? <TabbedPage {...props} /> : <DockedPage {...props} />
}

function DockedPage({ spec, route, setSmall }: Props) {
  useEffect(() => setSmall(false), [setSmall])
  return (
    <div className="flex h-[calc(100svh-var(--header))] flex-none flex-col">
      <div className="shrink-0"><Summary spec={spec} tab={route.tab} /></div>
      <Dock spec={spec} route={route} />
      <OpenTicket spec={spec} route={route} docked />
    </div>
  )
}

function Summary({ spec, tab }: { spec: Spec; tab: Tab }) {
  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      <h1 className="font-heading text-lg leading-snug font-semibold text-balance wrap-anywhere">{spec.url ? <a className="underline-offset-4 hover:underline" href={hrefTo(spec.key, tab, SPEC)}>{spec.title}</a> : spec.title}</h1>
      {spec.tickets.length > 0 && <StageBar spec={spec} />}
      <div className="flex gap-3 text-xs text-muted-foreground">
        <p className="flex flex-1 flex-wrap gap-x-3">{spec.url && <span>{spec.label}</span>}<StageCounts spec={spec} /></p>
        <Age since={spec.startedAt} />
      </div>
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

function TabbedPage({ spec, route, small, setSmall }: Props) {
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
  // The board takes what the screen has left, so its columns scroll and the page does not.
  const still = board && route.tab === "tickets" && spec.tickets.length > 0
  const panel = fills && !board ? "min-h-[calc(100lvh-var(--header)-2.5rem-1px)]" : ""
  return (
    <Tabs ref={page} value={route.tab} onValueChange={(to) => replaceWith(hrefTo(spec.key, to as Tab))} className={cn("gap-0", still ? "h-[calc(100svh-var(--header))] flex-none" : "flex-1", pinned && "[--pinned:6rem]")}>
      <div className={pinned ? "sticky top-(--top) z-10 shrink-0" : "contents"}>
      <div ref={summary} className="relative z-10 shrink-0 bg-background"><Summary spec={spec} tab={route.tab} /></div>
      <div ref={tabs} className="sticky top-(--top) z-10 shrink-0 border-b bg-background">
        {small && spec.tickets.length > 0 && <StageBar spec={spec} className="absolute inset-x-0 top-0 h-1" />}
        <div className="px-4">
          <TabsList variant="line" className="w-full justify-between gap-0 p-0 group-data-horizontal/tabs:h-10 sm:justify-start sm:gap-7">
            <TabsTrigger className={tab} value="chat" onClick={() => press("chat")}>Chat<ChatCount spec={spec} /></TabsTrigger>
            <TabsTrigger className={tab} value="tickets" onClick={() => press("tickets")}>Tickets</TabsTrigger>
            <TabsTrigger className={tab} value="timeline" onClick={() => press("timeline")}>Timeline</TabsTrigger>
            <TabsTrigger className={tab} value="artifacts" onClick={() => press("artifacts")}>Artifacts</TabsTrigger>
          </TabsList>
        </div>
      </div>
      </div>
      <TabsContent data-panel="chat" value="chat" className={cn("flex flex-col", panel)}><Conversation spec={spec} /></TabsContent>
      <TabsContent data-panel="tickets" value="tickets" className={cn(still ? "min-h-0" : "flex-none", panel)}><div className={cn(wide, "max-w-none", still && "h-full pb-0 sm:gap-0 sm:px-0 sm:pt-0")}><Tickets spec={spec} board={board} /></div></TabsContent>
      <TabsContent data-panel="artifacts" value="artifacts" className={cn("flex-none", panel)}><div className={wide}><ArtifactsTab spec={spec} /></div></TabsContent>
      <TabsContent data-panel="timeline" value="timeline" className={cn("flex flex-col", panel)}><Timeline spec={spec} /></TabsContent>
      <OpenTicket spec={spec} route={route} />
    </Tabs>
  )
}
