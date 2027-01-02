import { Component, createElement, createRef, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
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
export const put = (all: HTMLElement, top: number) => { all.scrollTo({ top, behavior: "instant" }); spots.set(all, spotOf(all)) }
// Whether it is still where we last put it, so that a scroll that says so is not the reader's.
export const isWherePut = (all: HTMLElement) => { const spot = spots.get(all); return spot !== undefined && Math.abs(spotOf(all).top - spot.top) <= 1 }
const isMovedByReader = (all: HTMLElement) => {
  const [before, now] = [spots.get(all), spotOf(all)]
  spots.set(all, now)
  // At the foot it also moves as Safari's bar comes and goes.
  return before !== undefined && now.length === before.length && Math.abs(now.top - before.top) > 1 && !(now.atFoot && before.atFoot)
}

const GLIDE_MS = 350
const glides = new WeakMap<HTMLElement, () => void>() // What stops the one that goes on in a scroller.
const stopGlide = (all: HTMLElement) => glides.get(all)?.()
// Scrolls there smoothly, each step ours: WebKit's own way leaves something behind in an inner scroller that undoes the next jump, and could not
// be told from the reader's. A finger, a wheel or a jump stops it. `ended` is called once, however it ends, with whether it arrived.
export function glide(to: number, of?: Element | null, ended?: (arrived: boolean) => void) {
  const all = scroller(of)
  stopGlide(all)
  const from = all.scrollTop
  const way = Math.max(0, Math.min(to, all.scrollHeight - heightOf(all))) - from
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { put(all, from + way); return ended?.(true) }
  const start = performance.now()
  let frame = 0
  const end = (arrived: boolean) => {
    cancelAnimationFrame(frame)
    glides.delete(all)
    for (const each of STOPS) all.removeEventListener(each, stop)
    ended?.(arrived)
  }
  const stop = () => end(false)
  glides.set(all, stop)
  for (const each of STOPS) all.addEventListener(each, stop, { passive: true })
  const step = () => {
    const part = Math.min(1, (performance.now() - start) / GLIDE_MS)
    put(all, from + way * (1 - (1 - part) ** 3))
    if (part < 1) frame = requestAnimationFrame(step); else end(true)
  }
  step()
}
const STOPS = ["touchstart", "wheel"]
const jump = (to: number, of?: Element | null) => { const all = scroller(of); put(all, to); stopGlide(all) }
const foot = (of: Element | null) => scroller(of).scrollHeight
const isNearFoot = (all: HTMLElement) => all.scrollHeight - all.scrollTop - heightOf(all) < NEAR

// Whether a wheel over `target`, which is in `box`, is for something that scrolls in there.
const isForInside = (target: Element, box: Element, by: number) => {
  for (let each: Element | null = target; each && each !== box; each = each.parentElement) {
    const { overflowY, overscrollBehaviorY } = getComputedStyle(each)
    const last = each.scrollHeight - each.clientHeight
    if (last < 1 || !/auto|scroll/.test(overflowY)) continue
    if (overscrollBehaviorY !== "auto" || (by < 0 ? each.scrollTop > 0 : each.scrollTop < last - 1)) return true
  }
  return false
}
const ONE_MOVEMENT_MS = 150 // Wheel events that are closer than this are of one movement.
const LINE = 16 // How far a wheel goes that counts in lines.

// Has the chat, the timeline or the thread that is in the scroller of `of` go to its newest, as a press on its open tab does.
export const goToNewest = (of?: Element | null) => scroller(of).dispatchEvent(new Event("tonewest"))

// Opens a page, or a part that scrolls by itself, at its foot, and stays there as it grows until the reader scrolls up.
export function useStaysAtFoot() {
  const page = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<HTMLElement | null>(null) // What floats over the foot (`Foot`).
  const [atFoot, setAtFoot] = useState(true)
  const stays = useRef(true)
  const goesToFoot = useRef(false) // Its glide goes on, whose own scrolls say nothing of the reader.
  const held = useRef<(() => void) | null>(null) // Something else holds the page (`holdsFor`), and this is how it goes to the foot from there.
  const toFoot = useCallback(() => {
    if (held.current) return held.current()
    const all = scroller(page.current)
    stopGlide(all)
    stays.current = goesToFoot.current = true
    glide(all.scrollHeight, page.current, (arrived) => {
      goesToFoot.current = false
      if (arrived) put(all, all.scrollHeight) // It can have grown just now.
      stays.current = isNearFoot(all)
      setAtFoot(stays.current)
    })
  }, [])
  useLayoutEffect(() => {
    const own = page.current!.closest<HTMLElement>("[data-scrolls]")
    // Of the page as a whole not how high it shows, which Safari's bar changes as the reader scrolls.
    const sizeOf = () => { const all = scroller(page.current); return all === document.documentElement ? `${all.scrollHeight}` : `${all.scrollHeight} ${all.clientHeight}` }
    let size = "" // As it was last put at its foot or looked at.
    const toEnd = () => { size = sizeOf(); jump(foot(page.current), page.current) }
    const look = () => {
      const all = scroller(page.current)
      if (heightOf(all) === 0) return // Hidden.
      if (held.current) return setAtFoot(isNearFoot(all))
      // It can scroll by itself as its size changes, or have been put at its foot before that, and is told of it before `grown` is. That is not
      // the reader who scrolls up.
      if (stays.current && sizeOf() !== size) return toEnd()
      if (goesToFoot.current) return
      take(all)
    }
    const take = (all: HTMLElement) => { size = sizeOf(); stays.current = isNearFoot(all); setAtFoot(stays.current) }
    // The keyboard of the iPhone app has moved the page to where it is to be, also where that is no longer the foot.
    const placed = () => { if (!held.current) take(scroller(page.current)) }
    const grown = new ResizeObserver(() => { if (stays.current) toEnd(); else look() })
    grown.observe(page.current!)
    // Made lower, a panel shows less of what was at its foot, and one that was moved or hidden is put back at where it was then.
    const putBack = () => { if (stays.current) toEnd() }
    const open = () => { if (held.current) return held.current(); stays.current = true; setAtFoot(true); toEnd() }
    if (own) for (const each of [own, ...own.children]) grown.observe(each) // What is above it there grows too.
    own?.addEventListener("putback", putBack)
    own?.addEventListener("opened", open)
    document.addEventListener("scroll", look, { passive: true, capture: true })
    document.addEventListener("placed", placed)
    const all = scroller(page.current)
    all.addEventListener("tonewest", toFoot)
    return () => { grown.disconnect(); document.removeEventListener("placed", placed); all.removeEventListener("tonewest", toFoot); own?.removeEventListener("putback", putBack); own?.removeEventListener("opened", open); document.removeEventListener("scroll", look, { capture: true }) }
  }, [toFoot])
  // What scrolls leaves room for what floats over it, from the start, or the foot is not yet there to go to.
  useLayoutEffect(() => {
    if (!box) return
    const leaveRoom = () => page.current!.style.setProperty("--foot", `${box.offsetHeight}px`)
    leaveRoom()
    // In the next frame, or the page would grow while sizes are being told of, which WebKit calls an error.
    let frame = 0
    const footed = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(leaveRoom) })
    footed.observe(box)
    // Chromium scrolls what is behind the box by itself, and WebKit only the page as a whole.
    let inside = -Infinity // When a wheel last was for something in the box, with which the rest of that movement stays.
    const wheel = (event: WheelEvent) => {
      const all = scroller(page.current)
      const { deltaX, deltaY, deltaMode, ctrlKey, target } = event
      if (all === document.documentElement || ctrlKey || Math.abs(deltaX) > Math.abs(deltaY)) return
      const isInside = isForInside(target as Element, box, deltaY)
      const goesOn = event.timeStamp - inside < ONE_MOVEMENT_MS
      if (isInside || goesOn) inside = event.timeStamp
      if (isInside) return
      event.preventDefault()
      if (goesOn) return
      stopGlide(all)
      all.scrollBy({ top: deltaY * [1, LINE, all.clientHeight][deltaMode]!, behavior: "instant" })
    }
    box.addEventListener("wheel", wheel, { passive: false })
    return () => { footed.disconnect(); cancelAnimationFrame(frame); box.removeEventListener("wheel", wheel) }
  }, [box])
  // What the reader opens stays in its place.
  const holds = useCallback((event: { target: EventTarget }) => {
    if (!(event.target as Element).closest("button")) return
    stopGlide(scroller(page.current))
    stays.current = false
  }, [])
  // The same for what opens at once. Where the page had room for it and is as long as before, nothing else tells that it is still at its foot.
  const holdsWhile = useCallback((change: () => void) => {
    const all = scroller(page.current)
    stopGlide(all)
    if (held.current) return flushSync(change)
    stays.current = false
    const before = all.scrollHeight
    flushSync(change)
    if (all.scrollHeight === before) setAtFoot(stays.current = isNearFoot(all))
  }, [])
  // Leaves the page to something else that holds it until `letGo`, and says whether it stayed at its foot. `back` is called where it is to go there meanwhile.
  const holdsFor = useCallback((back: () => void) => {
    stopGlide(scroller(page.current))
    const stayed = stays.current
    stays.current = false
    held.current = back
    return stayed
  }, [])
  const letGo = useCallback((toFoot: boolean) => {
    const all = scroller(page.current)
    held.current = null
    if (toFoot) put(all, all.scrollHeight)
    setAtFoot(stays.current = toFoot || isNearFoot(all))
  }, [])
  return { page, box: setBox, atFoot, toFoot, holds, holdsWhile, holdsFor, letGo, stays }
}
export type Staying = ReturnType<typeof useStaysAtFoot>

