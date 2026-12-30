import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { flushSync } from "react-dom"
import { useIsMobile } from "@/hooks/use-mobile"

const NEAR = 60
const scrollToFoot = (behavior: ScrollBehavior) => window.scrollTo({ top: document.documentElement.scrollHeight, behavior })

// Opens a page at its foot, and stays there as the page grows until the reader scrolls up.
export function useStaysAtFoot() {
  const page = useRef<HTMLDivElement>(null)
  const [atFoot, setAtFoot] = useState(true)
  const stays = useRef(true)
  useLayoutEffect(() => {
    const look = () => {
      stays.current = document.documentElement.scrollHeight - window.scrollY - window.innerHeight < NEAR
      setAtFoot(stays.current)
    }
    const grown = new ResizeObserver(() => { if (stays.current) scrollToFoot("instant"); else look() })
    grown.observe(page.current!)
    window.addEventListener("scroll", look, { passive: true })
    return () => { grown.disconnect(); window.removeEventListener("scroll", look) }
  }, [])
  const toFoot = useCallback(() => { stays.current = true; scrollToFoot("smooth") }, [])
  return { page, atFoot, toFoot }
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

const SLIDE = { duration: 280, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }

// What a press on a tab does to the summary above the tabs. On a phone it slides away: the page jumps to where it ends up,
// and what is on screen starts from where it was, so it looks the same however far that is. On a wider screen it stays as the
// reader left it, shown or hidden. A chat ends up at its foot, so there a summary that shows is pinned above it. Where there is
// room for the board it `stays`, pinned on every tab.
export function useSummary(summary: RefObject<HTMLElement | null>, tabs: RefObject<HTMLElement | null>, tab: string, stays: boolean) {
  const mobile = useIsMobile()
  const [hidden, setHidden] = useState(false)
  // Short content then fills the screen, or there would be nothing to scroll and the summary would come back.
  const [fills, setFills] = useState(false)
  const pinned = stays || (!mobile && tab === "messages" && !hidden)
  const next = useRef<{ slidesFrom: number | null; to: number } | null>(null)
  const topOf = (of: RefObject<HTMLElement | null>) => of.current!.getBoundingClientRect().top
  const go = (to: number, shown: string, behavior: ScrollBehavior = "instant") =>
    window.scrollTo({ top: shown === "messages" ? document.documentElement.scrollHeight : to, behavior })
  const slide = useCallback((from: number, shown: string) => {
    const height = summary.current!.offsetHeight
    go(height, shown)
    const moved = from - topOf(tabs)
    if (moved <= 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const away = from - height - topOf(summary)
    summary.current!.animate([{ translate: `0 ${away}px` }, { translate: `0 ${away - moved}px` }], SLIDE)
    const content = [{ translate: `0 ${moved}px` }, { translate: "0 0" }]
    tabs.current!.animate(content, SLIDE)
    // What a chat shows at its foot is already in its place.
    if (shown !== "messages") document.querySelector(`[data-panel=${shown}]`)?.animate(content, SLIDE)
  }, [summary, tabs])
  useLayoutEffect(() => {
    const { slidesFrom = null, to = Math.min(window.scrollY, summary.current!.offsetHeight) } = next.current ?? {}
    next.current = null
    if (slidesFrom !== null) slide(slidesFrom, tab)
    else if (tab !== "messages") go(to, tab)
  }, [tab, slide, summary])
  const press = (pressed: string) => {
    const from = topOf(tabs)
    const height = summary.current!.offsetHeight
    const scrolled = pinned ? 0 : Math.min(window.scrollY, height)
    const isHidden = scrolled >= height
    flushSync(() => { setHidden(isHidden); setFills(mobile || scrolled > 0) })
    if (pressed !== tab) next.current = { slidesFrom: mobile ? from : null, to: scrolled }
    else if (mobile && !isHidden) slide(from, tab)
    else if (isHidden || tab === "messages") go(height, tab, "smooth")
  }
  return { fills, pinned, press }
}
