// PROTOTYPE of issue 71, throwaway. The timeline as the owner chose it (variant A; the others are in the history of this branch): the icon on the
// line, the ticket by its number and title, and small what was done. It starts at the bottom, where the newest is.
import { ArrowDownIcon, BotIcon, CircleHelpIcon, EllipsisIcon, MoonIcon, OctagonAlertIcon, PlayIcon, SunIcon, TriangleAlertIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import { EventPane, Findings, hasFindings, useOpened, type Opened } from "@/components/activity-feed"
import { Failed, Title } from "@/components/status"
import { StageIcon } from "@/components/stage-icon"
import { TicketNumber } from "@/components/ticket-number"
import { CloudMark } from "@/components/tickets"
import { TurnPane } from "@/components/timeline"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useIsMobile } from "@/hooks/use-mobile"
import { FOLDED, useFold } from "@/lib/fold"
import { useNow, useTimeline, type Lane, type Spec, type Stage, type TimelineRow, type Turn } from "@/lib/live"
import { knownTicket, renamed, shortName } from "@/lib/numbers"
import { scroller, useStaysAtFoot } from "@/lib/screen"
import { cn } from "@/lib/utils"
import { checksText, clock, dayOf, inShort, lasting, mergeText, modelName } from "@/lib/words"

const ALL = 500
const MOST = { phone: 4, desktop: 6 }
// How far apart the lines are, where a row's icon is, how far a line takes to reach another, and how much room an icon takes.
const STEP = 16, DOT = 16, BEND = 16, NODE = 9
const x = (lane: number) => NODE + 2 + lane * STEP
const widthOf = (lanes: Lane[]) => x(Math.max(0, ...lanes.map(({ lane }) => lane))) + NODE + 2

export function TimelinePrototype({ spec }: { spec: Spec }) {
  const mobile = useIsMobile()
  const { value, failure } = useTimeline(spec.key, ALL, mobile ? MOST.phone : MOST.desktop)
  if (!value) return failure?.lasting ? <div className="p-4 text-sm"><Failed of={failure} /></div> : <div className="flex flex-col gap-3 p-4" aria-label="Loading">{[0, 1, 2, 3].map((each) => <Skeleton key={each} className="h-12" />)}</div>
  return <Shown spec={spec} mobile={mobile} rows={value.rows} />
}

const ticketOf = (row: TimelineRow) => (row.turn ?? row.event)!.ticket?.id ?? null
const lanesOf = ({ passing, ending, on }: TimelineRow) => [...passing, ...ending, ...(on ? [on] : [])]
const once = (lanes: Lane[]) => [...new Map(lanes.map((each) => [each.lane, each])).values()]
// The lanes that a row takes from the one above it, which is older, and those that it hands to the one below.
const comingIn = ({ passing, ending, on }: TimelineRow) => once([...passing, ...ending.filter(({ lane }) => lane !== on?.lane), ...(on?.before && !on.cut.below ? [on.before] : [])])
const goingOut = ({ passing, ending, on }: TimelineRow) => once([...passing, ...(on && !on.cut.above && !ending.some(({ lane }) => lane === on.lane) ? [on] : [])])

