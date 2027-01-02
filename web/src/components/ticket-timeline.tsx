import { BanIcon, BotIcon, ChevronRightIcon, CloudIcon, ListChecksIcon, PackageIcon, TriangleAlertIcon } from "lucide-react"
import { useMemo, type ReactNode } from "react"
import { alarmsIn, Notes, useOpened } from "@/components/activity-feed"
import { entriesOf, PostTiles, type Entry } from "@/components/artifacts-tab"
import { DetailSheet } from "@/components/detail-sheet"
import { FindingsDrawer } from "@/components/findings"
import { ToNewest } from "@/components/foot"
import { agentUrl, ButtonLink } from "@/components/links"
import { FINGER, Whole } from "@/components/section"
import { Failed, Title } from "@/components/status"
import { useSpoken, Written } from "@/components/ticket-number"
import { Drawing, ICON, kindIcon, OnLine, sayingOf, stageOf, Straight, Time, WHOLE, widthOf, Words } from "@/components/timeline"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { useLive, useNow, useTicketTimeline, type Agent, type Post, type Spec, type Stage, type Ticket, type TicketRow } from "@/lib/live"
import { postsOf } from "@/lib/posts"
import { KeepsPlace, useStaysAtFoot } from "@/lib/screen"
import { answersInShort, clock, dayOf, isBeingFixed, lasting, modelName, plural } from "@/lib/words"
import type { Note, Round } from "../../../src/shared.ts"

type Came = { id: string; at: string; post: Post; entries: Entry[] }
type Shown = (TicketRow & { post?: undefined }) | Came
// What came with a step, or the findings of a round, by the id of its row, from one of them on.
type Opened = { title: string; at: string; notes: Note[]; round?: undefined } | { round: string; finding: string | null }

