import { BotIcon, CloudIcon, GitPullRequestIcon, HourglassIcon } from "lucide-react"
import { Age, ButtonLink, OutLink, useAgentUrl } from "@/components/links"
import { useNeeds } from "@/components/needs"
import { Row, Rows, Section, StageSection } from "@/components/section"
import { StageIcon } from "@/components/stage-icon"
import { Badge } from "@/components/ui/badge"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { useLive, type Agent, type Spec, type Ticket } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { cn } from "@/lib/utils"
import { checksText, STAGE_GROUPS, stageText, ticketsIn, times, type StageGroup } from "@/lib/words"

// As a board where its columns fit, and otherwise as a list of the same groups.
export function Tickets({ spec, board }: { spec: Spec; board: boolean }) {
  const { state } = useLive()
  const needs = useNeeds(spec)
  const known = (label: string) => { const other = [...state.specs, ...state.past].find((each) => each.label === label && each.project === spec.project); return other && other.status !== "next" ? hrefTo(other.key) : null }
  const groups = STAGE_GROUPS.map((group) => ({ group, tickets: ticketsIn(spec, group) }))
  const landed = groups.at(-1)!
  const moving = groups.slice(0, -1).filter(({ tickets }) => tickets.length > 0).reverse()
  const asides = (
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
    </>
  )
  if (board && spec.tickets.length > 0) return (
    <>
      {(spec.waitsFor.length > 0 || needs.length > 0) && <div className="flex max-h-2/5 shrink-0 flex-col gap-1 overflow-y-auto px-4 py-3">{asides}</div>}
      <Board spec={spec} groups={groups} />
    </>
  )
  return (
    <>
      {asides}
      {moving.map(({ group, tickets }) => (
        <StageSection key={group.name} group={group} count={tickets.length}>
          <Rows>{tickets.map((ticket) => <TicketRow key={ticket.id} spec={spec} ticket={ticket} />)}</Rows>
        </StageSection>
      ))}
      {landed.tickets.length > 0 && (
        <StageSection group={landed.group} count={landed.tickets.length} folded={moving.length > 0}>
          <Rows>{landed.tickets.map((ticket) => <LandedRow key={ticket.id} spec={spec} ticket={ticket} />)}</Rows>
        </StageSection>
      )}
    </>
  )
}

const CARD = "rounded-lg border-border bg-card"
// Fills the room it is given, from edge to edge. Each column scrolls by itself, and an empty one is left out.
function Board({ spec, groups }: { spec: Spec; groups: { group: StageGroup; tickets: Ticket[] }[] }) {
  return (
    <div className="flex min-h-0 flex-1 divide-x">
      {groups.filter(({ tickets }) => tickets.length > 0).map(({ group, tickets }) => (
        <section key={group.name} data-stage={group.as} aria-label={group.name} className="flex min-w-0 flex-1 flex-col bg-muted/50">
          <h2 className="flex h-9 shrink-0 items-center gap-2 bg-(--stage)/12 px-4 text-sm font-medium text-(--stage)">
            <StageIcon stage={group.as} className="size-4" />{group.name}<span className="font-normal text-muted-foreground tabular-nums">{tickets.length}</span>
          </h2>
          <div role="list" tabIndex={0} aria-label={`${group.name} tickets`} className="flex min-h-0 flex-col gap-2 flex-1 overflow-y-auto overscroll-contain p-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
            {tickets.map((ticket) => (group.as === "landed" ? <LandedRow key={ticket.id} spec={spec} ticket={ticket} card /> : <TicketRow key={ticket.id} spec={spec} ticket={ticket} card />))}
          </div>
        </section>
      ))}
    </div>
  )
}

