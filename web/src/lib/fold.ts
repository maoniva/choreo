// Following one ticket in the project's timeline. What the mouse is on is `lit`, so that what is of other tickets dims. With the mouse on its number, or
// after a press on that by touch or key, the rows between its own fold too, as many as it takes for all of its rows to be seen.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from "react"
import { flushSync } from "react-dom"
import { put, scroller, type Staying } from "./screen"

export const FOLDED = 20 // How high the dots are that rows fold into.
export const HEADING = 34 // How high the day above a row is.
export const REST_MS = { fold: 130, back: 220 } // How long the mouse rests before rows move. The dimming does not wait.
const SLIDE_MS = 160
const TOUCH_MS = 800 // Some browsers tell of a mouse so soon after a touch.
const EDGE = 6
const FINGER_SIZE = 44 // How large what a finger presses is.

// A row, in order: whose it is, and the day it is under.
export type Entry = { id: string; ticket: string | null; day: string }
// What is folded for a ticket. `row` is the one of its rows that was pointed at, and `own` names all of them.
export type Fold = { ticket: string; row: string; own: string; hidden: ReadonlySet<string> }
type Sized = Entry & { height: number }
const ownOf = (rows: Entry[], ticket: string) => rows.filter((each) => each.ticket === ticket).map(({ id }) => id).join("\n")

// What shows from one row to another, neither of them hidden: each row, also of the run itself, and the dots, by how far its top is below that of the first.
// The headings of days are only room between.
type Part = { top: number; height: number; ticket: string | null; isDots: boolean }
const partsOf = (rows: Sized[], hidden: ReadonlySet<number>, from: number, to: number) => {
  const parts: Part[] = []
  let top = 0, day = rows[from]!.day
  for (let index = from; index <= to; index += 1) {
    const isDots = hidden.has(index)
    if (isDots && hidden.has(index - 1)) continue
    const row = rows[index]!
    if (!isDots && row.day !== day) { top += HEADING; day = row.day }
    const height = isDots ? FOLDED : row.height
    parts.push({ top, height, ticket: row.ticket, isDots })
    top += height
  }
  return parts
}
const wayBetween = (rows: Sized[], hidden: ReadonlySet<number>, from: number, to: number) => partsOf(rows, hidden, from, to).at(-1)!.top
// Hides rows of others between two rows, always from the middle of the longest stretch that shows, until it `isEnough` or none is left.
const hideBetween = (rows: Sized[], ticket: string, from: number, to: number, isEnough: (hidden: ReadonlySet<number>) => boolean) => {
  const gaps: { start: number; length: number; count: number }[] = []
  for (let index = from + 1; index < to; index += 1) {
    if (rows[index]!.ticket === ticket) continue
    const last = gaps.at(-1)
    if (last && last.start + last.length === index) last.length += 1; else gaps.push({ start: index, length: 1, count: 0 })
  }
  const hiddenNow = () => new Set(gaps.flatMap(({ start, length, count }) => { const first = start + Math.floor((length - count) / 2); return Array.from({ length: count }, (_, index) => first + index) }))
  let hidden = hiddenNow()
  while (!isEnough(hidden)) {
    const longest = gaps.filter(({ length, count }) => count < length).sort((a, b) => b.length - b.count - (a.length - a.count))[0]
    if (!longest) return { hidden, fits: false }
    longest.count += 1
    hidden = hiddenNow()
  }
  return { hidden, fits: true }
}
// Which rows to hide, and where on the screen the row at `at`, whose top is at `top`, is to be: there, unless all rows of its ticket fit only elsewhere. Then
// it is as near as can be, with `pointer` still on a row of the ticket or on dots.
const planFor = (rows: Sized[], ticket: string, at: number, top: number, view: { top: number; bottom: number }, pointer: number) => {
  const own = rows.flatMap((each, index) => (each.ticket === ticket ? [index] : []))
  const first = own[0]!, last = own.at(-1)!
  const [start, end] = [view.top + EDGE, view.bottom - EDGE - rows[last]!.height] // Between which the tops of all its rows are to be.
  const above = hideBetween(rows, ticket, first, at, (hidden) => wayBetween(rows, hidden, first, at) <= top - start)
  const below = hideBetween(rows, ticket, at, last, (hidden) => wayBetween(rows, hidden, at, last) <= end - top)
  const plan = { hidden: new Set([...above.hidden, ...below.hidden]), top }
  if (above.fits && below.fits) return plan
  const between = (least: number, to: number, most: number) => Math.max(least, Math.min(most, to))
  const sizeOf = (hidden: ReadonlySet<number>) => wayBetween(rows, hidden, first, last)
  const firstTop = (hidden: ReadonlySet<number>) => between(start, top - wayBetween(rows, hidden, first, at), end - sizeOf(hidden))
  // Whether the pointer is on the ticket, or its dots, with the first row's top there.
  const isOnTicket = (parts: Part[], top: number) => parts.some((each) => (each.isDots || each.ticket === ticket) && pointer >= top + each.top && pointer < top + each.top + each.height)
  const { hidden, fits } = hideBetween(rows, ticket, first, last, (hidden) => sizeOf(hidden) <= end - start && isOnTicket(partsOf(rows, hidden, first, last), firstTop(hidden)))
  const before = wayBetween(rows, hidden, first, at), nearest = firstTop(hidden)
  if (fits) return { hidden, top: nearest + before }
  if (sizeOf(hidden) > end - start) return plan
  // With all others hidden only the headings of days are between, so it is not far to where the pointer is on the ticket.
  const parts = partsOf(rows, hidden, first, last), lowest = end - sizeOf(hidden)
  for (let by = 1; by <= lowest - start; by += 1) for (const to of [nearest - by, nearest + by]) if (to >= start && to <= lowest && isOnTicket(parts, to)) return { hidden, top: to + before }
  return { hidden, top: nearest + before }
}

