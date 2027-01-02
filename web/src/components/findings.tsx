import { BanIcon, CheckIcon, ChevronDownIcon, ChevronUpIcon, MinusIcon, TriangleAlertIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { Notes } from "@/components/activity-feed"
import { DetailFrame } from "@/components/detail-sheet"
import { Prose } from "@/components/prose"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { isViewing } from "@/components/viewer"
import { cn } from "@/lib/utils"
import { isBeingFixed, roundInShort } from "@/lib/words"
import type { Finding, Round } from "../../../src/shared.ts"

// `start`: the finding that it opens at, by its id, or null for the first.
export type OpenedRound = { id: string; round: Round; start: string | null }

// What a review found, each finding in full, in a drawer over the details of its ticket.
export function FindingsDrawer({ opened, onClose }: { opened: OpenedRound | null; onClose: () => void }) {
  // What it showed stays while it slides away.
  const last = useRef(opened)
  if (opened) last.current = opened
  const box = useRef<HTMLDivElement>(null)
  const shown = last.current
  return <DetailFrame open={opened !== null} onClose={onClose} initialFocus={box}>{shown && <Findings key={`${shown.id} ${shown.start}`} box={box} round={shown.round} start={shown.start} />}</DetailFrame>
}

const STEPS: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

function Findings({ box, round, start }: { box: RefObject<HTMLDivElement | null>; round: Round; start: string | null }) {
  const { findings, notes } = round
  // By its id, since others can come before it while it is read.
  const [current, setCurrent] = useState(start)
  const at = Math.max(0, findings.findIndex(({ id }) => id === current))
  const below = useRef(0) // How far it starts below the top of what shows, or above it.
  const sections = () => [...box.current!.querySelectorAll<HTMLElement>("[data-row]")]
  const go = (to: number) => {
    const section = sections()[to]
    if (!section) return false
    box.current!.scrollTo({ top: section.offsetTop, behavior: "instant" })
    below.current = 0
    setCurrent(findings[to]!.id)
    return true
  }
  // The edge that was pressed can be gone then, and the keys scroll what has the focus.
  const fromEdge = (to: number) => { go(to); box.current!.focus({ preventScroll: true }) }
  const onScroll = () => {
    const { scrollTop } = box.current!
    const all = sections()
    const index = Math.max(0, all.findLastIndex((each) => each.offsetTop <= scrollTop + 8))
    below.current = (all[index]?.offsetTop ?? 0) - scrollTop
    setCurrent(findings[index]?.id ?? null)
  }
  useLayoutEffect(() => { go(at) }, []) // Only as it opens.
  // What is read stays where it is as answers and other findings come before it.
  useLayoutEffect(() => {
    const section = sections()[at]
    const moved = section ? section.offsetTop - box.current!.scrollTop - below.current : 0
    if (Math.abs(moved) > 1) box.current!.scrollBy({ top: moved, behavior: "instant" })
  }, [round])
  const press = useRef<(event: KeyboardEvent) => void>(null)
  useLayoutEffect(() => {
    press.current = (event) => {
      const step = STEPS[event.key]
      if (step === undefined || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || isViewing()) return
      if (go(at + step)) event.preventDefault() // Where there is no other, the key scrolls.
    }
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => press.current!(event)
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [])
  const rest = notes.length > 0 && (
    <section aria-label="Of the round as a whole" className="px-7 pt-4"><h3 className="pb-3 text-xs font-medium text-muted-foreground">Of the round as a whole</h3><Notes of={notes} /></section>
  )
  const last = findings.at(-1)
  return (
    <>
      <div className="flex min-h-14 shrink-0 items-center gap-1 border-b py-2 pr-12 pl-7 max-md:pr-3">
        <div className="min-w-0 flex-1">
          <SheetTitle className="truncate text-sm leading-snug">{round.title}</SheetTitle>
          <SheetDescription className="text-xs wrap-anywhere">{[roundInShort(round), isBeingFixed(round) && "being fixed"].filter(Boolean).join(" · ")}</SheetDescription>
        </div>
        {findings.length > 1 && <>
          <span className="shrink-0 px-1 text-xs text-muted-foreground tabular-nums">{at + 1} of {findings.length}</span>
          <Button variant="ghost" size="icon" className="data-disabled:opacity-40 pointer-coarse:size-11" aria-label="Finding before" focusableWhenDisabled disabled={at === 0} onClick={() => go(at - 1)}><ChevronUpIcon className="size-5" /></Button>
          <Button variant="ghost" size="icon" className="data-disabled:opacity-40 pointer-coarse:size-11" aria-label="Next finding" focusableWhenDisabled disabled={at === findings.length - 1} onClick={() => go(at + 1)}><ChevronDownIcon className="size-5" /></Button>
        </>}
      </div>
      {/* A container, so that what is in it can be as high as what shows of it. */}
      <div ref={box} data-findings data-scrolls tabIndex={0} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none select-text [container-type:size] [overflow-anchor:none]">
        {findings.length > 1 && (
          <div aria-hidden className="sticky top-0 z-2 h-0">
            {at > 0 && <Edge side="left" onPress={() => fromEdge(at - 1)} />}
            {at < findings.length - 1 && <Edge side="right" onPress={() => fromEdge(at + 1)} />}
          </div>
        )}
        {findings.slice(0, -1).map((each) => <InFull key={each.id} of={each} />)}
        {/* As high as what shows, so that the last one can be at the top too. */}
        <div key="last" className="min-h-[100cqh] pb-[calc(env(safe-area-inset-bottom)+2rem)]">{last && <InFull key={last.id} of={last} isLast={!rest} />}{rest}</div>
      </div>
    </>
  )
}

// A strip beside the text that goes to another finding, for a thumb or a mouse that is there already. The arrows say the same to who cannot see it.
const Edge = ({ side, onPress }: { side: "left" | "right"; onPress: () => void }) => {
  const Icon = side === "left" ? ChevronUpIcon : ChevronDownIcon
  return <button type="button" tabIndex={-1} data-edge={side} onClick={onPress} className={cn("group/edge absolute top-0 flex h-[100cqh] w-7 items-center justify-center text-muted-foreground outline-none hover:bg-muted/50 active:bg-muted", side === "left" ? "left-0" : "right-0")}><Icon className="size-4 opacity-0 group-hover/edge:opacity-100" /></button>
}

function InFull({ of: { blocking, text, place, answer }, isLast = false }: { of: Finding; isLast?: boolean }) {
  return (
    <section data-row className={cn("pb-6", !isLast && "border-b")}>
      <h3 className="sticky top-0 z-1 flex flex-wrap items-center gap-x-2 gap-y-1 bg-popover px-7 py-2.5 text-xs font-medium">
        {blocking ? <Badge variant="destructive"><BanIcon aria-hidden />Blocking</Badge> : <Badge variant="secondary"><TriangleAlertIcon aria-hidden />Suggestion</Badge>}
        {answer && (answer.accepted ? <span data-stage="landed" className="flex items-center gap-1 text-(--stage)"><CheckIcon aria-hidden className="size-3.5" />Fixed</span>
          : <span className="flex items-center gap-1 text-muted-foreground"><MinusIcon aria-hidden className="size-3.5" />Not changed</span>)}
      </h3>
      <div className="flex flex-col gap-3 px-7">
        {place && <p className="font-mono text-xs text-muted-foreground wrap-anywhere">{place}</p>}
        {text ? <Prose text={text} /> : <p className="text-muted-foreground">The review gave no text.</p>}
        {answer?.reason && <div className="border-l-2 pl-3"><p className="pb-1 text-xs font-medium text-muted-foreground">{answer.accepted ? "What was done" : "Why it was not changed"}</p><Prose text={answer.reason} /></div>}
      </div>
    </section>
  )
}
