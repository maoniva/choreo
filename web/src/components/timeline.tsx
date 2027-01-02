import { BotIcon, ChevronRightIcon, CloudIcon } from "lucide-react"
import { useRef, useState, type ReactNode } from "react"
import { EventPane, EventRow, Findings, hasFindings, Notes, useOpened, type Opened } from "@/components/activity-feed"
import { DetailSheet } from "@/components/detail-sheet"
import { ButtonLink, agentUrl } from "@/components/links"
import { FINGER, FINGER_BELOW, SOFT, Whole } from "@/components/section"
import { Failed, Title } from "@/components/status"
import { useSpoken, Written } from "@/components/ticket-number"
import { CloudMark } from "@/components/tickets"
import { StageIcon } from "@/components/stage-icon"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useIsMobile } from "@/hooks/use-mobile"
import { useNow, useTimeline, type Activity, type Lane, type Merge, type Spec, type TimelineRow, type Turn } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { cn } from "@/lib/utils"
import { checksText, clock, dayOf, inShort, lasting, mergeText, modelName } from "@/lib/words"

const PAGE = 60
// Where a row's dot is, on the first line of its text, and how far a line takes to reach another lane.
const DOT = 20
const BEND = 18
// How far apart lines are, and how many there is room for beside each other. More than that are cut between their dots.
const STEP = 13
const LANES = { phone: 4, desktop: 6 }
const RADIUS = 4

