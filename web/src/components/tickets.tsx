import { BotIcon, CloudIcon, GitPullRequestIcon, HourglassIcon } from "lucide-react"
import { Age, ButtonLink, OutLink, agentUrl } from "@/components/links"
import { Row, Rows, Section, StageSection } from "@/components/section"
import { Title } from "@/components/status"
import { TicketNumber } from "@/components/ticket-number"
import { renamed, useVariant } from "@/lib/numbers"
import { StageIcon } from "@/components/stage-icon"
import { Badge } from "@/components/ui/badge"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { useLive, type Agent, type Spec, type Ticket } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { cn } from "@/lib/utils"
import { checksText, lasting, modelName, STAGE_GROUPS, stageText, ticketsIn, times, type StageGroup } from "@/lib/words"

// As a board where its columns fit, and otherwise as a list of the same groups.
export function Tickets({ spec, board }: { spec: Spec; board: boolean }) {
  const { state } = useLive()
  const known = (label: string) => { const other = [...state.specs, ...state.past].find((each) => each.label === label && each.workspace === spec.workspace); return other && other.status !== "next" ? hrefTo(other.key) : null }
  const groups = STAGE_GROUPS.map((group) => ({ group, tickets: ticketsIn(spec, group) }))
  const landed = groups.at(-1)!
  const moving = groups.slice(0, -1).filter(({ tickets }) => tickets.length > 0).reverse()
  const waits = spec.waitsFor.length > 0 && (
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
  )
  if (board && spec.tickets.length > 0) return (
    <>
      {waits && <div className="flex max-h-2/5 shrink-0 flex-col gap-1 overflow-y-auto px-4 py-3">{waits}</div>}
      <Board spec={spec} groups={groups} />
    </>
  )
  return (
    <>
      {waits}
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

// Fills the room it is given with the sections of the list side by side. Each scrolls by itself, and an empty one is left out.
function Board({ spec, groups }: { spec: Spec; groups: { group: StageGroup; tickets: Ticket[] }[] }) {
  return (
    <div className="flex min-h-0 flex-1 gap-3 px-4 pt-3">
      {groups.filter(({ tickets }) => tickets.length > 0).map(({ group, tickets }) => (
        <section key={group.name} data-stage={group.as} aria-label={group.name} className="flex min-w-0 flex-1 flex-col">
          <h2 className="flex h-9 shrink-0 items-center gap-2 rounded-md bg-(--stage)/12 px-4 text-sm font-medium text-(--stage)">
            <StageIcon stage={group.as} className="size-4" />{group.name}<span className="font-normal text-muted-foreground tabular-nums">{tickets.length}</span>
          </h2>
          <div role="list" tabIndex={0} aria-label={`${group.name} tickets`} className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom)+0.5rem)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
            {tickets.map((ticket) => (group.as === "landed" ? <LandedRow key={ticket.id} spec={spec} ticket={ticket} column /> : <ColumnRow key={ticket.id} spec={spec} ticket={ticket} />))}
          </div>
        </section>
      ))}
    </div>
  )
}

// How long it took goes beside the title, or under it in a narrow column. On a phone the cloud is at the top and the time at the bottom.
const LandedRow = ({ spec, ticket, column = false }: { spec: Spec; ticket: Ticket; column?: boolean }) => (
  <Row size="xs" className="gap-y-0" render={<a href={hrefTo(spec.key, "tickets", ticket.id)} />}>
    <ItemContent className={cn("min-w-0 grow-999", column ? "basis-60" : "basis-40")}><ItemTitle className="line-clamp-2 font-normal wrap-anywhere"><TicketNumber id={ticket.id} label={ticket.label} /> {ticket.title}</ItemTitle></ItemContent>
    {(ticket.took || ticket.cloud) && (
      <div className={cn("flex grow items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums", !column && "max-sm:flex-col-reverse max-sm:items-end max-sm:gap-0.5 max-sm:self-stretch max-sm:py-0.5")}>
        <span title="From its start to its landing">{ticket.took && lasting(ticket.took)}</span>{ticket.cloud ? <CloudMark className="size-3.5" /> : <span className="size-3.5 max-sm:hidden" />}
      </div>
    )}
  </Row>
)