type Said = { row: TimelineRow; first: boolean; day: string | null }
function Shown({ spec, mobile, rows: newestFirst }: { spec: Spec; mobile: boolean; rows: TimelineRow[] }) {
  const now = useNow()
  const { page, box, atFoot, toFoot, pause, resume } = useStaysAtFoot()
  const [opened, setOpened] = useOpened<{ event: Opened; turn: null } | { event: null; turn: Turn }>()
  const graphColumn = useRef<HTMLDivElement>(null)
  // The oldest first. A day is said above its first row.
  const today = dayOf(new Date(now).toISOString(), now) + new Date(now).toDateString()
  const said = useMemo(() => newestFirst.toReversed().map((row, index, all): Said => {
    const day = dayOf(row.at, now), above = all[index - 1]
    return { row, first: ticketOf(row) !== null && row.turn !== null && /^Build/.test(row.turn.agent.role), day: !above || dayOf(above.at, now) !== day ? day : null }
  }), [newestFirst, today]) // eslint-disable-line
  const entries = useMemo(() => said.map(({ row }) => ({ id: row.id, ticket: ticketOf(row) })), [said])
  const { over: focus, fold, tap } = useFold(page, entries, { pause, resume })
  const list = useRef<HTMLDivElement>(null)
  const place = usePlace(list, said, fold !== null)
  if (said.length === 0) return <div ref={page}><div ref={box} /></div>
  const open = (row: TimelineRow) => setOpened(row.turn ? { event: null, turn: row.turn } : { event: { event: row.event, view: row.event.link ? "pull" : row.event.notes.length > 0 ? "update" : "issue" }, turn: null })
  const waiting = spec.tickets.filter((each) => each.firstAt === null).length
  const last = said.at(-1)!.row
  // What stands between two rows: only the lines go on through it.
  const between = (lanes: Lane[], shown: ReactNode, className = "") => <div className={cn("flex pl-3", className)}><Lines focus={focus} width={widthOf(lanes)} lanes={lanes} />{shown}</div>
  const shown: ReactNode[] = []
  for (let index = 0; index < said.length; index += 1) {
    const { row, day } = said[index]!
    if (fold?.hidden.has(row.id)) {
      const from = index
      while (index + 1 < said.length && fold.hidden.has(said[index + 1]!.row.id)) index += 1
      shown.push(<Folded key={`folded ${row.id}`} onTap={(at) => tap(fold.ticket, at)} ticket={fold.ticket} focus={focus} count={index - from + 1} above={comingIn(row)} below={goingOut(said[index]!.row)} />)
      continue
    }
    const id = ticketOf(row)
    shown.push(
      <div key={row.id} role="listitem" data-row={row.id}>
        {day && between(comingIn(row), <p className="px-2 pt-2 pb-1.5 text-xs font-medium text-muted-foreground">{day}</p>)}
        <div className="flex pl-3">
          {/* A press there opens the row, as one on its words does. */}
          <div className="flex shrink-0" onClick={() => open(row)}><Graph said={said[index]!} focus={focus} width={widthOf(lanesOf(row))} /></div>
          <div data-words data-of={id ?? undefined} className={cn("group relative min-w-0 flex-1 transition-opacity has-[>button:active]:bg-muted", focus !== null && id !== null && id !== focus && "opacity-25")}>
            <button type="button" aria-label={`${id ? `${shortName(id)} ` : ""}${row.turn ? row.turn.agent.role : row.event.title}`} className="absolute inset-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset" onClick={() => open(row)} />
            <Words spec={spec} said={said[index]!} place={place} isLit={id !== null && id === focus} onNumber={(at) => { if (!tap(id, at)) open(row) }} />
          </div>
        </div>
      </div>,
    )
  }
  return (
    <div ref={page} className="relative flex flex-1 flex-col bg-background [overflow-anchor:none]" data-timeline>
      <EventPane opened={opened?.event ?? null} />
      <TurnPane spec={spec} turn={opened?.turn ?? null} />
      <div className="absolute inset-y-0 left-3"><div ref={graphColumn} /></div>
      <Bounce of={graphColumn} focus={focus} width={mobile ? 120 : 200} above={comingIn(said[0]!.row)} below={goingOut(last)} />
      <div ref={list} role="list" className="relative z-0 pt-3">{shown}</div>
      {waiting > 0 && between(goingOut(last), <p className="px-2 py-3 text-xs text-muted-foreground">{waiting} more have not started</p>)}
      {between(goingOut(last), null, "min-h-20 flex-1")}
      <div ref={box} className="pointer-events-none sticky bottom-0 z-10 *:pointer-events-auto">
        {!atFoot && <Button variant="outline" size="icon" className="absolute right-4 bottom-[calc(100%+1rem)] rounded-full shadow-sm dark:bg-secondary" aria-label="To the newest" onClick={toFoot}><ArrowDownIcon /></Button>}
      </div>
    </div>
  )
}

// The rows of other tickets that make way: three dots and how many they are. The pointer is still on the ticket there.
function Folded({ onTap, ticket, focus, count, above, below }: { onTap: (at: Element) => void; ticket: string; focus: string | null; count: number; above: Lane[]; below: Lane[] }) {
  const goOn = (lanes: Lane[], others: Lane[], y1: string, y2: string) => lanes.map((each) => {
    const whole = others.some(({ lane, ticket }) => lane === each.lane && ticket === each.ticket)
    return whole && y1 !== "0" ? null : <Straight key={`${each.lane} ${y1}`} of={each} focus={focus} y1={y1} y2={whole ? "100%" : y2} dashed />
  })
  return (
    <div data-of={ticket} className="flex pl-3" style={{ height: FOLDED }} onClick={(event) => onTap(event.currentTarget)}>
      <Drawing width={widthOf([...above, ...below])}><Trunk dashed />{goOn(above, below, "0", "50%")}{goOn(below, above, "50%", "100%")}</Drawing>
      <p role="listitem" aria-label={`${count} of other tickets`} className="flex items-center gap-1.5 pl-2 text-xs text-muted-foreground tabular-nums"><EllipsisIcon aria-hidden className="size-4" />{count}</p>
    </div>
  )
}

