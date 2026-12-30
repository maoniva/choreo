import { CloudIcon, GitPullRequestIcon, HourglassIcon, MessageSquareIcon } from "lucide-react"
import { Age, ButtonLink, OutLink, useAgentUrl } from "@/components/links"
import { useNeeds } from "@/components/needs"
import { Row, Rows, Section, StageSection } from "@/components/section"
import { Badge } from "@/components/ui/badge"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { useLive, type Agent, type Spec, type Ticket } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { checksText, STAGE_ORDER, STAGES, times } from "@/lib/words"

export function Tickets({ spec }: { spec: Spec }) {
  const { state } = useLive()
  const needs = useNeeds(spec)
  const known = (label: string) => { const other = [...state.specs, ...state.past].find((each) => each.label === label && each.project === spec.project); return other && other.status !== "next" ? hrefTo(other.key) : null }
  const by = (stage: Ticket["stage"]) => spec.tickets.filter((ticket) => ticket.stage === stage)
  const landed = by("landed").reverse()
  const moving = STAGE_ORDER.filter((stage) => stage !== "landed" && by(stage).length > 0).reverse()
  return (
    <>
      {spec.waitsFor.length > 0 && (
        <Section title="Waiting for" count={spec.waitsFor.length}>
          <Rows>
            {spec.waitsFor.map((each) => (
              <Row key={each.label} render={<OutLink href={known(each.label) ?? each.url} />}>
                <ItemMedia variant="icon"><HourglassIcon /></ItemMedia>
                <ItemContent><ItemTitle className="line-clamp-2">{each.label} {each.title}</ItemTitle><ItemDescription>This run goes on by itself once it is done.</ItemDescription></ItemContent>
              </Row>
            ))}
          </Rows>
        </Section>
      )}
      {needs.length > 0 && <Section title="Needs you" count={needs.length} forget><div className="flex flex-col gap-3 px-4 py-3">{needs.map((need) => <div key={need.id}>{need.show}</div>)}</div></Section>}
      {moving.map((stage) => (
        <StageSection key={stage} stage={stage} count={by(stage).length}>
          <Rows>{by(stage).map((ticket) => <TicketRow key={ticket.id} spec={spec} ticket={ticket} />)}</Rows>
        </StageSection>
      ))}
      {landed.length > 0 && (
        <StageSection stage="landed" count={landed.length} folded={moving.length > 0}>
          <Rows>
            {landed.map((ticket) => (
              <Row key={ticket.id} size="xs" render={<a href={hrefTo(spec.key, "tickets", ticket.id)} />}>
                <ItemContent><ItemTitle className="line-clamp-2 font-normal"><span className="text-muted-foreground">{ticket.label}</span> {ticket.title}</ItemTitle></ItemContent>
                {ticket.cloud && <CloudMark />}
              </Row>
            ))}
          </Rows>
        </StageSection>
      )}
      {spec.agents.length > 0 && <Section title="Agents on the spec itself" count={spec.agents.length} folded><Agents of={spec.agents} /></Section>}
    </>
  )
}

export const CloudMark = () => <CloudIcon role="img" aria-label="Built in the cloud" className="size-4 text-muted-foreground" />

// A press anywhere opens the ticket's pane, but on its pull request, or on an icon, which opens an agent's thread.
function TicketRow({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const agentUrl = useAgentUrl()
  const running = ticket.agents.filter((agent) => agent.running)
  const latest = running.length > 0 ? running : ticket.agents.slice(0, 1)
  const checks = ticket.stage === "checks" || ticket.stage === "merging" ? checksText(ticket.pr) : ""
  const said = [ticket.note !== STAGES[ticket.stage] && ticket.note, checks, ticket.failedChecks > 0 && `checks failed ${times(ticket.failedChecks)}`, ticket.asks && "waits for an answer"].filter(Boolean).join(" · ")
  return (
    <Row className="flex-nowrap items-start">
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none block leading-6 wrap-anywhere">
          <Badge variant="outline" className="mr-1.5 align-middle">{ticket.label}</Badge>
          <a data-whole className="align-middle after:absolute after:inset-0" href={hrefTo(spec.key, "tickets", ticket.id)}>{ticket.title}</a>
        </ItemTitle>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <ItemDescription className={ticket.stopped ? "text-destructive" : ""}>{said}{said && ticket.since && " · "}{ticket.since && <Age since={ticket.since} />}</ItemDescription>
          {ticket.cloud && !latest.some((agent) => agent.cloud) && <CloudMark />}
          {ticket.pr && <ButtonLink size="xs" className="relative" href={hrefTo(spec.key, "tickets", ticket.id, true)}><GitPullRequestIcon />{ticket.pr.label}</ButtonLink>}
        </div>
      </ItemContent>
      <ItemActions>
        {latest.map((agent) => {
          const role = agent.role.replace(/, round \d+$/, "")
          return <ButtonLink key={agent.threadId ?? agent.url} size="icon" className="relative" aria-label={`${role} of ${ticket.label}`} title={role} href={agentUrl(agent)}>{agent.cloud ? <CloudIcon /> : <MessageSquareIcon />}</ButtonLink>
        })}
      </ItemActions>
    </Row>
  )
}

export function Agents({ of }: { of: Agent[] }) {
  const agentUrl = useAgentUrl()
  return (
    <ItemGroup className="gap-0">
      {of.map((agent) => (
        <Item key={`${agent.threadId ?? agent.url}`} size="xs" render={<OutLink href={agentUrl(agent)} />}>
          <ItemMedia variant="icon">{agent.cloud ? <CloudIcon /> : <MessageSquareIcon />}</ItemMedia>
          <ItemContent>
            <ItemTitle>{agent.role}{agent.running && <Badge variant="secondary">Running</Badge>}</ItemTitle>
            <ItemDescription>{agent.cloud ? "Claude cloud session" : (agent.model ?? "T3 Code thread")} · started <Age since={agent.startedAt} past />{agent.asking && " · waiting for an answer"}</ItemDescription>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  )
}
