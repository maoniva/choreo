import { BotIcon, ChevronRightIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import { alarmsIn, EventPane, Findings, hasFindings, KIND_ICONS, Notes, useOpened } from "@/components/activity-feed"
import { ToNewest } from "@/components/foot"
import { agentUrl } from "@/components/links"
import { FINGER_BELOW, Whole } from "@/components/section"
import { Failed, Title } from "@/components/status"
import { StageIcon } from "@/components/stage-icon"
import { useSpoken, Written } from "@/components/ticket-number"
import { CloudMark } from "@/components/tickets"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useIsMobile } from "@/hooks/use-mobile"
import { useNow, useTimeline, type Activity, type Lane, type Spec, type Stage, type TicketRow, type TimelinePage, type TimelineRow } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { KeepsPlace, scroller, useStaysAtFoot } from "@/lib/screen"
import { cn } from "@/lib/utils"
import { checksText, clockParts, dayOf, inShort, lasting, mergeText } from "@/lib/words"

const PAGE = 60
// How many lines there is room for beside each other. More than that are cut between their rows.
const LANES = { phone: 4, desktop: 6 }
// How far apart the lines are, how far down a row its icon is, how far a line takes to reach another lane, and half of the room an icon takes.
const STEP = 16
export const ICON = 16
const BEND = 16
const HALF = 9
const x = (lane: number) => HALF + 2 + lane * STEP
export const widthOf = (lanes: Lane[]) => x(Math.max(0, ...lanes.map(({ lane }) => lane))) + HALF + 2

// The run as a line, and a line for each ticket that leaves it and comes back, with an icon for each thing that happened. The newest is at the bottom.
export function Timeline({ spec }: { spec: Spec }) {
  const [limit, setLimit] = useState(PAGE)
  const mobile = useIsMobile()
  const { value, fresh, failure } = useTimeline(spec.key, limit, mobile ? LANES.phone : LANES.desktop)
  if (!value) return failure?.lasting ? <div className="p-4 text-sm"><Failed of={failure} /></div> : <div className="flex flex-col gap-3 p-4" aria-label="Loading">{[0, 1, 2, 3].map((each) => <Skeleton key={each} className="h-12" />)}</div>
  if (value.rows.length === 0) return <Empty><EmptyHeader><EmptyTitle>Nothing yet</EmptyTitle><EmptyDescription>Each agent and each step of the work shows here.</EmptyDescription></EmptyHeader></Empty>
  return <Shown spec={spec} value={value} loads={!fresh && !failure} limit={limit} setLimit={setLimit} />
}

export type Happened = TimelineRow | Extract<TicketRow, { round: null }>
const ticketOf = (row: TimelineRow) => (row.turn ?? row.event).ticket
const lanesOf = ({ passing, ending, on }: TimelineRow) => [...passing, ...ending, ...(on ? [on] : [])]
// The lanes that come into a row from the one before, and those that go out to the next.
const comingIn = ({ passing, ending, on }: TimelineRow) => [...passing, ...ending.filter(({ lane }) => lane !== on?.lane), ...(on?.before && !on.cut.before ? [on.before] : [])]
const goingOut = ({ passing, ending, on }: TimelineRow) => [...passing, ...(on && !on.cut.after && !ending.some(({ lane }) => lane === on.lane) ? [on] : [])]

// What is shown of the run. New rows push out the oldest, for what is read is only so many of the newest. A reader who scrolled up keeps what there is,
// until as many more are read.
function useKept(value: TimelinePage, stays: RefObject<boolean>, setLimit: (to: number) => void): TimelinePage {
  const kept = useRef(value)
  const needed = value.total - (kept.current.total - kept.current.rows.length)
  const lacks = !stays.current && value.rows.length < needed
  if (!lacks) kept.current = value
  useEffect(() => { if (lacks) setLimit(needed) }, [lacks, needed, setLimit])
  return kept.current
}

