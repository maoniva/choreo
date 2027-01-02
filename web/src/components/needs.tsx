import { TriangleAlertIcon } from "lucide-react"
import type { ReactNode } from "react"
import { ButtonLink, agentUrl } from "@/components/links"
import { Written } from "@/components/ticket-number"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { useLive, useNow, type Agent, type Spec, type Ticket } from "@/lib/live"
import { blockingIn, conversation, postsOf, waitsForAnswer, type Groups } from "@/lib/posts"
import { hrefTo } from "@/lib/route"
import { useUnread } from "@/lib/unread"
import { concernOf } from "@/lib/words"

type Need = { id: string; show: ReactNode }

// How much stands still, or may do so, until the owner looks at it.
export function useNeeds(specs: Spec[]): number[] {
  const { groups } = useLive()
  const now = useNow()
  return specs.map((spec) => needsIn(groups, spec, now))
}
const needsIn = (groups: Groups, spec: Spec, now: number): number => {
  if (spec.status === "past" || spec.status === "next") return 0
  return alertsIn(spec, now).length + blockingIn(postsOf(groups, spec)).length + spec.questions.length + spec.tickets.reduce((sum, { questions }) => sum + questions.length, 0)
}

// Of that, what is not a question, which the chat has where it was asked.
export const useAlerts = (spec: Spec): Need[] => alertsIn(spec, useNow())
const alertsIn = (spec: Spec, now: number): Need[] => {
  if (spec.status === "past" || spec.status === "next") return []
  const say = (id: string, title: string, words: string | null, action?: ReactNode): Need => ({
    id, show: (
      <Alert className="gap-x-3! border-none bg-transparent px-0 py-0"><TriangleAlertIcon className="text-destructive!" /><AlertTitle><Written>{title}</Written></AlertTitle>
        {words && <AlertDescription className="wrap-anywhere"><Written>{words}</Written></AlertDescription>}{action && <AlertAction className="top-0 right-0">{action}</AlertAction>}</Alert>
    ),
  })
  const agents = (list: Agent[], of: string) => list.flatMap((agent) => {
    const concern = concernOf(agent, now)
    return concern ? [say(`agent ${agent.threadId ?? agent.url}`, `${of}${agent.role} ${concern}`, null, <ButtonLink size="xs" href={agentUrl(agent)}>Open</ButtonLink>)] : []
  })
  const ticketNeeds = (ticket: Ticket) => [
    ...(ticket.paused ? [say(`paused ${ticket.id}`, `${ticket.label} is paused`, ticket.paused)] : []),
    ...(ticket.stopped ? [say(`stopped ${ticket.id}`, `${ticket.label} stopped`, ticket.stopped, <a className="text-xs font-medium underline" href={hrefTo(spec.key, "chat", ticket.id)}>Details</a>)] : []),
    ...agents(ticket.agents, `${ticket.label} `),
  ]
  return [
    ...(spec.offTrack ? [say(`off track ${spec.offTrack.at}`, "Off track", spec.offTrack.text)] : []),
    ...(spec.paused ? [say("paused", "The run is paused", spec.paused)] : []),
    ...(spec.status === "stopped" && spec.reason ? [say("stopped", "The run stopped", spec.reason)] : []),
    ...spec.tickets.flatMap(ticketNeeds),
    ...agents(spec.agents, ""),
  ]
}

// On the chat's tab: what is open in it, or else what is new.
export function ChatCount({ spec }: { spec: Spec }) {
  const { groups } = useLive()
  const unread = useUnread([spec])[0]!
  const alerts = useAlerts(spec).length
  const open = conversation(groups, spec).filter(waitsForAnswer).length
  if (open + alerts + unread === 0) return null
  return <Badge variant={alerts > 0 ? "destructive" : open > 0 ? "default" : "secondary"} className="px-1.5" aria-label={open + alerts > 0 ? `${open + alerts} open` : `${unread} new`}>{open + alerts || unread}</Badge>
}