const LandedRow = ({ spec, ticket, card = false }: { spec: Spec; ticket: Ticket; card?: boolean }) => (
  <Row size="xs" className={cn(card && [CARD, "flex-nowrap px-2.5"])} render={<a href={hrefTo(spec.key, "tickets", ticket.id)} />}>
    <ItemContent className="min-w-0"><ItemTitle className="line-clamp-2 font-normal wrap-anywhere"><span className="text-muted-foreground">{ticket.label}</span> {ticket.title}</ItemTitle></ItemContent>
    {ticket.cloud && <CloudMark />}
  </Row>
)

export const CloudMark = () => <CloudIcon role="img" aria-label="Built in the cloud" className="size-4 text-muted-foreground" />

// A press anywhere opens the ticket's pane, but on its pull request, or on an icon, which opens an agent's thread.
function TicketRow({ spec, ticket, card = false }: { spec: Spec; ticket: Ticket; card?: boolean }) {
  const agentUrl = useAgentUrl()
  const running = ticket.agents.filter((agent) => agent.running)
  const latest = running.length > 0 ? running : ticket.agents.slice(0, 1)
  const checks = ticket.stage === "checks" || ticket.stage === "merging" ? checksText(ticket.pr) : ""
  const said = [stageText(ticket), checks, ticket.failedChecks > 0 && `checks failed ${times(ticket.failedChecks)}`, ticket.asks && "waits for an answer"].filter(Boolean).join(" · ")
  const agents = latest.map((agent) => {
    const role = agent.role.replace(/, round \d+$/, "")
    return <ButtonLink key={agent.threadId ?? agent.url} size={card ? "icon-xs" : "icon"} className="relative" aria-label={`${role} of ${ticket.label}`} title={role} href={agentUrl(agent)}>{agent.cloud ? <CloudIcon /> : <BotIcon />}</ButtonLink>
  })
  return (
    <Row className={cn("items-start", card ? [CARD, "gap-2 px-3", ticket.stage === "blocked" && "opacity-70"] : "flex-nowrap")}>
      <ItemContent className={cn("min-w-0", card && "basis-full")}>
        <ItemTitle className="line-clamp-none block leading-6 wrap-anywhere">
          <Badge variant="outline" className="mr-1.5 align-middle">{ticket.label}</Badge>
          <a data-whole className="align-middle after:absolute after:inset-0" href={hrefTo(spec.key, "tickets", ticket.id)}>{ticket.title}</a>
        </ItemTitle>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <ItemDescription data-stage={ticket.stage} className={cn("line-clamp-3", card && "basis-full", ticket.stopped && "text-destructive")}><StageIcon stage={ticket.stage} className={cn("mr-1.5 inline size-3.5 align-[-0.125em]", !ticket.stopped && "text-(--stage)")} />{said}{ticket.since && " · "}{ticket.since && <Age since={ticket.since} />}</ItemDescription>
          {ticket.cloud && !latest.some((agent) => agent.cloud) && <CloudMark />}
          {ticket.pr && <ButtonLink size="xs" className="relative" href={hrefTo(spec.key, "tickets", ticket.id, true)}><GitPullRequestIcon />{ticket.pr.label}</ButtonLink>}
          {card && agents}
        </div>
      </ItemContent>
      {!card && agents.length > 0 && <ItemActions>{agents}</ItemActions>}
    </Row>
  )
}

export function Agents({ of }: { of: Agent[] }) {
  const agentUrl = useAgentUrl()
  return (
    <ItemGroup className="gap-0">
      {of.map((agent) => (
        <Item key={`${agent.threadId ?? agent.url}`} size="xs" render={<OutLink href={agentUrl(agent)} />}>
          <ItemMedia variant="icon">{agent.cloud ? <CloudIcon /> : <BotIcon />}</ItemMedia>
          <ItemContent>
            <ItemTitle>{agent.role}{agent.running && <Badge variant="secondary">Running</Badge>}</ItemTitle>
            <ItemDescription>{agent.cloud ? "Claude cloud session" : (agent.model ?? "T3 Code thread")} · started <Age since={agent.startedAt} past />{agent.asking && " · waiting for an answer"}</ItemDescription>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  )
}
