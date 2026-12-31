// PROTOTYPE for issue #70: the variants themselves.
import { BanIcon, BotIcon, ChevronLeftIcon, ChevronRightIcon, CircleCheckIcon, FileTextIcon, GitPullRequestIcon, HammerIcon, LightbulbIcon, ListChecksIcon, PackageIcon, SearchCheckIcon, WaypointsIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { useOpened } from "@/components/activity-feed"
import { Outside } from "@/components/description"
import { Age, ButtonLink, OutLink, agentUrl } from "@/components/links"
import { StageIcon } from "@/components/stage-icon"
import { CloudMark } from "@/components/tickets"
import { Title } from "@/components/status"
import { Button } from "@/components/ui/button"
import { SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useIsMobile } from "@/hooks/use-mobile"
import { useDetails, useNow, useTicket, type ReviewRound, type Spec, type Ticket, type TimelineRow } from "@/lib/live"
import { threadHref } from "@/lib/route"
import { cn } from "@/lib/utils"
import { STAGES, checksText, clock, lasting, mergeText, modelName, plural, stageText } from "@/lib/words"
import { Alarms, ArtifactsOf, byWeight, FileRows, findingsText, FindingRow, FlatTimeline, Fold, NoPull, Nothing, PullChecks, PullTop, PullWords, Shots, stands, thingsIn, unsettled, usePosts, Words } from "./parts"
import { FindingsDrawer, type OpenedRound } from "./findings-drawer"
import { useKept, type Variant } from "./variant"

type Given = { spec: Spec; ticket: Ticket; pull: boolean; about: ReactNode }
export function TicketVariant({ variant, ...given }: Given & { variant: Exclude<Variant, "now"> }) {
  return variant === "A" ? <FiveTabs {...given} /> : variant === "B" ? <Rounds {...given} /> : <Overview {...given} />
}

const SCROLLS = "min-h-0 flex-1 overflow-y-auto overscroll-contain select-text pb-[calc(env(safe-area-inset-bottom)+4.5rem)]"
const Head = ({ ticket, about, className }: { ticket: Ticket; about: ReactNode; className?: string }) => (
  <div className={cn("flex shrink-0 flex-col gap-1 p-4 pr-12 pb-2 max-md:pr-4", className)}>
    <SheetTitle className="leading-snug wrap-anywhere"><span className="text-muted-foreground">{ticket.label}</span> {ticket.title}</SheetTitle>
    <SheetDescription className="flex flex-wrap items-center gap-x-1.5">{about}</SheetDescription>
  </div>
)
const Loading = () => <div className="flex flex-col gap-3 p-4" aria-label="Loading">{[0, 1, 2].map((each) => <Skeleton key={each} className="h-10" />)}</div>
const Count = ({ children, alarm = false }: { children: ReactNode; alarm?: boolean }) => <span className={cn("text-xs font-normal tabular-nums", alarm ? "text-destructive" : "text-muted-foreground")}>{children}</span>
const TAB = "h-full flex-none gap-1 px-0 group-data-horizontal/tabs:after:bottom-[-1px]"
const ROW = "flex w-full justify-between gap-3 overflow-x-auto p-0 px-4 [scrollbar-width:none] sm:justify-start sm:gap-6 group-data-horizontal/tabs:h-10"

// ================================================================ A: the owner's idea as it was written, one tab for each kind of thing.

function FiveTabs({ spec, ticket, pull, about }: Given) {
  const [at, setAt] = useKept(`A ${ticket.id}`, pull ? "pull" : "ticket")
  const { value } = useTicket(spec.key, ticket.id)
  const posts = usePosts(spec, ticket)
  const things = thingsIn(posts)
  const findings = value?.rounds.flatMap((round) => round.findings) ?? []
  const left = unsettled(findings)
  const url = at === "pull" ? ticket.pr?.url : at === "ticket" ? ticket.url : null
  const groups = (["open", "fixing", "declined", "fixed"] as const).map((state) => ({ state, of: byWeight(findings.filter((each) => each.state === state)) })).filter(({ of }) => of.length > 0)
  return (
    <Tabs value={at} onValueChange={(to) => setAt(String(to))} className="min-h-0 flex-1 gap-0">
      <Head ticket={ticket} about={about} />
      <div className="shrink-0 border-b">
        <TabsList variant="line" className={ROW}>
          <TabsTrigger value="ticket" className={TAB}>Ticket</TabsTrigger>
          <TabsTrigger value="timeline" className={TAB}>Timeline</TabsTrigger>
          <TabsTrigger value="pull" className={TAB}>PR</TabsTrigger>
          <TabsTrigger value="artifacts" className={TAB}>Artifacts{things.length > 0 && <Count>{things.length}</Count>}</TabsTrigger>
          <TabsTrigger value="findings" className={TAB}>Findings{left.length > 0 && <Count alarm={left.some((each) => each.blocking)}>{left.length}</Count>}</TabsTrigger>
        </TabsList>
      </div>
      {at === "pull" && ticket.pr && <div className="shrink-0 border-b px-4 py-3"><PullTop spec={spec} ticket={ticket} /></div>}
      <div key={at} className={SCROLLS}>
        <TabsContent value="ticket" className="flex flex-col gap-4 p-4"><Alarms ticket={ticket} />{url && <OutsideRow url={url} />}<Words spec={spec} ticket={ticket} /></TabsContent>
        <TabsContent value="timeline" className="py-2">{value ? <FlatTimeline rows={value.rows} ticket={ticket} posts={posts} /> : <Loading />}</TabsContent>
        <TabsContent value="pull" className="flex flex-col gap-4 p-4">{ticket.pr ? <>{url && <OutsideRow url={url} label={ticket.pr.label} />}<PullWords spec={spec} ticket={ticket} /></> : <NoPull ticket={ticket} />}</TabsContent>
        <TabsContent value="artifacts" className="flex flex-col gap-3 p-4"><ArtifactsOf things={things} /></TabsContent>
        <TabsContent value="findings">
          {!value ? <Loading /> : groups.length === 0 ? <Nothing icon={<ListChecksIcon />} title="No findings">{value.rounds.length === 0 ? "No review has started yet." : "The reviews found nothing."}</Nothing> : (
            <div className="divide-y">
              {groups.map(({ state, of }) => {
                const { name, Icon, colour } = stands(state)
                const blocking = of.filter((each) => each.blocking).length
                return <Fold key={state} title={name} count={of.length} icon={<Icon className={cn("size-4", colour)} />} open={state !== "fixed" || groups.length === 1} about={blocking > 0 && `${blocking} blocking`}><ul className="divide-y pr-4 pl-10">{of.map((each) => <FindingRow key={each.id} of={each} says="round" />)}</ul></Fold>
              })}
            </div>
          )}
        </TabsContent>
      </div>
    </Tabs>
  )
}
const OutsideRow = ({ url, label }: { url: string; label?: string }) => <div className="-my-1.5 flex items-center justify-between text-muted-foreground"><span>{label}</span><Outside url={url} /></div>

// ================================================================ B: what happened is the page. Each review with its fixes is one step of it, and holds its findings; files stand where they came in.

function Rounds({ spec, ticket, pull }: Given) {
  const [kept, setAt] = useKept(`B ${ticket.id}`, pull ? "pull" : "work")
  const at = kept === "pull" && !ticket.pr ? "work" : kept
  const { value } = useTicket(spec.key, ticket.id)
  const { bar, box, compact, onScroll, expand } = useCompact()
  const title = useFitted(compact)
  const working = value?.rows.flatMap(({ turn }) => (turn?.agent.running ? [turn] : [])) ?? []
  return (
    <Tabs value={at} onValueChange={(to) => { expand(); setAt(String(to)) }} className="relative isolate min-h-0 flex-1 gap-0">
      {/* Over what scrolls, which keeps the room of the whole header: so nothing below moves as it gets smaller. */}
      <div ref={bar} data-compact={compact || undefined} className="group/bar absolute inset-x-0 top-0 z-10 border-b bg-popover">
        <div className="px-4 pt-2 pr-12 max-md:pr-4 md:pt-3.5">
          <SheetTitle ref={title} className={cn("overflow-hidden leading-snug transition-[max-height] duration-200 wrap-anywhere motion-reduce:transition-none", compact ? "max-h-6 truncate text-sm" : "max-h-32")}><span>{!compact && <span className="text-muted-foreground">{ticket.label} </span>}{ticket.title}</span></SheetTitle>
          <div inert={compact} className="grid translate-y-1 grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-200 group-data-compact/bar:grid-rows-[0fr] group-data-compact/bar:opacity-0 motion-reduce:transition-none">
            <div className="flex items-center justify-between gap-3 overflow-hidden md:-mr-8">
              <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {working.map((turn) => (
                <OutLink key={turn.id} href={agentUrl(turn.agent)} aria-label={`Thread of ${turn.agent.role}`} className="relative flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium outline-none after:absolute after:-inset-1.5 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset">
                  <BotIcon aria-hidden className="size-3.5 text-muted-foreground" /><Title running>{turn.stage ? STAGES[turn.stage] : turn.agent.role}</Title>
                </OutLink>
              ))}
              {/* A badge that names the stage already says the first part of it. */}
              <SheetDescription className="flex flex-wrap items-center gap-x-1.5 empty:hidden">{!working.some((turn) => turn.stage === ticket.stage) && stageText(ticket)}{ticket.cloud && <CloudMark />}</SheetDescription>
              </div>
              {/* At the other side, since it is how long the ticket is in this stage and not how long the agent works. */}
              {ticket.since && <span className="shrink-0 text-muted-foreground tabular-nums"><Age since={ticket.since} /></span>}
            </div>
          </div>
        </div>
        <div className="flex items-center pr-2">
          <TabsList variant="line" className={cn(ROW, "w-auto flex-1 justify-start gap-7 group-data-horizontal/tabs:h-9")}>
            <TabsTrigger value="work" className={TAB}>Timeline</TabsTrigger>
            <TabsTrigger value="ticket" className={TAB}>Ticket</TabsTrigger>
            {ticket.pr && <TabsTrigger value="pull" className={TAB}>PR</TabsTrigger>}
          </TabsList>
          {at === "ticket" && <Outside url={ticket.url} />}
        </div>
        {at === "pull" && ticket.pr && <div className="border-t px-4 py-2.5"><PullTop spec={spec} ticket={ticket} /></div>}
      </div>
      <div ref={box} key={at} onScroll={onScroll} className={cn(SCROLLS, "pt-(--bar,7rem)")}>
        <TabsContent value="work">{value ? <Story spec={spec} ticket={ticket} rounds={value.rounds} rows={value.rows} /> : <Loading />}</TabsContent>
        <TabsContent value="ticket" className="flex flex-col gap-4 p-4"><Words spec={spec} ticket={ticket} /></TabsContent>
        {ticket.pr && <TabsContent value="pull" className="flex flex-col gap-4 p-4"><PullWords spec={spec} ticket={ticket} /></TabsContent>}
      </div>
    </Tabs>
  )
}

const SIZES = ["", "15px", "14px"]
// A title that gets a little smaller to stay on one line, and wraps at the smallest size when even that is too wide.
function useFitted(off: boolean) {
  const title = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const at = title.current!
    const words = at.firstElementChild!
    const fit = () => {
      for (const size of SIZES) {
        at.style.fontSize = size
        if (off || words.getBoundingClientRect().height < 30) return // One line of the largest size is 22 high.
      }
    }
    let width = 0
    const resized = new ResizeObserver(() => { if (at.clientWidth !== width) { width = at.clientWidth; fit() } })
    resized.observe(at)
    fit()
    void document.fonts.ready.then(fit)
    return () => resized.disconnect()
  }, [off])
  return title
}

