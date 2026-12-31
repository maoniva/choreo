import { AppWindowIcon, ArrowDownIcon, BlocksIcon, BotIcon, BrainIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, CircleAlertIcon, EyeIcon, GitPullRequestIcon, GlobeIcon, LayersIcon, ListTodoIcon, MessageCircleQuestionMarkIcon, SearchIcon, SmartphoneIcon, SquareArrowOutUpRightIcon, SquarePenIcon, SquareTerminalIcon, WrenchIcon, XIcon, type LucideIcon } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Lines } from "@/components/description"
import { ButtonLink, OutLink, useThreadUrl } from "@/components/links"
import { Prose } from "@/components/prose"
import { Failed } from "@/components/status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace"
import { isViewing, viewPressed } from "@/components/viewer"
import { useIsMobile } from "@/hooks/use-mobile"
import { useNow, useStep, useThread, type Icon, type Part, type Row, type Step } from "@/lib/live"
import { closeThread, hasThreadBelow, threadHref, useThreadRoute } from "@/lib/route"
import { followPull } from "@/lib/swipe"
import { cn } from "@/lib/utils"
import { age, clock, dayOf, lasting, modelName } from "@/lib/words"
import { ThreadAbout, ThreadHeading } from "@/prototype/thread-about"
import { PrototypeBar } from "@/prototype/variant"

type Of<Kind extends Row["kind"]> = Extract<Row, { kind: Kind }>

const ICONS: Record<Icon, LucideIcon> = {
  command: SquareTerminalIcon, read: EyeIcon, edit: SquarePenIcon, web: GlobeIcon, search: SearchIcon, browser: AppWindowIcon, device: SmartphoneIcon, t3: BlocksIcon,
  pull: GitPullRequestIcon, tool: WrenchIcon, mixed: LayersIcon, thought: BrainIcon, agent: BotIcon, list: ListTodoIcon, question: MessageCircleQuestionMarkIcon, alert: CircleAlertIcon, check: CheckIcon,
}
const IconOf = ({ icon }: { icon: Icon }) => { const Shown = ICONS[icon]; return <TraceIcon><Shown /></TraceIcon> }

// A T3 Code thread, read here: beside the page, and on a phone as a page of its own over it. What it shows and folds follows T3 Code
// (src/runner/thread.ts). To write in it, there is the link to T3 Code. The open project's own lead thread has a tab instead.
export function ThreadPane({ lead }: { lead: string | null }) {
  const named = useThreadRoute()
  const open = named === lead ? null : named
  const mobile = useIsMobile()
  // What it showed stays while it slides away.
  const last = useRef<string | null>(null)
  if (open) last.current = open
  const thread = last.current
  const [page, setPage] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!mobile || !page) return
    return followPull(page, {
      starts: () => { page.style.transition = "none" },
      moves: (part) => { page.style.translate = `${part * 100}% 0` },
      ends: (goes) => {
        page.style.transition = ""
        page.style.translate = goes ? "100% 0" : ""
        if (goes) closeThread({ all: false })
      },
    })
  }, [mobile, page])
  // Pulled aside, it may have uncovered the thread it was opened from, which is then back in its place at once.
  useLayoutEffect(() => {
    if (!page || !open || page.style.translate === "") return
    page.style.transition = "none"
    page.style.translate = ""
    void page.offsetWidth
    page.style.transition = ""
  }, [page, open])
  return (
    <Sheet open={open !== null} onOpenChange={(to) => { if (!to && !isViewing()) closeThread({ all: true }) }}>
      <SheetContent ref={setPage} data-page initialFocus={() => page} showCloseButton={false} className="gap-0 outline-none select-text data-[side=right]:w-full data-[side=right]:border-l-0 data-[side=right]:sm:max-w-none md:data-[side=right]:max-w-2xl md:data-[side=right]:border-l">
        {thread && <Thread key={thread} thread={thread} />}
        <PrototypeBar />
      </SheetContent>
    </Sheet>
  )
}

