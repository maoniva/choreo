import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { framedSrc, useText } from "@/lib/artifact"

// Whether it is in view or has been near it, for what browsers do not put off by themselves.
export function useIsNear(of: RefObject<Element | null>) {
  const [isNear, setIsNear] = useState(false)
  useEffect(() => {
    const seen = new IntersectionObserver((all) => { if (all.some(({ isIntersecting }) => isIntersecting)) { setIsNear(true); seen.disconnect() } }, { rootMargin: "300px" })
    seen.observe(of.current!)
    return () => seen.disconnect()
  }, [of])
  return isNear
}

type Room = { width: number; height: number }

// How wide a page takes its window to be, and how wide a sheet is before it is made small.
const WINDOW = 900, SHEET = 420
const small = (from: number, width: number, height: number) => ({ width: from, height: (height * from) / width, transform: `scale(${width / from})` })

// A web page itself. With nothing allowed in its sandbox no script runs, and no press or key reaches it.
export function SmallPage({ id, width, height }: Room & { id: string }) {
  const own = useRef<HTMLSpanElement>(null)
  const isNear = useIsNear(own)
  return (
    <>
      <span ref={own} inert className="pointer-events-none absolute inset-0 bg-white">{isNear && <iframe src={framedSrc(id)} sandbox="" tabIndex={-1} title="" className="absolute top-0 left-0 origin-top-left" style={small(WINDOW, width, height)} />}</span>
      {/* WebKit gives a right-click to the frame all the same, and not to the link that this is in. */}
      <span className="absolute inset-0" />
    </>
  )
}

const FIRST = 2000
// The first lines of a text.
export function SmallText({ src, width, height, otherwise }: Room & { src: string; otherwise: ReactNode }) {
  const own = useRef<HTMLSpanElement>(null)
  const isNear = useIsNear(own)
  const text = useText(src, FIRST, isNear)
  if (text === "failed") return otherwise
  return <span ref={own} className="absolute inset-0 bg-card">{text && <span className="absolute top-0 left-0 block origin-top-left overflow-hidden p-9 font-mono text-lg leading-snug whitespace-pre-wrap wrap-anywhere text-card-foreground" style={small(SHEET, width, height)}>{text.text}</span>}</span>
}
