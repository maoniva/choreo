import { ChevronRightIcon, CircleHelpIcon, OctagonAlertIcon, PlayIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { DetailSheet } from "@/components/detail-sheet"
import { ButtonLink } from "@/components/links"
import { StageIcon } from "@/components/stage-icon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Item, ItemActions, ItemContent, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Skeleton } from "@/components/ui/skeleton"
import { useActivity, useNow, type Activity } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { clock, dayOf, inShort } from "@/lib/words"
import { cn } from "@/lib/utils"

const PAGE = 60
const KIND_ICONS = { stopped: OctagonAlertIcon, question: CircleHelpIcon, run: PlayIcon, stage: PlayIcon }

export function ActivityFeed({ spec, ticket = null }: { spec: string; ticket?: string | null }) {
  const [limit, setLimit] = useState(ticket ? 500 : PAGE)
  const now = useNow()
  const details = useDetails()
  const { value, error } = useActivity(spec, ticket, limit)
  if (!value) return error ? <p className="p-4 text-sm text-destructive">{error}</p> : <div className="flex flex-col gap-3" aria-label="Loading">{[0, 1, 2, 3].map((each) => <Skeleton key={each} className="h-12" />)}</div>
  if (value.events.length === 0) return <Empty><EmptyHeader><EmptyTitle>Nothing yet</EmptyTitle><EmptyDescription>Each step of the work shows here.</EmptyDescription></EmptyHeader></Empty>
  return (
    <div className="flex flex-col gap-2">
      {details.sheet}
      <ItemGroup className="gap-0">
        {value.events.map((event, index) => {
          const day = dayOf(event.at, now)
          return (
            <div key={event.id} role="listitem">
              {(index === 0 || dayOf(value.events[index - 1]!.at, now) !== day) && <Marker variant="separator" className="py-2"><MarkerContent>{day}</MarkerContent></Marker>}
              <Row event={event} spec={spec} showTicket={ticket === null} onOpen={() => details.open(event)} />
            </div>
          )
        })}
      </ItemGroup>
      {value.total > value.events.length && <Button variant="outline" className="self-center" onClick={() => setLimit(limit + PAGE)}>Show older ({value.total - value.events.length})</Button>}
    </div>
  )
}

function Row({ event, spec, showTicket, onOpen }: { event: Activity; spec: string; showTicket: boolean; onOpen: () => void }) {
  const stopped = event.kind === "stopped"
  const Icon = KIND_ICONS[event.kind]
  return (
    <Item size="sm" className="items-start px-0">
      <ItemMedia variant="icon" className={cn("pt-0.5 text-muted-foreground", stopped && "text-destructive")}>{event.stage && event.kind === "stage" ? <StageIcon stage={event.stage} /> : <Icon aria-hidden />}</ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className={cn("line-clamp-none", stopped && "text-destructive")}>
          {showTicket && event.ticket && <a className="underline-offset-4 hover:underline" href={hrefTo(spec, "activity", event.ticket.id)}>{event.ticket.label}</a>}
          {showTicket && event.ticket && " "}{event.title}{event.now && <Badge variant="secondary" className="ml-1.5 align-bottom">Now</Badge>}
        </ItemTitle>
        {event.notes.length > 0 && (
          <button type="button" className="flex items-center gap-1 text-left text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:underline active:text-foreground" onClick={onOpen}>
            <span className="line-clamp-2 wrap-anywhere">{inShort(event.notes)}</span><ChevronRightIcon className="size-4 shrink-0" aria-hidden />
          </button>
        )}
      </ItemContent>
      <ItemActions className="self-start">
        {event.link && <ButtonLink size="xs" href={event.link.url}>{event.link.label}</ButtonLink>}
        <time className="text-xs text-muted-foreground tabular-nums" dateTime={event.at}>{clock(event.at)}</time>
      </ItemActions>
    </Item>
  )
}

// What came with a step, such as a review's findings, in full. The back gesture closes it, as it does a ticket.
function useDetails() {
  const [event, setEvent] = useState<Activity | null>(null)
  useEffect(() => {
    if (!event) return
    const close = () => setEvent(null)
    window.addEventListener("popstate", close)
    return () => window.removeEventListener("popstate", close)
  }, [event])
  const sheet = (
    <DetailSheet of={event} onClose={() => history.back()}>
      {(event) => ({
        title: <>{event.ticket && <span className="text-muted-foreground">{event.ticket.label} </span>}{event.title}</>,
        about: <>{inShort(event.notes, true)}{inShort(event.notes, true) && " · "}{clock(event.at)}</>,
        body: (
          <ul className="flex flex-col divide-y">
            {event.notes.map((note, index) => (
              <li key={index} className="flex flex-col items-start gap-1.5 py-3 first:pt-0">
                {note.label && <Badge variant={note.label === "Blocking" ? "destructive" : "secondary"}>{note.label}</Badge>}
                <p className="whitespace-pre-line wrap-anywhere">{note.text}</p>
              </li>
            ))}
          </ul>
        ),
      })}
    </DetailSheet>
  )
  return { sheet, open: (event: Activity) => { history.pushState(null, ""); setEvent(event) } }
}