const TURN = 12 // How far a finger goes one way before the header follows.
const SETTLES_MS = 260
// A header that gets smaller on the way down, and is whole again on the way up or at the top.
function useCompact() {
  const bar = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  const is = useRef(false)
  const from = useRef(0) // Where the scrolling last turned.
  const before = useRef(0)
  const settled = useRef(0)
  const set = (to: boolean) => { if (is.current !== to) { is.current = to; settled.current = Date.now() + SETTLES_MS; setCompact(to) } }
  useLayoutEffect(() => {
    // Only the whole header says how much room it needs, and not while it changes.
    const measure = () => { if (!is.current && Date.now() >= settled.current) bar.current!.parentElement!.style.setProperty("--bar", `${bar.current!.offsetHeight}px`) }
    const resized = new ResizeObserver(measure)
    resized.observe(bar.current!)
    measure()
    return () => resized.disconnect()
  }, [])
  useEffect(() => {
    if (compact) return
    const timer = setTimeout(() => bar.current?.parentElement!.style.setProperty("--bar", `${bar.current.offsetHeight}px`), SETTLES_MS + 20)
    return () => clearTimeout(timer)
  }, [compact])
  const onScroll = () => {
    const { scrollTop, scrollHeight, clientHeight } = box.current!
    const top = Math.max(0, Math.min(scrollTop, scrollHeight - clientHeight)) // Without the bounce at either end.
    const down = top > before.current
    if (down !== before.current > from.current) from.current = before.current
    before.current = top
    if (top < TURN) set(false)
    else if (top - from.current > TURN) set(true)
    else if (from.current - top > TURN) set(false)
  }
  return { bar, box, compact, onScroll, expand: () => { from.current = 0; before.current = 0; set(false) } }
}