function Thread({ thread }: { thread: string }) {
  const { value, failure } = useThread(thread)
  const threadUrl = useThreadUrl()
  const [below] = useState(hasThreadBelow)
  const { box, inner, atFoot, toFoot, holds } = useFollows()
  const about = value && [modelName(value.model), value.running ? "Running" : null].filter(Boolean).join(" · ")
  return (
    <>
      <header className="flex h-(--header) shrink-0 items-center gap-1 border-b pt-[env(safe-area-inset-top)] pr-2 pl-(--window-buttons,0.5rem) md:h-14 md:pt-0 md:pl-4">
        <Button variant="ghost" size="icon" className={cn("shrink-0", below ? "md:-ml-2" : "md:hidden")} aria-label="Back" onClick={() => closeThread({ all: false })}><ChevronLeftIcon className="size-5" /></Button>
        <ThreadHeading thread={thread} model={value ? modelName(value.model) : null}><div className="min-w-0 flex-1">
          <SheetTitle className="truncate text-sm leading-tight">{value?.title ?? "Thread"}</SheetTitle>
          <SheetDescription className="truncate text-xs leading-tight">{about || "T3 Code thread"}</SheetDescription>
        </div></ThreadHeading>
        <ButtonLink variant="ghost" size="icon" className="shrink-0" aria-label="Open in T3 Code" title="Open in T3 Code" href={threadUrl(thread)}><SquareArrowOutUpRightIcon /></ButtonLink>
        <Button variant="ghost" size="icon" className="shrink-0 max-md:hidden" aria-label="Close" onClick={() => closeThread({ all: true })}><XIcon /></Button>
      </header>
      <ThreadAbout thread={thread} />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={box} className="min-h-0 flex-1 overflow-x-clip overflow-y-auto overscroll-contain">
          <div ref={inner} data-pictures onClick={viewPressed} onClickCapture={holds} className="reading px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
            {value ? <Rows thread={thread} rows={value.rows} /> : failure?.lasting ? <Failed of={failure} /> : <Lines />}
            {value?.asking && <div className="mt-5"><AsksInT3 thread={thread} /></div>}
          </div>
        </div>
        {!atFoot && value && <Button variant="outline" size="icon" className="absolute right-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] rounded-full shadow-sm dark:bg-secondary" aria-label="To the newest" onClick={toFoot}><ArrowDownIcon /></Button>}
      </div>
    </>
  )
}

export function AsksInT3({ thread }: { thread: string }) {
  const threadUrl = useThreadUrl()
  return <Alert><AlertTitle>It waits for an answer</AlertTitle><AlertDescription className="flex flex-col items-start gap-2">It can only be given in T3 Code.<ButtonLink href={threadUrl(thread)}>Open in T3 Code</ButtonLink></AlertDescription></Alert>
}

const NEAR = 60
// Opens at the foot and follows what comes there, until the reader scrolls up or opens something, which is then to stay in its place.
function useFollows() {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const follows = useRef(true)
  const [atFoot, setAtFoot] = useState(true)
  useLayoutEffect(() => {
    const scrolls = box.current!
    const isNear = () => scrolls.scrollHeight - scrolls.scrollTop - scrolls.clientHeight < NEAR
    const look = () => { follows.current = isNear(); setAtFoot(follows.current) }
    const grown = new ResizeObserver(() => { if (follows.current) scrolls.scrollTop = scrolls.scrollHeight; else setAtFoot(isNear()) })
    grown.observe(inner.current!)
    grown.observe(scrolls)
    scrolls.addEventListener("scroll", look, { passive: true })
    return () => { grown.disconnect(); scrolls.removeEventListener("scroll", look) }
  }, [])
  const toFoot = useCallback(() => { follows.current = true; box.current!.scrollTo({ top: box.current!.scrollHeight, behavior: "instant" }) }, [])
  const holds = useCallback((event: { target: EventTarget }) => { if ((event.target as Element).closest("button")) follows.current = false }, [])
  return { box, inner, atFoot, toFoot, holds }
}

