import { useEffect, useLayoutEffect, useRef } from "react"
import { ActivityFeed } from "@/components/activity-feed"
import { ArtifactsTab } from "@/components/artifacts-tab"
import { Conversation } from "@/components/conversation"
import { Age } from "@/components/links"
import { StageBar, StageCounts } from "@/components/stage-bar"
import { Tickets } from "@/components/tickets"
import { TicketSheet } from "@/components/ticket-sheet"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useLive, type Spec } from "@/lib/live"
import { conversation, waitsForAnswer } from "@/lib/posts"
import { hrefTo, replaceWith, type Route, type Tab } from "@/lib/route"
import { useUnread } from "@/lib/unread"

const wide = "mx-auto flex max-w-4xl flex-col pb-[calc(env(safe-area-inset-bottom)+2.5rem)] sm:gap-1 sm:px-4 sm:pt-3"

export function SpecPage({ spec, route, small, setSmall }: { spec: Spec; route: Route; small: boolean; setSmall: (to: boolean) => void }) {
  const { state } = useLive()
  const said = conversation(state, spec)
  const unread = useUnread(spec.key, said)
  const open = said.filter(waitsForAnswer).length
  const top = (tab: Tab) => { if (tab === route.tab) window.scrollTo({ top: 0, behavior: "smooth" }) }
  // The back gesture closes a ticket, so closing it otherwise goes back too.
  const before = useRef(route)
  const canGoBack = useRef(false)
  useEffect(() => { canGoBack.current = route.ticket !== null && before.current.ticket === null && before.current.tab === route.tab; before.current = route }, [route.ticket, route.tab])
  const closeTicket = () => { if (canGoBack.current) history.back(); else replaceWith(hrefTo(spec.key, route.tab)) }
  // Once its title and counts are scrolled away, or in the chat, which needs the height, only a small version stays.
  const chat = route.tab === "messages"
  const summary = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!summary.current) return setSmall(true)
    const seen = new IntersectionObserver(([entry]) => setSmall(!entry!.isIntersecting), { rootMargin: `-${getComputedStyle(tabs.current!).top} 0px 0px 0px` })
    seen.observe(summary.current)
    return () => seen.disconnect()
  }, [chat, setSmall])
  // Another tab starts at its top, with the small version kept if that is what was shown.
  useLayoutEffect(() => { window.scrollTo(0, Math.min(window.scrollY, summary.current?.offsetHeight ?? 0)) }, [route.tab])
  return (
    <Tabs value={route.tab} onValueChange={(tab) => replaceWith(hrefTo(spec.key, tab as Tab))} className="min-h-0 flex-1 gap-0">
      {!chat && (
        <div ref={summary} className="mx-auto flex w-full max-w-4xl shrink-0 flex-col gap-2 px-4 pt-3">
          <h1 className="font-heading text-lg leading-snug font-semibold text-balance wrap-anywhere">{spec.title}</h1>
          {spec.tickets.length > 0 && <StageBar spec={spec} />}
          <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground"><StageCounts spec={spec} /><span>started <Age since={spec.startedAt} past /></span></p>
        </div>
      )}
      <div ref={tabs} className="sticky top-(--header) z-10 shrink-0 border-b bg-background">
        {small && spec.tickets.length > 0 && <StageBar spec={spec} className="absolute inset-x-0 top-0 h-1" />}
        <div className="mx-auto max-w-4xl px-4 py-2.5">
          <TabsList className="w-full">
            <TabsTrigger value="tickets" onClick={() => top("tickets")}>Tickets</TabsTrigger>
            <TabsTrigger value="messages">Messages{open + unread > 0 && <Badge variant={open > 0 ? "default" : "secondary"} className="px-1.5" aria-label={open > 0 ? `${open} open questions` : `${unread} new`}>{open || unread}</Badge>}</TabsTrigger>
            <TabsTrigger value="activity" onClick={() => top("activity")}>Activity</TabsTrigger>
            <TabsTrigger value="artifacts" onClick={() => top("artifacts")}>Artifacts</TabsTrigger>
          </TabsList>
        </div>
      </div>
      <TabsContent value="tickets" className="flex-none"><div className={wide}><Tickets spec={spec} /></div></TabsContent>
      <TabsContent value="artifacts" className="flex-none"><div className={wide}><ArtifactsTab spec={spec} /></div></TabsContent>
      <TabsContent value="messages" className="flex min-h-0 flex-col"><Conversation spec={spec} /></TabsContent>
      <TabsContent value="activity" className="flex-none"><div className="mx-auto max-w-3xl p-4 pb-10"><ActivityFeed spec={spec.key} /></div></TabsContent>
      <TicketSheet spec={spec} ticket={spec.tickets.find((ticket) => ticket.id === route.ticket) ?? null} onClose={closeTicket} />
    </Tabs>
  )
}
