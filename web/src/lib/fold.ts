// PROTOTYPE of issue 71, throwaway. While a ticket is pointed at in the timeline, the rows of others between its own are folded into three dots
// with a count, as many as it takes for all of its rows to be seen. What is under the pointer stays there.
import { useLayoutEffect, useRef, useState, type RefObject } from "react"
import { scroller } from "./screen"

export const FOLDED = 28 // How high the dots are.
const REST_MS = 220 // How long the pointer stays with a ticket before the rows move. The dimming does not wait.
const EDGE = 6
type Entry = { id: string; ticket: string | null }
export type Fold = { ticket: string; hidden: ReadonlySet<string> }

const runsOf = (indexes: number[]) => indexes.reduce<number[][]>((runs, index) => { if (runs.at(-1)?.at(-1) === index - 1) runs.at(-1)!.push(index); else runs.push([index]); return runs }, [])
// Hides from the middle of the longest stretches until so much height is won, or nothing is left to hide.
const hideFrom = (others: number[], height: (index: number) => number, wanted: number) => {
  const gaps = runsOf(others).map((rows) => ({ rows, count: 0 }))
  const hiddenIn = ({ rows, count }: { rows: number[]; count: number }) => { const from = Math.floor((rows.length - count) / 2); return rows.slice(from, from + count) }
  const won = () => gaps.reduce((sum, gap) => sum + (gap.count ? hiddenIn(gap).reduce((all, index) => all + height(index), -FOLDED) : 0), 0)
  while (won() < wanted) {
    const longest = gaps.filter(({ rows, count }) => count < rows.length).sort((a, b) => b.rows.length - b.count - (a.rows.length - a.count))[0]
    if (!longest) break
    longest.count += 1
  }
  return { hidden: gaps.flatMap(hiddenIn), fits: won() >= wanted }
}

