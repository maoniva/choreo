import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { flushSync } from "react-dom"

const NEAR = 60
// What scrolls the page: the page itself, and in the iPhone app a part of it, for which see style.css.
export const innerScroller = () => document.querySelector<HTMLElement>("[data-inner] [data-slot=page-scroll]")
export const scroller = () => innerScroller() ?? document.documentElement

const GLIDE_MS = 350
let gliding = 0
// Scrolls there smoothly. In an inner scroller WebKit's own way leaves something behind that undoes the next jump, so there
// each step is ours. A finger, or a jump, stops it.
export function glide(to: number) {
  cancelAnimationFrame(gliding)
  const inner = innerScroller()
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  if (!inner) return document.documentElement.scrollTo({ top: to, behavior: still ? "instant" : "smooth" })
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
const jump = (to: number) => { cancelAnimationFrame(gliding); scroller().scrollTo({ top: to, behavior: "instant" }) }
const foot = () => scroller().scrollHeight

// Opens a page at its foot, and stays there as the page grows until the reader scrolls up.
export function useStaysAtFoot() {
  const page = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [atFoot, setAtFoot] = useState(true)
  const stays = useRef(true)
  useLayoutEffect(() => {
    const look = () => {
      const inner = innerScroller()
      stays.current = scroller().scrollHeight - scroller().scrollTop - (inner?.clientHeight ?? window.innerHeight) < NEAR
      setAtFoot(stays.current)
    }
    const grown = new ResizeObserver(() => { if (stays.current) jump(foot()); else look() })
    grown.observe(page.current!)
    // The foot floats over an inner scroller, which has to leave room for it from the start, or the foot is not yet there to go to.
    const leaveRoom = () => page.current!.style.setProperty("--foot", `${box.current!.offsetHeight}px`)
    leaveRoom()
    const footed = new ResizeObserver(leaveRoom)
    footed.observe(box.current!)
    document.addEventListener("scroll", look, { passive: true, capture: true })
    return () => { grown.disconnect(); footed.disconnect(); document.removeEventListener("scroll", look, { capture: true }) }
  }, [])
  const toFoot = useCallback(() => { stays.current = true; glide(foot()) }, [])
  return { page, box, atFoot, toFoot }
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

// What a press on a tab does to the summary above the tabs: it stays as the reader left it, shown or hidden. A chat ends up at
// its foot, so there a summary that shows is pinned above it. Where there is room for the board it `stays`, pinned on every tab.
export function useSummary(summary: RefObject<HTMLElement | null>, tab: string, stays: boolean) {
  const [hidden, setHidden] = useState(false)
  // Short content then fills the screen, or there would be nothing to scroll and the summary would come back.
  const [fills, setFills] = useState(false)
  const pinned = stays || (tab === "chat" && !hidden)
  const next = useRef<number | null>(null)
  useLayoutEffect(() => {
    const to = next.current ?? Math.min(scroller().scrollTop, summary.current!.offsetHeight)
    next.current = null
    if (tab !== "chat") jump(to)
  }, [tab, summary])
  const press = (pressed: string) => {
    const height = summary.current!.offsetHeight
    const scrolled = pinned ? 0 : Math.min(scroller().scrollTop, height)
    const isHidden = scrolled >= height
    flushSync(() => { setHidden(isHidden); setFills(scrolled > 0) })
    if (pressed !== tab) next.current = scrolled
    else if (isHidden || tab === "chat") glide(tab === "chat" ? foot() : height)
  }
  return { fills, pinned, press }
}
