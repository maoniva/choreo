import { useEffect, useLayoutEffect, useRef } from "react"
import { ActivityFeed } from "@/components/activity-feed"
import { ArtifactsTab } from "@/components/artifacts-tab"
import { Conversation } from "@/components/conversation"
import { Age, ButtonLink } from "@/components/links"
import { StageBar, StageCounts } from "@/components/stage-bar"
import { Tickets } from "@/components/tickets"
import { TicketSheet } from "@/components/ticket-sheet"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useLive, type Spec } from "@/lib/live"
import { conversation, waitsForAnswer } from "@/lib/posts"
import { hrefTo, replaceWith, type Route, type Tab } from "@/lib/route"
import { useUnread } from "@/lib/unread"

const tab = "h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-1px]"
const wide = "mx-auto flex max-w-4xl flex-col pb-[calc(env(safe-area-inset-bottom)+2.5rem)] sm:gap-1 sm:px-4 sm:pt-3"

export function SpecPage({ spec, route, small, setSmall }: { spec: Spec; route: Route; small: boolean; setSmall: (to: boolean) => void }) {
  const { state } = useLive()
  const said = conversation(state, spec)
  const unread = useUnread(spec.key, said)
  const open = said.filter(waitsForAnswer).length
  const top = (of: Tab) => { if (of === route.tab) window.scrollTo({ top: 0, behavior: "smooth" }) }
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
  // Another tab starts at its top, with the small version kept if that is what was shown. The chat starts at its foot.
  useLayoutEffect(() => { if (route.tab !== "messages") window.scrollTo(0, Math.min(window.scrollY, summary.current?.offsetHeight ?? 0)) }, [route.tab])
  return (
    <Tabs value={route.tab} onValueChange={(to) => replaceWith(hrefTo(spec.key, to as Tab))} className="flex-1 gap-0">
      <div ref={summary} className="mx-auto flex w-full max-w-4xl shrink-0 flex-col gap-2 px-4 pt-3">
        <h1 className="font-heading text-lg leading-snug font-semibold text-balance wrap-anywhere">{spec.url && <ButtonLink className="mr-2 align-middle" aria-label={`Spec ${spec.label}`} href={spec.url}>{spec.label}</ButtonLink>}<span className="align-middle">{spec.title}</span></h1>
        {spec.tickets.length > 0 && <StageBar spec={spec} />}
        <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground"><StageCounts spec={spec} /><span>started <Age since={spec.startedAt} past /></span></p>
      </div>
      <div ref={tabs} className="sticky top-(--header) z-10 shrink-0 border-b bg-background">
        {small && spec.tickets.length > 0 && <StageBar spec={spec} className="absolute inset-x-0 top-0 h-1" />}
        <div className="mx-auto max-w-4xl px-4">
          <TabsList variant="line" className="w-full justify-between gap-0 p-0 group-data-horizontal/tabs:h-10 sm:justify-start sm:gap-7">
            <TabsTrigger className={tab} value="tickets" onClick={() => top("tickets")}>Tickets</TabsTrigger>
            <TabsTrigger className={tab} value="messages" onClick={() => top("messages")}>Messages{open + unread > 0 && <Badge variant={open > 0 ? "default" : "secondary"} className="px-1.5" aria-label={open > 0 ? `${open} open questions` : `${unread} new`}>{open || unread}</Badge>}</TabsTrigger>
            <TabsTrigger className={tab} value="activity" onClick={() => top("activity")}>Activity</TabsTrigger>
            <TabsTrigger className={tab} value="artifacts" onClick={() => top("artifacts")}>Artifacts</TabsTrigger>
          </TabsList>
        </div>
      </div>
      <TabsContent value="tickets" className="flex-none"><div className={wide}><Tickets spec={spec} /></div></TabsContent>
      <TabsContent value="artifacts" className="flex-none"><div className={wide}><ArtifactsTab spec={spec} /></div></TabsContent>
      <TabsContent value="messages" className="flex flex-col"><Conversation spec={spec} /></TabsContent>
      <TabsContent value="activity" className="flex-none"><div className="mx-auto max-w-3xl p-4 pb-10"><ActivityFeed spec={spec.key} /></div></TabsContent>
      <TicketSheet spec={spec} ticket={spec.tickets.find((ticket) => ticket.id === route.ticket) ?? null} onClose={closeTicket} />
    </Tabs>
  )
}
