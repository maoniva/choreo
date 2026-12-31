import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { flushSync } from "react-dom"
import type { Tab } from "./route"

const NEAR = 60
// What scrolls the page: the page itself, and in the iPhone app a part of it, for which see style.css.
export const innerScroller = () => document.querySelector<HTMLElement>("[data-inner] [data-slot=page-scroll]")
// A panel of the dock scrolls by itself, so what is in one says so with `of`.
export const scroller = (of?: Element | null) => of?.closest<HTMLElement>("[data-scrolls]") ?? innerScroller() ?? document.documentElement

const GLIDE_MS = 350
let gliding = 0
// Scrolls there smoothly. In an inner scroller WebKit's own way leaves something behind that undoes the next jump, so there
// each step is ours. A finger, or a jump, stops it.
export function glide(to: number, of?: Element | null) {
  cancelAnimationFrame(gliding)
  const inner = scroller(of)
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  if (inner !== innerScroller()) return inner.scrollTo({ top: to, behavior: still ? "instant" : "smooth" })
  const from = inner.scrollTop
  const way = Math.max(0, Math.min(to, inner.scrollHeight - inner.clientHeight)) - from
  if (still) return void (inner.scrollTop = from + way)
  const start = performance.now()
  const step = () => {
    const part = Math.min(1, (performance.now() - start) / GLIDE_MS)
    inner.scrollTop = from + way * (1 - (1 - part) ** 3)
    if (part < 1) gliding = requestAnimationFrame(step)
  }
  inner.addEventListener("touchstart", () => cancelAnimationFrame(gliding), { passive: true, once: true })
  step()
}
const jump = (to: number, of?: Element | null) => { cancelAnimationFrame(gliding); scroller(of).scrollTo({ top: to, behavior: "instant" }) }
const foot = (of: Element | null) => scroller(of).scrollHeight

// Opens a page at its foot, and stays there as the page grows until the reader scrolls up.
export function useStaysAtFoot() {
  const page = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [atFoot, setAtFoot] = useState(true)
  const stays = useRef(true)
  useLayoutEffect(() => {
    const panel = page.current!.closest("[data-scrolls]")
    const sizeOf = () => panel && `${panel.scrollHeight} ${panel.clientHeight}`
    let size: string | null = panel && "" // Until `grown` first hears of it.
    const look = () => {
      // As a panel is resized it scrolls by itself, before `grown` hears of it. That is not the reader who scrolls up.
      if (stays.current && sizeOf() !== size) return
      const all = scroller(page.current)
      const height = all === document.documentElement ? window.innerHeight : all.clientHeight
      if (height === 0) return // Hidden.
      stays.current = all.scrollHeight - all.scrollTop - height < NEAR
      setAtFoot(stays.current)
    }
    const grown = new ResizeObserver(() => { size = sizeOf(); if (stays.current) jump(foot(page.current), page.current); else look() })
    grown.observe(page.current!)
    // Made lower, a panel shows less of what was at its foot, and one that was moved or hidden is put back at where it was then.
    const putBack = () => { if (stays.current) jump(foot(page.current), page.current) }
    if (panel) grown.observe(panel)
    panel?.addEventListener("putback", putBack)
    // The foot floats over an inner scroller, which has to leave room for it from the start, or the foot is not yet there to go to.
    const leaveRoom = () => page.current!.style.setProperty("--foot", `${box.current!.offsetHeight}px`)
    leaveRoom()
    const footed = new ResizeObserver(leaveRoom)
    footed.observe(box.current!)
    document.addEventListener("scroll", look, { passive: true, capture: true })
    return () => { grown.disconnect(); footed.disconnect(); panel?.removeEventListener("putback", putBack); document.removeEventListener("scroll", look, { capture: true }) }
  }, [])
  const toFoot = useCallback(() => { stays.current = true; glide(foot(page.current), page.current) }, [])
  // What the reader opens stays in its place.
  const holds = useCallback((event: { target: EventTarget }) => { if ((event.target as Element).closest("button")) stays.current = false }, [])
  return { page, box, atFoot, toFoot, holds }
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

// Says when the top part of a page is scrolled away, up to what sticks above the tabs below it.
export function useScrolledAway(top: RefObject<HTMLElement | null>, tabs: RefObject<HTMLElement | null>, say: (isAway: boolean) => void) {
  useEffect(() => {
    // It can be scrolled away to the pixel, and what only touches the edge would still count as seen: hence one more.
    const above = parseFloat(getComputedStyle(tabs.current!).top) + 1
    const seen = new IntersectionObserver(([entry]) => say(!entry!.isIntersecting), { root: innerScroller(), rootMargin: `-${above}px 0px 0px 0px` })
    seen.observe(top.current!)
    return () => seen.disconnect()
  }, [top, tabs, say])
}

// The tabs that open where the newest is.
export const OPENS_AT_FOOT: readonly Tab[] = ["chat", "thread"]

// What a press on a tab does to the summary above the tabs: it stays as the reader left it, shown or hidden. A chat or a thread ends up at
// its foot, so there a summary that shows is pinned above it. Where there is room for the board it `stays`, pinned on every tab.
export function useSummary(summary: RefObject<HTMLElement | null>, tab: Tab, stays: boolean) {
  const atFoot = OPENS_AT_FOOT.includes(tab)
  const [hidden, setHidden] = useState(false)
  // Short content then fills the screen, or there would be nothing to scroll and the summary would come back.
  const [fills, setFills] = useState(false)
  const pinned = stays || (atFoot && !hidden)
  const next = useRef<number | null>(null)
  useLayoutEffect(() => {
    const to = next.current ?? Math.min(scroller().scrollTop, summary.current!.offsetHeight)
    next.current = null
    if (!atFoot) jump(to)
  }, [tab, atFoot, summary])
  const press = (pressed: Tab) => {
    const height = summary.current!.offsetHeight
    const scrolled = pinned ? 0 : Math.min(scroller().scrollTop, height)
    const isHidden = scrolled >= height
    flushSync(() => { setHidden(isHidden); setFills(scrolled > 0) })
    if (pressed !== tab) next.current = scrolled
    else if (isHidden || atFoot) glide(atFoot ? foot(null) : height)
  }
  return { fills, pinned, press }
}
