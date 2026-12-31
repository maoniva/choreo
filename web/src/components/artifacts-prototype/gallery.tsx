// PROTOTYPE, variant C: one artifact is always open, large and with all that is said of it, and the others are small beside it, or below
// it where there is no room. Nothing has to be opened or closed to go through them.
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, ExternalLinkIcon, Maximize2Icon } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Age } from "@/components/links"
import { Button } from "@/components/ui/button"
import { useNow } from "@/lib/live"
import { useFits } from "@/lib/screen"
import { cn } from "@/lib/utils"
import { dayOf } from "@/lib/words"
import { hostOf, KINDS, nameOf, type Entry } from "./entries"
import { inGroups, ticketOf } from "./finder"
import type { Looks } from "./index"
import { opens, Slide } from "./slide"
import { Thumb } from "./thumb"
import { view } from "./viewer"

export function Gallery({ entries, tickets }: Looks) {
  const now = useNow()
  const box = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const beside = useFits(box, 760)
  const groups = inGroups(entries, tickets ? ticketOf(tickets) : (entry) => dayOf(entry.at, now))
  const order = groups.flatMap((group) => group.entries)
  const [picked, setPicked] = useState<string | null>(null)
  const at = Math.max(0, order.findIndex(({ id }) => id === picked))
  const entry = order[at]!
  const go = useCallback((to: number) => { const own = row.current!; own.scrollTo({ left: to * own.clientWidth, behavior: Math.abs(to * own.clientWidth - own.scrollLeft) > own.clientWidth * 1.5 ? "instant" : "smooth" }) }, [])
  // The one that shows stays in its place as the panel changes its size.
  const now_ = useRef(at)
  now_.current = at
  useLayoutEffect(() => {
    const own = row.current!
    const resized = new ResizeObserver(() => own.scrollTo({ left: now_.current * own.clientWidth, behavior: "instant" }))
    resized.observe(own)
    return () => resized.disconnect()
  }, [beside])
  // Its small one is kept in view beside the large one. Below it the reader scrolls themselves.
  useEffect(() => { if (beside) box.current!.querySelector(`[data-entry="${entry?.id}"]`)?.scrollIntoView({ block: "nearest" }) }, [entry?.id, beside])
  if (!entry) return null
  const small = (
    <div className={cn("flex flex-col gap-4", beside ? "p-3" : "px-4 pt-3 pb-20")}>
      {groups.map(({ name, entries: all }) => (
        <section key={name} aria-label={name}>
          <h2 className="truncate pb-1.5 text-xs font-medium text-muted-foreground" title={name}>{name}</h2>
          <div className="grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(4.75rem,1fr))]">
            {all.map((each) => <button key={each.id} type="button" data-entry={each.id} aria-label={nameOf(each)} aria-current={each === entry} onClick={() => go(order.indexOf(each))} className="relative aspect-square overflow-hidden rounded-md bg-muted ring-offset-2 ring-offset-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-current:ring-2 aria-current:ring-link"><Thumb entry={each} /></button>)}
          </div>
        </section>
      ))}
    </div>
  )
  const { one, Icon } = KINDS[entry.kind]
  const saves = ["image", "video", "download"].includes(entry.kind)
  const large = (
    <div className={cn("flex min-w-0 flex-col bg-background", beside ? "h-full flex-1" : "sticky top-[calc(var(--top)+var(--stuck))] z-5 h-[min(54svh,34rem)] shrink-0 border-b in-data-scrolls:h-[min(56%,34rem)]")}>
      <div className="relative min-h-0 flex-1 bg-muted/60 dark:bg-muted/40">
        <div ref={row} data-sideways onScroll={({ currentTarget: own }) => { const next = order[Math.round(own.scrollLeft / own.clientWidth)]; if (next && next.id !== entry.id) setPicked(next.id) }} className="flex size-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none]">
          {order.map((each, index) => <div key={each.id} className="flex size-full shrink-0 snap-center snap-always items-center justify-center p-3 sm:p-5">{Math.abs(index - at) < 2 && <Slide entry={each} />}</div>)}
        </div>
        <Button variant="secondary" size="icon" aria-label="Before" disabled={at === 0} onClick={() => go(at - 1)} className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full border-border shadow-sm pointer-coarse:hidden"><ChevronLeftIcon /></Button>
        <Button variant="secondary" size="icon" aria-label="Next" disabled={at === order.length - 1} onClick={() => go(at + 1)} className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full border-border shadow-sm pointer-coarse:hidden"><ChevronRightIcon /></Button>
      </div>
      <div className={cn("flex items-start gap-1 px-4 py-2.5", beside && "border-t")}>
        <div className="min-w-0 flex-1 text-sm">
          <p className={cn("font-medium wrap-anywhere", beside ? "line-clamp-4" : "line-clamp-2")}>{nameOf(entry)}</p>
          <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"><Icon className="size-3.5" />{entry.kind === "link" ? hostOf(entry) : entry.caption ? <span className="max-w-64 truncate">{entry.name}</span> : one}{entry.label && <span>· {entry.label}</span>}<span>· <Age since={entry.at} past /></span><span className="tabular-nums">· {at + 1} of {order.length}</span></p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Fill the screen" title="Fill the screen" onClick={() => view(order, entry)}><Maximize2Icon /></Button>
        <Button nativeButton={false} variant="ghost" size="icon" aria-label={saves ? "Save" : "Open"} title={saves ? "Save" : "Open"} render={<a href={entry.href} {...(saves ? { download: entry.name } : opens(entry))} />}>{saves ? <DownloadIcon /> : <ExternalLinkIcon />}</Button>
      </div>
    </div>
  )
  const keys = (event: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step || (event.target as Element).closest("video")) return
    event.preventDefault()
    go(Math.min(order.length - 1, Math.max(0, at + step)))
  }
  return (
    <div ref={box} onKeyDown={keys} className={cn("flex w-full", beside ? "h-[calc(100svh-var(--header)-var(--stuck))] min-h-0 in-data-scrolls:h-full" : "flex-col in-data-scrolls:h-full")}>
      {beside ? <><div className="w-72 shrink-0 overflow-y-auto border-r">{small}</div>{large}</> : <>{large}{small}</>}
    </div>
  )
}