function Shown({ spec, value, loads, limit, setLimit }: { spec: Spec; value: TimelinePage; loads: boolean; limit: number; setLimit: (to: number) => void }) {
  const now = useNow()
  const spoken = useSpoken()
  const { page, atFoot, toFoot, holdsWhile, stays } = useStaysAtFoot()
  const { rows, total } = useKept(value, stays, setLimit)
  const older = total - rows.length
  const [opened, setOpened] = useOpened()
  const list = useRef<HTMLDivElement>(null)
  const place = usePlace(list, rows, spec)
  const tickets = useMemo(() => new Map(spec.tickets.map((each) => [each.id, each])), [spec])
  const waiting = spec.tickets.filter(({ order, runs, stage }) => order === null && runs === 0 && stage !== "landed").length
  const first = comingIn(rows[0]!)
  const last = goingOut(rows.at(-1)!)
  // What stands between two rows, or before the first or after the last: only the lines go on through it.
  const between = (lanes: Lane[], shown: ReactNode, className = "") => <div className={cn("flex", className)}><Lines lanes={lanes} />{shown}</div>
  return (
    // As opaque as the page, or what is behind it for the bounce would show.
    <div ref={page} data-timeline className="relative flex flex-1 flex-col bg-background pl-3 [overflow-anchor:none]">
      <EventPane opened={opened} />
      <Bounce above={first} below={last} />
      <KeepsPlace stays={stays}>
        {older > 0 && between(first, <Button variant="outline" className={cn("mx-2 mt-4 mb-2", FINGER_BELOW)} disabled={loads} onClick={() => setLimit(limit + PAGE)}>{loads && <Spinner />}Show older ({older})</Button>)}
        <div ref={list} role="list">
          {rows.map((row, index) => {
            const day = dayOf(row.at, now)
            const before = rows[index - 1]
            const ticket = ticketOf(row)
            const said = sayingOf(row, spec, now)
            const name = `${ticket ? `${spoken(ticket.label)}: ` : ""}${spoken(said.what)}`
            return (
              <div key={row.id} role="listitem">
                {(!before || dayOf(before.at, now) !== day) && between(comingIn(row), <p className="px-2 pt-3 pb-1.5 text-xs font-medium text-muted-foreground">{day}</p>)}
                <div data-row className="group/row relative flex">
                  <Graph row={row} />
                  <Words said={said} at={row.at} label={ticket?.label ?? null} title={ticket ? (tickets.get(ticket.id)?.title ?? "") : ""} place={place} folds={row.turn !== null && ticket === null} holdsWhile={holdsWhile} />
                  {ticket ? <Whole name={name} href={hrefTo(spec.key, "timeline", ticket.id)} className={WHOLE} />
                    : row.turn ? <Whole name={name} href={agentUrl(row.turn.agent)} className={WHOLE} />
                    : <Whole name={name} onPress={() => setOpened(row.event)} className={WHOLE} />}
                </div>
              </div>
            )
          })}
        </div>
      </KeepsPlace>
      <div data-last-lines className="flex min-h-16 flex-1 pb-[env(safe-area-inset-bottom)]"><Lines lanes={last} />{waiting > 0 && <p className="px-2 py-3 text-xs text-muted-foreground">{waiting} more {waiting === 1 ? "has" : "have"} not started</p>}</div>
      <div className="pointer-events-none sticky bottom-0 z-20 flex h-0 justify-end *:pointer-events-auto">
        {!atFoot && <ToNewest onPress={toFoot} />}
      </div>
    </div>
  )
}
export const WHOLE = "z-10 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"

// --- The lines

// A few dots, for a line that goes on further away.
const CUT = "0 5"
const line = "stroke-(--stage,var(--muted-foreground))"
const Trunk = () => <line x1={x(0)} x2={x(0)} y1="0" y2="100%" className="stroke-muted-foreground/50" />
export function Straight({ of, y1 = "0", y2 = "100%", cut = false }: { of: Lane; y1?: string | number; y2?: string | number; cut?: boolean }) {
  return <line data-stage={of.stage} x1={x(of.lane)} x2={x(of.lane)} y1={y1} y2={y2} strokeDasharray={cut ? CUT : undefined} className={line} />
}
// As high as what it is beside, whose height it leaves alone.
export const Drawing = ({ width, children, beside }: { width: number; children: ReactNode; beside?: ReactNode }) => (
  <div className="relative shrink-0" style={{ width }}><svg aria-hidden width={width} className="pointer-events-none absolute inset-0 h-full" fill="none" strokeWidth={2} strokeLinecap="round">{children}</svg>{beside}</div>
)
const Lines = ({ lanes }: { lanes: Lane[] }) => <Drawing width={widthOf(lanes)}><Trunk />{lanes.map((each) => <Straight key={each.lane} of={each} />)}</Drawing>

const curve = (from: number, y1: number, to: number, y2: number) => `M${from} ${y1}C${from} ${(y1 + y2) / 2} ${to} ${(y1 + y2) / 2} ${to} ${y2}`
// Time goes down: a ticket's line leaves the run's own above its first icon, and comes back to it below its last.
function Graph({ row }: { row: TimelineRow }) {
  const { passing, ending, on } = row
  const at = x(on?.lane ?? 0)
  return (
    <Drawing width={widthOf(lanesOf(row))} beside={<Icon row={row} left={at} />}>
      <Trunk />
      {passing.map((each) => <Straight key={each.lane} of={each} />)}
      {ending.map((each) => (
        <g key={each.lane}>
          {each.lane !== on?.lane && <Straight of={each} y2={ICON} />}
          <path data-stage={each.stage} d={curve(x(each.lane), ICON, x(0), ICON + BEND)} className={line} />
        </g>
      ))}
      {on && (on.before ? <Straight of={on.before} y1={on.cut.before ? ICON - BEND : 0} y2={ICON} cut={on.cut.before} /> : <path data-stage={on.stage} d={curve(x(0), ICON - BEND, at, ICON)} className={line} />)}
      {on && !ending.some(({ lane }) => lane === on.lane) && <Straight of={on} y1={ICON} y2={on.cut.after ? ICON + BEND : "100%"} cut={on.cut.after} />}
    </Drawing>
  )
}

