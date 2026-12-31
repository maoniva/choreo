// PROTOTYPE for issue #70: what the details of a thread keep of its ticket.
import { ChevronRightIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Title } from "@/components/status"
import { SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useLive, useNow, useTicket, type Finding, type Spec, type Ticket, type TicketDetails } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { clock, dayOf, lasting, plural } from "@/lib/words"
import { ArtifactsOf, FindingRow, thingsIn, usePosts } from "./parts"
import { useVariant } from "./variant"

function useTicketOf(thread: string) {
  const { state } = useLive()
  return state.specs.flatMap((spec) => spec.tickets.map((ticket) => ({ spec, ticket }))).find(({ ticket }) => ticket.agents.some((agent) => agent.threadId === thread))
}
function givenOf(of: { spec: Spec; ticket: Ticket }, value: TicketDetails, thread: string): Given {
  // A reviewer found these. The implementer was given them, in each round it worked on again.
  const found = value.rounds.flatMap((round) => round.findings.filter((each) => each.thread === thread))
  const given = value.rounds.flatMap((round) => (round.fix?.thread === thread ? round.findings : []))
  return { ...of, thread, value, findings: found.length > 0 ? found : given, isReview: found.length > 0 }
}
// A and C: a part of its own under the thread's header.
export function ThreadAbout({ thread }: { thread: string }) {
  const variant = useVariant()
  const of = useTicketOf(thread)
  const { value } = useTicket(of?.spec.key ?? "", of?.ticket.id ?? null)
  if (!of || !value || variant === "now" || variant === "B") return null
  const given = givenOf(of, value, thread)
  return variant === "A" ? <InTabs {...given} /> : <InAFold {...given} />
}
type Given = { spec: Spec; ticket: Ticket; thread: string; value: TicketDetails; findings: Finding[]; isReview: boolean }
const turnsOf = ({ value, thread }: Given) => value.rows.flatMap((row) => (row.turn?.agent.threadId === thread ? [row.turn] : []))
const TicketLink = ({ spec, ticket, className }: Given & { className?: string }) => <a href={hrefTo(spec.key, "tickets", ticket.id)} className={className}><span className="text-muted-foreground">{ticket.label}</span> {ticket.title}</a>
const saysOf = ({ findings, isReview }: Given) => (findings.length === 0 ? "no findings" : isReview ? `found ${findings.length}` : `${findings.filter((each) => each.state === "fixed").length} of ${findings.length} findings fixed`)

// A: a second tab, over the thread while it is open.
function InTabs(given: Given) {
  const [at, setAt] = useState("thread")
  const now = useNow()
  const things = thingsIn(usePosts(given.spec, given.ticket).filter((post) => turnsOf(given).some((turn) => turn.agent.startedAt <= post.postedAt && post.postedAt <= (turn.agent.endedAt ?? "9"))))
  return (
    <>
      <Tabs value={at} onValueChange={(to) => setAt(String(to))} className="shrink-0 border-b"><TabsList variant="line" className="gap-7 px-4 py-0 group-data-horizontal/tabs:h-10">{[["thread", "Thread"], ["report", "Report"]].map(([value, name]) => <TabsTrigger key={value} value={value} className="h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-1px]">{name}</TabsTrigger>)}</TabsList></Tabs>
      {at === "report" && (
        <div className="absolute inset-x-0 top-[calc(var(--header)+2.5rem+1px)] bottom-0 z-10 flex flex-col gap-5 overflow-y-auto bg-popover p-4 pb-20 md:top-[calc(3.5rem+2.5rem+1px)]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 [&_dt]:text-muted-foreground">
            <dt>Ticket</dt><dd><TicketLink {...given} className="underline underline-offset-4" /></dd>
            {turnsOf(given).toReversed().map((turn) => <div key={turn.id} className="contents"><dt>{turn.agent.role}</dt><dd>{dayOf(turn.agent.startedAt, now)}, {clock(turn.agent.startedAt)} · {lasting({ from: turn.agent.startedAt, to: turn.agent.endedAt ?? new Date(now).toISOString() })}{turn.agent.running && ", still running"}</dd></div>)}
          </dl>
          {given.findings.length > 0 && <section><h3 className="font-medium">{given.isReview ? "What it found" : "What it was given to fix"}</h3><ul className="divide-y">{given.findings.map((each) => <FindingRow key={each.id} of={each} says={given.isReview ? "state" : "both"} />)}</ul></section>}
          {things.length > 0 && <section className="flex flex-col gap-2"><h3 className="font-medium">Posted meanwhile</h3><ArtifactsOf things={things} /></section>}
        </div>
      )}
    </>
  )
}
// B: the thread's own header says what the agent does and for which ticket, and leads there. The ticket has the rest.
export function ThreadHeading({ thread, model, children }: { thread: string; model: string | null; children: ReactNode }) {
  const variant = useVariant()
  const of = useTicketOf(thread)
  const { value } = useTicket(of?.spec.key ?? "", variant === "B" ? of?.ticket.id ?? null : null)
  if (variant !== "B" || !of) return children
  // The ticket names a thread by its first work. What it does now is its newest turn.
  const turns = value ? turnsOf(givenOf(of, value, thread)).map((turn) => turn.agent) : []
  const agent = (turns.length > 0 ? turns : of.ticket.agents.filter((each) => each.threadId === thread)).reduce((last, each) => (each.startedAt > last.startedAt ? each : last))
  const about = [model, value && saysOf(givenOf(of, value, thread))].filter(Boolean).join(" · ")
  return (
    <a href={hrefTo(of.spec.key, "tickets", of.ticket.id)} aria-label={`${agent.role}, ${about}. To the ticket ${of.ticket.label} ${of.ticket.title}`} className="group/to flex min-w-0 flex-1 flex-col justify-center self-stretch rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      <SheetTitle className="truncate text-sm leading-tight"><Title running={agent.running}>{agent.role}</Title><span className="text-xs font-normal text-muted-foreground"> · {about}</span></SheetTitle>
      <SheetDescription className="flex items-center gap-0.5 text-xs leading-tight group-hover/to:text-foreground"><span className="truncate">{of.ticket.label} {of.ticket.title}</span><ChevronRightIcon aria-hidden className="size-3.5 shrink-0" /></SheetDescription>
    </a>
  )
}
// C: what it came to, folded over the thread.
function InAFold(given: Given) {
  const [open, setOpen] = useState(false)
  return (
    <div className="shrink-0 border-b bg-muted/40">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-10 w-full items-center gap-2 px-4 text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
        <ChevronRightIcon className={open ? "size-4 rotate-90" : "size-4"} /><span className="font-medium">{given.isReview ? "What it found" : "What it worked on"}</span><span className="ml-auto text-xs text-muted-foreground">{given.isReview ? plural(given.findings.length, "finding") : saysOf(given)}</span>
      </button>
      {open && <div className="max-h-[45dvh] overflow-y-auto px-4 pb-3"><p><TicketLink {...given} className="underline underline-offset-4" /></p><ul className="divide-y">{given.findings.map((each) => <FindingRow key={each.id} of={each} says={given.isReview ? "state" : "both"} />)}</ul></div>}
    </div>
  )
}
