import { useRef, useState, type ReactNode } from "react"
import { Notes } from "@/components/activity-feed"
import { Description, Lines, Outside, PullRequest } from "@/components/description"
import { DetailFrame, DetailParts, DetailSheet, DetailTabs, Part } from "@/components/detail-sheet"
import { Age } from "@/components/links"
import { PullRow } from "@/components/pull-row"
import { Failed } from "@/components/status"
import { TicketDetails, type TicketTab } from "@/components/ticket-details"
import { Agents } from "@/components/tickets"
import { Written } from "@/components/ticket-number"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { projectOf, useLive, type Activity, type Failure, type Spec, type Ticket } from "@/lib/live"
import { clock, stateOf } from "@/lib/words"

export type View = "update" | "issue" | "pull"
// A ticket, or without one the spec itself, and what happened to it if that was opened.
export type Subject = { ticket: Ticket | null; event: Activity | null; view: View }
const keyOf = ({ ticket, event, view }: Subject) => `${ticket?.id} ${event?.id} ${view}`

type Waiting = { title: string; failure: Failure | null }
export function Pane({ spec: given, subject, waiting = null, onClose }: { spec: Spec | null; subject: Subject | null; waiting?: Waiting | null; onClose: () => void }) {
  // What it showed stays while it slides away.
  const last = useRef<{ spec: Spec; subject: Subject } | null>(null)
  // The tab of a ticket that the reader chose. Kept here, since what is in the details goes while a thread is read over them.
  const [chosen, setChosen] = useState<TicketTab | null>(null)
  // Whatever is opened starts at its own tab. Closing forgets nothing yet, so that no tab changes while the details slide away.
  const opened = subject && keyOf(subject)
  const [wasOpened, setWasOpened] = useState(opened)
  if (opened !== wasOpened) { setWasOpened(opened); if (opened !== null) setChosen(null) }
  if (given && subject) last.current = { spec: given, subject }
  if (waiting) return (
    <DetailSheet open onClose={onClose} title={<Written>{waiting.title}</Written>}>
      <div className="p-4 pt-0 text-sm">{waiting.failure?.lasting ? <Failed of={waiting.failure} /> : <Lines />}</div>
    </DetailSheet>
  )
  if (!last.current) return null
  const { spec, subject: shown } = last.current
  const { ticket } = shown
  const key = keyOf(shown)
  // What happened to a ticket is in its timeline, so what was opened of that leads there.
  const tab = chosen ?? (shown.view === "pull" ? "pull" : "timeline")
  return (
    <DetailFrame open={subject !== null} onClose={onClose}>
      {ticket ? <TicketDetails key={key} spec={spec} ticket={ticket} tab={tab} onTab={setChosen} />
        : <SpecDetails key={key} spec={spec} event={shown.event} view={shown.view} />}
    </DetailFrame>
  )
}

function SpecDetails({ spec, event, view }: { spec: Spec; event: Activity | null; view: View }) {
  const project = projectOf(useLive().state, spec.key)
  // The spec's own, and never the owner's in its place: where it is not known, only the number shows.
  const title = project ? project.specTitle : spec.title
  return (
    <DetailParts title={<><span className="text-muted-foreground">{spec.label}</span>{title && <> <Written>{title}</Written></>}</>} about={<>{stateOf(spec)} · started <Age since={spec.startedAt} past /></>}>
      <SpecViews spec={spec} event={event} view={view} />
    </DetailParts>
  )
}

function SpecViews({ spec, event, view }: { spec: Spec; event: Activity | null; view: View }) {
  const [at, setAt] = useState<View>(view)
  const about = { spec: spec.key, ticket: null }
  const tabs: { view: View; name: string; url: string | null; show: ReactNode }[] = [
    ...(event && event.notes.length > 0 ? [{ view: "update" as const, name: "Update", url: spec.url, show: <><p className="font-medium"><Written>{event.title}</Written><span className="font-normal text-muted-foreground"> · {clock(event.at)}</span></p><Notes of={event.notes} /></> }] : []),
    ...(spec.url ? [{ view: "issue" as const, name: "Spec", url: spec.url, show: <><Description of={{ ...about, view: "issue" }} url={spec.url} /><SpecAgents spec={spec} /></> }] : []),
    ...(spec.pr ? [{ view: "pull" as const, name: spec.pr.label, url: spec.pr.url, show: <PullRequest of={{ ...about, view: "pull" }} url={spec.pr.url} /> }] : []),
  ]
  const now = tabs.find((each) => each.view === at) ?? tabs[0]
  if (!now) return null
  return (
    <Tabs value={now.view} onValueChange={(to) => setAt(to as View)} className="gap-0">
      <div className="sticky top-0 z-10 border-b bg-popover">
        <DetailTabs tabs={tabs.map(({ view, name }) => ({ value: view, name }))}>{now.view !== "pull" && now.url && <Outside url={now.url} />}</DetailTabs>
        {now.view === "pull" && spec.pr && <PullRow of={{ ...about, view: "pull" }} url={spec.pr.url} label={spec.pr.label} />}
      </div>
      {tabs.map(({ view, show }) => <TabsContent key={view} value={view} className="flex flex-col gap-5 p-4">{show}</TabsContent>)}
    </Tabs>
  )
}

const SpecAgents = ({ spec }: { spec: Spec }) => spec.agents.length > 0 && <Part title="Agents on the spec itself"><Agents of={spec.agents.slice(0, 5)} /></Part>
