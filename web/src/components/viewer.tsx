import { CheckIcon, DownloadIcon, ShareIcon, XIcon } from "lucide-react"
import PhotoSwipe from "photoswipe"
import "photoswipe/style.css"
import { useEffect, useState, type MouseEvent } from "react"
import { createRoot } from "react-dom/client"
import { Button } from "@/components/ui/button"
import { app } from "@/lib/app"
import type { Artifact } from "@/lib/live"
import { cn } from "@/lib/utils"

declare global { interface WindowEventMap { saved: CustomEvent<"saved" | "failed" | "denied"> } }

type Shown = { src: string; width: number; height: number; id: string; name: string; caption: string; msrc?: string; element: HTMLElement }

// While it shows, a press or Escape is for it and not for a sheet below.
export const isViewing = () => document.querySelector(".pswp") !== null

// For a link to a picture: a press opens it over the page, with those around it (`data-pictures`) to its sides.
export const pictureLink = ({ id, name, caption, width, height }: Artifact) => ({
  "data-picture": id, "data-name": name, "data-caption": caption, "data-width": width ?? undefined, "data-height": height ?? undefined, target: "_blank", rel: "noopener",
  onClick: (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    view(event.currentTarget)
  },
})

// The same for pictures within Markdown, which is html: for whatever holds it.
export const viewPressed = (event: MouseEvent<HTMLElement>) => {
  const link = (event.target as Element).closest<HTMLElement>("a[data-picture]")
  if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  view(link)
}

const CONTROLS = 80
// What a picture leaves free as it opens. On a wide screen that is room for the controls. On a phone, where a tap hides them,
// it is only where the clock and the home bar are, as `style.css` knows them.
const around = () => {
  if (matchMedia("(min-width: 768px)").matches) return { top: CONTROLS, right: CONTROLS, bottom: CONTROLS, left: CONTROLS }
  const style = getComputedStyle(document.documentElement)
  const [top, right, bottom, left] = ["top", "right", "bottom", "left"].map((side) => parseFloat(style.getPropertyValue(`--unsafe-${side}`)) || 0)
  return { top: top!, right: right!, bottom: bottom!, left: left! }
}

function view(pressed: HTMLElement) {
  const links = [...(pressed.closest("[data-pictures]") ?? pressed.parentElement!).querySelectorAll<HTMLAnchorElement>("a[data-picture]")]
  const pictures = links.map((link): Shown => {
    const image = link.querySelector("img")
    const isLoaded = image !== null && image.naturalWidth > 0
    const { picture = "", name = "", caption = "", width, height } = link.dataset
    // One that is not loaded yet has the shape that the server read, or else the screen's until it is.
    const size = isLoaded ? { width: image.naturalWidth, height: image.naturalHeight } : { width: Number(width) || innerWidth, height: Number(height) || innerHeight }
    return { src: link.href, ...size, id: picture, name, caption, msrc: isLoaded ? link.href : undefined, element: link }
  })
  const viewer = new PhotoSwipe({
    paddingFn: around,
    dataSource: pictures, index: links.indexOf(pressed as HTMLAnchorElement), bgOpacity: 1, loop: false, counter: false, zoom: false, close: false,
    arrowPrev: matchMedia("(pointer: fine)").matches, arrowNext: matchMedia("(pointer: fine)").matches,
    secondaryZoomLevel: (level) => Math.max(1, level.fit * 2.5), maxZoomLevel: (level) => Math.max(3, level.fit * 6),
  })
  viewer.on("loadComplete", ({ content }) => {
    const picture = content.data as Shown
    const image = content.element as HTMLImageElement | undefined
    if (!image?.naturalWidth || (picture.width === image.naturalWidth && picture.height === image.naturalHeight)) return
    Object.assign(picture, { width: image.naturalWidth, height: image.naturalHeight })
    viewer.refreshSlideContent(content.index)
  })
  viewer.on("uiRegister", () => viewer.ui!.registerElement({
    name: "tools", appendTo: "root",
    onInit: (element) => {
      const root = createRoot(element)
      root.render(<Tools viewer={viewer} pictures={pictures} />)
      viewer.on("destroy", () => setTimeout(() => root.unmount()))
    },
  }))
  viewer.init()
}

const canShare = typeof navigator.canShare === "function"
// Seen on a white picture and on the black around it.
const solid = "bg-neutral-800/90 text-white"
const round = cn("pointer-events-auto rounded-full hover:bg-neutral-700 hover:text-white dark:hover:bg-neutral-700", solid)

function Tools({ viewer, pictures }: { viewer: PhotoSwipe; pictures: Shown[] }) {
  const [at, setAt] = useState(viewer.currIndex)
  const [file, setFile] = useState<File | null>(null)
  const [saved, setSaved] = useState<"saved" | "failed" | "denied" | null>(null)
  const { id, src, name, caption } = pictures[at]!
  useEffect(() => { viewer.on("change", () => setAt(viewer.currIndex)) }, [viewer])
  // Ready before it is asked for, since only a press may open what shares it.
  useEffect(() => {
    setFile(null); setSaved(null)
    if (!canShare) return
    const stop = new AbortController()
    fetch(src, { signal: stop.signal }).then(async (got) => { if (got.ok) { const blob = await got.blob(); setFile(new File([blob], name, { type: blob.type })) } }).catch(() => {})
    return () => stop.abort()
  }, [src, name])
  useEffect(() => {
    const heard = ({ detail }: WindowEventMap["saved"]) => setSaved(detail)
    addEventListener("saved", heard)
    return () => removeEventListener("saved", heard)
  }, [])
  const saves = app?.photos ? { href: `choreo:save/${id}` } : app ? { href: src, target: "_blank", rel: "noopener" } : { href: src, download: name }
  const wrong = saved === "denied" ? "Allow Choreo to add photos in the iPhone's Settings" : saved === "failed" ? "This could not be saved" : null
  return (
    <>
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-3 pt-[calc(env(safe-area-inset-top)+0.25rem)]">
        <Button variant="ghost" size="icon-lg" className={round} aria-label="Close" onClick={() => viewer.close()}><XIcon className="size-5" /></Button>
        {pictures.length > 1 && <span className={cn("rounded-full px-3 py-1.5 text-sm tabular-nums", solid)}>{at + 1} of {pictures.length}</span>}
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        {canShare && <Button variant="ghost" size="icon-lg" className={round} aria-label="Share" disabled={!file} onClick={() => { if (file) void navigator.share({ files: [file] }).catch(() => {}) }}><ShareIcon className="size-5" /></Button>}
        <p role="status" className="flex min-w-0 flex-1 justify-center text-sm">{(wrong ?? caption) && <span className={cn("rounded-[1.125rem] px-3.5 py-2 text-center wrap-anywhere", solid)}>{wrong ?? caption}</span>}</p>
        <Button nativeButton={false} variant="ghost" size="icon-lg" className={round} aria-label={saved === "saved" ? "Saved" : app?.photos ? "Save to Photos" : "Save"} render={<a {...saves} />}>{saved === "saved" ? <CheckIcon className="size-5" /> : <DownloadIcon className="size-5" />}</Button>
      </div>
    </>
  )
}
