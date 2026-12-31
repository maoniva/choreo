import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { flushSync } from "react-dom"
import type { Tab } from "./route"

const NEAR = 60
// What scrolls the page: the page itself, and in the iPhone app a part of it, for which see style.css.
export const innerScroller = () => document.querySelector<HTMLElement>("[data-inner] [data-slot=page-scroll]")
// A panel of the dock scrolls by itself, so what is in one says so with `of`.
export const scroller = (of?: Element | null) => of?.closest<HTMLElement>("[data-scrolls]") ?? innerScroller() ?? document.documentElement

const heightOf = (all: HTMLElement) => (all === document.documentElement ? window.innerHeight : all.clientHeight)

// Where each scroller was when it was last looked at, or put by us. Another place in a page that is as long as before is the reader's doing.
type Spot = { top: number; length: number; atFoot: boolean }
const spots = new WeakMap<HTMLElement, Spot>()
const spotOf = (all: HTMLElement): Spot => {
  const last = Math.max(0, all.scrollHeight - heightOf(all))
  const top = Math.max(0, Math.min(all.scrollTop, last)) // Safari counts on where it bounces.
  return { top, length: all.scrollHeight, atFoot: last - top < 2 }
}
const put = (all: HTMLElement, top: number) => { all.scrollTo({ top, behavior: "instant" }); spots.set(all, spotOf(all)) }
const isMovedByReader = (all: HTMLElement) => {
  const [before, now] = [spots.get(all), spotOf(all)]
  spots.set(all, now)
  // At the foot it also moves as Safari's bar comes and goes.
  return before !== undefined && now.length === before.length && Math.abs(now.top - before.top) > 1 && !(now.atFoot && before.atFoot)
}

const GLIDE_MS = 350
let gliding = 0
// Scrolls there smoothly, each step ours: WebKit's own way leaves something behind in an inner scroller that undoes the next jump, and could not
// be told from the reader's. A finger, a wheel or a jump stops it.
export function glide(to: number, of?: Element | null) {
  cancelAnimationFrame(gliding)
  const all = scroller(of)
  const from = all.scrollTop
  const way = Math.max(0, Math.min(to, all.scrollHeight - heightOf(all))) - from
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return put(all, from + way)
  const start = performance.now()
  const step = () => {
    const part = Math.min(1, (performance.now() - start) / GLIDE_MS)
    put(all, from + way * (1 - (1 - part) ** 3))
    if (part < 1) gliding = requestAnimationFrame(step)
  }
  for (const stops of ["touchstart", "wheel"]) all.addEventListener(stops, () => cancelAnimationFrame(gliding), { passive: true, once: true })
  step()
}
const jump = (to: number, of?: Element | null) => { cancelAnimationFrame(gliding); put(scroller(of), to) }
const foot = (of: Element | null) => scroller(of).scrollHeight

// Opens a page, or a part that scrolls by itself, at its foot, and stays there as it grows until the reader scrolls up.
export function useStaysAtFoot() {
  const page = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<HTMLElement | null>(null) // What floats over the foot (`Foot`).
  const [atFoot, setAtFoot] = useState(true)
  const stays = useRef(true)
  useLayoutEffect(() => {
    const own = page.current!.closest<HTMLElement>("[data-scrolls]")
    // Of the page as a whole not how high it shows, which Safari's bar changes as the reader scrolls.
    const sizeOf = () => { const all = scroller(page.current); return all === document.documentElement ? `${all.scrollHeight}` : `${all.scrollHeight} ${all.clientHeight}` }
    let size = "" // As it was last put at its foot or looked at.
    const toEnd = () => { size = sizeOf(); jump(foot(page.current), page.current) }
    const look = () => {
      const all = scroller(page.current)
      if (heightOf(all) === 0) return // Hidden.
      // It can scroll by itself as its size changes, or have been put at its foot before that, and is told of it before `grown` is. That is not
      // the reader who scrolls up.
      if (stays.current && sizeOf() !== size) return toEnd()
      size = sizeOf()
      stays.current = all.scrollHeight - all.scrollTop - heightOf(all) < NEAR
      setAtFoot(stays.current)
    }
    const grown = new ResizeObserver(() => { if (stays.current) toEnd(); else look() })
    grown.observe(page.current!)
    // Made lower, a panel shows less of what was at its foot, and one that was moved or hidden is put back at where it was then.
    const putBack = () => { if (stays.current) toEnd() }
    const open = () => { stays.current = true; setAtFoot(true); toEnd() }
    if (own) grown.observe(own)
    own?.addEventListener("putback", putBack)
    own?.addEventListener("opened", open)
    document.addEventListener("scroll", look, { passive: true, capture: true })
    return () => { grown.disconnect(); own?.removeEventListener("putback", putBack); own?.removeEventListener("opened", open); document.removeEventListener("scroll", look, { capture: true }) }
  }, [])
  // What scrolls leaves room for what floats over it, from the start, or the foot is not yet there to go to.
  useLayoutEffect(() => {
    if (!box) return
    const leaveRoom = () => page.current!.style.setProperty("--foot", `${box.offsetHeight}px`)
    leaveRoom()
    // In the next frame, or the page would grow while sizes are being told of, which WebKit calls an error.
    let frame = 0
    const footed = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(leaveRoom) })
    footed.observe(box)
    return () => { footed.disconnect(); cancelAnimationFrame(frame) }
  }, [box])
  const toFoot = useCallback(() => { stays.current = true; glide(foot(page.current), page.current) }, [])
  // What the reader opens stays in its place.
  const holds = useCallback((event: { target: EventTarget }) => { if ((event.target as Element).closest("button")) stays.current = false }, [])
  return { page, box: setBox, atFoot, toFoot, holds }
}

