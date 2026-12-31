const BY_FINGER = 0.5 // Of the way that the finger goes.
const BY_WHEEL = 0.25 // One step of a mouse's wheel is about 100 pixels, and is not enough by itself.
const PAUSE_MS = 150 // Between two scrolls. Events of one, with what a trackpad adds after the fingers left, come closer together.

// `moves` is told how many pixels it is pulled, and `ends` whether that was `far` enough.
type Pulled = { far: number; isOff: () => boolean; moves: (by: number) => void; ends: (goes: boolean) => void }
// Follows what scrolls being pulled down further than its top, by a finger or a wheel. Only what begins at the top counts, so scrolling up a long list does nothing more. Gives back what stops it.
export function followPullDown(list: HTMLElement, { far, isOff, moves, ends }: Pulled) {
  const isAtTop = () => list.scrollTop <= 0
  let from: { x: number; y: number } | null = null
  let by: number | null = null // How far a finger pulls, or null while none does.
  const start = ({ touches }: TouchEvent) => {
    if (by !== null) { by = null; ends(false) }
    from = touches.length === 1 && isAtTop() && !isOff() ? { x: touches[0]!.clientX, y: touches[0]!.clientY } : null
  }
  const move = (event: TouchEvent) => {
    if (!from) return
    const { clientX, clientY } = event.touches[0]!
    const down = clientY - from.y
    // The first move decides, since the browser scrolls from then on by itself unless it is told not to.
    if (by === null && down <= Math.abs(clientX - from.x)) { from = null; return }
    if (event.cancelable) event.preventDefault()
    by = Math.max(0, down) * BY_FINGER
    moves(by)
  }
  const end = (event: TouchEvent) => {
    from = null
    if (by === null) return
    const goes = event.type === "touchend" && by >= far
    by = null
    ends(goes)
  }

  let last = -Infinity
  let counts = false
  let wheeled = 0
  let pause: ReturnType<typeof setTimeout> | undefined
  const letGo = () => { clearTimeout(pause); if (wheeled > 0) { wheeled = 0; ends(false) } }
  const wheel = (event: WheelEvent) => {
    if (event.ctrlKey) return // It zooms.
    if (event.timeStamp - last > PAUSE_MS) counts = isAtTop() && !isOff()
    last = event.timeStamp
    if (!counts) return
    if (event.deltaY > 0) { counts = false; letGo(); return }
    if (event.deltaY === 0 || Math.abs(event.deltaX) > -event.deltaY) return
    event.preventDefault()
    wheeled -= event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1) * BY_WHEEL
    clearTimeout(pause)
    if (wheeled >= far) { counts = false; wheeled = 0; ends(true); return }
    moves(wheeled)
    pause = setTimeout(letGo, PAUSE_MS)
  }

  list.addEventListener("touchstart", start, { passive: true })
  list.addEventListener("touchmove", move, { passive: false })
  list.addEventListener("touchend", end)
  list.addEventListener("touchcancel", end)
  list.addEventListener("wheel", wheel, { passive: false })
  return () => {
    clearTimeout(pause)
    list.removeEventListener("touchstart", start)
    list.removeEventListener("touchmove", move)
    list.removeEventListener("touchend", end)
    list.removeEventListener("touchcancel", end)
    list.removeEventListener("wheel", wheel)
  }
}
