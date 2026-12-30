import { TriangleAlertIcon } from "lucide-react"
import type { ReactNode } from "react"
import { ButtonLink, useAgentUrl, useThreadUrl } from "@/components/links"
import { PostedQuestion, RunQuestion } from "@/components/question"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { useLive, useNow, type Agent, type Spec, type Ticket } from "@/lib/live"
import { blockingIn, postsOf } from "@/lib/posts"
import { hrefTo } from "@/lib/route"
import { concernOf } from "@/lib/words"

type Need = { id: string; show: ReactNode }

// All that stands still, or may do so, until the owner looks at it.
export function useNeeds(spec: Spec): Need[] {
  const { state } = useLive()
  const now = useNow()
  const threadUrl = useThreadUrl()
  const agentUrl = useAgentUrl()
  if (spec.status === "past" || spec.status === "next") return []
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
    ...ticket.questions.map((question): Need => ({ id: `${question.run} ${question.wait}`, show: <RunQuestion question={question} ticket={ticket} spec={spec} /> })),
    ...(ticket.paused ? [say(`paused ${ticket.id}`, `${ticket.label} is paused`, ticket.paused, orchestrator)] : []),
    ...(ticket.stopped ? [say(`stopped ${ticket.id}`, `${ticket.label} stopped`, ticket.stopped, <a className="text-xs font-medium underline" href={hrefTo(spec.key, "tickets", ticket.id)}>Details</a>)] : []),
    ...agents(ticket.agents, `${ticket.label} `),
  ]
  return [
    ...blockingIn(postsOf(state, spec)).map((post): Need => ({ id: `post ${post.key}`, show: <PostedQuestion post={post} /> })),
    ...spec.questions.map((question): Need => ({ id: `${question.run} ${question.wait}`, show: <RunQuestion question={question} ticket={null} spec={spec} /> })),
    ...(spec.offTrack ? [say(`off track ${spec.offTrack.at}`, "Off track", spec.offTrack.text, orchestrator)] : []),
    ...(spec.paused ? [say("paused", "The run is paused", spec.paused, orchestrator)] : []),
    ...(spec.status === "stopped" && spec.reason ? [say("stopped", "The run stopped", spec.reason, orchestrator)] : []),
    ...spec.tickets.flatMap(ticketNeeds),
    ...agents(spec.agents, ""),
  ]
}
