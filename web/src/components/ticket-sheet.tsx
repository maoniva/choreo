import { CircleDotIcon, GitPullRequestIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { ActivityFeed } from "@/components/activity-feed"
import { Age, ButtonLink } from "@/components/links"
import { SaidRow } from "@/components/said"
import { Agents, CloudMark } from "@/components/tickets"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Drawer, DrawerContent } from "@/components/ui/drawer"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useIsMobile } from "@/hooks/use-mobile"
import { useLive, type Spec, type Ticket } from "@/lib/live"
import { conversation } from "@/lib/posts"
import { checksText, plural, STAGES, times } from "@/lib/words"

export function TicketSheet({ spec, ticket, onClose }: { spec: Spec; ticket: Ticket | null; onClose: () => void }) {
  const mobile = useIsMobile()
  // What it showed stays while it slides away.
  const [shown, setShown] = useState(ticket)
  if (ticket && ticket !== shown) setShown(ticket)
  const onOpenChange = (open: boolean) => { if (!open) onClose() }
  if (mobile) return (
    <Drawer open={ticket !== null} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent className="data-[swipe-axis=y]:[--drawer-content-height:90dvh] data-[swipe-axis=y]:[--drawer-content-max-height:90dvh]">
        {shown && <Body spec={spec} ticket={shown} />}
      </DrawerContent>
    </Drawer>
  )
  return (
    <Sheet open={ticket !== null} onOpenChange={onOpenChange}>
      <SheetContent className="gap-0 data-[side=right]:sm:max-w-lg">
        {shown && <Body spec={spec} ticket={shown} />}
      </SheetContent>
    </Sheet>
  )
}

function Body({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const { state } = useLive()
  const said = conversation(state, spec).filter((each) => (each.kind === "post" ? each.post.ticket : each.kind === "reply" ? each.to?.ticket : each.ticket?.id) === ticket.id)
  const checks = checksText(ticket.pr)
  const facts = [ticket.round > 0 && plural(ticket.round, "review round"), ticket.runs > 1 && `attempt ${ticket.runs}`, ticket.failedChecks > 0 && `checks failed ${times(ticket.failedChecks)}`, checks && `checks: ${checks}`].filter(Boolean).join(" · ")
  return (
    <>
      <SheetHeader className="border-b pr-12">
        <SheetTitle><span className="text-muted-foreground">{ticket.label}</span> {ticket.title}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-x-1.5">
          {STAGES[ticket.stage]}{ticket.note && ticket.note !== STAGES[ticket.stage] && ` · ${ticket.note}`}{ticket.since && <> · <Age since={ticket.since} /></>}{ticket.cloud && <CloudMark />}
        </SheetDescription>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={ticket.url}><CircleDotIcon />Ticket {ticket.label}</ButtonLink>
            {ticket.pr && <ButtonLink href={ticket.pr.url}><GitPullRequestIcon />{ticket.pr.label}</ButtonLink>}
          </div>
          {facts && <p className="text-muted-foreground">{facts}</p>}
          {ticket.stopped && <Alert variant="destructive"><AlertTitle>Stopped</AlertTitle><AlertDescription className="wrap-anywhere">{ticket.stopped}</AlertDescription></Alert>}
          {ticket.paused && <Alert variant="destructive"><AlertTitle>Paused</AlertTitle><AlertDescription className="wrap-anywhere">{ticket.paused}</AlertDescription></Alert>}
        </div>
        <Part title="Agents">{ticket.agents.length > 0 ? <Agents of={ticket.agents} /> : <p className="text-muted-foreground">No agent has started on this ticket.</p>}</Part>
        {said.length > 0 && <Part title="Messages"><div className="flex flex-col gap-6">{said.map((each) => <SaidRow key={each.id} said={each} spec={spec} />)}</div></Part>}
        <Part title="Activity"><ActivityFeed spec={spec.key} ticket={ticket.id} /></Part>
      </div>
    </>
  )
}
const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="flex flex-col gap-2"><h3 className="font-medium">{title}</h3>{children}</section>
