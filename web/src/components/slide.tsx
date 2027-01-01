import { DownloadIcon, ExternalLinkIcon } from "lucide-react"
import type PhotoSwipe from "photoswipe"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { app } from "@/lib/app"
import { canFrame, framedSrc, useText, type Kind } from "@/lib/artifact"

type Of = { kind: Kind; src: string; id: string; name: string; caption: string }
type Shows = { viewer: PhotoSwipe; of: Of; isCurrent: boolean }

// The app leaves a download to the browser.
export const saves = (src: string, name: string) => (app ? { href: src, target: "_blank", rel: "noopener" } : { href: src, download: name })
// A frame takes the finger that would go on, and a phone's browser shows at most the first page of a PDF in one.
const isTouch = () => matchMedia("(pointer: coarse)").matches
const sheet = "size-full max-w-6xl rounded-lg bg-white"

// One artifact that is not a picture, as large as the viewer. `data-reads` is on what is used there (`viewer.tsx`).
export function Slide({ viewer, index, of }: { viewer: PhotoSwipe; index: number; of: Of }) {
  const [isCurrent, setIsCurrent] = useState(viewer.currIndex === index)
  useEffect(() => {
    const look = () => setIsCurrent(viewer.currIndex === index)
    look()
    viewer.on("change", look)
    return () => viewer.off("change", look)
  }, [viewer, index])
  const shows = { viewer, of, isCurrent }
  if (of.kind === "video") return <Film {...shows} />
  if (of.kind === "text") return <Sheet {...shows} />
  if (of.kind === "page" && canFrame) return <Page {...shows} />
  if (of.kind === "pdf" && canFrame && !isTouch()) return isCurrent ? <iframe data-reads src={framedSrc(of.id)} title={of.name} className={sheet} onMouseLeave={({ currentTarget }) => currentTarget.blur() /* So that the keys are the viewer's again. */} /> : <span className={sheet} />
  return <Plain of={of} />
}

// It runs only while it is the one that shows, so that none that is beside it makes a sound or takes the keys.
// It keeps the keys when the mouse leaves it, unlike a PDF, since something may be being typed in it.
function Page({ viewer, of: { id, name }, isCurrent }: Shows) {
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    // All that a page can say, and all it does is close the viewer.
    const heard = ({ source, data }: MessageEvent) => { if (data === "escape" && frame.current !== null && source === frame.current.contentWindow) viewer.close() }
    addEventListener("message", heard)
    return () => removeEventListener("message", heard)
  }, [viewer])
  return isCurrent ? <iframe ref={frame} data-reads src={framedSrc(id)} sandbox="allow-scripts" title={name} className={`${sheet} pointer-coarse:pointer-events-none!`} /> : <span className={sheet} />
}

function Film({ viewer, of: { src, name }, isCurrent }: Shows) {
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (!isCurrent) {
      video.current!.pause()
      video.current!.blur() // Or else the space bar would play it again out of sight.
    }
    const stop = () => video.current?.pause()
    viewer.on("close", stop)
    return () => viewer.off("close", stop)
  }, [viewer, isCurrent])
  return <video ref={video} data-reads src={src} aria-label={name} controls playsInline preload="metadata" className="max-h-full max-w-full rounded-lg" />
}

const MOST = 1_000_000
function Sheet({ viewer, of: { src, name }, isCurrent }: Shows) {
  const text = useText(src, MOST)
  const own = useRef<HTMLDivElement>(null)
  // The keys scroll it. While the viewer opens, it takes the focus itself at the end.
  useEffect(() => {
    if (!isCurrent || isTouch()) return
    const focus = () => own.current?.focus({ preventScroll: true })
    if (viewer.opener.isOpen) focus()
    viewer.on("bindEvents", focus)
    return () => viewer.off("bindEvents", focus)
  }, [viewer, isCurrent])
  return (
    <div ref={own} data-reads tabIndex={0} role="region" aria-label={name} className="flex size-full max-w-3xl touch-pan-y flex-col overflow-y-auto overscroll-contain rounded-lg bg-background p-5 text-sm text-foreground outline-none select-text sm:p-10">
      {text === null ? <Spinner className="m-auto" /> : text === "failed" ? <p className="m-auto text-muted-foreground">This could not be loaded</p> : <>
        <pre className="cursor-text font-mono text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere">{text.text}</pre>
        {text.isCut && <p className="pt-4 text-muted-foreground">This is its beginning. Open it by itself for all of it.</p>}
      </>}
    </div>
  )
}

function Plain({ of: { kind, src, name, caption } }: { of: Of }) {
  return (
    <div className="flex max-w-full flex-col items-center gap-4 p-6 text-center text-white">
      {/* The foot of the viewer has the caption, or else the name. */}
      {caption && <p className="max-w-sm font-medium wrap-anywhere">{name}</p>}
      {kind === "download"
        ? <Button nativeButton={false} variant="secondary" size="lg" render={<a {...saves(src, name)} />}><DownloadIcon />Download</Button>
        : <Button nativeButton={false} variant="secondary" size="lg" render={<a href={src} target="_blank" rel="noopener" />}><ExternalLinkIcon />Open</Button>}
    </div>
  )
}