// On the board. Its agents and its pull request are in its pane.
const ColumnRow = ({ spec, ticket }: { spec: Spec; ticket: Ticket }) => (
  <Row size="xs" render={<a href={hrefTo(spec.key, "tickets", ticket.id)} />}>
    <ItemContent className="min-w-0">
      <ItemTitle className="line-clamp-none font-normal wrap-anywhere"><TicketNumber id={ticket.id} label={ticket.label} /> {ticket.title}</ItemTitle>
      <div className="flex items-start gap-2"><Standing ticket={ticket} className="min-w-0 flex-1" />{ticket.cloud && <CloudMark className="mt-px size-3.5 shrink-0" />}</div>
    </ItemContent>
  </Row>
)

export const CloudMark = ({ className }: { className?: string }) => <CloudIcon role="img" aria-label="Built in the cloud" className={cn("size-4 text-muted-foreground", className)} />

// What a ticket is at, and since when.
function Standing({ ticket, className }: { ticket: Ticket; className?: string }) {
  const checks = ticket.stage === "checks" || ticket.stage === "merging" ? checksText(ticket.pr) : ""
  const said = [renamed(stageText(ticket), useVariant()), checks, ticket.failedChecks > 0 && `checks failed ${times(ticket.failedChecks)}`, ticket.asks && "waits for an answer"].filter(Boolean).join(" · ")
  return <ItemDescription data-stage={ticket.stage} className={cn("line-clamp-3", ticket.stopped && "text-destructive", className)}><StageIcon stage={ticket.stage} className={cn("mr-1.5 inline size-3.5 align-[-0.125em]", !ticket.stopped && "text-(--stage)")} />{said}{ticket.since && <> · <span className="whitespace-nowrap"><Age since={ticket.since} /></span></>}</ItemDescription>
}

// A press anywhere opens the ticket's pane, but on its pull request, or on an icon, which opens an agent's thread.
function TicketRow({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const running = ticket.agents.filter((agent) => agent.running)
  const latest = running.length > 0 ? running : ticket.agents.slice(0, 1)
  const agents = latest.map((agent) => {
    return <ButtonLink key={agent.threadId ?? agent.url} size="icon" className="relative" aria-label={`${agent.role} of ${ticket.label}`} title={agent.role} href={agentUrl(agent)}>{agent.cloud ? <CloudIcon /> : <BotIcon />}</ButtonLink>
  })
  return (
    <Row className="flex-nowrap items-start">
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none block leading-6 wrap-anywhere">
          {useVariant() === "A" ? <span className="mr-1.5 inline-flex align-middle"><TicketNumber id={ticket.id} label={ticket.label} /></span> : <Badge variant="outline" className="mr-1.5 align-middle"><TicketNumber id={ticket.id} label={ticket.label} /></Badge>}
          <a data-whole className="align-middle after:absolute after:inset-0" href={hrefTo(spec.key, "tickets", ticket.id)}>{ticket.title}</a>
        </ItemTitle>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Standing ticket={ticket} />
          {ticket.cloud && !latest.some((agent) => agent.cloud) && <CloudMark />}
          {ticket.pr && <ButtonLink size="xs" className="relative" href={hrefTo(spec.key, "tickets", ticket.id, true)}><GitPullRequestIcon />{ticket.pr.label}</ButtonLink>}
        </div>
      </ItemContent>
      {agents.length > 0 && <ItemActions>{agents}</ItemActions>}
    </Row>
  )
}

export function Agents({ of }: { of: Agent[] }) {
  return (
    <ItemGroup className="gap-0">
      {of.map((agent) => (
        <Item key={`${agent.threadId ?? agent.url}`} size="xs" render={<OutLink href={agentUrl(agent)} />}>
          <ItemMedia variant="icon">{agent.cloud ? <CloudIcon /> : <BotIcon />}</ItemMedia>
          <ItemContent>
            <ItemTitle><Title running={agent.running}>{agent.role}</Title></ItemTitle>
            <ItemDescription>{agent.cloud ? "Claude cloud session" : (modelName(agent.model) ?? "T3 Code thread")} · started <Age since={agent.startedAt} past />{agent.asking && " · waiting for an answer"}</ItemDescription>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  )
}
