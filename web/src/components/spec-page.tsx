import { CircleDotIcon, GitPullRequestIcon, MessageSquareIcon } from "lucide-react"
import { ActivityFeed } from "@/components/activity-feed"
import { Conversation } from "@/components/conversation"
import { Age, ButtonLink, useThreadUrl } from "@/components/links"
import { Tickets } from "@/components/tickets"
import { TicketSheet } from "@/components/ticket-sheet"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useLive, type Spec } from "@/lib/live"
import { conversation, waitsForAnswer } from "@/lib/posts"
import { hrefTo, type Route, type Tab } from "@/lib/route"
import { useUnread } from "@/lib/unread"
import { landedIn, stateOf } from "@/lib/words"

export function SpecPage({ spec, route }: { spec: Spec; route: Route }) {
  const { state } = useLive()
  const threadUrl = useThreadUrl()
  const said = conversation(state, spec)
  const unread = useUnread(spec.key, said)
  const open = said.filter(waitsForAnswer).length
  const go = (tab: Tab, ticket: string | null = null) => { location.hash = hrefTo(spec.key, tab, ticket) }
  return (
    <Tabs value={route.tab} onValueChange={(tab) => go(tab as Tab)} className="min-h-0 flex-1 gap-0">
      <div className="border-b px-4 py-2">
        <TabsList className="w-full sm:w-fit">
          <TabsTrigger value="tickets">Tickets</TabsTrigger>
          <TabsTrigger value="messages">Messages{open + unread > 0 && <Badge variant={open > 0 ? "default" : "secondary"} aria-label={open > 0 ? `${open} open questions` : `${unread} new`}>{open || unread}</Badge>}</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="tickets" className="min-h-0 overflow-y-auto overscroll-contain">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 p-4 pb-10">
          <div className="flex flex-col gap-2.5">
            <p className="text-sm text-muted-foreground">
              {spec.project} {spec.label} · {stateOf(spec)}{spec.tickets.length > 0 && ` · ${landedIn(spec)} of ${spec.tickets.length} landed`} · started <Age since={spec.startedAt} past />
            </p>
            <div className="flex flex-wrap gap-2">
              {spec.coordinator && <ButtonLink href={threadUrl(spec.coordinator.threadId)}><MessageSquareIcon />Orchestrator</ButtonLink>}
              {spec.url && <ButtonLink href={spec.url}><CircleDotIcon />Spec {spec.label}</ButtonLink>}
              {spec.pr && <ButtonLink href={spec.pr.url}><GitPullRequestIcon />{spec.pr.label}</ButtonLink>}
            </div>
          </div>
          <Tickets spec={spec} />
        </div>
      </TabsContent>
      <TabsContent value="messages" className="flex min-h-0 flex-col"><Conversation spec={spec} /></TabsContent>
      <TabsContent value="activity" className="min-h-0 overflow-y-auto overscroll-contain"><div className="mx-auto max-w-3xl p-4 pb-10"><ActivityFeed spec={spec.key} /></div></TabsContent>
      <TicketSheet spec={spec} ticket={spec.tickets.find((ticket) => ticket.id === route.ticket) ?? null} onClose={() => go(route.tab)} />
    </Tabs>
  )
}
