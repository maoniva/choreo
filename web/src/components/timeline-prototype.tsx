// PROTOTYPE of issue 71, throwaway. Three variants of the timeline on its own page, switched with ?variant=:
// A has the icon on the line, the ticket by its title and what was done small beside or below it, B the icon in a circle on the line and a heading where a ticket
// starts, C the number on the line and the icon beside the words. All start at the bottom, where the newest is.
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, BotIcon, CircleHelpIcon, MoonIcon, OctagonAlertIcon, PlayIcon, RotateCwIcon, SunIcon, TriangleAlertIcon, XIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import { EventPane, Findings, hasFindings, useOpened, type Opened } from "@/components/activity-feed"
import { ButtonLink } from "@/components/links"
import { Failed, Title } from "@/components/status"
import { StageIcon } from "@/components/stage-icon"
import { Bead, Circle, TicketNumber } from "@/components/ticket-number"
import { CloudMark } from "@/components/tickets"
import { TurnPane } from "@/components/timeline"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useIsMobile } from "@/hooks/use-mobile"
import { useNow, useTimeline, type Lane, type Spec, type Stage, type TimelineRow, type Turn } from "@/lib/live"
import { keep, knownTicket, openKey, renamed, setAsked, setFocus, shortName, useFocus, useVariant, VARIANTS, type Variant } from "@/lib/numbers"
import { hrefTo } from "@/lib/route"
import { scroller, useStaysAtFoot } from "@/lib/screen"
import { cn } from "@/lib/utils"
import { checksText, clock, dayOf, inShort, lasting, mergeText, modelName, stageText } from "@/lib/words"

const ALL = 500
const MOST = { phone: 4, desktop: 6 }
// How far apart the lines are, where a row's node is, how far a line takes to reach another, and how much room a node takes.
type Shape = { step: number; dot: number; bend: number; node: number }
const SHAPES: Record<Variant, Shape> = { A: { step: 16, dot: 16, bend: 16, node: 9 }, B: { step: 25, dot: 20, bend: 22, node: 11 }, C: { step: 20, dot: 20, bend: 20, node: 9 } }
const SMALL: Record<Variant, Partial<Shape>> = { A: {}, B: { step: 21, node: 10 }, C: { step: 19 } }

export function TimelinePrototype({ spec }: { spec: Spec }) {
  const variant = useVariant()
  const mobile = useIsMobile()
  const { value, failure } = useTimeline(spec.key, ALL, mobile ? MOST.phone : MOST.desktop)
  if (!value) return failure?.lasting ? <div className="p-4 text-sm"><Failed of={failure} /></div> : <div className="flex flex-col gap-3 p-4" aria-label="Loading">{[0, 1, 2, 3].map((each) => <Skeleton key={each} className="h-12" />)}</div>
  return <Shown key={variant} spec={spec} variant={variant} mobile={mobile} rows={value.rows} />
}

const ticketOf = (row: TimelineRow) => (row.turn ?? row.event)!.ticket?.id ?? null
const lanesOf = ({ passing, ending, on }: TimelineRow) => [...passing, ...ending, ...(on ? [on] : [])]
const once = (lanes: Lane[]) => [...new Map(lanes.map((each) => [each.lane, each])).values()]
// The lanes that a row takes from the one above it, which is older, and those that it hands to the one below.
const comingIn = ({ passing, ending, on }: TimelineRow) => once([...passing, ...ending.filter(({ lane }) => lane !== on?.lane), ...(on?.before && !on.cut.below ? [on.before] : [])])
const goingOut = ({ passing, ending, on }: TimelineRow) => once([...passing, ...(on && !on.cut.above && !ending.some(({ lane }) => lane === on.lane) ? [on] : [])])