export function useFold(page: RefObject<HTMLElement | null>, entries: Entry[], { on, pause, resume }: { on: boolean; pause: () => void; resume: () => void }) {
  const [over, setOver] = useState<string | null>(null)
  const [fold, setFold] = useState<Fold | null>(null)
  const heights = useRef(new Map<string, number>())
  const pointer = useRef({ x: -1, y: -1 })
  const settledFor = useRef<string | null | undefined>(null)
  const timer = useRef(0)
  const next = useRef<{ row: string; y: number; before: Map<string, number> } | null>(null)
  const ownScroll = useRef(-1) // Where it was last put from here, which is not the reader who scrolls.
  const origin = useRef<number | null>(null) // Where the page was before anything was folded, unless the reader has scrolled since.
  const known = useRef({ entries, fold })
  known.current = { entries, fold }

  const rowsShown = () => [...page.current!.querySelectorAll<HTMLElement>("[data-row]")]
  const settle = (ticket: string | null) => {
    const { entries, fold } = known.current
    settledFor.current = ticket
    if (!page.current || (ticket === null && fold === null)) return
    const shown = rowsShown()
    const tops = new Map(shown.map((each) => { const { top, height } = each.getBoundingClientRect(); heights.current.set(each.dataset.row!, height); return [each.dataset.row!, top] }))
    const { x, y } = pointer.current
    const view = scroller(page.current).getBoundingClientRect()
    const under = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-row]")
    const nearest = under && page.current.contains(under) ? under.dataset.row! : [...tops].sort((a, b) => Math.abs(a[1] - y) - Math.abs(b[1] - y))[0]?.[0]
    if (nearest === undefined) return
    const go = (to: Fold | null, row: string, at: number) => { if (to === null && fold === null) return; if (fold === null) origin.current = scroller(page.current).scrollTop; next.current = { row, y: at, before: tops }; pause(); setFold(to) }
    const stay = tops.get(nearest)!
    if (ticket === null) return go(null, nearest, stay)
    const height = (index: number) => heights.current.get(entries[index]!.id) ?? 32
    const sum = (indexes: number[]) => indexes.reduce((all, index) => all + height(index), 0)
    const own = entries.flatMap((each, index) => (each.ticket === ticket ? [index] : []))
    const anchor = entries.findIndex(({ id }) => id === nearest)
    if (own.length === 0 || anchor < 0) return
    const between = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, index) => from + index)
    const above = between(Math.min(own[0]!, anchor), anchor)
    const below = between(anchor, Math.max(own.at(-1)!, anchor) + 1)
    const others = (of: number[]) => of.filter((index) => index !== anchor && entries[index]!.ticket !== ticket)
    const up = hideFrom(others(above), height, sum(above) - (stay - view.top - EDGE))
    const down = hideFrom(others(below), height, sum(below) - (view.bottom - EDGE - stay))
    const folded = (indexes: number[]): Fold | null => (indexes.length ? { ticket, hidden: new Set(indexes.map((index) => entries[index]!.id)) } : null)
    if (!up.fits || !down.fits) {
      // With nothing but its own rows and dots in it, the pointer is on this ticket wherever that stands, so it can move to where all of it fits.
      const all = between(own[0]!, own.at(-1)! + 1).filter((index) => entries[index]!.ticket !== ticket)
      const size = sum(own) + runsOf(all).length * FOLDED
      if (size <= view.height - 2 * EDGE) {
        const lowest = Math.min(view.bottom - EDGE - size, y - 4), highest = Math.max(view.top + EDGE, y - size + 4)
        const row = entries[own[0]!]!.id
        const before = own.filter((index) => index < anchor)
        const wished = stay - sum(before) - runsOf(all.filter((index) => index < anchor)).length * FOLDED
        return go(folded(all), row, Math.max(highest, Math.min(lowest, wished)))
      }
    }
    go(folded([...up.hidden, ...down.hidden]), nearest, stay)
  }
  const latest = useRef(settle)
  latest.current = settle

  useLayoutEffect(() => {
    const own = page.current, to = next.current
    if (!own || !to) return
    next.current = null
    const scrolls = scroller(own)
    own.style.paddingTop = own.style.paddingBottom = ""
    const row = own.querySelector<HTMLElement>(`[data-row="${CSS.escape(to.row)}"]`)
    if (row) {
      let top = scrolls.scrollTop + row.getBoundingClientRect().top - to.y
      if (known.current.fold) {
        // Where the page is too short to hold it there, it gets room for as long.
        if (top < 0) { own.style.paddingTop = `${-top}px`; top = 0 }
        const missing = top - (scrolls.scrollHeight - scrolls.clientHeight)
        if (missing > 0) own.style.paddingBottom = `${missing}px`
      }
      else { top = origin.current ?? top; origin.current = null }
      scrolls.scrollTop = top
      ownScroll.current = scrolls.scrollTop
    }
    if (known.current.fold === null) resume()
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
    for (const each of rowsShown()) {
      const now = each.getBoundingClientRect().top, was = to.before.get(each.dataset.row!)
      if (now > innerHeight || now < -100) continue
      if (was === undefined) each.animate([{ opacity: 0 }, { opacity: 1 }], 160)
      else if (Math.abs(was - now) > 1) each.animate([{ transform: `translateY(${was - now}px)` }, { transform: "none" }], { duration: 160, easing: "ease-out" })
    }
  }, [fold]) // eslint-disable-line

  useLayoutEffect(() => {
    const own = page.current
    if (!own || !on) return
    const scrolls = scroller(own)
    const point = (ticket: string | null) => {
      setOver(ticket)
      clearTimeout(timer.current)
      if (ticket !== settledFor.current) timer.current = window.setTimeout(() => latest.current(ticket), REST_MS)
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return
      const moved = event.clientX !== pointer.current.x || event.clientY !== pointer.current.y
      pointer.current = { x: event.clientX, y: event.clientY }
      if (!moved) return // The page moved under it.
      point((event.target as Element).closest<HTMLElement>("[data-of]")?.dataset.of ?? null)
    }
    const leave = () => point(null)
    const scrolled = () => { if (Math.abs(scrolls.scrollTop - ownScroll.current) > 2) { settledFor.current = undefined; origin.current = null } }
    own.addEventListener("pointermove", move)
    own.addEventListener("pointerleave", leave)
    scrolls.addEventListener("scroll", scrolled, { passive: true })
    return () => { clearTimeout(timer.current); own.removeEventListener("pointermove", move); own.removeEventListener("pointerleave", leave); scrolls.removeEventListener("scroll", scrolled) }
  }, [page, on])
  return { over, fold }
}
