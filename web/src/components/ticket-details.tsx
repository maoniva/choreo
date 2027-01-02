import { BotIcon, CloudIcon } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"
import { Comments } from "@/components/comments"
import { Description, Outside, PullRequest } from "@/components/description"
import { DetailTabs } from "@/components/detail-sheet"
import { Age, OutLink, agentUrl } from "@/components/links"
import { PullRow } from "@/components/pull-row"
import { Title } from "@/components/status"
import { CloudMark } from "@/components/tickets"
import { Written } from "@/components/ticket-number"
import { TicketTimeline } from "@/components/ticket-timeline"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import type { Agent, Spec, Ticket } from "@/lib/live"
import { isWherePut } from "@/lib/screen"
import { cn } from "@/lib/utils"
import { modelName, STAGES, stageText } from "@/lib/words"

export type TicketTab = "timeline" | "ticket" | "pull"

// What is in the details of a ticket: a small header, which makes room as the reader scrolls down, and its tabs.
export function TicketDetails({ spec, ticket, tab, onTab }: { spec: Spec; ticket: Ticket; tab: TicketTab; onTab: (to: TicketTab) => void }) {
  const at = tab === "pull" && !ticket.pr ? "timeline" : tab
  const { head, box, isSmall, expand, on } = useSmallHead()
  const title = useFittedTitle(`${ticket.label} ${ticket.title}`)
  const of = { spec: spec.key, ticket: ticket.id }
  return (
    <Tabs value={at} onValueChange={(to) => { expand(); onTab(to as TicketTab) }} className="relative isolate min-h-0 flex-1 gap-0">
      {/* Over what scrolls, which leaves room for the whole of it: so nothing that is read moves as it gets smaller. */}
      <div ref={head} data-slot="details-head" data-small={isSmall || undefined} className="group/head absolute inset-x-0 top-0 z-10 border-b bg-popover" {...on.head}>
        <div className="px-4 pt-2 md:pt-3.5">
          <SheetTitle ref={title} className={cn("leading-snug wrap-anywhere md:mr-8", isSmall && "truncate")}><span><span className={ticket.order === null ? "text-muted-foreground" : undefined}><Written beside>{ticket.label}</Written></span> <Written>{ticket.title}</Written></span></SheetTitle>
          <div inert={isSmall} className="grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-200 group-data-small/head:grid-rows-[0fr] group-data-small/head:opacity-0 motion-reduce:transition-none">
            <div className="min-h-0 overflow-hidden"><WhoWorks ticket={ticket} /></div>
          </div>
        </div>
        <DetailTabs<TicketTab> tabs={[{ value: "timeline", name: "Timeline" }, { value: "ticket", name: "Ticket" }, ...(ticket.pr ? [{ value: "pull", name: "PR" } as const] : [])]}>
          {at === "ticket" && <Outside url={ticket.url} />}
        </DetailTabs>
        {at === "pull" && <PullRow of={{ ...of, view: "pull" }} url={ticket.pr!.url} label={ticket.pr!.label} />}
        <Alarms ticket={ticket} />
      </div>
      <div ref={box} key={at} data-slot="details-scroll" data-scrolls {...on.box} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-(--head) [scrollbar-gutter:stable] scroll-pt-(--head) pb-[calc(env(safe-area-inset-bottom)+1rem)] select-text">
        <TabsContent value="timeline"><TicketTimeline spec={spec} ticket={ticket} /></TabsContent>
        <TabsContent value="ticket" className="flex flex-col gap-6 p-4"><Description of={{ ...of, view: "issue" }} url={ticket.url} whole /><Comments of={of} /></TabsContent>
        {ticket.pr && <TabsContent value="pull" className="flex flex-col gap-5 p-4"><PullRequest of={{ ...of, view: "pull" }} url={ticket.pr.url} /></TabsContent>}
      </div>
    </Tabs>
  )
}

// Who works on it, or without anyone its stage, and at the right how long it has been in that stage.
function WhoWorks({ ticket }: { ticket: Ticket }) {
  const working = ticket.agents.filter((agent) => agent.running)
  return (
    <div className="flex items-start justify-between gap-3 pt-1 text-muted-foreground">
      <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {working.map((agent) => <Working key={agent.threadId ?? agent.url} agent={agent} ticket={ticket} />)}
        {working.length === 0 && <SheetDescription className={cn("wrap-anywhere", ticket.stopped && "text-destructive")}><Written>{stageText(ticket)}</Written></SheetDescription>}
        {ticket.cloud && !working.some((agent) => agent.cloud) && <CloudMark />}
      </div>
      <p className="shrink-0 leading-7 tabular-nums">{ticket.order !== null && ticket.label}{ticket.order !== null && ticket.since && " · "}{ticket.since && <Age since={ticket.since} />}</p>
    </div>
  )
}