const Icon = ({ row, left }: { row: TimelineRow; left: number }) => <OnLine stage={stageOf(row) ?? row.on?.stage ?? null} left={left} alarms={row.event !== null && alarmsIn(row.event)}><Kind of={row} /></OnLine>
export const stageOf = ({ turn, event, merge }: Happened) => (merge?.outcome === "landed" ? "landed" : (turn ?? event).stage)
// What an icon shows in the place of its stage's own, if anything.
export function Kind({ of: { event } }: { of: Happened }) {
  const Shown = event && event.kind !== "stage" ? KIND_ICONS[event.kind] : null
  return Shown && <Shown aria-hidden />
}
// An icon on the line, which makes way for it. As opaque as what the line is on.
export const OnLine = ({ stage, left = x(0), alarms = false, className = "bg-background", children }: { stage: Stage | null; left?: number; alarms?: boolean; className?: string; children?: ReactNode }) => (
  <span data-icon data-stage={stage} className={cn("absolute flex -translate-1/2 items-center justify-center text-(--stage,var(--muted-foreground)) *:size-3.5", className, alarms && "text-destructive")} style={{ left, top: ICON, width: HALF * 2, height: HALF * 2 }}>
    {children ?? (stage ? <StageIcon stage={stage} /> : <BotIcon aria-hidden />)}
  </span>
)

// Where the page is pulled beyond its end, as Safari and Chrome do, nothing of it is drawn. Behind it the same lines stand still, and show there.
function Bounce({ above, below }: { above: Lane[]; below: Lane[] }) {
  const start = useRef<HTMLDivElement>(null) // Where the lines are in the page.
  const [place, setPlace] = useState<{ host: HTMLElement | null; left: number } | null>(null)
  useLayoutEffect(() => {
    const own = start.current!
    const scrolls = scroller(own)
    const host = scrolls === document.documentElement ? null : scrolls.parentElement!
    const measure = () => {
      if (scrolls.clientWidth === 0) return // Hidden.
      const left = own.getBoundingClientRect().left - (host?.getBoundingClientRect().left ?? 0)
      setPlace((was) => (was?.host === host && was.left === left ? was : { host, left }))
    }
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(scrolls)
    return () => resized.disconnect()
  }, [])
  const shown = place && (
    <div aria-hidden data-bounce className={cn("pointer-events-none inset-y-0 -z-1 flex flex-col *:flex *:flex-1", place.host ? "absolute" : "fixed")} style={{ left: place.left }}>
      <div><Lines lanes={above} /></div>
      <div><Lines lanes={below} /></div>
    </div>
  )
  return <div ref={start} className="absolute left-3">{place?.host ? createPortal(shown, place.host) : shown}</div>
}

// --- The words

// `what` was done and for how long it `took`, whether its agent `asks` something, and `more` of it, in words.
export type Saying = { what: string; took: string; asks: boolean; more: string; running: boolean; cloud: boolean; alarms: boolean; notes: Activity["notes"] }
export const sayingOf = ({ turn, event, merge }: Happened, spec: Spec, now: number): Saying => {
  const tookFrom = (from: string, to: string | null) => lasting({ from, to: to ?? new Date(now).toISOString() })
  if (turn) {
    const { agent, notes } = turn
    return { what: agent.role, took: tookFrom(agent.startedAt, agent.endedAt), asks: agent.asking, more: inShort(notes, true), running: agent.running, cloud: agent.cloud, alarms: false, notes }
  }
  if (merge) {
    const checks = checksText(spec.tickets.find((each) => each.id === event.ticket!.id)?.pr ?? null)
    return { what: event.title, took: tookFrom(event.at, merge.endedAt), asks: false, more: [event.link?.label, mergeText(merge, checks)].filter(Boolean).join(" · "), running: event.now, cloud: false, alarms: false, notes: [] }
  }
  return { what: event.title, took: "", asks: false, more: hasFindings(event.notes) ? "" : inShort(event.notes), running: event.now, cloud: false, alarms: alarmsIn(event), notes: event.notes }
}

