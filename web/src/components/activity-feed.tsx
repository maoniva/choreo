import { BanIcon, CircleHelpIcon, OctagonAlertIcon, PlayIcon, TriangleAlertIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { DetailSheet } from "@/components/detail-sheet"
import { Pane, type View } from "@/components/pane"
import { Failed } from "@/components/status"
import { StageIcon } from "@/components/stage-icon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useActivity, useLive, useNow, useSpec, type Activity, type Spec, type Ticket } from "@/lib/live"
import { clock, dayOf, findingsIn, inShort, plural } from "@/lib/words"
import { cn } from "@/lib/utils"

const PAGE = 60
const KIND_ICONS = { stopped: OctagonAlertIcon, question: CircleHelpIcon, run: PlayIcon, stage: PlayIcon, warning: TriangleAlertIcon }

// Of one ticket, whose own pane this is then in. Without a spec: of every one, or every one of a project.
export function ActivityFeed({ spec, ticket = null, project = null }: { spec: Spec | null; ticket?: Ticket | null; project?: string | null }) {
  const { state } = useLive()
  const [limit, setLimit] = useState(ticket ? 500 : PAGE)
  const now = useNow()
  const { value, fresh, failure } = useActivity({ spec: spec?.key ?? null, ticket: ticket?.id ?? null, project }, limit)
  const [opened, setOpened] = useOpened<Opened>()
  if (!value) return failure?.lasting ? <div className={cn("text-sm", !ticket && "p-4")}><Failed of={failure} /></div> : <div className={cn("flex flex-col gap-3", !ticket && "px-4")} aria-label="Loading">{[0, 1, 2, 3].map((each) => <Skeleton key={each} className="h-12" />)}</div>
  if (value.events.length === 0) return <Empty><EmptyHeader><EmptyTitle>Nothing yet</EmptyTitle><EmptyDescription>Each step of the work shows here.</EmptyDescription></EmptyHeader></Empty>
  const titleOf = (key: string) => { const of = [...state.specs, ...state.past].find((each) => each.key === key); return of ? `${of.label} ${of.title}` : key }
  return (
    <div className="flex flex-col gap-2">
      {ticket
        ? <DetailSheet open={opened !== null} onClose={() => history.back()} title={opened?.event.title} about={opened && clock(opened.event.at)}><div className="p-4 pt-0">{opened && <Notes of={opened.event.notes} />}</div></DetailSheet>
        : <EventPane opened={opened} />}
      <ItemGroup className="gap-0">
        {value.events.map((event, index) => {
          const day = dayOf(event.at, now)
          return (
            <div key={event.id} role="listitem">
              {(index === 0 || dayOf(value.events[index - 1]!.at, now) !== day) && <Marker variant="separator" className="py-2"><MarkerContent>{day}</MarkerContent></Marker>}
              <EventRow event={event} inTicket={ticket !== null} of={spec ? null : titleOf(event.spec)} onOpen={ticket && event.notes.length === 0 ? null : (view) => setOpened({ event, view })} />
            </div>
          )
        })}
      </ItemGroup>
      {value.total > value.events.length && <Button variant="outline" className="self-center" disabled={!fresh && !failure} onClick={() => setLimit(limit + PAGE)}>{!fresh && !failure && <Spinner />}Show older ({value.total - value.events.length})</Button>}
    </div>
  )
}

export type Opened = { event: Activity; view: View }

// A past spec comes without its tickets until it is read on its own.
export function EventPane({ opened }: { opened: Opened | null }) {
  const last = useRef(opened)
  if (opened) last.current = opened
  const shown = last.current
  const { spec, failure } = useSpec(shown?.event.spec ?? null)
  if (!shown) return null
  const { event, view } = shown
  const subject = spec && { ticket: event.ticket ? (spec.tickets.find((each) => each.id === event.ticket!.id) ?? null) : null, event, view }
  return <Pane spec={spec} subject={opened && subject} waiting={opened && !spec ? { title: `${event.ticket ? `${event.ticket.label} ` : ""}${event.title}`, failure } : null} onClose={() => history.back()} />
}

// `beside` the timeline, which shows the time itself.
export function EventRow({ event, inTicket, of, onOpen, beside = false }: { event: Activity; inTicket: boolean; of: string | null; beside?: boolean; onOpen: ((view: View) => void) | null }) {
  const alarms = event.kind === "stopped" || event.kind === "warning"
  const Icon = KIND_ICONS[event.kind]
  const name = `${!inTicket && event.ticket ? `${event.ticket.label} ` : ""}${event.title}`
  return (
    <Item size="sm" className={cn("relative items-start", inTicket ? "px-0" : "rounded-none px-4", beside && "flex-nowrap pl-2", onOpen && "hover:bg-muted/50 has-[>button:active]:bg-muted")}>
      {onOpen && <button type="button" aria-label={name} className="absolute inset-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset" onClick={() => onOpen(event.notes.length > 0 ? "update" : "issue")} />}
      <ItemMedia variant="icon" className={cn("pt-0.5 text-muted-foreground", alarms && "text-destructive")}>{event.stage && event.kind === "stage" ? <StageIcon stage={event.stage} /> : <Icon aria-hidden />}</ItemMedia>
      <ItemContent className={cn("min-w-0", beside && "flex-initial")}>
        <ItemTitle className={cn("line-clamp-none", alarms && "text-destructive")}>{name}{event.now && <Badge variant="secondary" className="ml-1.5 align-bottom">Now</Badge>}</ItemTitle>
        {of && <p className="truncate text-xs text-muted-foreground">{of}</p>}
        {event.notes.length > 0 && <ItemDescription className="wrap-anywhere">{hasFindings(event.notes) ? <Findings of={event.notes} /> : inShort(event.notes)}</ItemDescription>}
      </ItemContent>
      <ItemActions className="self-start">
        {event.link && !inTicket && onOpen && <Button variant="outline" size="xs" className="relative" onClick={() => onOpen("pull")}>{event.link.label}</Button>}
        {!beside && <time className="text-xs text-muted-foreground tabular-nums" dateTime={event.at}>{clock(event.at)}</time>}
      </ItemActions>
    </Item>
  )
}

export const hasFindings = (notes: Activity["notes"]) => { const { blocking, suggestions } = findingsIn(notes); return blocking + suggestions > 0 }
// How many findings of each kind a review has.
export function Findings({ of }: { of: Activity["notes"] }) {
  const { blocking, suggestions } = findingsIn(of)
  const count = (some: number, name: string, Icon: typeof BanIcon, colour: string) => some > 0 && (
    <span role="img" aria-label={name} title={name} className="inline-flex items-center gap-1 tabular-nums"><Icon aria-hidden className={cn("size-3", colour)} />{some}</span>
  )
  return (
    <span className="inline-flex gap-2 align-bottom">
      {count(blocking, `${blocking} blocking`, BanIcon, "text-destructive")}
      {count(suggestions, plural(suggestions, "suggestion"), TriangleAlertIcon, "text-amber-600 dark:text-amber-400")}
    </span>
  )
}

// What came with a step, such as a review's findings, in full.
export const Notes = ({ of }: { of: Activity["notes"] }) => (
  <ul className="flex flex-col divide-y">
    {of.map((note, index) => (
      <li key={index} className="flex flex-col items-start gap-1.5 py-3 first:pt-0">
        {note.label && <Badge variant={note.label === "Blocking" ? "destructive" : "secondary"}>{note.label}</Badge>}
        <p className="whitespace-pre-line wrap-anywhere">{note.text}</p>
      </li>
    ))}
  </ul>
)

// What is opened over the page. The back gesture closes it, as it does a ticket.
export function useOpened<Of>() {
  const [opened, setOpened] = useState<Of | null>(null)
  useEffect(() => {
    if (!opened) return
    const close = () => setOpened(null)
    window.addEventListener("popstate", close)
    return () => window.removeEventListener("popstate", close)
  }, [opened])
  return [opened, (of: Of) => { history.pushState(null, ""); setOpened(of) }] as const
}