type Said = { row: TimelineRow; times: number; first: boolean; restarted: boolean }
type Props = { spec: Spec; variant: Variant; mobile: boolean; rows: TimelineRow[] }
function Shown({ spec, variant, mobile, rows: newestFirst }: Props) {
  const now = useNow()
  const { page, box, atFoot, toFoot } = useStaysAtFoot()
  const [opened, setOpened] = useOpened<{ event: Opened; turn: null } | { event: null; turn: Turn }>()
  const { over, kept } = useFocus()
  const focus = over ?? kept
  const shape = { ...SHAPES[variant], ...(mobile ? SMALL[variant] : {}) }
  const x = (lane: number) => shape.node + 2 + lane * shape.step
  const widthOf = (lanes: Lane[]) => x(Math.max(0, ...lanes.map(({ lane }) => lane))) + shape.node + 2
  const graph = { shape, x, focus, variant }
  const graphColumn = useRef<HTMLDivElement>(null)
  useHold(page, variant === "B")

  // The oldest first, with which attempt at its ticket each is of.
  const said = useMemo(() => {
    const times = new Map<string, number>()
    return newestFirst.toReversed().map((row): Said => {
      const id = ticketOf(row)
      const builds = id !== null && row.turn !== null && /^Build/.test(row.turn.agent.role)
      if (builds) times.set(id, (times.get(id) ?? 0) + 1)
      return { row, times: id ? times.get(id) ?? 1 : 1, first: builds, restarted: builds && times.get(id)! > 1 }
    })
  }, [newestFirst])
  if (said.length === 0) return <div ref={page}><div ref={box} /></div>
  const open = (row: TimelineRow) => setOpened(row.turn ? { event: null, turn: row.turn } : { event: { event: row.event, view: row.event.link ? "pull" : row.event.notes.length > 0 ? "update" : "issue" }, turn: null })
  const dim = (id: string | null) => focus !== null && id !== null && id !== focus
  const waiting = spec.tickets.filter((each) => each.firstAt === null)
  const last = said.at(-1)!.row
  const gutter = variant === "C" ? (mobile ? "w-17" : "w-19") : "w-3"
  // What stands between two rows: only the lines go on through it.
  const between = (lanes: Lane[], shown: ReactNode, className = "") => <div className={cn("flex", className)}><div className={cn(gutter, "shrink-0")} /><Lines {...graph} width={widthOf(lanes)} lanes={lanes} />{shown}</div>
  const Row = { A: RowA, B: RowB, C: RowC }[variant]
  return (
    <div ref={page} className="@container relative flex flex-1 flex-col bg-background" data-timeline onClick={(event) => {
      // In C a press on a line or a number keeps its ticket lit.
      const of = variant !== "C" ? null : (event.target as Element).closest<HTMLElement>("[data-node]")?.dataset.of
      if (of) keep(of)
    }}>
      <EventPane opened={opened?.event ?? null} />
      <TurnPane spec={spec} turn={opened?.turn ?? null} />
      <div className="absolute inset-y-0 left-0 flex"><div className={cn(gutter, "shrink-0")} /><div ref={graphColumn} /></div>
      <Bounce of={graphColumn} {...graph} width={mobile ? 120 : 200} above={comingIn(said[0]!.row)} below={goingOut(last)} />
      <div role="list" className="relative pt-3">
        {said.map((each, index) => {
          const { row } = each
          const above = said[index - 1]?.row
          const day = dayOf(row.at, now)
          const id = ticketOf(row)
          return (
            <div key={row.id} role="listitem">
              {(!above || dayOf(above.at, now) !== day) && between(comingIn(row), <p className="px-2 pt-2 pb-1.5 text-xs font-medium text-muted-foreground">{day}</p>)}
              <div className="flex">
                {variant === "C" ? <time className={cn(gutter, "shrink-0 pt-2.5 pr-1.5 text-right text-xs leading-5 whitespace-nowrap text-muted-foreground tabular-nums transition-opacity", dim(id) && "opacity-25")} dateTime={row.at}>{clock(row.at)}</time> : <div className={cn(gutter, "shrink-0")} />}
                {/* In A a press there opens the row, as one on its words does. */}
                <div className="flex shrink-0" onClick={variant === "A" ? () => open(row) : undefined}><Graph {...graph} said={each} width={widthOf(lanesOf(row))} /></div>
                <div data-of={id ?? undefined} className={cn("relative min-w-0 flex-1 transition-opacity hover:bg-muted/50 has-[>button:active]:bg-muted", dim(id) && "opacity-25")}>
                  <button type="button" aria-label={nameOf(row, variant, each.times)} className="absolute inset-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset" onClick={() => open(row)} />
                  <Row spec={spec} said={each} mobile={mobile} />
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {variant === "B" && waiting.length > 0 && <Waiting focus={focus} between={(shown, className) => between(goingOut(last), shown, className)} waiting={waiting} />}
      {variant === "A" && waiting.length > 0 && between(goingOut(last), <a href={hrefTo(spec.key, "tickets")} className="px-2 py-3 text-xs text-muted-foreground underline-offset-4 hover:underline">{waiting.length} more have not started</a>)}
      {/* Room for the bar of the prototype, and for what a variant has at its foot. */}
      {between(goingOut(last), null, cn("min-h-20 flex-1", variant === "C" && "min-h-32"))}
      <div ref={box} className="pointer-events-none sticky bottom-0 z-10 *:pointer-events-auto">
        {!atFoot && <Button variant="outline" size="icon" className="absolute right-4 bottom-[calc(100%+4.5rem)] rounded-full shadow-sm dark:bg-secondary" aria-label="To the newest" onClick={toFoot}><ArrowDownIcon /></Button>}
        {variant === "C" && <Strip spec={spec} />}
      </div>
    </div>
  )
}

const nameOf = (row: TimelineRow, variant: Variant, times: number) => {
  const id = ticketOf(row)
  return `${id ? `${shortName(id, variant, times)} ` : ""}${row.turn ? row.turn.agent.role : row.event.title}`
}

// --- The lines -------------------------------------------------------------------------------------------------------

type Drawn = { shape: Shape; x: (lane: number) => number; focus: string | null; variant: Variant; width: number }
const CUT = "0 5" // A few dots, for a line that goes on further away.
const Trunk = ({ x, y1 = "0", y2 = "100%" }: { x: (lane: number) => number; y1?: string; y2?: string }) => <line x1={x(0)} x2={x(0)} y1={y1} y2={y2} className="stroke-muted-foreground/40" />
const look = (focus: string | null, ticket: string) => cn("stroke-(--stage,var(--muted-foreground)) transition-opacity", focus !== null && (focus === ticket ? "[stroke-width:3]" : "opacity-20"))
// A line, and around it the room in which it can be pointed at.
function Straight({ of, x, focus, y1 = "0", y2 = "100%", dashed = false }: { of: Lane; x: (lane: number) => number; focus: string | null; y1?: string | number; y2?: string | number; dashed?: boolean }) {
  const at = { x1: x(of.lane), x2: x(of.lane), y1, y2 }
  return (
    <g data-stage={of.stage}>
      <line {...at} strokeDasharray={dashed ? CUT : undefined} className={look(focus, of.ticket)} />
      <line {...at} data-node data-of={of.ticket} strokeWidth={15} strokeLinecap="butt" className="pointer-events-auto cursor-pointer stroke-transparent" />
    </g>
  )
}
const Drawing = ({ width, children, beside }: { width: number; children: ReactNode; beside?: ReactNode }) => (
  <div className="relative shrink-0 select-none [-webkit-touch-callout:none]" style={{ width }}><svg aria-hidden width={width} className="pointer-events-none absolute inset-0 h-full" fill="none" strokeWidth={2} strokeLinecap="round">{children}</svg>{beside}</div>
)
const Lines = ({ width, lanes, x, focus }: Drawn & { lanes: Lane[] }) => (
  <Drawing width={width}><Trunk x={x} />{lanes.map((each) => <Straight key={each.lane} of={each} x={x} focus={focus} />)}</Drawing>
)

// Oldest first, so time goes down: a line leaves the run's own above the dot it starts with, and comes back below its last.
function Graph({ said, width, shape: { dot, bend, node }, x, focus, variant }: Drawn & { said: Said }) {
  const { row: { passing, ending, on, turn, event, merge }, times, restarted } = said
  const curve = (from: number, y1: number, to: number, y2: number) => `M${from} ${y1}C${from} ${(y1 + y2) / 2} ${to} ${(y1 + y2) / 2} ${to} ${y2}`
  const at = x(on?.lane ?? 0)
  const id = on?.ticket ?? null
  const dimmed = focus !== null && id !== null && id !== focus
  return (
    <Drawing width={width} beside={
      <span data-node={id ? "" : undefined} data-of={id ?? undefined} data-stage={merge?.outcome === "landed" ? "landed" : on?.stage ?? turn?.stage ?? undefined} className={cn("absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-background", id && "cursor-pointer")} style={{ left: at, top: dot, width: node * 2, height: node * 2 }}>
        <span className={cn("flex size-full items-center justify-center rounded-full transition-opacity", dimmed && "opacity-20")}><Node said={said} variant={variant} stage={on?.stage ?? turn?.stage ?? null} times={times} restarted={restarted} warns={event?.kind === "warning" || event?.kind === "stopped"} /></span>
      </span>}>
      <Trunk x={x} />
      {passing.map((each) => <Straight key={each.lane} of={each} x={x} focus={focus} />)}
      {on?.before && <Straight of={on.before} x={x} focus={focus} y1={on.cut.below ? dot - bend : 0} y2={dot} dashed={on.cut.below} />}
      {ending.map((each) => (
        <g key={each.lane} data-stage={each.stage}>
          <path d={curve(x(each.lane), dot, x(0), dot + bend)} className={look(focus, each.ticket)} />
          {each.lane !== on?.lane && <Straight of={each} x={x} focus={focus} y2={dot} />}
        </g>
      ))}
      {on && !on.before && <g data-stage={on.stage}><path d={curve(x(0), Math.max(0, dot - bend), at, dot)} className={look(focus, on.ticket)} /></g>}
      {on && !ending.some(({ lane }) => lane === on.lane) && <Straight of={on} x={x} focus={focus} y1={dot} y2={on.cut.above ? dot + bend : "100%"} dashed={on.cut.above} />}
    </Drawing>
  )
}

const EVENTS = { stopped: OctagonAlertIcon, question: CircleHelpIcon, run: PlayIcon, stage: PlayIcon, warning: TriangleAlertIcon }
function Icon({ said: { row }, stage, className }: { said: Said; stage: Stage | null; className: string }) {
  if (row.event && row.event.kind !== "stage") { const Of = EVENTS[row.event.kind]; return <Of aria-hidden className={cn(className, row.event.kind === "stopped" || row.event.kind === "warning" ? "text-destructive" : "")} /> }
  const at = row.merge?.outcome === "landed" ? "landed" : row.merge ? "merging" : row.turn?.stage ?? stage
  return at ? <span data-stage={at} className="contents"><StageIcon stage={at} className={cn(className, "text-(--stage)")} /></span> : <BotIcon aria-hidden className={className} />
}
function Node({ said, variant, stage, times, restarted, warns }: { said: Said; variant: Variant; stage: Stage | null; times: number; restarted: boolean; warns: boolean }) {
  const id = ticketOf(said.row)
  if (variant === "A") return <Icon said={said} stage={stage} className="size-3.5 text-muted-foreground" />
  if (variant === "B") return (
    <span className={cn("relative flex size-full items-center justify-center rounded-full border-2 bg-(--stage,var(--muted-foreground))/12", warns ? "border-destructive" : "border-(--stage,var(--muted-foreground))")}>
      <Icon said={said} stage={stage} className="size-3 text-muted-foreground" />
      {restarted && <RotateCwIcon aria-label="Started again" className="absolute -right-1.5 -bottom-1.5 size-3 rounded-full bg-background p-px text-foreground" />}
    </span>
  )
  if (!id || knownTicket(id)?.order == null) return <span className="size-2.5 rounded-full bg-muted-foreground" />
  return <span className="flex size-full items-center justify-center rounded-full bg-(--stage) text-[0.625rem] leading-none font-bold text-background tabular-nums">{shortName(id, "C", times)}</span>
}

// Safari and Chrome pull a page beyond its end, where nothing of it is drawn. The lines there belong to what does not move: they stand still
// behind the page, and the page is as opaque as before, so they show only where it was pulled away. Straight up and down, they meet its own.
function Bounce({ of, above, below, ...drawn }: Drawn & { of: RefObject<HTMLDivElement | null>; above: Lane[]; below: Lane[] }) {
  const [place, setPlace] = useState<{ host: HTMLElement | null; left: number } | null>(null)
  useLayoutEffect(() => {
    const scrolls = scroller(of.current)
    const host = scrolls === document.documentElement ? null : scrolls.parentElement!
    if (host) { host.style.position = "relative"; host.style.isolation = "isolate" }
    const measure = () => { const left = of.current!.getBoundingClientRect().left - (host?.getBoundingClientRect().left ?? 0); setPlace((was) => (was?.host === host && was.left === left ? was : { host, left })) }
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(scrolls)
    return () => resized.disconnect()
  }, [of])
  if (!place) return null
  const shown = (
    <div aria-hidden data-bounce className={cn("pointer-events-none inset-y-0 -z-1 flex flex-col *:flex-1", place.host ? "absolute" : "fixed")} style={{ left: place.left }}>
      <div className="flex"><Lines {...drawn} lanes={above} /></div>
      <div className="flex"><Lines {...drawn} lanes={below} /></div>
    </div>
  )
  return place.host ? createPortal(shown, place.host) : shown
}

// --- The words -------------------------------------------------------------------------------------------------------

type RowProps = { spec: Spec; said: Said; mobile: boolean }
function useWords({ spec, said: { row } }: RowProps, variant: Variant) {
  const now = useNow()
  const until = (to: string | null) => to ?? new Date(now).toISOString()
  if (row.turn) {
    const { agent, notes } = row.turn
    return { title: agent.role, running: agent.running, took: lasting({ from: agent.startedAt, to: until(agent.endedAt) }), model: agent.cloud ? null : modelName(agent.model), cloud: agent.cloud, more: [agent.asking && "waits for an answer", inShort(notes, true)].filter(Boolean).join(" · "), notes, alarms: false }
  }
  const { event, merge } = row
  if (merge) return { title: merge.outcome === "landed" ? "Landed" : event.title, running: event.now, took: lasting({ from: event.at, to: until(merge.endedAt) }), model: null, cloud: false, more: [event.link?.label, mergeText(merge, checksText(spec.tickets.find((each) => each.id === event.ticket!.id)?.pr ?? null)).replace(/( · )?\blanded$/, "")].filter(Boolean).join(" · "), notes: [], alarms: false }
  return { title: event.title, running: event.now, took: "", model: null, cloud: false, more: renamed(inShort(event.notes), variant), notes: event.notes, alarms: event.kind === "stopped" || event.kind === "warning" }
}
const Found = ({ of }: { of: ReturnType<typeof useWords>["notes"] }) => hasFindings(of) && <span className="ml-2"><Findings of={of} /></span>

// The number in a circle, the ticket's title, and small what was done, for how long and when: on one line where there is room, and otherwise on two.
function RowA(props: RowProps) {
  const { row, first } = props.said
  const id = ticketOf(row)
  const words = useWords(props, "A")
  const title = id && knownTicket(id)?.title
  const time = <time dateTime={row.at}>{shortClock(row.at)}</time>
  const what = <span className={cn(words.alarms && "font-medium text-destructive")}><Title running={words.running}>{words.title.replace(/, attempt (\d+)$/, " again")}</Title></span>
  return (
    <div className="flex min-h-8 items-start gap-2 py-1.5 pr-4 pl-1.5 text-sm leading-5">
      {id && <TicketNumber id={id} label={`#${id}`} />}
      <div className="flex min-w-0 flex-1 flex-col @xl:flex-row @xl:gap-2">
        {title && <p className={cn("truncate @xl:shrink-[2]", first && "font-medium")}>{title}</p>}
        <p className={cn("min-w-0 text-xs leading-4 text-muted-foreground @xl:shrink @xl:truncate @xl:leading-5", !title && "leading-5")}>
          {title ? what : <span className="text-sm text-foreground">{what}</span>}{[words.took, words.more].filter(Boolean).map((each) => ` · ${each}`).join("")}{words.cloud && <CloudMark className="ml-1.5 inline size-3.5 align-[-0.1875em]" />}<span className="@xl:hidden"> <span className="whitespace-nowrap tabular-nums">· {time}</span></span><Found of={words.notes} />
        </p>
      </div>
      <span className="hidden shrink-0 text-xs leading-5 text-muted-foreground tabular-nums @xl:block">{time}</span>
    </div>
  )
}
// Without AM and PM, which take as much room as the time itself.
const shortClock = (time: string) => new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })

// A heading with both numbers and the title where a ticket starts, and below it two lines for each thing.
function RowB(props: RowProps) {
  const { row, first, restarted } = props.said
  const id = ticketOf(row)
  const words = useWords(props, "B")
  const about = [words.model, words.took, words.more, props.mobile && clock(row.at)].filter(Boolean).join(" · ")
  return (
    <div className="flex items-start gap-2 py-2.5 pr-4 pl-2 text-sm leading-5">
      <div className="min-w-0 flex-1">
        {first && id && <p className="mb-0.5 font-semibold wrap-anywhere"><TicketNumber id={id} label={`#${id}`} /> {knownTicket(id)?.title}{restarted && <span className="font-normal text-muted-foreground"> · started again</span>}</p>}
        <p className={cn(words.alarms && "font-medium text-destructive")}>{!first && id && <span className="mr-1.5 font-semibold tabular-nums">{knownTicket(id)?.order ?? `#${id}`}</span>}<Title running={words.running}>{words.title.replace(/, attempt \d+$/, "")}</Title></p>
        <p className="text-xs text-muted-foreground wrap-anywhere">{words.cloud && <CloudMark className="mr-1.5 inline size-3.5 align-[-0.1875em]" />}{about}<Found of={words.notes} /></p>
      </div>
      {!props.mobile && <time className="shrink-0 text-xs leading-5 text-muted-foreground tabular-nums" dateTime={row.at}>{clock(row.at)}</time>}
    </div>
  )
}

// As it is today, with the icon beside the words. The number is on the line, and the tracker's at the end.
function RowC(props: RowProps) {
  const { row } = props.said
  const id = ticketOf(row)
  const words = useWords(props, "C")
  const about = [words.model, words.took, words.more].filter(Boolean).join(" · ")
  return (
    <div className="flex items-start gap-2.5 py-2.5 pr-4 pl-2 text-sm leading-5">
      <Icon said={props.said} stage={null} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className={cn(words.alarms && "font-medium text-destructive")}><Title running={words.running}>{words.title.replace(/, attempt \d+$/, "")}</Title></p>
        <p className="text-xs text-muted-foreground wrap-anywhere">{words.cloud && <CloudMark className="mr-1.5 inline size-3.5 align-[-0.1875em]" />}{about}<Found of={words.notes} /></p>
      </div>
      {id && <span className="shrink-0 text-xs leading-5 text-muted-foreground tabular-nums">#{id}</span>}
    </div>
  )
}

// B: those that have not started come after now, without a number of their own yet.
const Waiting = ({ focus, waiting, between }: { focus: string | null; waiting: Spec["tickets"]; between: (shown: ReactNode, className?: string) => ReactNode }) => (
  <div className="relative">
    {between(<p className="px-2 pt-4 pb-1.5 text-xs font-medium text-muted-foreground">Not started</p>)}
    {waiting.map((each) => (
      <div key={each.id}>{between(
        <a data-of={each.id} href={hrefTo(openKey(), "timeline", each.id)} className={cn("flex min-w-0 flex-1 items-start gap-2.5 py-2 pr-4 pl-2 text-sm leading-5 transition-opacity hover:bg-muted/50", focus && focus !== each.id && "opacity-25")}>
          <span data-stage={each.stage} className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-(--stage)"><StageIcon stage={each.stage} className="size-2.5 text-(--stage)" /></span>
          <span className="min-w-0"><span className="text-muted-foreground">{each.label}</span> {each.title}<span className="block text-xs text-muted-foreground">{renamed(stageText(each), "B")}</span></span>
        </a>)}</div>
    ))}
  </div>
)

// --- What is pointed at ---------------------------------------------------------------------------------------------

const About = ({ id }: { id: string }) => {
  const variant = useVariant()
  const ticket = knownTicket(id)
  if (!ticket) return null
  return (
    <div data-stage={ticket.stage} className="min-w-0">
      <p className="font-medium wrap-anywhere">{ticket.order !== null && <span className="mr-1.5 tabular-nums">{variant === "C" ? <Bead id={id} times={ticket.runs} /> : variant === "A" ? <Circle>{ticket.order}</Circle> : ticket.order}</span>}{ticket.title}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-xs"><StageIcon stage={ticket.stage} className="size-3.5 shrink-0 text-(--stage)" /><span className="font-medium text-(--stage)">{renamed(stageText(ticket), variant)}</span><span className="text-muted-foreground">{[ticket.runs > 1 && `built ${ticket.runs} times`, ticket.label].filter(Boolean).join(" · ")}</span></p>
    </div>
  )
}

// Which ticket something on the page is of, or leads to: a row, a line, a number, or a link to it, in Choreo or its tracker.
const ticketAt = (target: EventTarget | null) => {
  const found = (target as Element | null)?.closest?.<HTMLElement>("[data-of], a[href]")
  if (!found) return null
  if (found.dataset.of) return found.dataset.of
  const id = /(?:^#\/[^/]+\/\w+\/|\/issues?\/)(\d+)$/.exec(found.getAttribute("href") ?? "")?.[1]
  return knownTicket(id) ? id! : null
}
export function Pointed() {
  const { over, x, y, tip } = useFocus()
  useEffect(() => {
    const move = (event: PointerEvent) => { if (event.pointerType === "mouse" && matchMedia("(hover: hover)").matches) { const id = ticketAt(event.target); setFocus({ over: id, x: event.clientX, y: event.clientY, tip: id !== null }) } }
    const leave = () => setFocus({ over: null, tip: false })
    document.addEventListener("pointermove", move)
    document.documentElement.addEventListener("pointerleave", leave)
    return () => { document.removeEventListener("pointermove", move); document.documentElement.removeEventListener("pointerleave", leave) }
  }, [])
  if (!over || !tip) return null
  const right = x > innerWidth - 340, low = y > innerHeight - 110
  return createPortal(
    <div role="tooltip" className="pointer-events-none fixed z-50 w-max max-w-80 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg" style={{
      ...(innerWidth < 768 ? { left: 12, right: 12, width: "auto", maxWidth: "none", bottom: innerHeight - y + 48 } : { ...(right ? { right: innerWidth - x + 14 } : { left: x + 14 }), ...(low ? { bottom: innerHeight - y + 14 } : { top: y + 18 }) }),
    }}><About id={over} /></div>, document.body)
}

// B on a phone: a finger that rests on a row or a line does what the mouse does, also as it moves on to others, until it is lifted.
function useHold(page: RefObject<HTMLDivElement | null>, on: boolean) {
  useEffect(() => {
    const own = page.current
    if (!own || !on) return
    let timer = 0, held = false, from = { x: 0, y: 0 }
    const show = (x: number, y: number) => { const id = ticketAt(document.elementFromPoint(x, y)); if (id) setFocus({ over: id, x, y, tip: true }) }
    const began = (event: TouchEvent) => {
      const { clientX: x, clientY: y } = event.touches[0]!
      from = { x, y }; held = false
      clearTimeout(timer)
      timer = window.setTimeout(() => { held = true; show(x, y) }, 350)
    }
    const moved = (event: TouchEvent) => {
      const { clientX: x, clientY: y } = event.touches[0]!
      if (held) { event.preventDefault(); show(x, y) } else if (Math.hypot(x - from.x, y - from.y) > 8) clearTimeout(timer)
    }
    const ended = (event: TouchEvent) => { clearTimeout(timer); if (held && event.cancelable) event.preventDefault(); if (held) setFocus({ over: null, tip: false }); held = false }
    const menu = (event: Event) => { if (matchMedia("(pointer: coarse)").matches) event.preventDefault() }
    own.style.userSelect = "none"; own.style.setProperty("-webkit-user-select", "none"); own.style.setProperty("-webkit-touch-callout", "none")
    own.addEventListener("touchstart", began, { passive: true })
    own.addEventListener("touchmove", moved, { passive: false })
    own.addEventListener("touchend", ended); own.addEventListener("touchcancel", ended); own.addEventListener("contextmenu", menu)
    return () => { clearTimeout(timer); own.removeEventListener("touchstart", began); own.removeEventListener("touchmove", moved); own.removeEventListener("touchend", ended); own.removeEventListener("touchcancel", ended); own.removeEventListener("contextmenu", menu) }
  }, [page, on])
}

// C: every ticket by its number, in the order they started, along the foot.
function Strip({ spec }: { spec: Spec }) {
  const { kept } = useFocus()
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { row.current!.scrollLeft = row.current!.scrollWidth }, [])
  const tickets = spec.tickets.map((each) => knownTicket(each.id)!).toSorted((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.id.localeCompare(b.id))
  return (
    <div className="border-t bg-background pb-14">
      {kept && <div className="flex items-center gap-2 px-4 pt-2 text-sm"><div className="min-w-0 flex-1"><About id={kept} /></div><ButtonLink href={hrefTo(openKey(), "timeline", kept)}>Open</ButtonLink></div>}
      <div ref={row} role="group" aria-label="Tickets" className="flex items-center gap-1 overflow-x-auto px-3 py-1.5 [scrollbar-width:none]">
        {tickets.map((each) => (
          <button key={each.id} type="button" data-of={each.id} aria-pressed={kept === each.id} aria-label={`${shortName(each.id, "C", each.runs)} ${each.title}`} className={cn("flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full px-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50", kept === each.id && "bg-muted ring-2 ring-foreground/60 ring-inset", kept && kept !== each.id && "opacity-40")} onClick={() => keep(each.id)}>
            <Bead id={each.id} times={each.runs} className="h-6 min-w-6 text-xs" />
          </button>
        ))}
      </div>
    </div>
  )
}

// --- The bar of the prototype ----------------------------------------------------------------------------------------

export function PrototypeBar() {
  const variant = useVariant()
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"))
  useEffect(() => {
    const said = new URLSearchParams(location.search).get("theme")
    if (said) { document.documentElement.classList.toggle("dark", said === "dark"); setDark(said === "dark") }
  }, [])
  const go = (by: number) => { const all = Object.keys(VARIANTS); setFocus({ over: null, kept: null, tip: false }); setAsked("variant", all.at((all.indexOf(variant) + by) % all.length)!) }
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if ((event.target as Element).closest?.("input, textarea, [contenteditable], [role=tablist], [role=dialog]") || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === "ArrowLeft") go(-1)
      if (event.key === "ArrowRight") go(1)
    }
    addEventListener("keydown", press)
    return () => removeEventListener("keydown", press)
  })
  const button = "flex size-8 items-center justify-center rounded-full hover:bg-background/20"
  return createPortal(
    <div className="fixed bottom-[max(env(safe-area-inset-bottom),0.5rem)] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full bg-foreground p-1 text-xs font-medium whitespace-nowrap text-background shadow-lg select-none">
      <button type="button" className={button} aria-label="The variant before" onClick={() => go(-1)}><ArrowLeftIcon className="size-4" /></button>
      <span className="min-w-36 text-center">{variant} · {VARIANTS[variant]}</span>
      <button type="button" className={button} aria-label="The next variant" onClick={() => go(1)}><ArrowRightIcon className="size-4" /></button>
      <button type="button" className={button} aria-label={dark ? "Show it light" : "Show it dark"} onClick={() => { document.documentElement.classList.toggle("dark", !dark); setAsked("theme", dark ? "light" : "dark"); setDark(!dark) }}>{dark ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}</button>
    </div>, document.body)
}
