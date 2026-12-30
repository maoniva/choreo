import { useEffect, useRef } from "react"
import { ArtifactsTab } from "@/components/artifacts-tab"
import { Conversation } from "@/components/conversation"
import { Age } from "@/components/links"
import { Pane } from "@/components/pane"
import { StageBar, StageCounts } from "@/components/stage-bar"
import { Tickets } from "@/components/tickets"
import { Timeline } from "@/components/timeline"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useLive, type Spec } from "@/lib/live"
import { conversation, waitsForAnswer } from "@/lib/posts"
import { hrefTo, replaceWith, SPEC, type Route, type Tab } from "@/lib/route"
import { useFits, useSummary } from "@/lib/screen"
import { cn } from "@/lib/utils"
import { useUnread } from "@/lib/unread"

const tab = "h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-1px]"
const wide = "mx-auto flex max-w-4xl flex-col pb-[calc(env(safe-area-inset-bottom)+2.5rem)] sm:gap-1 sm:px-4 sm:pt-3"

// Five columns of tickets that can still be read.
const BOARD_WIDTH = 1000

export function SpecPage({ spec, route, small, setSmall }: { spec: Spec; route: Route; small: boolean; setSmall: (to: boolean) => void }) {
  const { state } = useLive()
  const said = conversation(state, spec)
  const unread = useUnread(spec.key, said)
  const open = said.filter(waitsForAnswer).length
  // The back gesture closes a ticket, so closing it otherwise goes back too.
  const before = useRef(route)
  const canGoBack = useRef(false)
  useEffect(() => { canGoBack.current = route.ticket !== null && before.current.ticket === null && before.current.tab === route.tab; before.current = route }, [route.ticket, route.tab])
  const closeTicket = () => { if (canGoBack.current) history.back(); else replaceWith(hrefTo(spec.key, route.tab)) }
  // Once its title and counts are scrolled away, only a small version stays.
  const summary = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => setSmall(!entry!.isIntersecting), { rootMargin: `-${getComputedStyle(tabs.current!).top} 0px 0px 0px` })
    seen.observe(summary.current!)
    return () => seen.disconnect()
  }, [setSmall])
  const page = useRef<HTMLDivElement>(null)
  const board = useFits(page, BOARD_WIDTH)
  const { fills, pinned, press } = useSummary(summary, tabs, route.tab, board)
  // The board takes what the screen has left, so its columns scroll and the page does not.
  const still = board && route.tab === "tickets" && spec.tickets.length > 0
  const panel = fills && !board ? "min-h-[calc(100lvh-var(--header)-2.5rem-1px)]" : ""
  const ticket = spec.tickets.find((each) => each.id === route.ticket) ?? null
  const subject = ticket || (route.ticket === SPEC && spec.url) ? { ticket, event: null, view: route.pull ? "pull" as const : "issue" as const } : null
  return (
    <Tabs ref={page} value={route.tab} onValueChange={(to) => replaceWith(hrefTo(spec.key, to as Tab))} className={cn("gap-0", still ? "h-[calc(100svh-var(--header))] flex-none" : "flex-1", pinned && "[--pinned:6rem]")}>
      <div className={pinned ? "sticky top-(--header) z-10 shrink-0" : "contents"}>
      <div ref={summary} className="relative z-10 shrink-0 bg-background"><div className={cn("mx-auto flex flex-col gap-2 px-4 pt-3", !board && "max-w-4xl")}>
        <h1 className="font-heading text-lg leading-snug font-semibold text-balance wrap-anywhere">{spec.url ? <a className="underline-offset-4 hover:underline" href={hrefTo(spec.key, route.tab, SPEC)}>{spec.title}</a> : spec.title}</h1>
        {spec.tickets.length > 0 && <StageBar spec={spec} />}
        <div className="flex gap-3 text-xs text-muted-foreground">
          <p className="flex flex-1 flex-wrap gap-x-3">{spec.url && <span>{spec.label}</span>}<StageCounts spec={spec} /></p>
          <Age since={spec.startedAt} />
        </div>
      </div></div>
      <div ref={tabs} className="sticky top-(--header) z-10 shrink-0 border-b bg-background">
        {small && spec.tickets.length > 0 && <StageBar spec={spec} className="absolute inset-x-0 top-0 h-1" />}
        <div className={cn("mx-auto px-4", !board && "max-w-4xl")}>
          <TabsList variant="line" className="w-full justify-between gap-0 p-0 group-data-horizontal/tabs:h-10 sm:justify-start sm:gap-7">
            <TabsTrigger className={tab} value="tickets" onClick={() => press("tickets")}>Tickets</TabsTrigger>
            <TabsTrigger className={tab} value="messages" onClick={() => press("messages")}>Messages{open + unread > 0 && <Badge variant={open > 0 ? "default" : "secondary"} className="px-1.5" aria-label={open > 0 ? `${open} open questions` : `${unread} new`}>{open || unread}</Badge>}</TabsTrigger>
            <TabsTrigger className={tab} value="timeline" onClick={() => press("timeline")}>Timeline</TabsTrigger>
            <TabsTrigger className={tab} value="artifacts" onClick={() => press("artifacts")}>Artifacts</TabsTrigger>
          </TabsList>
        </div>
      </div>
      </div>
      <TabsContent data-panel="tickets" value="tickets" className={cn(still ? "min-h-0" : "flex-none", panel)}><div className={cn(wide, board && "max-w-none", still && "h-full pb-0 sm:gap-0 sm:px-0 sm:pt-0")}><Tickets spec={spec} board={board} /></div></TabsContent>
      <TabsContent data-panel="artifacts" value="artifacts" className={cn("flex-none", panel)}><div className={wide}><ArtifactsTab spec={spec} /></div></TabsContent>
      <TabsContent data-panel="messages" value="messages" className={cn("flex flex-col", panel)}><Conversation spec={spec} /></TabsContent>
      <TabsContent data-panel="timeline" value="timeline" className={cn("flex-none", panel)}><div className="mx-auto max-w-3xl pt-3 pb-10"><Timeline spec={spec} /></div></TabsContent>
      <Pane spec={spec} subject={subject} onClose={closeTicket} />
    </Tabs>
  )
}