// --- The lines -------------------------------------------------------------------------------------------------------

type Drawn = { focus: string | null; width: number }
const CUT = "0 5" // A few dots, for a line that goes on further away.
const Trunk = ({ dashed = false }: { dashed?: boolean }) => <line x1={x(0)} x2={x(0)} y1="0" y2="100%" strokeDasharray={dashed ? CUT : undefined} className="stroke-muted-foreground/40" />
const look = (focus: string | null, ticket: string) => cn("stroke-(--stage,var(--muted-foreground)) transition-opacity", focus !== null && (focus === ticket ? "[stroke-width:3]" : "opacity-20"))
// A line, and around it the room in which it can be pointed at.
function Straight({ of, focus, y1 = "0", y2 = "100%", dashed = false }: { of: Lane; focus: string | null; y1?: string | number; y2?: string | number; dashed?: boolean }) {
  const at = { x1: x(of.lane), x2: x(of.lane), y1, y2 }
  return (
    <g data-stage={of.stage}>
      <line {...at} strokeDasharray={dashed ? CUT : undefined} className={look(focus, of.ticket)} />
      <line {...at} data-of={of.ticket} strokeWidth={15} strokeLinecap="butt" className="pointer-events-auto stroke-transparent" />
    </g>
  )
}
const Drawing = ({ width, children, beside }: { width: number; children: ReactNode; beside?: ReactNode }) => (
  <div className="relative shrink-0 select-none [-webkit-touch-callout:none]" style={{ width }}><svg aria-hidden width={width} className="pointer-events-none absolute inset-0 h-full" fill="none" strokeWidth={2} strokeLinecap="round">{children}</svg>{beside}</div>
)
const Lines = ({ width, lanes, focus }: Drawn & { lanes: Lane[] }) => (
  <Drawing width={width}><Trunk />{lanes.map((each) => <Straight key={each.lane} of={each} focus={focus} />)}</Drawing>
)

// Oldest first, so time goes down: a line leaves the run's own above the dot it starts with, and comes back below its last.
function Graph({ said, width, focus }: Drawn & { said: Said }) {
  const { passing, ending, on, turn, merge } = said.row
  const curve = (from: number, y1: number, to: number, y2: number) => `M${from} ${y1}C${from} ${(y1 + y2) / 2} ${to} ${(y1 + y2) / 2} ${to} ${y2}`
  const at = x(on?.lane ?? 0)
  const id = on?.ticket ?? null
  const dimmed = focus !== null && id !== null && id !== focus
  return (
    <Drawing width={width} beside={
      <span data-of={id ?? undefined} data-stage={merge?.outcome === "landed" ? "landed" : on?.stage ?? turn?.stage ?? undefined} className={cn("absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-background")} style={{ left: at, top: DOT, width: NODE * 2, height: NODE * 2 }}>
        <span className={cn("flex size-full items-center justify-center rounded-full transition-opacity", dimmed && "opacity-20")}><Icon said={said} stage={on?.stage ?? turn?.stage ?? null} className="size-3.5 text-muted-foreground" /></span>
      </span>}>
      <Trunk />
      {passing.map((each) => <Straight key={each.lane} of={each} focus={focus} />)}
      {on?.before && <Straight of={on.before} focus={focus} y1={on.cut.below ? DOT - BEND : 0} y2={DOT} dashed={on.cut.below} />}
      {ending.map((each) => (
        <g key={each.lane} data-stage={each.stage}>
          <path d={curve(x(each.lane), DOT, x(0), DOT + BEND)} className={look(focus, each.ticket)} />
          {each.lane !== on?.lane && <Straight of={each} focus={focus} y2={DOT} />}
        </g>
      ))}
      {on && !on.before && <g data-stage={on.stage}><path d={curve(x(0), Math.max(0, DOT - BEND), at, DOT)} className={look(focus, on.ticket)} /></g>}
      {on && !ending.some(({ lane }) => lane === on.lane) && <Straight of={on} focus={focus} y1={DOT} y2={on.cut.above ? DOT + BEND : "100%"} dashed={on.cut.above} />}
    </Drawing>
  )
}

