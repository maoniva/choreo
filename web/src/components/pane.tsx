import { useRef, useState, type ReactNode } from "react"
import { ActivityFeed, Notes } from "@/components/activity-feed"
import { Description, Lines, Outside, PullRequest } from "@/components/description"
import { DetailSheet } from "@/components/detail-sheet"
import { Age } from "@/components/links"
import { SaidList } from "@/components/said"
import { Failed } from "@/components/status"
import { Agents, CloudMark } from "@/components/tickets"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useLive, type Activity, type Failure, type Spec, type Ticket } from "@/lib/live"
import { conversation } from "@/lib/posts"
import { checksText, clock, plural, stageText, stateOf, times } from "@/lib/words"
import { TicketVariant } from "@/prototype/ticket"
import { useVariant } from "@/prototype/variant"

export type View = "update" | "issue" | "pull"
// A ticket, or without one the spec itself, and what happened to it if that was opened.
export type Subject = { ticket: Ticket | null; event: Activity | null; view: View }

type Waiting = { title: string; failure: Failure | null }
export function Pane({ spec: given, subject, waiting = null, onClose }: { spec: Spec | null; subject: Subject | null; waiting?: Waiting | null; onClose: () => void }) {
  const variant = useVariant()
  // What it showed stays while it slides away.
  const last = useRef<{ spec: Spec; subject: Subject } | null>(null)
  if (given && subject) last.current = { spec: given, subject }
  if (waiting) return (
    <DetailSheet open onClose={onClose} title={waiting.title}>
      <div className="p-4 pt-0 text-sm">{waiting.failure?.lasting ? <Failed of={waiting.failure} /> : <Lines />}</div>
    </DetailSheet>
  )
  if (!last.current) return null
  const { spec, subject: shown } = last.current
  const { ticket, event } = shown
  const about = ticket
    ? <>{stageText(ticket)}{ticket.since && <> · <Age since={ticket.since} /></>}{ticket.cloud && <CloudMark />}</>
    : <>{stateOf(spec)} · started <Age since={spec.startedAt} past /></>
  const { label, title } = ticket ?? spec
  if (ticket && variant !== "now") return (
    <DetailSheet bare className={variant === "C" ? "data-[side=right]:w-[min(72rem,94vw)] data-[side=right]:sm:max-w-none" : "data-[side=right]:sm:max-w-xl"} open={subject !== null} onClose={onClose} title={title}>
      <TicketVariant key={`${variant} ${spec.key} ${ticket.id}`} variant={variant} spec={spec} ticket={ticket} pull={shown.view === "pull"} about={about} />
    </DetailSheet>
  )
  return (
    <DetailSheet open={subject !== null} onClose={onClose} title={<><span className="text-muted-foreground">{label}</span> {title}</>} about={about}>
      <Views key={`${ticket?.id} ${event?.id} ${shown.view}`} spec={spec} subject={shown} />
    </DetailSheet>
  )
}

function Views({ spec, subject: { ticket, event, view } }: { spec: Spec; subject: Subject }) {
  const [at, setAt] = useState<View>(view)
  const of = ticket ?? spec
  const about = { spec: spec.key, ticket: ticket?.id ?? null }
  const tabs: { view: View; name: string; url: string | null; show: ReactNode }[] = [
    ...(event && event.notes.length > 0 ? [{ view: "update" as const, name: "Update", url: of.url, show: <><p className="font-medium">{event.title}<span className="font-normal text-muted-foreground"> · {clock(event.at)}</span></p><Notes of={event.notes} /></> }] : []),
    ...(of.url ? [{ view: "issue" as const, name: ticket ? "Ticket" : "Spec", url: of.url, show: <><Description of={{ ...about, view: "issue" }} url={of.url} />{ticket ? <TicketBody spec={spec} ticket={ticket} /> : <SpecBody spec={spec} />}</> }] : []),
    ...(of.pr ? [{ view: "pull" as const, name: of.pr.label, url: of.pr.url, show: <PullRequest of={{ ...about, view: "pull" }} url={of.pr.url} /> }] : []),
  ]
  const now = tabs.find((each) => each.view === at) ?? tabs[0]
  if (!now) return null
  return (
    <Tabs value={now.view} onValueChange={(to) => setAt(to as View)} className="gap-0">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-popover px-4">
        <TabsList variant="line" className="gap-7 p-0 group-data-horizontal/tabs:h-9">
          {tabs.map(({ view, name }) => <TabsTrigger key={view} value={view} className="h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-1px]">{name}</TabsTrigger>)}
        </TabsList>
        {now.url && <Outside url={now.url} />}
      </div>
      {tabs.map(({ view, show }) => <TabsContent key={view} value={view} className="flex flex-col gap-5 p-4">{show}</TabsContent>)}
    </Tabs>
  )
}

function TicketBody({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const { groups } = useLive()
  const said = conversation(groups, spec).filter((each) => (each.kind === "post" ? each.post.ticket : each.kind === "reply" ? each.to?.ticket : each.ticket?.id) === ticket.id)
  const checks = checksText(ticket.pr)
  const facts = [ticket.round > 0 && plural(ticket.round, "review round"), ticket.runs > 1 && `attempt ${ticket.runs}`, ticket.failedChecks > 0 && `checks failed ${times(ticket.failedChecks)}`, checks && `checks: ${checks}`].filter(Boolean).join(" · ")
  return (
    <>
      {facts && <p className="text-muted-foreground">{facts}</p>}
      {ticket.stopped && <Alert variant="destructive"><AlertTitle>Stopped</AlertTitle><AlertDescription className="wrap-anywhere">{ticket.stopped}</AlertDescription></Alert>}
      {ticket.paused && <Alert variant="destructive"><AlertTitle>Paused</AlertTitle><AlertDescription className="wrap-anywhere">{ticket.paused}</AlertDescription></Alert>}
      <Part title="Agents">{ticket.agents.length > 0 ? <Agents of={ticket.agents} /> : <p className="text-muted-foreground">No agent has started on this ticket.</p>}</Part>
      {said.length > 0 && <Part title="Messages"><div className="-mx-4"><SaidList said={said} spec={spec} className="px-4 [--gutter:1rem]" /></div></Part>}
      <Part title="Activity"><ActivityFeed spec={spec} ticket={ticket} /></Part>
    </>
  )
}
const SpecBody = ({ spec }: { spec: Spec }) => spec.agents.length > 0 && <Part title="Agents on the spec itself"><Agents of={spec.agents.slice(0, 5)} /></Part>
const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="flex flex-col gap-2"><h3 className="font-medium">{title}</h3>{children}</section>
