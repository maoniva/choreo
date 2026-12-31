// PROTOTYPE, variant B: as in Photos. What can be seen fills the width, by day and in its own shape, without words. What cannot is in
// rows below, which open at once. Only pictures and videos follow each other in the viewer.
import { ArrowUpRightIcon, DownloadIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Age } from "@/components/links"
import { useNow } from "@/lib/live"
import { cn } from "@/lib/utils"
import { dayOf } from "@/lib/words"
import { hostOf, KINDS, Name, nameOf, type Entry } from "./entries"
import { inGroups, stuck } from "./finder"
import type { Looks } from "./index"
import { useParam } from "./params"
import { opens } from "./slide"
import { Thumb } from "./thumb"
import { view } from "./viewer"

const GAP = 3
export const isSeen = ({ kind }: Entry) => kind === "image" || kind === "video"

// The server does not say what shape a picture has, so each is asked first. In earnest it would be kept with the file.
const shapes = new Map<string, number>()
export function useShapes(entries: Entry[]) {
  const [, setCount] = useState(0)
  useEffect(() => {
    for (const { id, kind, href } of entries) {
      if (shapes.has(id)) continue
      const heard = (shape: number) => { shapes.set(id, shape || 1); setCount((count) => count + 1) }
      if (kind === "image") { const image = new Image(); image.onload = () => heard(image.naturalWidth / image.naturalHeight); image.onerror = () => heard(1); image.src = href }
      else { const video = document.createElement("video"); video.preload = "metadata"; video.onloadedmetadata = () => heard(video.videoWidth / video.videoHeight); video.onerror = () => heard(1); video.src = href }
    }
  }, [entries])
  return ({ id }: Entry) => shapes.get(id) ?? 1.4
}

export const clamped = (shape: number) => Math.min(3, Math.max(0.56, shape))
export function rowsOf(entries: Entry[], shapeOf: (entry: Entry) => number, width: number, height: number, gap = GAP) {
  const rows: { entries: Entry[]; height: number }[] = []
  let row: Entry[] = []
  const full = (all: Entry[]) => (width - gap * (all.length - 1)) / all.reduce((sum, entry) => sum + shapeOf(entry), 0)
  // A row ends before or after the one that no longer fits, whichever leaves it nearer to the height that is wanted.
  for (const entry of entries) {
    const more = [...row, entry]
    if (full(more) > height) { row = more; continue }
    const before = row.length > 0 && full(row) / height < height / full(more)
    const done = before ? row : more
    rows.push({ entries: done, height: full(done) })
    row = before ? [entry] : []
  }
  if (row.length > 0) rows.push({ entries: row, height: Math.min(height, full(row)) })
  return rows
}

export function Wall({ entries, tickets }: Looks) {
  const now = useNow()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const resized = new ResizeObserver(() => { if (box.current!.clientWidth > 0) setWidth(box.current!.clientWidth) })
    resized.observe(box.current!)
    return () => resized.disconnect()
  }, [])
  const [only, setOnly] = useParam("only", "all")
  const [ticket, setTicket] = useParam("ticket", "")
  const kept = entries.filter((entry) => (only === "all" || (only === "seen") === isSeen(entry)) && (!tickets || !ticket || entry.ticket === ticket))
  const own = useShapes(useMemo(() => entries.filter(isSeen), [entries]))
  const shapeOf = (entry: Entry) => clamped(own(entry))
  const order = kept.filter(isSeen)
  const chip = "h-7 shrink-0 rounded-full border px-3 text-xs font-medium whitespace-nowrap text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-transparent aria-pressed:bg-foreground aria-pressed:text-background"
  const used = tickets ? [...tickets.keys()].filter((id) => entries.some((entry) => entry.ticket === id)) : []
  return (
    <div ref={box} className="w-full pb-20">
      <div data-sideways className="flex gap-1.5 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
        {[["all", "All"], ["seen", "Pictures and videos"], ["files", "Files and links"]].map(([key, name]) => <button key={key} type="button" aria-pressed={only === key} onClick={() => setOnly(key!)} className={chip}>{name}</button>)}
        {used.length > 0 && <span className="mx-1 w-px shrink-0 bg-border" />}
        {used.map((id) => <button key={id} type="button" title={tickets!.get(id)} aria-pressed={ticket === id} onClick={() => setTicket(ticket === id ? "" : id)} className={cn(chip, "max-w-48 truncate")}>{tickets!.get(id)}</button>)}
      </div>
      {width > 0 && inGroups(kept, (entry) => dayOf(entry.at, now)).map(({ name, entries: all }) => {
        const files = all.filter((entry) => !isSeen(entry))
        return (
          <section key={name} aria-label={name} className="pb-5">
            <h2 className={cn(stuck, "px-4 py-2 text-base font-semibold")}>{name}</h2>
            <div className="flex flex-col" style={{ gap: GAP }}>
              {rowsOf(all.filter(isSeen), shapeOf, width, width < 700 ? 190 : 250).map((row) => (
                <div key={row.entries[0]!.id} className="flex" style={{ gap: GAP, height: row.height }}>
                  {row.entries.map((entry) => (
                    <button key={entry.id} type="button" data-entry={entry.id} aria-label={`Open ${nameOf(entry)}`} onClick={() => view(order, entry, ({ id }) => box.current!.querySelector(`[data-entry="${id}"]`))} style={{ width: row.height * shapeOf(entry) }} className="group/tile relative shrink-0 overflow-hidden bg-muted outline-none focus-visible:z-1 focus-visible:ring-3 focus-visible:ring-ring">
                      <Thumb entry={entry} />
                      <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 to-transparent px-2.5 pt-8 pb-2 text-left text-xs text-white opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100"><span className="line-clamp-2 wrap-anywhere">{nameOf(entry)}</span>{entry.label && <span className="text-white/70">{entry.label}</span>}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            {files.length > 0 && <div className="grid gap-x-3 px-4 pt-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr))]">
              {files.map((entry) => {
                const { Icon, one } = KINDS[entry.kind]
                return (
                  <a key={entry.id} href={entry.href} {...opens(entry)} className="flex min-w-0 items-center gap-2.5 rounded-lg py-1.5 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"><Icon className="size-4" /></span>
                    <span className="min-w-0 flex-1"><Name entry={entry} lines="line-clamp-1" /><span className="block truncate text-xs text-muted-foreground">{entry.kind === "link" ? hostOf(entry) : one}{entry.label && ` · ${entry.label}`} · <Age since={entry.at} past /></span></span>
                    {entry.kind === "download" ? <DownloadIcon className="mr-2 size-4 text-muted-foreground" /> : <ArrowUpRightIcon className="mr-2 size-4 text-muted-foreground" />}
                  </a>
                )
              })}
            </div>}
          </section>
        )
      })}
    </div>
  )
}
