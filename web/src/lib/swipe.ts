import { useEffect, useRef, type RefObject } from "react"
import { flushSync } from "react-dom"

const STARTS = 8
// What scrolls sideways itself, such as a row of pictures, keeps doing so, and a finger can mark words in what is being written.
const SIDEWAYS = "pre, table, [data-slot=attachment-group], [data-sideways], textarea, .ProseMirror-focused"

const FLICK = 0.3 // Pixels a millisecond.

type Pulled = { starts: () => void; moves: (part: number) => void; ends: (goes: boolean) => void }
// Follows a finger that pulls a page to the right, and says in the end whether the page goes there. Gives back what stops it.
// `beside`: what goes with the page but is not in it.
export function followPull(page: HTMLElement, { starts, moves, ends }: Pulled, beside: HTMLElement | null = null) {
  let from: { id: number; x: number; y: number } | null = null
  let pulled = false
  let last = { x: 0, at: 0, speed: 0 }
  const down = (event: PointerEvent) => {
    const own = (event.target as Element).closest(SIDEWAYS)
    if (!event.isPrimary) return
    from = event.pointerType === "touch" && !own ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null
    last = { x: event.clientX, at: event.timeStamp, speed: 0 }
  }
  const pull = (event: PointerEvent) => {
    if (from?.id !== event.pointerId) return
    const right = event.clientX - from.x
    if (!pulled) {
      if (Math.abs(event.clientY - from.y) > STARTS || right < -STARTS) from = null
      if (!from || right < STARTS) return
      pulled = true
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      starts()
    }
    const passed = event.timeStamp - last.at
    if (passed > 0) last = { x: event.clientX, at: event.timeStamp, speed: (event.clientX - last.x) / passed }
    moves(Math.min(1, Math.max(0, right - STARTS) / page.offsetWidth))
  }
  const end = (event: PointerEvent) => {
    if (from?.id !== event.pointerId) return
    const right = event.clientX - from.x
    from = null
    if (!pulled) return
    pulled = false
    const speed = event.timeStamp - last.at < 80 ? last.speed : 0
    ends(event.type === "pointerup" && (speed > FLICK || (speed > -FLICK && right > page.offsetWidth / 2)))
  }
  for (const each of [page, beside]) each?.addEventListener("pointerdown", down)
  window.addEventListener("pointermove", pull)
  window.addEventListener("pointerup", end)
  window.addEventListener("pointercancel", end)
  return () => {
    for (const each of [page, beside]) each?.removeEventListener("pointerdown", down)
    window.removeEventListener("pointermove", pull)
    window.removeEventListener("pointerup", end)
    window.removeEventListener("pointercancel", end)
  }
}

// Pulled to the right with a finger, the page goes aside for the list of runs that it lies on, as an iPhone goes back.
export function useSwipeToList(of: RefObject<HTMLElement | null>, on: boolean, show: () => void) {
  const shows = useRef(show)
  shows.current = show
  useEffect(() => {
    if (!on) return
    const both = of.current!.parentElement!
    const stop = followPull(of.current!.nextElementSibling as HTMLElement, {
      starts: () => { both.dataset.swiping = "" },
      moves: (part) => both.style.setProperty("--swiped", String(part)),
      ends: (goes) => {
        // At once, so that it goes on from where the finger left it.
        if (goes) flushSync(() => shows.current())
        delete both.dataset.swiping
      },
    }, both.querySelector<HTMLElement>(":scope > [data-slot=foot-place]"))
    return () => { delete both.dataset.swiping; stop() }
  }, [of, on])
}