export function Rows({ thread, rows }: { thread: string; rows: Row[] }) {
  const now = useNow()
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) => setOpen((known) => { const next = new Set(known); if (!next.delete(id)) next.add(id); return next })
  let day = ""
  return (
    <Trace className="gap-4">
      {rows.filter((row) => row.in === null || open.has(row.in)).map((row) => {
        const own = row.at ? dayOf(row.at, now) : day
        const starts = own !== day
        day = own
        return (
          <div key={row.id} className="flex min-w-0 flex-col">
            {starts && <Marker className="justify-center pb-4 text-xs font-medium"><MarkerContent>{own}</MarkerContent></Marker>}
            <OneRow thread={thread} row={row} now={now} open={open.has(row.id)} toggle={() => toggle(row.id)} />
          </div>
        )
      })}
    </Trace>
  )
}

function OneRow({ thread, row, now, open, toggle }: { thread: string; row: Row; now: number; open: boolean; toggle: () => void }) {
  switch (row.kind) {
    case "message": return row.from === "user" ? <Told row={row} /> : <Says row={row} />
    case "fold": return (
      <button type="button" aria-expanded={open} onClick={toggle} className="flex cursor-pointer items-center gap-1 border-b pb-2 text-left text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        {row.label}<ChevronRightIcon className={cn("size-4 transition-transform", open && "rotate-90")} />
      </button>
    )
    case "group": return (
      <TraceCollapsible>
        <TraceCollapsibleTrigger><TraceLine status={row.live ? "running" : row.failed ? "error" : undefined}><IconOf icon={row.icon} /><TraceTitle>{row.label}</TraceTitle></TraceLine></TraceCollapsibleTrigger>
        {row.thought && <p className="mt-1 line-clamp-2 pl-6 text-sm text-muted-foreground">{row.thought}</p>}
        <TraceCollapsibleContent className="flex flex-col gap-2">{row.steps.map((step) => <OneStep key={step.id} thread={thread} step={step} />)}</TraceCollapsibleContent>
      </TraceCollapsible>
    )
    case "step": return <OneStep thread={thread} step={row.step} />
    case "agents": return <Subagents row={row} now={now} />
    case "mark": return <Marker variant="separator" className="text-xs"><MarkerContent>{row.label}</MarkerContent></Marker>
    case "failure": return <Alert variant={row.mild ? "default" : "destructive"}><CircleAlertIcon /><AlertTitle>{row.label}</AlertTitle>{row.text && <AlertDescription className="wrap-anywhere whitespace-pre-line">{row.text}</AlertDescription>}</Alert>
    case "working": return <p className="border-b pb-2 text-sm text-muted-foreground">{row.at && age(row.at, now) !== "now" ? `Working for ${age(row.at, now)}` : "Working"}</p>
    case "thinking": return <TraceLine status="running"><IconOf icon="thought" /><TraceTitle>Thinking</TraceTitle></TraceLine>
  }
}

const LONG = { letters: 600, lines: 8 }
function Told({ row }: { row: Of<"message"> }) {
  const [whole, setWhole] = useState(false)
  const isLong = row.text.length > LONG.letters || row.text.split("\n").length > LONG.lines
  return (
    <Bubble align="end" variant="muted" className="max-w-[92%] sm:max-w-[85%]">
      {row.by === "agent" && <span className="self-end px-1 text-xs text-muted-foreground">From another agent</span>}
      <BubbleContent className="squircle">
        <div className={cn(isLong && !whole && "max-h-48 overflow-hidden mask-b-from-60%")}><Prose text={row.text} pictures={row.pictures} /></div>
        {isLong && <Button variant="link" size="sm" className="h-auto p-0 pt-1" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? "Show less" : "Show more"}</Button>}
        <Attached row={row} />
      </BubbleContent>
      {row.held ? <span className="self-end px-1 text-xs text-muted-foreground">Held back. It goes with the next message.</span>
        : <time dateTime={row.at} className="self-end px-1 text-xs text-muted-foreground tabular-nums">{clock(row.at)}</time>}
    </Bubble>
  )
}
const Says = ({ row }: { row: Of<"message"> }) => (
  <div className="text-sm leading-relaxed">
    <Prose text={row.text} pictures={row.pictures} />
    <Attached row={row} />
    {row.last && <time dateTime={row.at} className="mt-1 block text-xs text-muted-foreground tabular-nums">{clock(row.at)}</time>}
  </div>
)
const Attached = ({ row: { attached } }: { row: Of<"message"> }) => attached.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{attached.map(({ id, name }) => <Shot key={id} id={id} name={name} />)}</div>
const Shot = ({ id, name }: { id: string; name: string }) => (
  <a href={`/media/${id}`} data-picture={id} data-name={name} data-caption="" target="_blank" rel="noopener" aria-label={`Open ${name}`} className="block w-fit rounded-lg outline-none [-webkit-touch-callout:none] focus-visible:ring-3 focus-visible:ring-ring/50">
    <img src={`/media/${id}`} alt={name} className="max-h-72 max-w-full rounded-lg" />
  </a>
)

