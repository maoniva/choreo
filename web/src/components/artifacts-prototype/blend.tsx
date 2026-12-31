// PROTOTYPE, variant D: between the Finder and the wall, and grouped as the chat is. What came in one post stands together under its
// title, with the day above where a new one begins. Everything has its own shape, no box around it and its name below. Nothing to set.
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { useNow } from "@/lib/live"
import { cn } from "@/lib/utils"
import { clock, dayOf } from "@/lib/words"
import { Name, nameOf, type Entry } from "./entries"
import type { Looks } from "./index"
import { Thumb } from "./thumb"
import { view } from "./viewer"
import { clamped, isSeen, rowsOf, useShapes } from "./wall"

const GAP = 14
// A page and a link are drawn lying and a sheet standing.
const shapeOfKind = ({ kind }: Entry) => (kind === "page" || kind === "link" ? 4 / 3 : 3 / 4)

export function Blend({ entries }: Looks) {
  const now = useNow()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const look = () => { if (box.current!.clientWidth > 0) setWidth(box.current!.clientWidth) }
    const resized = new ResizeObserver(look)
    resized.observe(box.current!)
    look()
    return () => resized.disconnect()
  }, [])
  const seen = useShapes(useMemo(() => entries.filter(isSeen), [entries]))
  const ownShape = (entry: Entry) => (isSeen(entry) ? seen(entry) : shapeOfKind(entry))
  const shapeOf = (entry: Entry) => clamped(ownShape(entry))
  const open = (entry: Entry) => view(entries, entry, ({ id }) => box.current!.querySelector(`[data-entry="${id}"]`))
  const posts = [...Map.groupBy(entries, ({ post }) => post).values()]
  return (
    <div className="w-full px-4 pt-4 pb-20">
      <div ref={box}>
        {width > 0 && posts.map((all, index) => {
          const { post, title, label, at } = all[0]!
          const day = dayOf(at, now)
          const starts = index === 0 || dayOf(posts[index - 1]![0]!.at, now) !== day
          return (
            <section key={post} aria-label={title || day} className={cn(index > 0 && "mt-9")}>
              {starts && <Marker className="justify-center pb-3 text-xs font-medium"><MarkerContent>{day}</MarkerContent></Marker>}
              <h2 className="flex items-baseline gap-2 pb-2.5 text-sm"><span className="min-w-0 font-semibold wrap-anywhere">{title}</span><span className="shrink-0 text-xs text-muted-foreground tabular-nums">{[label, clock(at)].filter(Boolean).join(" · ")}</span></h2>
              <div className="flex flex-col gap-4">
                {rowsOf(all, shapeOf, width, width < 600 ? 150 : 190, GAP).map((row) => (
                  <div key={row.entries[0]!.id} className="flex" style={{ gap: GAP }}>
                    {row.entries.map((entry) => (
                      <button key={entry.id} type="button" data-entry={entry.id} aria-label={`Open ${nameOf(entry)}`} onClick={() => open(entry)} style={{ width: Math.floor(row.height * shapeOf(entry) * 100) / 100 }} className="group/tile flex shrink-0 flex-col gap-1.5 text-left text-[13px] leading-snug outline-none">
                        {/* One that is wider than a row allows is lower, and stands on the same line as those beside it. */}
                        <span className="flex w-full items-end" style={{ height: row.height }}>
                          <span className="relative block w-full overflow-hidden rounded-lg ring-1 ring-black/10 transition-[filter] group-hover/tile:brightness-95 group-focus-visible/tile:ring-3 group-focus-visible/tile:ring-ring/50 dark:ring-white/15 dark:group-hover/tile:brightness-110" style={{ height: row.height * Math.min(1, shapeOf(entry) / ownShape(entry)) }}><Thumb entry={entry} /></span>
                        </span>
                        <Name entry={entry} />
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
