import { ChevronRightIcon, CircleDotIcon, CloudIcon, HourglassIcon, GitPullRequestIcon, MessageSquareIcon } from "lucide-react"
import type { ReactNode } from "react"
import { Artifacts } from "@/components/artifacts"
import { Age, ButtonLink, OutLink, useAgentUrl } from "@/components/links"
import { useNeeds } from "@/components/needs"
import { Prose } from "@/components/prose"
import { PostLinks } from "@/components/said"
import { StageIcon } from "@/components/stage-icon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Item, ItemActions, ItemContent, ItemDescription, ItemFooter, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { useLive, type Agent, type Spec, type Ticket } from "@/lib/live"
import { newestBuild, postsOf } from "@/lib/posts"
import { hrefTo } from "@/lib/route"
import { checksText, STAGE_ORDER, STAGES, times } from "@/lib/words"

export function Tickets({ spec }: { spec: Spec }) {
  const { state } = useLive()
  const needs = useNeeds(spec)
  const build = newestBuild(postsOf(state, spec))
  const by = (stage: Ticket["stage"]) => spec.tickets.filter((ticket) => ticket.stage === stage)
  const landed = by("landed").reverse()
  const moving = STAGE_ORDER.filter((stage) => stage !== "landed" && by(stage).length > 0).reverse()
  return (
    <div className="flex flex-col gap-6">
      {spec.waitsFor.length > 0 && (
        <Section title="Waiting for">
          <ItemGroup className="gap-2">
            {spec.waitsFor.map((each) => (
              <Item key={each.label} variant="muted" size="sm" render={<OutLink href={each.url} />}>
                <ItemMedia variant="icon"><HourglassIcon /></ItemMedia>
                <ItemContent><ItemTitle className="line-clamp-2">{each.label} {each.title}</ItemTitle><ItemDescription>This run goes on by itself once it is done.</ItemDescription></ItemContent>
              </Item>
            ))}
          </ItemGroup>
        </Section>
      )}
      {needs.length > 0 && <Section title="Needs you"><div className="flex flex-col gap-3">{needs.map((need) => <div key={need.id}>{need.show}</div>)}</div></Section>}
      {build && (
        <Section title="Try this build">
          <Card size="sm">
            <CardHeader><CardTitle>{build.title}</CardTitle><CardDescription><Age since={build.postedAt} past /></CardDescription></CardHeader>
            <CardContent className="flex flex-col gap-3">
              <PostLinks post={build} />
              {(build.text || build.artifacts.length > 0) && <Fold title="About this build"><div className="flex flex-col gap-3 pt-2">{build.text && <Prose text={build.text} />}<Artifacts of={build.artifacts} /></div></Fold>}
            </CardContent>
          </Card>
        </Section>
      )}
      {moving.map((stage) => (
        <Section key={stage} title={STAGES[stage]} count={by(stage).length}>
          <ItemGroup className="grid gap-2.5 lg:grid-cols-2">{by(stage).map((ticket) => <TicketItem key={ticket.id} spec={spec} ticket={ticket} />)}</ItemGroup>
        </Section>
      ))}
      {landed.length > 0 && (
        <Fold title={`Landed (${landed.length})`} open={moving.length === 0}>
          <ItemGroup className="gap-0 pt-1">
            {landed.map((ticket) => (
              <Item key={ticket.id} size="xs" render={<a href={hrefTo(spec.key, "tickets", ticket.id)} />}>
                <ItemMedia variant="icon"><StageIcon stage="landed" className="text-muted-foreground" /></ItemMedia>
                <ItemContent><ItemTitle className="line-clamp-2 font-normal"><span className="text-muted-foreground">{ticket.label}</span> {ticket.title}</ItemTitle></ItemContent>
                {ticket.cloud && <CloudMark />}
              </Item>
            ))}
          </ItemGroup>
        </Fold>
      )}
      {spec.agents.length > 0 && <Fold title={`Agents on the spec itself (${spec.agents.length})`}><Agents of={spec.agents} /></Fold>}
    </div>
  )
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return <section className="flex flex-col gap-2.5"><h2 className="flex items-center gap-2 text-sm font-medium">{title}{count !== undefined && <Badge variant="secondary">{count}</Badge>}</h2>{children}</section>
}
function Fold({ title, open = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <Collapsible defaultOpen={open} className="group/fold">
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="-ml-2" />}><ChevronRightIcon className="transition-transform group-data-open/fold:rotate-90" />{title}</CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}
export const CloudMark = () => <CloudIcon role="img" aria-label="Built in the cloud" className="size-4 text-muted-foreground" />

function TicketItem({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const agentUrl = useAgentUrl()
  const running = ticket.agents.filter((agent) => agent.running)
  const latest = running.length > 0 ? running : ticket.agents.slice(0, 1)
  const checks = ticket.stage === "checks" || ticket.stage === "merging" ? checksText(ticket.pr) : ""
  const said = [ticket.note !== STAGES[ticket.stage] && ticket.note, checks, ticket.failedChecks > 0 && `checks failed ${times(ticket.failedChecks)}`, ticket.asks && "waits for an answer"].filter(Boolean).join(" · ")
  return (
    <Item variant="outline" size="sm" role="listitem" className="items-start">
      <ItemMedia variant="icon"><StageIcon stage={ticket.stage} /></ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-3"><a className="hover:underline" href={hrefTo(spec.key, "tickets", ticket.id)}><span className="text-muted-foreground">{ticket.label}</span> {ticket.title}</a></ItemTitle>
        <ItemDescription className={ticket.stopped ? "text-destructive" : ""}>{said}</ItemDescription>
      </ItemContent>
      <ItemActions className="self-start text-xs text-muted-foreground">{ticket.cloud && <CloudMark />}{ticket.since && <Age since={ticket.since} />}</ItemActions>
      <ItemFooter className="flex-wrap justify-start">
        <ButtonLink href={ticket.url}><CircleDotIcon />Ticket</ButtonLink>
        {ticket.pr && <ButtonLink href={ticket.pr.url}><GitPullRequestIcon />{ticket.pr.label}</ButtonLink>}
        {latest.map((agent) => <ButtonLink key={agent.threadId ?? agent.url} href={agentUrl(agent)}>{agent.cloud ? <CloudIcon /> : <MessageSquareIcon />}{agent.role.replace(/, round \d+$/, "")}</ButtonLink>)}
      </ItemFooter>
    </Item>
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