// Leaves what is read where it is as its rows (`data-row`) come and go above it, which Safari does not by itself. A class, since only that hears of a
// change before it is in the page. With a row that is `held`, by its `data-row`, it is that one which stays. While it `stays` at its foot that is left to `useStaysAtFoot`. What is around it turns off the browser's own way, with `overflow-anchor: none`.
type Seen = { row: Element; top: number }[]
export class KeepsPlace extends Component<{ stays: RefObject<boolean>; held?: RefObject<string | null>; children: ReactNode }, object, Seen> {
  #own = createRef<HTMLDivElement>()
  override getSnapshotBeforeUpdate(): Seen {
    if (this.props.stays.current) return []
    const held = this.props.held?.current
    const row = held ? this.#own.current!.querySelector(`[data-row="${CSS.escape(held)}"]`) : null
    if (row) return [{ row, top: row.getBoundingClientRect().top }]
    const all = scroller(this.#own.current)
    const start = all === document.documentElement ? 0 : all.getBoundingClientRect().top
    const end = start + heightOf(all)
    // The first ones are enough, and more than one, since a row can be gone in what is read next.
    const seen: Seen = []
    for (const row of this.#own.current!.querySelectorAll("[data-row]")) {
      const { top, bottom } = row.getBoundingClientRect()
      if (top >= end || seen.length === 10) break
      if (bottom > start) seen.push({ row, top })
    }
    return seen
  }
  override componentDidUpdate(_: unknown, __: unknown, seen: Seen) {
    const held = seen.find(({ row }) => row.isConnected)
    const moved = held ? held.row.getBoundingClientRect().top - held.top : 0
    const all = scroller(this.#own.current)
    if (moved !== 0) put(all, all.scrollTop + moved)
  }
  override render() { return createElement("div", { ref: this.#own }, this.props.children) }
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
export const OPENS_AT_FOOT: readonly Tab[] = ["chat", "timeline", "thread"]
const opensAtFoot = (tab: Tab) => OPENS_AT_FOOT.includes(tab)

// The top part of a page whose tabs are in one row. It shows as the page opens, and scrolls away up to the row, which stays. In a chat, a timeline or a thread,
// which open at their foot, it is `pinned` above them until the reader scrolls, and so it is on any tab after a press on the header. Going to
// another tab leaves it as the reader has it, shown or hidden. With `stays` it is pinned on all tabs but those.
export function useTopPart(tab: Tab, stays: boolean, setSmall: (to: boolean) => void) {
  const page = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const [pin, setPin] = useState({ on: opensAtFoot(tab), slides: false })
  // Short content then fills the screen, or there would be nothing to scroll and the top part would come back.
  const [fills, setFills] = useState(false)
  const isPinnedOn = (tab: Tab) => pin.on || (stays && !opensAtFoot(tab))
  const pinned = isPinnedOn(tab)
  const next = useRef<number | null>(null)
  const last = useRef<Tab | null>(null)
  useLayoutEffect(() => {
    if (last.current === tab) return
    // Pinned, it shows however far the tab that was left is scrolled.
    const wasPinned = last.current !== null && isPinnedOn(last.current)
    const to = last.current === null || (wasPinned && next.current === null) ? 0 : (next.current ?? Math.min(scroller().scrollTop, top.current!.offsetHeight))
    // By an address, and not by a press on the tab.
    if (last.current !== null && next.current === null) setPin({ on: opensAtFoot(tab) && to < top.current!.offsetHeight, slides: false })
    last.current = tab
    next.current = null
    if (!opensAtFoot(tab)) jump(to)
  }, [tab]) // Only then, with what held before.
  const press = (pressed: Tab) => {
    const height = top.current!.offsetHeight
    if (pressed === tab && !opensAtFoot(tab)) {
      // To where the tab starts, below a top part that is scrolled away, also where a press on the header had brought that back.
      if (stays || scroller().scrollTop < height) return
      setPin({ on: false, slides: true })
      setFills(true)
      return glide(height)
    }
    const scrolled = pinned ? 0 : Math.min(scroller().scrollTop, height)
    const isHidden = scrolled >= height
    flushSync(() => { setPin({ on: opensAtFoot(pressed) && !isHidden, slides: false }); setFills(scrolled > 0) })
    if (pressed !== tab) next.current = scrolled
    else goToNewest()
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
