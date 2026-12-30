import { useEffect, type RefObject } from "react"

const FAR = 76
const STARTS = 8

// Pulled to the left with a finger, something moves aside for what stands to the right of it, and goes back when let go.
// It needs `touch-action: pan-y`, so that the browser keeps the scrolling and leaves this.
export function useSwipeAside(of: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = of.current
    if (!element) return
    let from: { id: number; x: number; y: number } | null = null
    let pulls = false
    const move = (by: number) => { element.style.translate = by === 0 ? "" : `${-by}px 0` }
    const down = (event: PointerEvent) => {
      // What scrolls sideways itself, such as a row of pictures, keeps doing so.
      const own = (event.target as Element).closest("pre, table, [data-slot=attachment-group], textarea")
      from = event.pointerType === "touch" && event.isPrimary && !own ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null
      pulls = false
    }
    const pull = (event: PointerEvent) => {
      if (from?.id !== event.pointerId) return
      const left = from.x - event.clientX
      if (!pulls && (left < STARTS || left < Math.abs(event.clientY - from.y))) return
      if (!pulls) { pulls = true; element.dataset.pulled = "" }
      move(Math.min(FAR, Math.max(0, left - STARTS)))
    }
    const end = () => { from = null; if (pulls) { pulls = false; delete element.dataset.pulled; move(0) } }
    element.addEventListener("pointerdown", down)
    window.addEventListener("pointermove", pull)
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
    return () => {
      end()
      element.removeEventListener("pointerdown", down)
      window.removeEventListener("pointermove", pull)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", end)
    }
  }, [of])
}
