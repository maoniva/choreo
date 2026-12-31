// PROTOTYPE for issue #70: the findings of one review in a drawer of their own, each in full. Nothing in it unfolds, so nothing has to be
// folded again: what each one is stays at the top while its text scrolls, and the arrows go past a long one.
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"
import { DetailSheet } from "@/components/detail-sheet"
import { Prose } from "@/components/prose"
import { Button } from "@/components/ui/button"
import { SheetDescription, SheetTitle } from "@/components/ui/sheet"
import type { ReviewRound } from "@/lib/live"
import { cn } from "@/lib/utils"
import { Blocks, byWeight, findingsText, stands } from "./parts"

export type OpenedRound = { round: number; finding: string | null }
export function FindingsDrawer({ rounds, opened }: { rounds: ReviewRound[]; opened: OpenedRound | null }) {
  // What it showed stays while it slides away.
  const last = useRef(opened)
  if (opened) last.current = opened
  const round = rounds.find((each) => each.round === last.current?.round)
  if (!round) return null
  return (
    <DetailSheet bare open={opened !== null} onClose={() => history.back()} title="">
      <Findings key={`${round.round} ${last.current?.finding}`} round={round} start={last.current?.finding ?? null} />
    </DetailSheet>
  )
}

function Findings({ round, start }: { round: ReviewRound; start: string | null }) {
  const all = byWeight(round.findings)
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(Math.max(0, all.findIndex((each) => each.id === start)))
  const sections = () => [...box.current!.querySelectorAll<HTMLElement>("section")]
  const going = useRef<number | null>(null) // Where an arrow scrolls to. The count is there at once, so a second press goes one further.
  const go = (to: number, behavior: ScrollBehavior = "smooth") => {
    const top = sections()[to]!.offsetTop
    if (Math.abs(top - box.current!.scrollTop) > 1) going.current = top
    setAt(to)
    box.current!.scrollTo({ top, behavior })
  }
  const taken = () => { going.current = null }
  const onScroll = () => {
    const top = box.current!.scrollTop
    if (going.current !== null) { if (Math.abs(going.current - top) <= 1) taken(); return }
    setAt(Math.max(0, sections().findLastIndex((each) => each.offsetTop <= top + 8)))
  }
  useLayoutEffect(() => { void go(at, "instant") }, [])
  return (
    <>
      <div className="flex shrink-0 items-center gap-1 border-b py-2 pr-12 pl-4 max-md:pr-2">
        <div className="min-w-0 flex-1">
          <SheetTitle className="truncate text-sm leading-tight">Findings of review {round.round}</SheetTitle>
          <SheetDescription className="truncate text-xs">{findingsText(all)}</SheetDescription>
        </div>
        {all.length > 1 && <>
          <span className="px-1 text-xs text-muted-foreground tabular-nums">{at + 1} of {all.length}</span>
          <Button variant="ghost" size="icon" aria-label="Finding before" disabled={at === 0} onClick={() => go(at - 1)}><ChevronUpIcon className="size-5" /></Button>
          <Button variant="ghost" size="icon" aria-label="Next finding" disabled={at === all.length - 1} onClick={() => go(at + 1)}><ChevronDownIcon className="size-5" /></Button>
        </>}
      </div>
      <div ref={box} onScroll={onScroll} onWheel={taken} onPointerDown={taken} onTouchStart={taken} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain select-text">
        {all.map((each) => {
          const { name, Icon, colour } = stands(each.state)
          return (
            <section key={each.id} className="border-b pb-6 last:min-h-full last:border-b-0 last:pb-20">
              <h3 className="sticky top-0 z-1 flex flex-wrap items-center gap-x-2 gap-y-1 bg-popover px-4 py-2.5 text-xs"><Blocks blocking={each.blocking} /><span className={cn("flex items-center gap-1", colour)}><Icon className="size-3.5" />{name}</span></h3>
              <div className="flex flex-col gap-3 px-4">
                <p className="font-mono text-xs text-muted-foreground wrap-anywhere">{each.place}</p>
                <Prose text={each.text} />
                {each.answer && <div className="border-l-2 pl-3"><p className="pb-1 text-xs font-medium text-muted-foreground">{each.state === "declined" ? "Why it was not changed" : "What was done"}</p><Prose text={each.answer} /></div>}
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
}
