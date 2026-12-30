import { BotIcon, CloudIcon } from "lucide-react"
import { useRef, useState } from "react"
import { EventPane, EventRow, Notes, useOpened, type Opened } from "@/components/activity-feed"
import { DetailSheet } from "@/components/detail-sheet"
import { ButtonLink, useAgentUrl } from "@/components/links"
import { Failed } from "@/components/status"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useIsMobile } from "@/hooks/use-mobile"
import { useNow, useTimeline, type Lane, type Spec, type TimelineRow, type Turn } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { age, clock, dayOf, inShort } from "@/lib/words"

const PAGE = 60
// Where a row's dot is, on the first line of its text, and how far a line takes to reach another lane.
const DOT = 20
const BEND = 18
const STEP = 14
const ROOM = { phone: 96, desktop: 210 }

// The run as a line with a dot for each thing that happened, and a line for each agent that leaves it and comes back.
export function Timeline({ spec }: { spec: Spec }) {
  const [limit, setLimit] = useState(PAGE)
  const now = useNow()
  const mobile = useIsMobile()
  const { value, fresh, failure } = useTimeline(spec.key, limit)
  const [opened, setOpened] = useOpened<{ event: Opened; turn: null } | { event: null; turn: Turn }>()
  if (!value) return failure?.lasting ? <div className="p-4 text-sm"><Failed of={failure} /></div> : <div className="flex flex-col gap-3 px-4" aria-label="Loading">{[0, 1, 2, 3].map((each) => <Skeleton key={each} className="h-12" />)}</div>
  const { rows, total } = value
  if (rows.length === 0) return <Empty><EmptyHeader><EmptyTitle>Nothing yet</EmptyTitle><EmptyDescription>Each agent and each step of the work shows here.</EmptyDescription></EmptyHeader></Empty>
  const lanes = Math.max(0, ...rows.flatMap((row) => [...row.passing, ...row.ending, ...(row.starting ? [row.starting] : [])]).map(({ lane }) => lane))
  const step = Math.min(STEP, (mobile ? ROOM.phone : ROOM.desktop) / Math.max(1, lanes))
  const x = (lane: number) => 8 + lane * step
  const width = x(lanes) + 8
  return (
    <div className="flex flex-col gap-2">
      <EventPane opened={opened?.event ?? null} />
      <TurnPane spec={spec} turn={opened?.turn ?? null} />
      <div role="list">
        {rows.map((row, index) => {
          const day = dayOf(row.at, now)
          const above = rows[index - 1]
          const name = row.turn ? `${row.turn.ticket ? `${row.turn.ticket.label} ` : ""}${row.turn.agent.role}` : ""
          return (
            <div key={row.id} role="listitem">
              {(!above || dayOf(above.at, now) !== day) && (
                <div className="relative" style={{ paddingLeft: width }}>
                  {above && <Lines width={width} x={x} lanes={[...above.passing, ...above.ending].filter(({ lane }) => lane !== above.starting?.lane)} />}
                  <Marker variant="separator" className="py-2 pr-4"><MarkerContent>{day}</MarkerContent></Marker>
                </div>
              )}
              <div className="relative" style={{ paddingLeft: width }}>
                <Graph row={row} width={width} x={x} isFirst={!above && spec.status !== "running"} isLast={index === rows.length - 1 && rows.length === total} />
                {row.turn
                  ? <TurnRow turn={row.turn} name={name} onOpen={() => setOpened({ event: null, turn: row.turn })} />
                  : <EventRow event={row.event} inTicket={false} of={null} onOpen={(view) => setOpened({ event: { event: row.event, view }, turn: null })} />}
              </div>
            </div>
          )
        })}
      </div>
      {total > rows.length && <Button variant="outline" className="self-center" disabled={!fresh && !failure} onClick={() => setLimit(limit + PAGE)}>{!fresh && !failure && <Spinner />}Show older ({total - rows.length})</Button>}
    </div>
  )
}

type Drawn = { width: number; x: (lane: number) => number }
const svg = "pointer-events-none absolute inset-y-0 left-0 h-full"
const TRUNK = "stroke-muted-foreground/50"
const line = "stroke-(--stage,var(--muted-foreground))"

// Nothing but the lines that go on, for between two rows.
const Lines = ({ width, x, lanes }: Drawn & { lanes: Lane[] }) => (
  <svg aria-hidden width={width} className={svg} fill="none" strokeWidth={2}>
    <line x1={x(0)} x2={x(0)} y1="0" y2="100%" className={TRUNK} />
    {lanes.map(({ lane, stage }) => <line key={lane} data-stage={stage} x1={x(lane)} x2={x(lane)} y1="0" y2="100%" className={line} />)}
  </svg>
)