const AgentLink = ({ thread, name, running = false }: { thread: string | null; name: string; running?: boolean }) => thread && (
  <ButtonLink size="xs" href={threadHref(thread)}><BotIcon /><Title running={running}>{name}</Title><ChevronRightIcon className="text-muted-foreground" /></ButtonLink>
)
// Two lines of it at most. All of it is in the drawer.
const OpensFindings = ({ icon, onPress, children }: { icon: ReactNode; onPress: () => void; children: ReactNode }) => (
  <button type="button" onClick={onPress} className="flex min-h-10 w-full items-start gap-2 px-3 py-2.5 text-left outline-none hover:bg-muted/50 active:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0">
    {icon}<span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">{children}</span><ChevronRightIcon className="text-muted-foreground" />
  </button>
)
type Chapter = { id: string; at: string; stage: string; icon: ReactNode; title: string; about: string; running: boolean; show: ReactNode }
function Story({ spec, ticket, rounds, rows }: { spec: Spec; ticket: Ticket; rounds: ReviewRound[]; rows: TimelineRow[] }) {
  const now = useNow()
  const [opened, setOpened] = useOpened<OpenedRound>()
  const until = (at: string | null) => at ?? new Date(now).toISOString()
  const posts = usePosts(spec, ticket)
  // Of a round, whatever its agents did is in it already.
  const inRounds = new Set(rounds.flatMap((round) => [...round.reviewers.map((each) => `${each.thread} ${round.startedAt}`), ...(round.fix ? [`${round.fix.thread} ${round.fix.startedAt}`] : [])]))
  const chapters = [
    ...rounds.map((round): Chapter => {
      const left = unsettled(round.findings)
      return {
        id: `round ${round.round}`, at: round.startedAt, stage: round.fix && !round.fix.endedAt ? "fixing" : "review", icon: <StageIcon stage={round.fix && !round.fix.endedAt ? "fixing" : "review"} className="size-4" />,
        title: `Review ${round.round}${round.fix ? " and its fixes" : ""}`, running: !round.endedAt || (round.fix !== null && !round.fix.endedAt),
        about: [lasting({ from: round.startedAt, to: until(round.fix ? round.fix.endedAt : round.endedAt) }), !round.endedAt ? "reviewing" : round.findings.length === 0 ? "found nothing" : findingsText(round.findings)].join(" · "),
        show: (
          <>
            <div className="flex flex-wrap gap-1.5">
              {round.reviewers.map((each) => <AgentLink key={each.thread} thread={each.thread} name={`Review ${modelName(each.model) ?? ""}`} running={each.running} />)}
              {round.fix && <AgentLink thread={round.fix.thread} name="Fixes" running={!round.fix.endedAt} />}
            </div>
            {round.findings.length > 0 && (
              <div className="mt-2 divide-y overflow-hidden rounded-lg border">
                {left.length === 0 ? <OpensFindings onPress={() => setOpened({ round: round.round, finding: null })} icon={<ListChecksIcon className="text-muted-foreground" />}>{plural(round.findings.length, "finding")}</OpensFindings>
                  : byWeight(round.findings).map((each) => <OpensFindings key={each.id} onPress={() => setOpened({ round: round.round, finding: each.id })} icon={each.blocking ? <BanIcon aria-label="Blocks" className="text-destructive" /> : <LightbulbIcon aria-label="Suggestion" className="text-muted-foreground" />}>{each.text.replace(/```[\s\S]*?```/g, "").replace(/[`*]/g, "")}</OpensFindings>)}
              </div>
            )}
          </>
        ),
      }
    }),
    ...rows.filter((row) => !(row.turn && inRounds.has(`${row.turn.agent.threadId} ${row.at}`))).map((row): Chapter => {
      const { turn, event, merge } = row
      const stage = (turn ?? event)!.stage ?? "queued"
      return {
        id: row.id, at: row.at, stage, running: turn?.agent.running ?? event!.now, icon: turn && stage === "building" ? <HammerIcon className="size-4" /> : <StageIcon stage={stage} className="size-4" />,
        title: turn?.agent.role ?? (merge ? "Checks and merge" : event!.title),
        about: turn ? lasting({ from: turn.agent.startedAt, to: until(turn.agent.endedAt) }) : merge ? [lasting({ from: row.at, to: until(merge.endedAt) }), mergeText(merge, checksText(ticket.pr))].join(" · ") : event!.notes[0]?.text ?? "",
        show: turn ? <div className="flex"><OutLink href={agentUrl(turn.agent)} className="contents"><AgentLink thread={turn.agent.threadId} name={modelName(turn.agent.model) ?? "Thread"} running={turn.agent.running} /></OutLink></div>
          : merge && ticket.pr && !merge.endedAt ? <PullChecks spec={spec} ticket={ticket} /> : null,
      }
    }),
    ...posts.map((post): Chapter => ({
      id: `${post.kind} ${post.key}`, at: post.postedAt, stage: "", icon: <PackageIcon className="size-4" />, title: post.title || "Files", about: "", running: false,
      show: <><Shots of={thingsIn([post])} className="-mr-4 pr-4" /><FileRows of={thingsIn([post])} /></>,
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1))
  return (
    <>
      <FindingsDrawer rounds={rounds} opened={opened} />
      {(ticket.stopped || ticket.paused) && <div className="p-4 pb-0"><Alarms ticket={ticket} /></div>}
      {chapters.length === 0 && <Nothing icon={<BotIcon />} title="Nothing yet">Each agent and each step shows here.</Nothing>}
      <ol className="py-3">
        {chapters.map((each, index) => (
          <li key={each.id} data-stage={each.stage} className="relative flex gap-3 px-4 pb-6">
            {index < chapters.length - 1 && <i aria-hidden className="absolute top-8 bottom-0 left-[1.96rem] w-px bg-border" />}
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-(--stage,var(--foreground))/12 text-(--stage,var(--muted-foreground))">{each.icon}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2"><h3 className="font-medium wrap-anywhere"><Title running={each.running}>{each.title}</Title></h3><time dateTime={each.at} className="shrink-0 text-xs text-muted-foreground tabular-nums">{clock(each.at)}</time></div>
              {each.about && <p className="text-xs text-muted-foreground wrap-anywhere">{each.about}</p>}
              {each.show && <div className="mt-2">{each.show}</div>}
            </div>
          </li>
        ))}
      </ol>
    </>
  )
}

// ================================================================ C: first how it stands, each line of which opens. Beside each other on a wide screen, and one after the other on a phone. The review is part of the pull request.

type Page = "ticket" | "pull" | "timeline" | "artifacts"
function Overview({ spec, ticket, pull, about }: Given) {
  const mobile = useIsMobile()
  const [page, setPage] = useKept<Page | null>(`C ${ticket.id}`, pull ? "pull" : null)
  const at = page ?? (mobile ? null : ticket.stage === "queued" || ticket.stage === "blocked" ? "ticket" : "pull")
  const { value } = useTicket(spec.key, ticket.id)
  const words = useDetails({ spec: spec.key, ticket: ticket.id, view: "issue" }).value
  const posts = usePosts(spec, ticket)
  const things = thingsIn(posts)
  const rounds = value?.rounds ?? []
  const findings = rounds.flatMap((round) => round.findings)
  const working = ticket.agents.filter((agent) => agent.running)
  const NAMES: Record<Page, string> = { ticket: "Ticket", pull: ticket.pr ? `Review and ${ticket.pr.label}` : "Review", timeline: "Timeline", artifacts: "Artifacts" }
  const line = (to: Page, icon: ReactNode, says: ReactNode, more?: ReactNode) => (
    <li>
      <button type="button" aria-current={at === to || undefined} onClick={() => setPage(to)} className="flex w-full items-start gap-3 px-4 py-3 text-left outline-none hover:bg-muted/50 active:bg-muted aria-current:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
        {icon}<span className="min-w-0 flex-1"><span className="block font-medium">{NAMES[to]}</span><span className="line-clamp-3 text-muted-foreground wrap-anywhere">{says}</span></span><ChevronRightIcon />
      </button>
      {more}
    </li>
  )
  const list = (
    <>
      <Head ticket={ticket} about={about} className="pb-3 md:pr-4" />
      <div className={SCROLLS}>
        {(ticket.stopped || ticket.paused) && <div className="px-4 pb-3"><Alarms ticket={ticket} /></div>}
        {working.length > 0 && <div data-stage={ticket.stage} className="mx-4 mb-3 flex flex-col divide-y rounded-lg border bg-(--stage)/8">{working.map((agent) => (
          <OutLink key={agent.threadId ?? agent.url} href={agentUrl(agent)} className="flex items-center gap-3 rounded-lg px-3 py-2.5 outline-none hover:bg-(--stage)/8 focus-visible:ring-3 focus-visible:ring-ring/50">
            <StageIcon stage={ticket.stage} className="size-4 text-(--stage)" /><span className="min-w-0 flex-1"><span className="block font-medium"><Title running>{ticket.stage === "fixing" ? ticket.note : agent.role}</Title></span><span className="block text-xs text-muted-foreground">{modelName(agent.model)} · <Age since={ticket.since ?? agent.startedAt} /></span></span>
            <span className="flex items-center gap-1 text-xs text-muted-foreground">Thread<ChevronRightIcon className="size-3.5" /></span>
          </OutLink>
        ))}</div>}
        <ul className="divide-y border-y">
          {line("ticket", <FileTextIcon />, <>{(words?.body ?? "").replace(/^#+ .*$/gm, "").replace(/[*`#>[\]-]/g, "").trim().slice(0, 160) || "No description"}{words && words.comments.length > 0 && <span className="mt-0.5 block text-xs">{plural(words.comments.length, "comment")}</span>}</>)}
          {line("pull", ticket.pr ? <GitPullRequestIcon /> : <SearchCheckIcon />, <>{ticket.pr && <span className="block">Checks: {checksText(ticket.pr) || "none"}</span>}<span className="block">{findings.length > 0 ? findingsText(findings) : rounds.length > 0 ? "No findings" : "No review yet"}</span></>)}
          {line("timeline", <WaypointsIcon />, value ? `${plural(value.rows.filter((row) => row.turn).length, "agent turn")}, ${plural(rounds.length, "review round")}` : "")}
          {line("artifacts", <PackageIcon />, things.length === 0 ? "None yet" : plural(things.length, "artifact"), <Shots of={things} className="px-4 pb-3 pl-11 [&>a]:h-24" />)}
        </ul>
      </div>
    </>
  )
  const detail = at && (
    <div key={at} className={cn(SCROLLS, "flex flex-col")}>
      {at === "ticket" && <div className="flex max-w-3xl flex-col gap-4 p-4 md:p-6"><Words spec={spec} ticket={ticket} /></div>}
      {at === "timeline" && <div className="max-w-3xl py-2 md:py-4">{value ? <FlatTimeline rows={value.rows} ticket={ticket} posts={posts} /> : <Loading />}</div>}
      {at === "artifacts" && <div className="flex max-w-3xl flex-col gap-3 p-4 md:p-6"><ArtifactsOf things={things} /></div>}
      {at === "pull" && (
        <div className="max-w-3xl">
          {rounds.length === 0 && !ticket.pr && <Nothing icon={<SearchCheckIcon />} title="No review yet">The findings show here, and then the pull request.</Nothing>}
          {rounds.length > 0 && <div className="divide-y border-b">
            {rounds.toReversed().map((round) => {
              const left = unsettled(round.findings)
              return (
                <Fold key={round.round} title={`Review ${round.round}`} open={left.length > 0} icon={left.length === 0 && round.endedAt ? <CircleCheckIcon className="size-4 text-green-700 dark:text-green-400" /> : undefined} about={round.endedAt ? (round.findings.length === 0 ? "nothing found" : findingsText(round.findings)) : "reviewing"}>
                  <ul className="divide-y pr-4 pl-10">{byWeight(round.findings).map((each) => <FindingRow key={each.id} of={each} says="state" />)}</ul>
                </Fold>
              )
            })}
          </div>}
          {ticket.pr ? <div className="flex flex-col gap-4 p-4 md:px-6"><PullWords spec={spec} ticket={ticket} /></div> : rounds.length > 0 && <p className="p-4 text-muted-foreground md:px-6">The pull request opens once the reviews pass.</p>}
        </div>
      )}
    </div>
  )
  const url = at === "pull" ? ticket.pr?.url : at === "ticket" ? ticket.url : null
  const top = at && (
    <div className="shrink-0 border-b">
      <div className={cn("flex h-12 items-center gap-1 pr-4", mobile ? "pl-2" : "pr-12 pl-6")}>
        {mobile && <Button variant="ghost" size="icon" aria-label="Back to the ticket" onClick={() => setPage(null)}><ChevronLeftIcon className="size-5" /></Button>}
        <h2 className="min-w-0 flex-1 truncate font-medium">{NAMES[at]}</h2>{url && <Outside url={url} />}
      </div>
      {at === "pull" && ticket.pr && <div className="px-4 pb-3 md:px-6"><PullTop spec={spec} ticket={ticket} /></div>}
    </div>
  )
  if (mobile) return at ? <><SheetTitle className="sr-only">{ticket.title}</SheetTitle>{top}{detail}</> : list
  return <div className="flex min-h-0 flex-1"><div className="flex w-88 shrink-0 flex-col border-r">{list}</div><div className="flex min-w-0 flex-1 flex-col">{top}{detail}</div></div>
}