// What happened to one ticket, as a line with an icon for each step and the newest at the bottom.
export function TicketTimeline({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const { value, failure } = useTicketTimeline(spec.key, ticket.id)
  const { groups } = useLive()
  const rows = useMemo(() => {
    const came = postsOf(groups, spec).filter((post) => post.ticket === ticket.id).map((post): Came => ({ id: `${post.kind} ${post.key}`, at: post.postedAt, post, entries: entriesOf(post) }))
    return [...(value?.rows ?? []), ...came.filter(({ entries }) => entries.length > 0)].sort((a: Shown, b: Shown) => Date.parse(a.at) - Date.parse(b.at))
  }, [value, groups, spec, ticket.id])
  if (!value) return <div className="p-4">{failure?.lasting ? <Failed of={failure} /> : <div className="flex flex-col gap-3" aria-label="Loading">{[0, 1, 2, 3].map((each) => <Skeleton key={each} className="h-12" />)}</div>}</div>
  const waits = ticket.order === null && ticket.runs === 0 && ticket.stage !== "landed" ? (ticket.blockedBy.length > 0 ? `It waits for ${ticket.blockedBy.join(", ")}.` : "It waits for its turn.") : null
  if (rows.length === 0) return <Empty><EmptyHeader><EmptyTitle>{waits ? "Not started yet" : "Nothing yet"}</EmptyTitle><EmptyDescription>{waits ? <Written>{waits}</Written> : "Each step of the work shows here."}</EmptyDescription></EmptyHeader></Empty>
  return <Steps spec={spec} rows={rows} waits={waits} />
}

const WIDTH = widthOf([])
const stageIn = (row: Shown): Stage | null => (row.post ? null : row.round ? row.round.stage : stageOf(row))

function Steps({ spec, rows, waits }: { spec: Spec; rows: Shown[]; waits: string | null }) {
  const now = useNow()
  const { page, atFoot, toFoot, holdsWhile, stays } = useStaysAtFoot()
  const [opened, setOpened] = useOpened<Opened>()
  const event = opened && opened.round === undefined ? opened : null
  // As it now is, since its answers can come while it is read.
  const reviewed = opened && opened.round !== undefined ? opened : null
  const round = reviewed && (rows.find(({ id }) => id === reviewed.round) as TicketRow | undefined)?.round
  let stage: Stage | null = null
  return (
    <div ref={page} data-ticket-timeline className="relative flex flex-col pl-3 [overflow-anchor:none]">
      <DetailSheet open={event !== null} onClose={() => history.back()} title={event && <Written>{event.title}</Written>} about={event && clock(event.at)}><div className="p-4 pt-0">{event && <Notes of={event.notes} />}</div></DetailSheet>
      <FindingsDrawer opened={reviewed && round ? { id: reviewed.round, round, start: reviewed.finding } : null} onClose={() => history.back()} />
      <KeepsPlace stays={stays}>
        <div role="list" className="py-2">
          {rows.map((row, index) => {
            const day = dayOf(row.at, now)
            const before = rows[index - 1]
            const from = stage
            stage = stageIn(row) ?? stage
            return (
              <div key={row.id} role="listitem">
                {(!before || dayOf(before.at, now) !== day) && <div className="flex"><Drawing width={WIDTH}>{before && <Straight of={{ lane: 0, stage: from }} />}</Drawing><p className="px-2 pt-2 pb-1.5 text-xs font-medium text-muted-foreground">{day}</p></div>}
                <div data-row className="group/row relative flex">
                  <Drawing width={WIDTH} beside={<Mark row={row} stage={stage} />}>
                    {before && <Straight of={{ lane: 0, stage: from }} y2={ICON} />}
                    {index < rows.length - 1 && <Straight of={{ lane: 0, stage }} y1={ICON} />}
                  </Drawing>
                  {row.post ? <Arrived of={row} /> : row.round ? <Reviewed round={row.round} at={row.at} now={now} onOpen={(finding) => setOpened({ round: row.id, finding })} /> : <Step row={row} spec={spec} now={now} holdsWhile={holdsWhile} onOpen={setOpened} />}
                </div>
              </div>
            )
          })}
        </div>
      </KeepsPlace>
      {waits && <p className="px-2 pb-3 text-xs text-muted-foreground">Not started yet. <Written>{waits}</Written></p>}
      <div className="pointer-events-none sticky bottom-0 z-20 flex h-0 justify-end *:pointer-events-auto">{!atFoot && <ToNewest onPress={toFoot} />}</div>
    </div>
  )
}

function Mark({ row, stage }: { row: Shown; stage: Stage | null }) {
  if (row.post) return <OnLine stage={null} className="bg-popover"><PackageIcon aria-hidden /></OnLine>
  if (row.round) return <OnLine stage={stage} className="bg-popover" />
  return <OnLine stage={stage} alarms={row.event !== null && alarmsIn(row.event)} className="bg-popover">{kindIcon(row)}</OnLine>
}

// A press opens the thread of an agent, or else what came with the step.
function Step({ row, spec, now, holdsWhile, onOpen }: { row: Extract<TicketRow, { round: null }>; spec: Spec; now: number; holdsWhile: (change: () => void) => void; onOpen: (of: Opened) => void }) {
  const spoken = useSpoken()
  const said = sayingOf(row, spec, now)
  const { turn, event } = row
  return (
    <>
      <Words said={said} at={row.at} label={null} title="" place="beside" folds={turn !== null} holdsWhile={holdsWhile} />
      {turn ? <Whole name={spoken(said.what)} href={agentUrl(turn.agent)} className={WHOLE} />
        : event.notes.length > 0 && <Whole name={spoken(said.what)} onPress={() => onOpen(event)} className={WHOLE} />}
    </>
  )
}

const BODY = "min-w-0 flex-1 py-1.5 pr-4 pl-1.5 text-sm leading-5"

// A review with its fixes: who did it, and what was found. Once that is settled, only how much it was.
function Reviewed({ round, at, now, onOpen }: { round: Round; at: string; now: number; onOpen: (finding: string | null) => void }) {
  const { title, agents, endedAt, isSettled, findings, notes } = round
  const count = findings.length
  const isRunning = agents.some(({ running }) => running)
  const more = isRunning ? (isBeingFixed(round) ? "being fixed" : "") : count === 0 ? "no findings" : answersInShort(round)
  return (
    <div className={BODY}>
      <div className="flex items-end gap-2">
        <p className="min-w-0 wrap-anywhere"><Title running={isRunning}>{title}</Title><span className="text-xs text-muted-foreground">{[` · ${lasting({ from: at, to: endedAt ?? new Date(now).toISOString() })}`, more].filter(Boolean).join(" · ")}</span></p>
        <Time at={at} />
      </div>
      <div className="flex flex-wrap gap-x-1.5 gap-y-2 pt-1.5 pb-1">{agents.map((agent) => <Worker key={`${agent.role} ${agent.threadId ?? agent.url}`} agent={agent} />)}</div>
      {count + notes.length > 0 && (
        <div className="mt-1.5 mb-1 divide-y overflow-hidden rounded-lg border">
          {count === 0 || isSettled ? <Opens onPress={() => onOpen(null)} icon={<ListChecksIcon aria-hidden className="text-muted-foreground" />}>{count === 0 ? "What it reported" : plural(count, "finding")}</Opens>
            : findings.map(({ id, blocking, text, place }) => <Opens key={id} onPress={() => onOpen(id)} icon={blocking ? <BanIcon role="img" aria-label="Blocking" className="text-destructive" /> : <TriangleAlertIcon role="img" aria-label="Suggestion" className="text-muted-foreground" />}><Written>{text || place || "A finding without a text"}</Written></Opens>)}
        </div>
      )}
    </div>
  )
}
function Worker({ agent }: { agent: Agent }) {
  const Icon = agent.cloud ? CloudIcon : BotIcon
  const model = modelName(agent.model)
  return <ButtonLink size="xs" href={agentUrl(agent)} className={FINGER}><Icon /><Title running={agent.running}>{agent.role}{model && ` · ${model}`}</Title>{agent.asking && <span className="text-muted-foreground">waits for an answer</span>}</ButtonLink>
}
// Two lines of it at most.
const Opens = ({ icon, onPress, children }: { icon: ReactNode; onPress: () => void; children: ReactNode }) => (
  <button type="button" onClick={onPress} className="flex w-full items-start gap-2 px-2.5 py-2 text-left outline-none hover:bg-muted/50 active:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset pointer-coarse:min-h-11 pointer-coarse:py-3 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0">
    {icon}<span data-finding className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">{children}</span><ChevronRightIcon aria-hidden className="text-muted-foreground" />
  </button>
)

const Arrived = ({ of: { at, post, entries } }: { of: Came }) => (
  <div className={BODY}>
    <div className="flex items-end gap-2 pb-2"><p className="min-w-0 wrap-anywhere"><Written>{post.title || plural(entries.length, "artifact")}</Written></p><Time at={at} /></div>
    <PostTiles of={entries} />
  </div>
)