// The part of the screen that shows the timeline. Where its tabs are in the page that scrolls, they stick over it.
const viewOf = (scrolls: HTMLElement) => {
  const { top, bottom } = scrolls === document.documentElement ? { top: 0, bottom: innerHeight } : scrolls.getBoundingClientRect()
  const tabs = scrolls.matches("[data-scrolls]") ? null : document.querySelector("[role=tablist]")
  return { top: Math.max(top, tabs?.getBoundingClientRect().bottom ?? 0), bottom }
}

const isWithin = ({ left, right, top, bottom }: DOMRect, x: number, y: number) => x >= left && x <= right && y >= top && y <= bottom

// The elements that `timeline.tsx` gives this: each row is `data-row` with its id, in a part that slides, `data-slides`. What is of a ticket is `data-of`, its
// number `data-number`, which is `data-pointed` from here while the mouse is on it, and the link over a row `data-whole`. What floats over the rows is
// `data-floats`, and the lines behind the page are `data-bounce`. `above` and `below` are where the page gets room where it is too short to hold what is pointed at in its place.
type Places = { page: RefObject<HTMLElement | null>; above: RefObject<HTMLElement | null>; below: RefObject<HTMLElement | null> }
// What the mouse did while rows slid, which is looked at once they rest: `row` is the one whose number it went to. It is null where it went to no number, and
// also without a move of the mouse, where the row it rested for went away while others slide. `isBefore`: that was before other slides took the place of those,
// or what it rested for is gone. Something else may have come under it since, which was not pointed at, so then only that row's ticket folds.
type Moved = { row: string | null; isBefore: boolean }
// What has rows fold or go back: a press or a key, which counts more than where the mouse went before it, or else the mouse that rests or rows that come and go.
type By = "press" | "rest" | "rows"
// Where the page is, by the `top` of a row, and whether it stays at its foot.
type Spot = { row: string; top: number; atFoot: boolean }