// Newest first, so time goes up: a line comes in from the row below and goes out to the one above.
function Graph({ row: { passing, ending, starting }, width, x, isFirst, isLast }: Drawn & { row: TimelineRow; isFirst: boolean; isLast: boolean }) {
  const bend = (from: number, y1: number, to: number, y2: number) => `M${from} ${y1}C${from} ${(y1 + y2) / 2} ${to} ${(y1 + y2) / 2} ${to} ${y2}`
  // The run's own dot, or the place an agent leaves it.
  const foot = starting ? DOT + BEND : DOT
  return (
    <svg aria-hidden width={width} className={svg} fill="none" strokeWidth={2} strokeLinecap="round">
      {!(isFirst && !starting && ending.length === 0) && <line x1={x(0)} x2={x(0)} y1="0" y2={foot} className={TRUNK} />}
      {!isLast && <line x1={x(0)} x2={x(0)} y1={foot} y2="100%" className={TRUNK} />}
      {passing.map(({ lane, stage }) => <line key={lane} data-stage={stage} x1={x(lane)} x2={x(lane)} y1="0" y2="100%" className={line} />)}
      {ending.map(({ lane, stage }) => (
        <g key={lane} data-stage={stage} className={line}>
          <path d={bend(x(lane), DOT, x(0), 0)} />
          {lane !== starting?.lane && <line x1={x(lane)} x2={x(lane)} y1={DOT} y2="100%" />}
        </g>
      ))}
      {starting && (
        <g data-stage={starting.stage} className={line}>
          <path d={bend(x(0), DOT + BEND, x(starting.lane), DOT)} />
          {!ending.some(({ lane }) => lane === starting.lane) && <line x1={x(starting.lane)} x2={x(starting.lane)} y1="0" y2={DOT} />}
          <circle cx={x(starting.lane)} cy={DOT} r={4} className="fill-background" />
        </g>
      )}
      {!starting && <circle cx={x(0)} cy={DOT} r={4} className="fill-foreground stroke-background" />}
    </svg>
  )
}

const lasted = ({ agent }: Turn, now: number) => {
  const took = age(agent.startedAt, agent.endedAt ? Date.parse(agent.endedAt) : now)
  const time = took === "now" ? "under a minute" : took
  return agent.running ? `running for ${time}` : `took ${time}`
}
const modelOf = ({ agent }: Turn) => (agent.cloud ? "Claude cloud session" : agent.model)

function TurnRow({ turn, name, onOpen }: { turn: Turn; name: string; onOpen: () => void }) {
  const now = useNow()
  const { agent, notes } = turn
  return (
    <Item size="sm" data-stage={turn.stage} className="relative items-start rounded-none px-4 hover:bg-muted/50 has-[>button:active]:bg-muted">
      <button type="button" aria-label={name} className="absolute inset-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset" onClick={onOpen} />
      <ItemMedia variant="icon" className="pt-0.5 text-(--stage,var(--muted-foreground))">{agent.cloud ? <CloudIcon aria-hidden /> : <BotIcon aria-hidden />}</ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none font-normal">{name}{agent.running && <Badge variant="secondary" className="ml-1.5 align-bottom">Running</Badge>}</ItemTitle>
        <ItemDescription className="text-xs">{[lasted(turn, now), agent.asking && "waits for an answer", inShort(notes, true)].filter(Boolean).join(" · ")}</ItemDescription>
      </ItemContent>
      <ItemActions className="self-start"><time className="text-xs text-muted-foreground tabular-nums" dateTime={agent.startedAt}>{clock(agent.startedAt)}</time></ItemActions>
    </Item>
  )
}

function TurnPane({ spec, turn }: { spec: Spec; turn: Turn | null }) {
  const now = useNow()
  const agentUrl = useAgentUrl()
  // What it showed stays while it slides away.
  const last = useRef(turn)
  if (turn) last.current = turn
  const shown = last.current
  if (!shown) return null
  const { agent, ticket, notes } = shown
  const title = ticket && spec.tickets.find((each) => each.id === ticket.id)?.title
  return (
    <DetailSheet open={turn !== null} onClose={() => history.back()} title={<>{ticket && <span className="text-muted-foreground">{ticket.label} </span>}{agent.role}</>} about={[modelOf(shown), lasted(shown, now)].filter(Boolean).join(" · ")}>
      <div className="flex flex-col gap-5 p-4 pt-0 text-sm">
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={agentUrl(agent)}>{agent.cloud ? <CloudIcon /> : <BotIcon />}{agent.cloud ? "Open cloud session" : "Open thread"}</ButtonLink>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 [&_dt]:text-muted-foreground">
          {ticket && <><dt>Ticket</dt><dd><a className="font-medium underline underline-offset-4" href={hrefTo(spec.key, "timeline", ticket.id)}>{ticket.label}{title && ` ${title}`}</a></dd></>}
          <dt>Started</dt><dd>{dayOf(agent.startedAt, now)}, {clock(agent.startedAt)}</dd>
          <dt>Ended</dt><dd>{agent.endedAt ? `${dayOf(agent.endedAt, now)}, ${clock(agent.endedAt)}` : agent.asking ? "Waits for an answer" : "Still running"}</dd>
        </dl>
        {notes.length > 0 ? <section className="flex flex-col gap-2"><h3 className="font-medium">What it reported</h3><Notes of={notes} /></section>
          : !agent.running && <p className="text-muted-foreground">It reported no findings or open ends.</p>}
      </div>
    </DetailSheet>
  )
}
