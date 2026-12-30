import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react"
import { useStored } from "@/lib/stored"

const USUAL = 256, LEAST = 200, MOST = 480
const within = (width: number) => Math.round(Math.min(MOST, Math.max(LEAST, width)))

export function useSidebarWidth() {
  const [stored, setStored] = useStored("sidebar width")
  const width = within(Number(stored) || USUAL)
  return { width, setWidth: (to: number) => setStored(String(within(to))), style: { "--sidebar-width": `${width}px` } as CSSProperties }
}

// The sidebar's edge, to drag. A double click brings back the usual width.
export function SidebarResizer() {
  const { width, setWidth } = useSidebarWidth()
  const dragged = useRef<{ from: number; width: number; now: number } | null>(null)
  const wrapper = (of: Element) => of.closest<HTMLElement>("[data-slot=sidebar-wrapper]")!
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragged.current = { from: event.clientX, width, now: width }
    wrapper(event.currentTarget).dataset.resizing = ""
  }
  // While it is dragged only the style changes, so the page does not draw itself anew at every step.
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragged.current
    if (!drag) return
    drag.now = within(drag.width + event.clientX - drag.from)
    wrapper(event.currentTarget).style.setProperty("--sidebar-width", `${drag.now}px`)
  }
  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragged.current) return
    setWidth(dragged.current.now)
    dragged.current = null
    delete wrapper(event.currentTarget).dataset.resizing
  }
  const press = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key]
    if (step) { event.preventDefault(); setWidth(width + step) }
  }
  return (
    <div role="separator" aria-orientation="vertical" aria-label="Sidebar width" aria-valuenow={width} aria-valuemin={LEAST} aria-valuemax={MOST} tabIndex={0}
      className="absolute inset-y-0 -right-1.5 z-20 w-3 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors hover:after:bg-border focus-visible:after:bg-ring active:after:bg-ring max-md:hidden"
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onLostPointerCapture={end} onDoubleClick={() => setWidth(USUAL)} onKeyDown={press} />
  )
}