const EVENTS = { stopped: OctagonAlertIcon, question: CircleHelpIcon, run: PlayIcon, stage: PlayIcon, warning: TriangleAlertIcon }
function Icon({ said: { row }, stage, className }: { said: Said; stage: Stage | null; className: string }) {
  if (row.event && row.event.kind !== "stage") { const Of = EVENTS[row.event.kind]; return <Of aria-hidden className={cn(className, row.event.kind === "stopped" || row.event.kind === "warning" ? "text-destructive" : "")} /> }
  const at = row.merge?.outcome === "landed" ? "landed" : row.merge ? "merging" : row.turn?.stage ?? stage
  return at ? <span data-stage={at} className="contents"><StageIcon stage={at} className={cn(className, "text-(--stage)")} /></span> : <BotIcon aria-hidden className={className} />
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

type RowProps = { spec: Spec; said: Said }
function useWords({ spec, said: { row } }: RowProps) {
  const now = useNow()
  const until = (to: string | null) => to ?? new Date(now).toISOString()
  if (row.turn) {
    const { agent, notes } = row.turn
    return { title: agent.role.replace(/, attempt \d+$/, " again"), running: agent.running, took: lasting({ from: agent.startedAt, to: until(agent.endedAt) }), model: agent.cloud ? null : modelName(agent.model), cloud: agent.cloud, more: [agent.asking && "waits for an answer", inShort(notes, true)].filter(Boolean).join(" · "), notes, alarms: false }
  }
  const { event, merge } = row
  if (merge) return { title: merge.outcome === "landed" ? "Landed" : event.title, running: event.now, took: lasting({ from: event.at, to: until(merge.endedAt) }), model: null, cloud: false, more: [event.link?.label, mergeText(merge, checksText(spec.tickets.find((each) => each.id === event.ticket!.id)?.pr ?? null)).replace(/( · )?\blanded$/, "")].filter(Boolean).join(" · "), notes: [], alarms: false }
  return { title: event.title, running: event.now, took: "", model: null, cloud: false, more: renamed(inShort(event.notes)), notes: event.notes, alarms: event.kind === "stopped" || event.kind === "warning" }
}
const Found = ({ of }: { of: ReturnType<typeof useWords>["notes"] }) => hasFindings(of) && <span className="ml-2"><Findings of={of} /></span>

// The time, with a small am or pm where the reader's clock has them.
function Time({ at, small = false }: { at: string; small?: boolean }) {
  const [, time, half] = /^(.*?)\s*([AP]M)?$/i.exec(clock(at))!
  return <time dateTime={at} className={cn("shrink-0 whitespace-nowrap text-muted-foreground tabular-nums", small ? "text-[0.625rem] leading-4" : "text-xs leading-5")}>{time}{half && <span className={cn("ml-px", small ? "text-[0.4375rem]" : "text-[0.5625rem]")}>{half.toLowerCase()}</span>}</time>
}

// The number in a circle, the ticket's title, and small what was done and for how long: on one line where there is room, and otherwise on two. The
// time is at the right of the title, unless a title needs the room: then all times are smaller, at the right of the line below.
type Place = "line" | "beside" | "below"
const ONE_LINE = 480
// The same for all rows, by the one with the least room.
function usePlace(list: RefObject<HTMLElement | null>, said: Said[], isFolded: boolean) {
  const [place, setPlace] = useState<Place>("beside")
  useLayoutEffect(() => {
    if (isFolded || !list.current) return
    const look = () => {
      const rows = [...list.current!.querySelectorAll<HTMLElement>("[data-room]")].map((each) => ({ room: each.clientWidth, needs: (each.querySelector<HTMLElement>("[data-title] > *")?.getBoundingClientRect().width ?? 0) + 56 }))
      if (rows.every(({ room }) => room === 0)) return // Hidden.
      setPlace(rows.every(({ room }) => room >= ONE_LINE) ? "line" : rows.every(({ room, needs }) => needs <= room) ? "beside" : "below")
    }
    look()
    const resized = new ResizeObserver(look)
    resized.observe(list.current)
    return () => resized.disconnect()
  }, [list, said, isFolded])
  return place
}
function Words({ place, isLit, onNumber, ...props }: RowProps & { place: Place; isLit: boolean; onNumber: (at: Element) => void }) {
  const { row, first } = props.said
  const id = ticketOf(row)
  const words = useWords(props)
  const title = id && knownTicket(id)?.title
  const what = <span className={cn(words.alarms && "font-medium text-destructive")}>{words.title}</span>
  const about = <>{[words.took, words.more].filter(Boolean).map((each) => ` · ${each}`).join("")}{words.cloud && <CloudMark className="ml-1.5 inline size-3.5 align-[-0.1875em]" />}<Found of={words.notes} /></>
  return (
    <div className="flex min-h-8 items-start gap-2 py-1.5 pr-4 pl-1.5 text-sm leading-5">
      {id && (
        // It swells a little with the mouse on its row, and more with the mouse on itself, where it does something.
        <button type="button" data-number aria-pressed={isLit} aria-label={`All of ${shortName(id)}`} className="relative z-10 -my-0.5 flex shrink-0 rounded-full transition-transform duration-150 outline-none group-hover:scale-112 hover:scale-130! focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5" onClick={(event) => onNumber(event.currentTarget)}>
          <TicketNumber id={id} label={`#${id}`} />
        </button>
      )}
      <div data-room className={cn("flex min-w-0 flex-1", place === "line" ? "gap-2" : "flex-col")}>
        {!title ? <div className="flex min-w-0 flex-1 items-end gap-2"><p className="min-w-0 flex-1"><Title running={words.running}>{what}</Title><span className="text-xs text-muted-foreground">{about}</span></p><Time at={row.at} small={place === "below"} /></div>
          : place === "line" ? (
            <>
              <p data-title className={cn("min-w-0 truncate", first && "font-medium")}><span><Title running={words.running}>{title}</Title></span></p>
              <p className="min-w-20 flex-1 shrink-[999] truncate text-xs leading-5 text-muted-foreground">{what}{about}</p>
              <Time at={row.at} />
            </>
          ) : (
            <>
              <div className="flex gap-2"><p data-title className={cn("min-w-0 flex-1 truncate", first && "font-medium")}><span><Title running={words.running}>{title}</Title></span></p>{place === "beside" && <Time at={row.at} />}</div>
              <div className="flex items-end gap-2"><p className="min-w-0 flex-1 text-xs leading-4 text-muted-foreground">{what}{about}</p>{place === "below" && <Time at={row.at} small />}</div>
            </>
          )}
      </div>
    </div>
  )
}

// --- The tooltip -----------------------------------------------------------------------------------------------------

// A ticket's whole title, only where the row that is pointed at has no room for it, in the timeline and in the list of tickets.
export function Pointed() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null)
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const row = event.pointerType === "mouse" ? (event.target as Element).closest?.("[data-timeline] [data-words], [data-panel=tickets] [data-slot=item]") : null
      const title = row?.querySelector<HTMLElement>("[data-title], [data-slot=item-title]")
      const isCut = title && (title.scrollWidth > title.clientWidth || title.scrollHeight > title.clientHeight + 1)
      setTip(isCut ? { text: title.dataset.whole ?? title.innerText.replace(" (running)", ""), x: event.clientX, y: event.clientY } : null)
    }
    const leave = () => setTip(null)
    document.addEventListener("pointermove", move)
    document.documentElement.addEventListener("pointerleave", leave)
    document.addEventListener("scroll", leave, { capture: true, passive: true })
    return () => { document.removeEventListener("pointermove", move); document.documentElement.removeEventListener("pointerleave", leave); document.removeEventListener("scroll", leave, { capture: true }) }
  }, [])
  if (!tip) return null
  const { text, x, y } = tip
  return createPortal(<div role="tooltip" className="pointer-events-none fixed z-50 w-max max-w-80 rounded-lg border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-lg" style={{ ...(x > innerWidth - 340 ? { right: innerWidth - x + 14 } : { left: x + 14 }), ...(y > innerHeight - 90 ? { bottom: innerHeight - y + 14 } : { top: y + 18 }) }}>{text}</div>, document.body)
}

// Of the prototype only: light or dark, whatever the system has.
export function PrototypeBar() {
  const asked = new URLSearchParams(location.search).get("theme")
  const [dark, setDark] = useState(() => (asked ? asked === "dark" : document.documentElement.classList.contains("dark")))
  useEffect(() => { document.documentElement.classList.toggle("dark", dark) }, [dark])
  const turn = () => { history.replaceState(history.state, "", `?theme=${dark ? "light" : "dark"}${location.hash}`); setDark(!dark) }
  return createPortal(<button type="button" className="fixed bottom-[max(env(safe-area-inset-bottom),0.75rem)] left-1/2 z-40 flex size-9 -translate-x-1/2 items-center justify-center rounded-full bg-foreground text-background shadow-lg" aria-label={dark ? "Show it light" : "Show it dark"} title="Of the prototype only" onClick={turn}>{dark ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}</button>, document.body)
}
