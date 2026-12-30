import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { flushSync } from "react-dom"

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

const SLIDE = { duration: 280, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }

// Slides the summary above a page's tabs away whenever one of them is pressed. The page jumps to where it ends up, and what
// is on screen starts from where it was, so it looks the same however far that is. A chat ends up at its foot.
export function useFoldsAway(summary: RefObject<HTMLElement | null>, tabs: RefObject<HTMLElement | null>, tab: string) {
  // Short content fills the screen from the first press on, or there would be nothing to scroll.
  const [fills, setFills] = useState(false)
  const from = useRef<number | null>(null)
  const topOf = (of: RefObject<HTMLElement | null>) => of.current!.getBoundingClientRect().top
  const fold = useCallback((before: number, shown: string) => {
    const height = summary.current!.offsetHeight
    const summaryBefore = before - height
    window.scrollTo({ top: shown === "messages" ? document.documentElement.scrollHeight : height, behavior: "instant" })
    const moved = before - topOf(tabs)
    if (moved <= 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const away = summaryBefore - topOf(summary)
    summary.current!.animate([{ translate: `0 ${away}px` }, { translate: `0 ${away - moved}px` }], SLIDE)
    tabs.current!.animate([{ translate: `0 ${moved}px` }, { translate: "0 0" }], SLIDE)
    // What a chat shows at its foot is already in its place.
    if (shown !== "messages") tabs.current!.parentElement!.querySelector(`[data-panel=${shown}]`)?.animate([{ translate: `0 ${moved}px` }, { translate: "0 0" }], SLIDE)
  }, [summary, tabs])
  useLayoutEffect(() => {
    if (from.current !== null) fold(from.current, tab)
    else if (tab !== "messages") window.scrollTo({ top: Math.min(window.scrollY, summary.current!.offsetHeight), behavior: "instant" })
    from.current = null
  }, [tab, fold, summary])
  const press = (pressed: string) => {
    const before = topOf(tabs)
    flushSync(() => setFills(true))
    if (pressed !== tab) from.current = before
    else if (window.scrollY < summary.current!.offsetHeight) fold(before, tab)
    else window.scrollTo({ top: tab === "messages" ? document.documentElement.scrollHeight : summary.current!.offsetHeight, behavior: "smooth" })
  }
  return { fills, press }
}
