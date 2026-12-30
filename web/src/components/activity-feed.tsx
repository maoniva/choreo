import { CircleHelpIcon, CompassIcon, OctagonAlertIcon, PlayIcon } from "lucide-react"
import { useState } from "react"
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
import { clock, dayOf, plural } from "@/lib/words"
import { cn } from "@/lib/utils"

const PAGE = 60
const LONG = 160
const KIND_ICONS = { stopped: OctagonAlertIcon, question: CircleHelpIcon, coordinator: CompassIcon, run: PlayIcon, stage: PlayIcon }

export function ActivityFeed({ spec, ticket = null }: { spec: string; ticket?: string | null }) {
  const [limit, setLimit] = useState(ticket ? 500 : PAGE)
  const now = useNow()
  const { value, error } = useActivity(spec, ticket, limit)
  if (!value) return error ? <p className="p-4 text-sm text-destructive">{error}</p> : <div className="flex flex-col gap-3" aria-label="Loading">{[0, 1, 2, 3].map((each) => <Skeleton key={each} className="h-12" />)}</div>
  if (value.events.length === 0) return <Empty><EmptyHeader><EmptyTitle>Nothing yet</EmptyTitle><EmptyDescription>Each step of the work shows here.</EmptyDescription></EmptyHeader></Empty>
  return (
    <div className="flex flex-col gap-2">
      <ItemGroup className="gap-0">
        {value.events.map((event, index) => {
          const day = dayOf(event.at, now)
          return (
            <div key={event.id} role="listitem">
              {(index === 0 || dayOf(value.events[index - 1]!.at, now) !== day) && <Marker variant="separator" className="py-2"><MarkerContent>{day}</MarkerContent></Marker>}
              <Row event={event} spec={spec} showTicket={ticket === null} />
            </div>
          )
        })}
      </ItemGroup>
      {value.total > value.events.length && <Button variant="outline" className="self-center" onClick={() => setLimit(limit + PAGE)}>Show older ({value.total - value.events.length})</Button>}
    </div>
  )
}

function Row({ event, spec, showTicket }: { event: Activity; spec: string; showTicket: boolean }) {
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
        <Notes of={event.notes} />
      </ItemContent>
      <ItemActions className="self-start">
        {event.link && <ButtonLink size="xs" href={event.link.url}>{event.link.label}</ButtonLink>}
        <time className="text-xs text-muted-foreground tabular-nums" dateTime={event.at}>{clock(event.at)}</time>
      </ItemActions>
    </Item>
  )
}

// The first of them in short; all of them in full on a tap.
function Notes({ of }: { of: Activity["notes"] }) {
  const [open, setOpen] = useState(false)
  if (of.length === 0) return null
  const more = of.length > 1 || of[0]!.text.length > LONG
  const line = (each: Activity["notes"][number], index: number) => (
    <p key={index} className={cn("text-sm text-muted-foreground wrap-anywhere", open ? "whitespace-pre-line" : "line-clamp-2")}>{each.label && <span className="font-medium text-foreground">{each.label}: </span>}{each.text}</p>
  )
  return (
    <div className="flex flex-col items-start gap-1.5">
      {(open ? of : of.slice(0, 1)).map(line)}
      {more && <Button variant="link" size="xs" className="h-auto px-0 py-1" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : of.length > 1 ? `Show all ${plural(of.length, "note")}` : "Show more"}</Button>}
    </div>
  )
}