const ENDED: Record<string, string> = { failed: "failed", cancelled: "stopped", interrupted: "stopped" }
function Subagents({ row: { agents }, now }: { row: Of<"agents">; now: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {agents.map((agent) => {
        const running = ["pending", "running", "waiting"].includes(agent.status)
        const took = agent.startedAt && lasting({ from: agent.startedAt, to: agent.endedAt ?? new Date(now).toISOString() })
        const line = (
          <TraceLine status={running ? "running" : agent.status === "failed" ? "error" : undefined}>
            <IconOf icon="agent" /><TraceTitle>{agent.title}</TraceTitle><TraceDescription>{[ENDED[agent.status], took].filter(Boolean).join(" · ")}</TraceDescription>
            {agent.thread && <TraceIcon><ChevronRightIcon /></TraceIcon>}
          </TraceLine>
        )
        return agent.thread ? <OutLink key={agent.id} href={threadHref(agent.thread)} className="w-fit max-w-full rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{line}</OutLink> : <div key={agent.id}>{line}</div>
      })}
    </div>
  )
}

function OneStep({ thread, step }: { thread: string; step: Step }) {
  const line = <TraceLine status={step.running ? "running" : step.failed ? "error" : undefined}><IconOf icon={step.icon} /><TraceTitle>{step.label}</TraceTitle></TraceLine>
  if (!step.opens) return <div className="min-w-0">{line}</div>
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-3"><Parts thread={thread} step={step} /></TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function Parts({ thread, step }: { thread: string; step: Step }) {
  const { value, failure } = useStep(thread, step.id, step.running)
  if (!value) return failure?.lasting ? <Failed of={failure} /> : <Lines />
  if (value.parts.length === 0) return <p className="text-sm">Nothing more was kept of it.</p>
  return value.parts.map((part, index) => <OnePart key={index} part={part} />)
}
function OnePart({ part }: { part: Part }) {
  return (
    <section className="min-w-0 text-sm">
      {part.name && <h4 className="mb-1 text-xs wrap-anywhere">{part.name}</h4>}
      {part.kind === "picture" ? <Shot id={part.text} name="Picture" />
        : part.kind === "words" ? <Prose text={part.text} pictures={part.pictures} />
        : <pre className={cn("max-h-96 overflow-auto rounded-md bg-foreground/5 p-2 font-mono text-xs text-foreground", part.name === "Command" && "wrap-anywhere whitespace-pre-wrap")}>{part.kind === "diff" ? <Diff text={part.text} /> : part.text}</pre>}
    </section>
  )
}
function Diff({ text }: { text: string }) {
  const lines = useMemo(() => text.split("\n"), [text])
  return lines.map((line, index) => {
    const as = /^(\+\+\+|---|@@|diff |index )/.test(line) ? "text-muted-foreground" : line.startsWith("+") ? "text-green-700 dark:text-green-400" : line.startsWith("-") ? "text-destructive" : undefined
    return <span key={index} className={as}>{line}{"\n"}</span>
  })
}
