import { TriangleAlertIcon } from "lucide-react"
import type { ReactNode } from "react"
import { ButtonLink, useAgentUrl, useThreadUrl } from "@/components/links"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { useLive, useNow, type Agent, type Spec, type Ticket } from "@/lib/live"
import { blockingIn, postsOf } from "@/lib/posts"
import { hrefTo } from "@/lib/route"
import { concernOf } from "@/lib/words"

type Need = { id: string; show: ReactNode }

// How much stands still, or may do so, until the owner looks at it.
export function useNeeds(spec: Spec): number {
  const { state } = useLive()
  const alerts = useAlerts(spec)
  if (spec.status === "past" || spec.status === "next") return 0
  return alerts.length + blockingIn(postsOf(state, spec)).length + spec.questions.length + spec.tickets.reduce((sum, { questions }) => sum + questions.length, 0)
}

// Of that, what is not a question, which the chat has where it was asked.
export function useAlerts(spec: Spec | null): Need[] {
  const now = useNow()
  const threadUrl = useThreadUrl()
  const agentUrl = useAgentUrl()
  if (!spec || spec.status === "past" || spec.status === "next") return []
  const orchestrator = spec.coordinator && <ButtonLink size="xs" href={threadUrl(spec.coordinator.threadId)}>Orchestrator</ButtonLink>
  const say = (id: string, title: string, words: string | null, action: ReactNode): Need => ({
    id, show: (
      <Alert variant="destructive"><TriangleAlertIcon /><AlertTitle>{title}</AlertTitle>
        {words && <AlertDescription className="wrap-anywhere">{words}</AlertDescription>}{action && <AlertAction>{action}</AlertAction>}</Alert>
    ),
  })
  const agents = (list: Agent[], of: string) => list.flatMap((agent) => {
    const concern = concernOf(agent, now)
    return concern ? [say(`agent ${agent.threadId ?? agent.url}`, `${of}${agent.role} ${concern}`, null, <ButtonLink size="xs" href={agentUrl(agent)}>Open</ButtonLink>)] : []
  })
  const ticketNeeds = (ticket: Ticket) => [
    ...(ticket.paused ? [say(`paused ${ticket.id}`, `${ticket.label} is paused`, ticket.paused, orchestrator)] : []),
    ...(ticket.stopped ? [say(`stopped ${ticket.id}`, `${ticket.label} stopped`, ticket.stopped, <a className="text-xs font-medium underline" href={hrefTo(spec.key, "chat", ticket.id)}>Details</a>)] : []),
    ...agents(ticket.agents, `${ticket.label} `),
  ]
  return [
    ...(spec.offTrack ? [say(`off track ${spec.offTrack.at}`, "Off track", spec.offTrack.text, orchestrator)] : []),
    ...(spec.paused ? [say("paused", "The run is paused", spec.paused, orchestrator)] : []),
    ...(spec.status === "stopped" && spec.reason ? [say("stopped", "The run stopped", spec.reason, orchestrator)] : []),
    ...spec.tickets.flatMap(ticketNeeds),
    ...agents(spec.agents, ""),
  ]
}
