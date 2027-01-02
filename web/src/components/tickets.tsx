import { BotIcon, CloudIcon, GitPullRequestIcon, HourglassIcon } from "lucide-react"
import { Age, ButtonLink, OutLink, agentUrl } from "@/components/links"
import { FINGER, Row, Rows, Section, SOFT, StageSection, tipsWhereCut } from "@/components/section"
import { Title } from "@/components/status"
import { Written } from "@/components/ticket-number"
import { StageIcon } from "@/components/stage-icon"
import { Badge } from "@/components/ui/badge"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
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
      {waits && <div className="flex max-h-2/5 shrink-0 flex-col gap-1 overflow-y-auto px-2 py-3">{waits}</div>}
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
          <Rows>{landed.tickets.map((ticket) => <TicketRow key={ticket.id} spec={spec} ticket={ticket} short />)}</Rows>
        </StageSection>
      )}
    </>
  )
}

// Fills the room it is given with the sections of the list side by side. Each scrolls by itself, and an empty one is left out.
function Board({ spec, groups }: { spec: Spec; groups: { group: StageGroup; tickets: Ticket[] }[] }) {
  return (
    <div className="flex min-h-0 flex-1 gap-2 px-2 pt-3">
      {groups.filter(({ tickets }) => tickets.length > 0).map(({ group, tickets }) => (
        <section key={group.name} data-stage={group.as} aria-label={group.name} className="flex min-w-0 flex-1 flex-col">
          <h2 className="flex h-9 shrink-0 items-center gap-2 rounded-md bg-(--stage)/12 px-3 text-sm font-medium text-(--stage)">
            <StageIcon stage={group.as} className="size-4" />{group.name}<span className="font-normal text-muted-foreground tabular-nums">{tickets.length}</span>
          </h2>
          <div role="list" tabIndex={0} aria-label={`${group.name} tickets`} className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain pb-[calc(env(safe-area-inset-bottom)+0.5rem)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
            {tickets.map((ticket) => <TicketRow key={ticket.id} spec={spec} ticket={ticket} short />)}
          </div>
        </section>
      ))}
    </div>
  )
}

export const CloudMark = ({ className }: { className?: string }) => <CloudIcon role="img" aria-label="Built in the cloud" className={cn("size-4 text-muted-foreground", className)} />

// What a ticket is at.
function Standing({ ticket }: { ticket: Ticket }) {
  const checks = ticket.stage === "checks" || ticket.stage === "merging" ? checksText(ticket.pr) : ""
  const said = [stageText(ticket), checks, ticket.failedChecks > 0 && `checks failed ${times(ticket.failedChecks)}`, ticket.asks && "waits for an answer"].filter(Boolean).join(" · ")
  return <ItemDescription data-stage={ticket.stage} className={cn("line-clamp-3", ticket.stopped && "text-destructive")}><StageIcon stage={ticket.stage} className={cn("mr-1.5 inline size-3.5 align-[-0.125em]", !ticket.stopped && "text-(--stage)")} /><Written>{said}</Written></ItemDescription>
}

// A press anywhere opens the ticket's pane, which has its agents too, but on its pull request. `short` in a column of the board, and once it landed.
function TicketRow({ spec, ticket, short = false }: { spec: Spec; ticket: Ticket; short?: boolean }) {
  const isLanded = ticket.stage === "landed"
  const time = isLanded ? ticket.took && <span title="From its start to its landing">{lasting(ticket.took)}</span> : ticket.since && <Age since={ticket.since} />
  const href = hrefTo(spec.key, "tickets", ticket.id)
  // A short row is a link itself, so that what the time says on hover can be reached. The other has a second one in it.
  return (
    <Row size={short ? "xs" : "default"} className="flex-nowrap items-stretch" {...tipsWhereCut(ticket.title)} render={short ? <a href={href} /> : undefined}>
      <ItemContent className="min-w-0 justify-center">
        <ItemTitle className={cn("wrap-anywhere", short && "font-normal", isLanded ? "line-clamp-2" : "line-clamp-none block", !short && "leading-6")}>
          {short ? <><span className={ticket.order === null ? "text-muted-foreground" : undefined}><Written beside>{ticket.label}</Written></span> <Written>{ticket.title}</Written></> : (
            <a data-whole className="outline-none after:absolute after:inset-0" href={href}>{ticket.order === null ? <Badge variant="outline" className="mr-0.5 align-middle">{ticket.label}</Badge> : <Written beside>{ticket.label}</Written>} <span className="align-middle"><Written>{ticket.title}</Written></span></a>
          )}
        </ItemTitle>
        {!isLanded && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Standing ticket={ticket} />
            {!short && ticket.pr && <ButtonLink size="xs" className={FINGER} href={hrefTo(spec.key, "tickets", ticket.id, true)}><GitPullRequestIcon />{ticket.pr.label}</ButtonLink>}
          </div>
        )}
      </ItemContent>
      {(ticket.cloud || time) && (
        <div className="flex shrink-0 flex-col items-end justify-between gap-1 text-xs text-muted-foreground tabular-nums">
          {ticket.cloud && <CloudMark className="size-3.5" />}
          {time && <span className="mt-auto">{time}</span>}
        </div>
      )}
    </Row>
  )
}

export function Agents({ of }: { of: Agent[] }) {
  return (
    <ItemGroup className="gap-0">
      {of.map((agent) => (
        <Item key={`${agent.threadId ?? agent.url}`} size="xs" className={SOFT} render={<OutLink href={agentUrl(agent)} />}>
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