// What runs for a ticket is at the ticket's own stage.
function Working({ agent, ticket }: { agent: Agent; ticket: Ticket }) {
  const Icon = agent.cloud ? CloudIcon : BotIcon
  const stage = STAGES[ticket.stage]
  const who = [agent.role, agent.cloud ? "Claude cloud session" : modelName(agent.model)].filter(Boolean).join(", ")
  return (
    <OutLink href={agentUrl(agent)} aria-label={`${stage}: ${who}`} title={who} data-stage={ticket.stage}
      className="relative flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium text-foreground outline-none after:absolute after:-inset-x-1 after:-inset-y-2.5 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset">
      <Icon aria-hidden className="size-3.5 text-(--stage)" /><Title running>{stage}</Title>
    </OutLink>
  )
}

function Alarms({ ticket: { stopped, paused } }: { ticket: Ticket }) {
  const alarm = (title: string, why: string | null) => why && <Alert variant="destructive"><AlertTitle>{title}</AlertTitle><AlertDescription className="wrap-anywhere"><Written>{why}</Written></AlertDescription></Alert>
  if (!stopped && !paused) return null
  // In the header, since the timeline opens at its foot. A long reason scrolls by itself, so that it leaves room for what is below.
  return <div data-slot="alarms" className="flex max-h-[30dvh] flex-col gap-3 overflow-y-auto overscroll-contain border-t px-4 py-3 select-text">{alarm("Stopped", stopped)}{alarm("Paused", paused)}</div>
}

const SIZES = [16, 15, 14]
// A title that gets a little smaller to stay on one line, and wraps only where even the smallest is too wide.
function useFittedTitle(text: string) {
  const title = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const at = title.current!
    const words = at.firstElementChild!
    const fit = () => {
      at.style.whiteSpace = "nowrap"
      for (const size of SIZES) {
        at.style.fontSize = `${size}px`
        if (words.getBoundingClientRect().width <= at.getBoundingClientRect().width) break
      }
      at.style.whiteSpace = ""
    }
    let width = at.clientWidth
    const resized = new ResizeObserver(() => { if (at.clientWidth !== width) { width = at.clientWidth; fit() } })
    resized.observe(at)
    fit()
    void document.fonts.ready.then(fit)
    return () => resized.disconnect()
  }, [text])
  return title
}

const TURN = 12 // How far the reader scrolls one way before the header follows.
const ROOM = 48 // About what it gives up. Nearer to the top than this, there would be a gap below it.
// A header that gets smaller as the reader scrolls down, and is whole again on the way up. A scroll of ours, such as to the newest, leaves it as it is. `--head` is the height of the whole one.
function useSmallHead() {
  const head = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [isSmall, setIsSmall] = useState(false)
  const small = useRef(false)
  const turned = useRef(0) // As far up as it was scrolled while the header is whole, and as far down while it is small.
  const whole = useRef(0) // The `--head` that was last set.
  const own = useRef(0) // How high the whole header is without the list that can be open in it.
  const set = (to: boolean) => { small.current = to; setIsSmall(to) }
  const measure = () => {
    const at = head.current
    if (!at) return
    const list = at.querySelector<HTMLElement>("[data-slot=checks-list]")?.offsetHeight ?? 0
    // Not while it is small or anything in it is on its way, when its height says nothing of the whole. The list counts then too.
    const isDrawnSmall = at.dataset.small !== undefined // Also just after it was told to be whole.
    const isOnItsWay = at.getAnimations({ subtree: true }).some((each) => each instanceof CSSTransition)
    if (!small.current && !isDrawnSmall && !isOnItsWay) own.current = at.offsetHeight - list
    if (own.current === 0) return
    const scrolled = box.current!
    const was = scrolled.scrollTop // Before the room changes, with which the browser moves what is near the end.
    const taller = own.current + list - whole.current
    whole.current = own.current + list
    at.parentElement!.style.setProperty("--head", `${whole.current}px`)
    // What is read stays where it is, unless that is the start, which stays below the header.
    if (taller === 0 || was <= 0) return
    scrolled.scrollTop = was + taller
    turned.current += scrolled.scrollTop - was
  }
  useLayoutEffect(() => {
    // In the next frame, or what scrolls would change while sizes are being told of, which WebKit calls an error.
    let frame = 0
    const resized = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure) })
    resized.observe(head.current!)
    measure()
    return () => { resized.disconnect(); cancelAnimationFrame(frame) }
  }, [])
  const onScroll = () => {
    const { scrollTop, scrollHeight, clientHeight } = box.current!
    const top = Math.max(0, Math.min(scrollTop, scrollHeight - clientHeight)) // Without the bounce at either end.
    if (isWherePut(box.current!)) { turned.current = top; return }
    turned.current = small.current ? Math.max(turned.current, top) : Math.min(turned.current, top)
    const turns = small.current ? top < ROOM || turned.current - top > TURN : top >= ROOM && top - turned.current > TURN
    if (turns) { turned.current = top; set(!small.current) }
  }
  return { head, box, isSmall, expand: () => { turned.current = 0; set(false) }, on: { head: { onTransitionEnd: measure, onTransitionCancel: measure }, box: { onScroll } } }
}
