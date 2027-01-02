import { ChevronRightIcon } from "lucide-react"
import type { MouseEvent, ReactNode } from "react"
import { Title } from "@/components/status"
import { Written } from "@/components/ticket-number"
import { SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { projectOf, useLive, useTicketTimeline, type Agent, type Spec, type Thread, type Ticket } from "@/lib/live"
import { goFromThread, hrefTo, SPEC, useRoute } from "@/lib/route"
import { modelName, workIn } from "@/lib/words"

// The two lines at the top of a thread: what its agent does and for which ticket, or for the spec itself, where they lead. Any other thread has its title.
export function ThreadHeading({ thread, value, spec }: { thread: string; value: Thread | null; spec: Spec | null }) {
  const isIts = ({ threadId }: Agent) => threadId === thread
  const ticket = spec?.tickets.find(({ agents }) => agents.some(isIts))
  if (spec && ticket) return <OfTicket thread={thread} value={value} spec={spec} ticket={ticket} />
  const agent = spec?.agents.find(isIts)
  if (spec?.url && agent) return <OfSpec agent={agent} value={value} spec={spec} />
  const about = value && [modelName(value.model), value.running ? "Running" : null].filter(Boolean).join(" · ")
  return (
    <div className="min-w-0 flex-1">
      <SheetTitle className="truncate text-sm leading-tight"><Written>{value?.title ?? "Thread"}</Written></SheetTitle>
      <SheetDescription className="truncate text-xs leading-tight">{about || "T3 Code thread"}</SheetDescription>
    </div>
  )
}

function OfTicket({ thread, value, spec, ticket }: { thread: string; value: Thread | null; spec: Spec; ticket: Ticket }) {
  // The ticket itself names a thread by its first work only, so until its steps are read it is not known what this one does now.
  const { value: page } = useTicketTimeline(spec.key, ticket.id)
  const work = page && workIn(page.rows, thread)
  return (
    <Leads to={ticket.id} spec={spec} agent={work?.agent ?? null} model={value?.model ?? work?.agent.model ?? null} findings={work?.findings ?? ""}>
      <Written beside>{ticket.label}</Written> <Written>{ticket.title}</Written>
    </Leads>
  )
}

function OfSpec({ agent, value, spec }: { agent: Agent; value: Thread | null; spec: Spec }) {
  const project = projectOf(useLive().state, spec.key)
  const title = project ? project.specTitle : spec.title // As the spec's details have it.
  return <Leads to={SPEC} spec={spec} agent={agent} model={value?.model ?? agent.model} findings="">{spec.label}{title && <> <Written>{title}</Written></>}</Leads>
}

function Leads({ to, spec, agent, model, findings, children }: { to: string; spec: Spec; agent: Agent | null; model: string | null; findings: string; children: ReactNode }) {
  const { tab } = useRoute()
  const href = hrefTo(spec.key, tab, to)
  const press = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    goFromThread(href)
  }
  const more = [modelName(model), findings].filter(Boolean).join(" · ")
  return (
    <a href={href} onClick={press} className="group/to flex min-w-0 flex-1 flex-col justify-center gap-0.5 self-stretch rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
      <SheetTitle className="truncate text-sm leading-tight">{agent && <Title running={agent.running}>{agent.role}</Title>}{more && <span className="text-xs font-normal text-muted-foreground">{agent && " · "}{more}</span>}{!agent && !more && "Thread"}</SheetTitle>
      <SheetDescription className="flex items-center gap-0.5 text-xs leading-tight group-hover/to:text-foreground"><span className="truncate">{children}</span><ChevronRightIcon aria-hidden className="size-3.5 shrink-0" /></SheetDescription>
    </a>
  )
}
