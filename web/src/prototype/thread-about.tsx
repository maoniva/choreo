// PROTOTYPE for issue #70: what the details of a thread keep of its ticket.
import { ChevronRightIcon } from "lucide-react"
import { useState } from "react"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useLive, useNow, useTicket, type Finding, type Spec, type Ticket, type TicketDetails } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { clock, dayOf, lasting, plural } from "@/lib/words"
import { ArtifactsOf, FindingRow, thingsIn, usePosts } from "./parts"
import { useVariant } from "./variant"

export function ThreadAbout({ thread }: { thread: string }) {
  const variant = useVariant()
  const { state } = useLive()
  const of = state.specs.flatMap((spec) => spec.tickets.map((ticket) => ({ spec, ticket }))).find(({ ticket }) => ticket.agents.some((agent) => agent.threadId === thread))
  const { value } = useTicket(of?.spec.key ?? "", of?.ticket.id ?? null)
  if (!of || !value || variant === "now") return null
  // A reviewer found these. The implementer was given them, in each round it worked on again.
  const found = value.rounds.flatMap((round) => round.findings.filter((each) => each.thread === thread))
  const given = value.rounds.flatMap((round) => (round.fix?.thread === thread ? round.findings : []))
  const given_ = { ...of, thread, value, findings: found.length > 0 ? found : given, isReview: found.length > 0 }
  return variant === "A" ? <InTabs {...given_} /> : variant === "B" ? <InOneLine {...given_} /> : <InAFold {...given_} />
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
// B: only the way back to the ticket, which has the rest.
const InOneLine = (given: Given) => (
  <a href={hrefTo(given.spec.key, "tickets", given.ticket.id)} className="flex h-10 shrink-0 items-center gap-2 border-b px-4 text-sm outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
    <span className="min-w-0 flex-1 truncate"><span className="text-muted-foreground">{given.ticket.label}</span> {given.ticket.title}</span><span className="shrink-0 text-xs text-muted-foreground">{saysOf(given)}</span><ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
  </a>
)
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