// Its am or pm is very small, where the reader's clock has one.
export function Time({ at, small = false }: { at: string; small?: boolean }) {
  const { time, half } = clockParts(at)
  return <time dateTime={at} className={cn("ml-auto shrink-0 whitespace-nowrap text-muted-foreground tabular-nums", small ? "text-[0.625rem] leading-4" : "text-xs leading-5")}>{time}{half && <span className={cn("ml-px", small ? "text-[0.4375rem]" : "text-[0.5625rem]")}>{half}</span>}</time>
}

// Where the words and the time of each row are: all on one `line`, or what was done on a second one, with the time `beside` the title, or `below`
// once a title needs that room.
type Place = "line" | "beside" | "below"
const ONE_LINE = 480 // With less than this there is no room for what else is said.
const TIME = 60 // What the time takes, with the space before it.
const GAP = 8
// The same for all rows, by the one with the least room.
function usePlace(list: RefObject<HTMLElement | null>, rows: TimelineRow[], spec: Spec) {
  const [place, setPlace] = useState<Place>("beside")
  useLayoutEffect(() => {
    const look = () => {
      const wide = (of: Element | null) => of?.getBoundingClientRect().width ?? 0
      const all = [...list.current!.querySelectorAll<HTMLElement>("[data-room]")].map((each) => ({ room: each.clientWidth - TIME, title: wide(each.querySelector("[data-title] > *")), did: wide(each.querySelector("[data-did]")) + wide(each.querySelector("[data-asks]")) }))
      if (all.every(({ room }) => room <= 0)) return // Hidden.
      setPlace(all.every(({ room, title, did }) => room >= ONE_LINE - TIME && title + GAP + did <= room) ? "line" : all.every(({ room, title }) => title <= room) ? "beside" : "below")
    }
    look()
    const resized = new ResizeObserver(look)
    resized.observe(list.current!)
    return () => resized.disconnect()
  }, [list, rows, spec])
  return place
}

// `folds`: what an agent without a ticket reported folds out here, since a press opens its thread.
export function Words({ said, at, label, title, place, folds, holdsWhile }: { said: Saying; at: string; label: string | null; title: string; place: Place; folds: boolean; holdsWhile: (change: () => void) => void }) {
  const { what, took, asks, more, running, cloud, alarms, notes } = said
  const [unfolded, setUnfolded] = useState(false)
  const about = <>{asks && <> <span data-asks className="whitespace-nowrap">· waits for an answer</span></>}{more && <> · <Written>{more}</Written></>}{cloud && <CloudMark className="ml-1.5 inline size-3.5 align-[-0.1875em]" />}{hasFindings(notes) && <span className="ml-2"><Findings of={notes} /></span>}</>
  const did = <span data-did className={cn("whitespace-nowrap", alarms && "font-medium text-destructive")}>{[what, took].filter(Boolean).join(" · ")}</span>
  const isBelow = place === "below"
  return (
    <div className="min-w-0 flex-1 py-1.5 pr-4 pl-1.5 text-sm leading-5 group-has-[[data-whole]:active]/row:bg-muted max-md:min-h-11 pointer-coarse:min-h-11">
      <div className="flex items-start gap-2">
        {label && <span className="shrink-0"><Written beside={title !== ""}>{label}</Written></span>}
        {title ? (
          <div data-room className={cn("flex min-w-0 flex-1", place === "line" ? "gap-2" : "flex-col")}>
            {place === "line" ? (
              <>
                <p data-title className="shrink-0 whitespace-nowrap"><span><Title running={running}><Written>{title}</Written></Title></span></p>
                <p className="min-w-0 truncate text-xs leading-5 text-muted-foreground">{did}{about}</p>
                <Time at={at} />
              </>
            ) : (
              <>
                <div className="flex gap-2"><p data-title className="min-w-0 truncate"><span><Title running={running}><Written>{title}</Written></Title></span></p>{!isBelow && <Time at={at} />}</div>
                <div className="flex items-end gap-2"><p className="min-w-0 text-xs leading-4 wrap-anywhere text-muted-foreground">{did}{about}</p>{isBelow && <Time at={at} small />}</div>
              </>
            )}
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-end gap-2">
            <p className="min-w-0 wrap-anywhere"><span className={cn(alarms && "font-medium text-destructive")}><Title running={running}><Written>{what}</Written></Title></span><span className="text-xs text-muted-foreground">{took && ` · ${took}`}{about}</span></p>
            <Time at={at} small={isBelow} />
          </div>
        )}
      </div>
      {folds && notes.length > 0 && (
        <Button variant="ghost" size="sm" aria-expanded={unfolded} className={cn("z-20 -ml-2.5 w-fit text-xs text-muted-foreground", FINGER_BELOW)} onClick={() => holdsWhile(() => setUnfolded(!unfolded))}>
          What it reported<ChevronRightIcon className={cn("transition-transform", unfolded && "rotate-90")} />
        </Button>
      )}
      {unfolded && <div className="relative z-20 pt-2"><Notes of={notes} /></div>}
    </div>
  )
}