export function useFold({ page, above, below }: Places, rows: Entry[], { holdsFor, letGo }: Pick<Staying, "holdsFor" | "letGo">) {
  const [lit, setLit] = useState<string | null>(null)
  const [fold, setFold] = useState<Fold | null>(null)
  const held = useRef<string | null>(null) // The row that `KeepsPlace` holds.
  // Where that one is to be once the page is drawn again, where each was, and what the mouse did before.
  const next = useRef<{ top: number; before: Map<string, number>; moved: Moved | null } | null>(null)
  const origin = useRef<Spot | null>(null) // Where the page was before anything folded, until the reader scrolls. From the top of the screen.
  const placed = useRef(0) // How far the page was last scrolled from here, which is not the reader.
  const heights = useRef(new Map<string, number>())
  const pointer = useRef({ x: -1, y: -1, isMouse: false })
  const swollen = useRef<HTMLElement | null>(null) // The number that the mouse is on.
  const rest = useRef<{ timer: number; to: string | null; row: string | null } | null>(null)
  const leftAt = useRef<Spot | null>(null) // Where the page was as its panel was hidden with rows folded. From the top of what scrolls.
  const slides = useRef<{ all: Animation[]; moved: Moved | null } | null>(null)

  const rowOf = (id: string) => page.current!.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)
  const stopResting = () => { clearTimeout(rest.current?.timer); rest.current = null }
  const stopSlides = () => {
    const was = slides.current
    slides.current = null
    for (const each of was?.all ?? []) each.cancel()
  }
  const movedBefore = (by: By): Moved | null => (by !== "press" && slides.current?.moved ? { ...slides.current.moved, isBefore: true } : null)
  const placesNow = () => new Map([...page.current!.querySelectorAll<HTMLElement>("[data-slides]")].map((each) => [each.dataset.slides!, each.getBoundingClientRect().top]))

  // Drawn at once, so that what the mouse does next is already told of while the rows slide. Rows that come and go tell of it as the page is drawn, and then
  // React draws this right after by itself.
  const change = (to: Fold | null, by: By) => { if (by === "rows") setFold(to); else flushSync(() => setFold(to)) }
  // Says whether it could.
  const foldFor = (ticket: string, row: string, by: By) => {
    const all = scroller(page.current), own = rowOf(row)
    const at = rows.findIndex(({ id }) => id === row)
    if (!own || at < 0 || own.offsetHeight === 0) return false // Gone or hidden.
    const moved = movedBefore(by)
    stopSlides()
    const view = viewOf(all)
    const shown = [...page.current!.querySelectorAll<HTMLElement>("[data-row]")]
    for (const each of shown) heights.current.set(each.dataset.row!, each.offsetHeight)
    const { top, height } = own.getBoundingClientRect()
    const isOver = pointer.current.y >= top && pointer.current.y <= top + height
    const sized = rows.map((each) => ({ ...each, height: heights.current.get(each.id) ?? height }))
    const plan = planFor(sized, ticket, at, top, view, isOver ? pointer.current.y : top + height / 2)
    if (fold === null) {
      const first = shown.find((each) => each.getBoundingClientRect().bottom > view.top) ?? own
      origin.current = { row: first.dataset.row!, top: first.getBoundingClientRect().top, atFoot: holdsFor(() => { origin.current = { row, top, atFoot: true }; setLit(null); latest.current.putBack("press") }) }
    }
    held.current = row
    next.current = { top: plan.top, before: placesNow(), moved }
    change({ ticket, row, own: ownOf(rows, ticket), hidden: new Set([...plan.hidden].map((index) => rows[index]!.id)) }, by)
    return true
  }
  const putBack = (by: By) => {
    stopResting()
    if (fold === null) return
    const moved = movedBefore(by)
    stopSlides()
    next.current = { top: rowOf(fold.row)?.getBoundingClientRect().top ?? 0, before: placesNow(), moved }
    change(null, by)
  }

  // What the mouse is on. The link of a row covers the lines in it, so what is under that counts too, and the number lets all presses through to it.
  const pointedAt = () => {
    const { x, y } = pointer.current
    const all = document.elementsFromPoint(x, y).filter((each) => page.current!.contains(each) || !each.contains(page.current))
    const top = all[0]
    const isOn = top !== undefined && page.current!.contains(top) && !top.closest("[data-floats]")
    const number = (isOn && top.closest("[data-row]")?.querySelector<HTMLElement>("[data-number]")) || null
    const isOnNumber = number !== null && isWithin(number.getBoundingClientRect(), x, y)
    swollen.current?.removeAttribute("data-pointed")
    swollen.current = isOnNumber ? number : null
    swollen.current?.setAttribute("data-pointed", "")
    const row = isOn ? top.closest<HTMLElement>("[data-row]") : null
    // While rows are folded, a line of another ticket that passes one of the ticket's own is not in the way.
    const own = fold && row?.dataset.of === fold.ticket ? row : isOn ? all.find((each): each is HTMLElement | SVGElement => page.current!.contains(each) && !each.closest("[data-bounce]") && (each as HTMLElement).dataset.of !== undefined) : undefined
    return { ticket: own?.dataset.of ?? null, row: isOnNumber ? number.closest<HTMLElement>("[data-row]")!.dataset.row! : null }
  }
  // `only` says which numbers bring out their ticket: left out, any does; null, none does; a row, only that row's number.
  const look = (only?: string | null) => {
    const { ticket, row } = pointedAt()
    setLit(ticket)
    // The rows stay folded for as long as the mouse is on something of their ticket.
    const to = ticket !== null && ((row !== null && (only === undefined || row === only)) || ticket === fold?.ticket) ? ticket : null
    if (to === (fold?.ticket ?? null)) return stopResting()
    if (rest.current && rest.current.to === to && (to === null || rest.current.row === row)) return
    stopResting()
    const rested = () => {
      rest.current = null
      if (to === null) latest.current.putBack("rest")
      else if (latest.current.foldFor(to, row!, "rest")) return
      // The row went meanwhile, and the mouse is on something else without a move of its own.
      else if (!slides.current) latest.current.look(null)
      else slides.current.moved ??= { row: null, isBefore: true }
    }
    rest.current = { to, row, timer: window.setTimeout(rested, to === null ? REST_MS.back : REST_MS.fold) }
  }
  // Something else may be under the mouse now, but what was not pointed at folds nothing.
  const lookAgain = () => { if (pointer.current.isMouse && fold === null) setLit(pointedAt().ticket) }
  const latest = useRef({ foldFor, putBack, look, lookAgain, pointedAt, fold })
  useLayoutEffect(() => { latest.current = { foldFor, putBack, look, lookAgain, pointedAt, fold } })

  // Puts the page where it is to be in the same frame in which the rows change, and then has them slide there from where they were.
  useLayoutEffect(() => {
    const to = next.current
    if (!to) return
    next.current = null
    const all = scroller(page.current)
    above.current!.style.height = below.current!.style.minHeight = ""
    const from = fold === null ? origin.current : null
    const row = (from && rowOf(from.row)) ?? (held.current === null ? null : rowOf(held.current))
    if (row) {
      const top = all.scrollTop + row.getBoundingClientRect().top - (from ? from.top : to.top)
      const missing = top - (all.scrollHeight - all.clientHeight)
      if (fold && top < 0) above.current!.style.height = `${-top}px`
      if (fold && missing > 0) below.current!.style.minHeight = `${below.current!.offsetHeight + missing}px`
      put(all, Math.max(0, top))
    }
    if (fold === null) { letGo(from?.atFoot ?? false); held.current = origin.current = null }
    placed.current = all.scrollTop
    const moves: Animation[] = []
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) for (const each of page.current!.querySelectorAll<HTMLElement>("[data-slides]")) {
      const { top, bottom } = each.getBoundingClientRect(), was = to.before.get(each.dataset.slides!)
      if (top > innerHeight || bottom < 0) continue
      if (was === undefined) moves.push(each.animate([{ opacity: 0 }, { opacity: 1 }], SLIDE_MS))
      else if (Math.abs(was - top) > 1) moves.push(each.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration: SLIDE_MS, easing: "ease-out" }))
    }
    const begun = slides.current = { all: moves, moved: to.moved }
    // What is under the mouse says nothing until all are where they go, which on a busy machine takes longer than they were given.
    void Promise.allSettled(moves.map(({ finished }) => finished)).then(() => {
      if (slides.current !== begun) return // Others took their place.
      slides.current = null
      if (begun.moved) latest.current.look(begun.moved.isBefore ? begun.moved.row : undefined); else latest.current.lookAgain()
    })
  }, [fold]) // eslint-disable-line

  // Hidden, as by another tab, nothing tells where the mouse goes, so it comes back as it was before anything was pointed at. Where it was is kept as how far
  // a row was below the top of what scrolls. As a panel of the dock shows again it tells of that, with all rows in it.
  useLayoutEffect(() => {
    const panel = page.current!.closest("[data-scrolls]")
    const topOf = () => Math.max(0, scroller(page.current).getBoundingClientRect().top)
    const back = () => {
      if (leftAt.current === null) return
      const { row, top, atFoot } = leftAt.current, all = scroller(page.current), own = rowOf(row)
      leftAt.current = null
      if (own) put(all, Math.max(0, all.scrollTop + own.getBoundingClientRect().top - topOf() - top))
      letGo(atFoot)
      placed.current = all.scrollTop
    }
    panel?.addEventListener("putback", back)
    return () => {
      panel?.removeEventListener("putback", back)
      pointer.current = { x: -1, y: -1, isMouse: false }
      swollen.current?.removeAttribute("data-pointed")
      setLit(null)
      const { fold } = latest.current
      if (fold === null) return
      const was = origin.current ?? { row: fold.row, top: rowOf(fold.row)?.getBoundingClientRect().top ?? topOf(), atFoot: false }
      leftAt.current = { ...was, top: was.top - topOf() }
      above.current!.style.height = below.current!.style.minHeight = ""
      held.current = origin.current = next.current = null
      setFold(null)
    }
  }, []) // eslint-disable-line

  // Another row of the ticket came or went. Once the reader has scrolled, what is folded stays as it is.
  const own = fold && ownOf(rows, fold.ticket)
  useLayoutEffect(() => {
    if (!fold || own === fold.own) return
    if (!rows.some(({ id }) => id === fold.row)) putBack("rows")
    else if (origin.current) foldFor(fold.ticket, fold.row, "rows")
  }, [own]) // eslint-disable-line
  // `KeepsPlace` may have moved the page for new rows.
  useLayoutEffect(() => { if (fold) placed.current = scroller(page.current).scrollTop })

  useEffect(() => {
    const own = page.current!
    const scrolls = scroller(own)
    let touchedAt = -Infinity
    let isFirst = false // The first that is told of a mouse after a touch only says where it is, as where a browser makes one up.
    const point = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") { touchedAt = event.timeStamp; isFirst = true; pointer.current.isMouse = false; return }
      if (event.timeStamp - touchedAt < TOUCH_MS) return
      const { x, y } = pointer.current
      pointer.current = event.type === "pointerleave" ? { x: -1, y: -1, isMouse: true } : { x: event.clientX, y: event.clientY, isMouse: true }
      if (isFirst) { isFirst = false; pointer.current.isMouse = false; return }
      if (x === pointer.current.x && y === pointer.current.y) return // The page moved under it.
      if (slides.current) slides.current.moved = { row: latest.current.pointedAt().row, isBefore: false }; else latest.current.look()
    }
    const scrolled = () => {
      if (slides.current || Math.abs(scrolls.scrollTop - placed.current) <= 2) return
      if (latest.current.fold) origin.current = null; else { stopResting(); latest.current.lookAgain() }
    }
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && latest.current.fold) { latest.current.putBack("press"); setLit(null) } }
    const told = scrolls === document.documentElement ? document : scrolls // The page as a whole says it there.
    for (const each of ["pointerdown", "pointermove", "pointerleave"] as const) own.addEventListener(each, point, { passive: true })
    own.addEventListener("keydown", escape)
    told.addEventListener("scroll", scrolled, { passive: true })
    return () => {
      stopResting()
      stopSlides()
      for (const each of ["pointerdown", "pointermove", "pointerleave"] as const) own.removeEventListener(each, point)
      own.removeEventListener("keydown", escape)
      told.removeEventListener("scroll", scrolled)
    }
  }, []) // eslint-disable-line

  // By touch or key: brings out a ticket, or puts all back where it is the one.
  const toggle = useCallback((ticket: string, row: string) => {
    stopResting()
    if (latest.current.fold?.ticket === ticket) { setLit(null); latest.current.putBack("press") }
    else { setLit(ticket); latest.current.foldFor(ticket, row, "press") }
  }, []) // eslint-disable-line
  // A finger on the number of a row presses the link that covers the row. That then does as the number does, and nothing else.
  const isTouch = useRef(false)
  const pressOf = (ticket: string, row: string) => ({
    onPointerDownCapture: ({ pointerType }: { pointerType: string }) => { isTouch.current = pointerType !== "mouse" },
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      if (!isTouch.current || event.detail === 0 || !(event.target as Element).closest("[data-whole]")) return
      const own = event.currentTarget.getBoundingClientRect(), { left, width } = event.currentTarget.querySelector("[data-number]")!.getBoundingClientRect()
      if (Math.abs(event.clientX - left - width / 2) > Math.max(FINGER_SIZE, width) / 2 || event.clientY > own.top + FINGER_SIZE) return
      event.preventDefault()
      event.stopPropagation()
      toggle(ticket, row)
    },
  })
  return { lit, fold, held, toggle, pressOf }
}