// The run as a line, and a line for each ticket that leaves it and comes back, with a dot for each thing that happened.
export function Timeline({ spec }: { spec: Spec }) {
  const [limit, setLimit] = useState(PAGE)
  const now = useNow()
  const spoken = useSpoken()
  const mobile = useIsMobile()
  const { value, fresh, failure } = useTimeline(spec.key, limit, mobile ? LANES.phone : LANES.desktop)
  const [opened, setOpened] = useOpened<{ event: Opened; turn: null } | { event: null; turn: Turn }>()
  if (!value) return failure?.lasting ? <div className="p-4 text-sm"><Failed of={failure} /></div> : <div className="flex flex-col gap-3 px-4" aria-label="Loading">{[0, 1, 2, 3].map((each) => <Skeleton key={each} className="h-12" />)}</div>
  const { rows, total } = value
  if (rows.length === 0) return <Empty><EmptyHeader><EmptyTitle>Nothing yet</EmptyTitle><EmptyDescription>Each agent and each step of the work shows here.</EmptyDescription></EmptyHeader></Empty>
  const x = (lane: number) => 7 + lane * STEP
  const widthOf = (lanes: Lane[]) => x(Math.max(0, ...lanes.map(({ lane }) => lane))) + 7
  // What stands between two rows, or before the first or after the last: only the lines go on through it.
  const between = (lanes: Lane[], shown: ReactNode, className = "") => (
    <div className={cn("flex", className)}><div className={TIME} /><Lines width={widthOf(lanes)} x={x} lanes={lanes} />{shown}</div>
  )
  return (
    <div className="flex flex-1 flex-col">
      <EventPane opened={opened?.event ?? null} />
      <TurnPane spec={spec} turn={opened?.turn ?? null} />
      <div role="list">
        {rows.map((row, index) => {
          const day = dayOf(row.at, now)
          const above = rows[index - 1]
          const name = row.turn ? `${row.turn.ticket ? `${spoken(row.turn.ticket.label)}: ` : ""}${row.turn.agent.role}` : ""
          return (
            <div key={row.id} role="listitem">
              {(!above || dayOf(above.at, now) !== day) && between(goingUp(row), <p className="px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground">{day}</p>)}
              <div className="flex">
                <time className={cn(TIME, "pt-2.5 text-right text-xs leading-5 whitespace-nowrap text-muted-foreground tabular-nums")} dateTime={row.at}>{clock(row.at)}</time>
                <Graph row={row} width={widthOf(lanesOf(row))} x={x} />
                <div className="min-w-0 flex-1">
                  {row.turn
                    ? <TurnRow turn={row.turn} name={name} onOpen={() => setOpened({ event: null, turn: row.turn })} />
                    : row.merge ? <MergeRow spec={spec} event={row.event} merge={row.merge} onOpen={() => setOpened({ event: { event: row.event, view: row.event.link ? "pull" : "issue" }, turn: null })} />
                    : <EventRow event={row.event} beside onOpen={(view) => setOpened({ event: { event: row.event, view }, turn: null })} />}
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {between(comingUp(rows.at(-1)!), total > rows.length && <Button variant="outline" className={cn("mx-2 mt-2 mb-10", FINGER_BELOW)} disabled={!fresh && !failure} onClick={() => setLimit(limit + PAGE)}>{!fresh && !failure && <Spinner />}Show older ({total - rows.length})</Button>, "min-h-10 flex-1")}
    </div>
  )
}

const TIME = "w-19 shrink-0 pr-1.5"
const lanesOf = ({ passing, ending, on }: TimelineRow) => [...passing, ...ending, ...(on ? [on] : [])]
// The lanes that go out of a row at its top, and those that come into it from below.
const goingUp = ({ passing, ending, on }: TimelineRow) => [...passing, ...(on && !on.cut.above && !ending.some(({ lane }) => lane === on.lane) ? [on] : [])]
const comingUp = ({ passing, ending, on }: TimelineRow) => [...passing, ...ending.filter(({ lane }) => lane !== on?.lane), ...(on?.before && !on.cut.below ? [on.before] : [])]

type Drawn = { width: number; x: (lane: number) => number }
// A few dots, for a line that goes on further away.
const CUT = "0 5"
const TRUNK = "stroke-muted-foreground/50"
const line = "stroke-(--stage,var(--muted-foreground))"

// As high as what it is beside, whose height it leaves alone.
const Drawing = ({ width, children }: { width: number; children: ReactNode }) => (
  <div className="relative shrink-0" style={{ width }}><svg aria-hidden width={width} className="pointer-events-none absolute inset-0 h-full" fill="none" strokeWidth={2} strokeLinecap="round">{children}</svg></div>
)
const Lines = ({ width, x, lanes }: Drawn & { lanes: Lane[] }) => (
  <Drawing width={width}>
    <line x1={x(0)} x2={x(0)} y1="0" y2="100%" className={TRUNK} />
    {lanes.map(({ lane, stage }) => <line key={lane} data-stage={stage} x1={x(lane)} x2={x(lane)} y1="0" y2="100%" className={line} />)}
  </Drawing>
)

// Newest first, so time goes up: a line comes in from the row below and goes out to the one above.
function Graph({ row: { passing, ending, on, turn }, width, x }: Drawn & { row: TimelineRow }) {
  const bend = (from: number, y1: number, to: number, y2: number) => `M${from} ${y1}C${from} ${(y1 + y2) / 2} ${to} ${(y1 + y2) / 2} ${to} ${y2}`
  const at = x(on?.lane ?? 0)
  return (
    <Drawing width={width}>
      <line x1={x(0)} x2={x(0)} y1="0" y2="100%" className={TRUNK} />
      {passing.map(({ lane, stage }) => <line key={lane} data-stage={stage} x1={x(lane)} x2={x(lane)} y1="0" y2="100%" className={line} />)}
      {on?.before && <line data-stage={on.before.stage} x1={at} x2={at} y1={DOT} y2={on.cut.below ? DOT + BEND : "100%"} strokeDasharray={on.cut.below ? CUT : undefined} className={line} />}
      {ending.map(({ lane, stage }) => (
        <g key={lane} data-stage={stage} className={line}>
          <path d={bend(x(lane), DOT, x(0), 0)} />
          {lane !== on?.lane && <line x1={x(lane)} x2={x(lane)} y1={DOT} y2="100%" />}
        </g>
      ))}
      {on && (
        <g data-stage={on.stage} className={line}>
          {!on.before && <path d={bend(x(0), DOT + BEND, at, DOT)} />}
          {!ending.some(({ lane }) => lane === on.lane) && <line x1={at} x2={at} y1={DOT} y2={on.cut.above ? 2 : 0} strokeDasharray={on.cut.above ? CUT : undefined} />}
          <circle cx={at} cy={DOT} r={RADIUS} className="fill-background" />
        </g>
      )}
      {!on && <circle cx={x(0)} cy={DOT} r={RADIUS} className={turn ? "fill-background stroke-muted-foreground" : "fill-foreground stroke-background"} />}
    </Drawing>
  )
}

const lasted = ({ agent }: Turn, now: number) => {
  return lasting({ from: agent.startedAt, to: agent.endedAt ?? new Date(now).toISOString() })
}
const modelOf = ({ agent }: Turn) => (agent.cloud ? "Claude cloud session" : modelName(agent.model))

// An agent without a ticket has no details of its own: a press opens its thread or cloud session, and what it reported folds out here.
function TurnRow({ turn, name, onOpen }: { turn: Turn; name: string; onOpen: () => void }) {
  const now = useNow()
  const { agent, notes } = turn
  const [unfolded, setUnfolded] = useState(false)
  return (
    <Item size="sm" data-stage={turn.stage} className={cn(SOFT, "items-start")}>
      {turn.ticket ? <Whole name={name} onPress={onOpen} /> : <Whole name={name} href={agentUrl(agent)} />}
      <ItemMedia variant="icon" className="pt-0.5 text-(--stage,var(--muted-foreground))">{turn.stage ? <StageIcon stage={turn.stage} /> : <BotIcon aria-hidden />}</ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none font-normal">{turn.ticket && <><Written>{turn.ticket.label}</Written> </>}<Title running={agent.running}>{agent.role}</Title></ItemTitle>
        <ItemDescription className="text-xs">{agent.cloud && <CloudMark className="mr-1.5 inline size-3.5 align-[-0.1875em]" />}{[!agent.cloud && modelOf(turn), lasted(turn, now), agent.asking && "waits for an answer", inShort(notes, true)].filter(Boolean).join(" · ")}{hasFindings(notes) && <span className="ml-2"><Findings of={notes} /></span>}</ItemDescription>
        {!turn.ticket && notes.length > 0 && (
          <Button variant="ghost" size="sm" aria-expanded={unfolded} className={cn("-ml-2.5 w-fit text-xs text-muted-foreground", FINGER_BELOW)} onClick={() => setUnfolded(!unfolded)}>
            What it reported<ChevronRightIcon className={cn("transition-transform", unfolded && "rotate-90")} />
          </Button>
        )}
        {unfolded && <div className="relative pt-2"><Notes of={notes} /></div>}
      </ItemContent>
    </Item>
  )
}

// From its checks to its landing.
function MergeRow({ spec, event, merge, onOpen }: { spec: Spec; event: Activity; merge: Merge; onOpen: () => void }) {
  const now = useNow()
  const spoken = useSpoken()
  const checks = checksText(spec.tickets.find((each) => each.id === event.ticket!.id)?.pr ?? null)
  return (
    <Item size="sm" data-stage={event.stage} className={cn(SOFT, "flex-nowrap items-start")}>
      <Whole name={spoken(`${event.ticket!.label}: ${event.title}`)} onPress={onOpen} />
      <ItemMedia variant="icon" className="pt-0.5 text-(--stage)"><StageIcon stage="merging" /></ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none font-normal"><Written>{event.ticket!.label}</Written> <Title running={event.now}><Written>{event.title}</Written></Title>{event.link && <span className="text-muted-foreground"> {event.link.label}</span>}</ItemTitle>
        <ItemDescription className="text-xs wrap-anywhere">{[lasting({ from: event.at, to: merge.endedAt ?? new Date(now).toISOString() }), mergeText(merge, checks)].filter(Boolean).join(" · ")}</ItemDescription>
      </ItemContent>
    </Item>
  )
}

// Of an agent with a ticket.
function TurnPane({ spec, turn }: { spec: Spec; turn: Turn | null }) {
  const now = useNow()
  // What it showed stays while it slides away.
  const last = useRef(turn)
  if (turn) last.current = turn
  const shown = last.current
  if (!shown?.ticket) return null
  const { agent, ticket, notes } = shown
  const title = spec.tickets.find((each) => each.id === ticket.id)?.title
  return (
    <DetailSheet open={turn !== null} onClose={() => history.back()} title={<><Written>{ticket.label}</Written> {agent.role}</>} about={[modelOf(shown), lasted(shown, now)].filter(Boolean).join(" · ")}>
      <div className="flex flex-col gap-5 p-4 pt-2 text-sm">
        <div className="flex flex-wrap gap-2">
          <ButtonLink className={FINGER} href={agentUrl(agent)}>{agent.cloud ? <CloudIcon /> : <BotIcon />}{agent.cloud ? "Open cloud session" : "Open thread"}</ButtonLink>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 [&_dt]:text-muted-foreground">
          <dt>Ticket</dt><dd><a className="font-medium underline underline-offset-4" href={hrefTo(spec.key, "timeline", ticket.id)}><Written beside={title !== undefined}>{ticket.label}</Written>{title && <> <Written>{title}</Written></>}</a></dd>
          <dt>Started</dt><dd>{dayOf(agent.startedAt, now)}, {clock(agent.startedAt)}</dd>
          <dt>Ended</dt><dd>{agent.endedAt ? `${dayOf(agent.endedAt, now)}, ${clock(agent.endedAt)}` : agent.asking ? "Waits for an answer" : "Still running"}</dd>
        </dl>
        {notes.length > 0 ? <section className="flex flex-col gap-2"><h3 className="font-medium">What it reported</h3><Notes of={notes} /></section>
          : !agent.running && <p className="text-muted-foreground">It reported no findings or open ends.</p>}
      </div>
    </DetailSheet>
  )
}