// Whether something is at least this wide. The sidebar changes that as much as the window does.
export function useFits(of: RefObject<HTMLElement | null>, width: number) {
  const [fits, setFits] = useState(false)
  useLayoutEffect(() => {
    const look = () => setFits(of.current!.clientWidth >= width)
    look()
    const resized = new ResizeObserver(look)
    resized.observe(of.current!)
    return () => resized.disconnect()
  }, [of, width])
  return fits
}

// The tabs that open where the newest is.
export const OPENS_AT_FOOT: readonly Tab[] = ["chat", "thread"]
const isAtFoot = (tab: Tab) => OPENS_AT_FOOT.includes(tab)

// The top part of a page whose tabs are in one row. It shows as the page opens, and scrolls away up to the row, which stays. In a chat or a thread,
// which open at their foot, it is `pinned` above them until the reader scrolls, and so it is on any tab after a press on the header. Going to
// another tab leaves it as the reader has it, shown or hidden. With `stays` it is pinned on all tabs but those.
export function useTopPart(tab: Tab, stays: boolean, setSmall: (to: boolean) => void) {
  const page = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const [pin, setPin] = useState({ on: isAtFoot(tab), slides: false })
  // Short content then fills the screen, or there would be nothing to scroll and the top part would come back.
  const [fills, setFills] = useState(false)
  const pinned = pin.on || (stays && !isAtFoot(tab))
  const next = useRef<number | null>(null)
  const last = useRef<Tab | null>(null)
  useLayoutEffect(() => {
    if (last.current === tab) return
    const to = last.current === null ? 0 : (next.current ?? Math.min(scroller().scrollTop, top.current!.offsetHeight))
    // By an address, and not by a press on the tab.
    if (last.current !== null && next.current === null) setPin({ on: isAtFoot(tab) && to < top.current!.offsetHeight, slides: false })
    last.current = tab
    next.current = null
    if (!isAtFoot(tab)) jump(to)
  }, [tab])
  const press = (pressed: Tab) => {
    const height = top.current!.offsetHeight
    const scrolled = pinned ? 0 : Math.min(scroller().scrollTop, height)
    const isHidden = scrolled >= height
    flushSync(() => { setPin({ on: isAtFoot(pressed) && !isHidden, slides: false }); setFills(scrolled > 0) })
    if (pressed !== tab) next.current = scrolled
    else if (isHidden || isAtFoot(tab)) glide(isAtFoot(tab) ? foot(null) : height)
  }
  // What sticks at the top, for what sticks below it, as the toolbar of the notes does.
  useLayoutEffect(() => {
    const measure = () => {
      page.current!.style.setProperty("--top-part", `${top.current!.offsetHeight}px`)
      page.current!.style.setProperty("--stuck", `${tabs.current!.offsetHeight + (pinned ? top.current!.offsetHeight : 0)}px`)
    }
    const resized = new ResizeObserver(measure)
    for (const each of [tabs, top]) resized.observe(each.current!)
    measure()
    return () => resized.disconnect()
  }, [pinned])
  useEffect(() => {
    const header = document.querySelector<HTMLElement>("[data-slot=page-header]")!
    let isAway = false
    // It can be scrolled away to the pixel, and what only touches the edge would still count as seen: hence one more.
    const above = (innerScroller() ? 0 : header.offsetHeight) + 1
    const seen = new IntersectionObserver(([entry]) => { isAway = !entry!.isIntersecting; setSmall(isAway) }, { root: innerScroller(), rootMargin: `-${above}px 0px 0px 0px` })
    seen.observe(top.current!)
    const look = () => { if (isMovedByReader(scroller())) setPin((pin) => (pin.on ? { on: false, slides: true } : pin)) }
    const show = ({ target }: Event) => { if (isAway && !(target as Element).closest("a, button:not([data-shows-top])")) setPin({ on: true, slides: true }) }
    document.addEventListener("scroll", look, { passive: true, capture: true })
    header.addEventListener("click", show)
    return () => { seen.disconnect(); document.removeEventListener("scroll", look, { capture: true }); header.removeEventListener("click", show) }
  }, [setSmall])
  return { page, top, tabs, fills, pinned, slides: pin.slides, press }
}
