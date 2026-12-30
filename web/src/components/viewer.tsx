import { CheckIcon, DownloadIcon, ShareIcon, XIcon } from "lucide-react"
import PhotoSwipe from "photoswipe"
import "photoswipe/style.css"
import { useEffect, useState, type MouseEvent } from "react"
import { createRoot } from "react-dom/client"
import { Button } from "@/components/ui/button"
import { app } from "@/lib/app"
import type { Artifact } from "@/lib/live"

declare global { interface WindowEventMap { saved: CustomEvent<"saved" | "failed" | "denied"> } }

type Shown = { src: string; width: number; height: number; known: boolean; id: string; name: string; caption: string; msrc?: string; element: HTMLElement }

// While it shows, a press or Escape is for it and not for a sheet below.
export const isViewing = () => document.querySelector(".pswp") !== null

// For a link to a picture: a press opens it over the page, with those around it (`data-pictures`) to its sides.
export const pictureLink = ({ id, name, caption }: Artifact) => ({
  "data-picture": id, "data-name": name, "data-caption": caption, target: "_blank", rel: "noopener",
  onClick: (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    view(event.currentTarget)
  },
})

// The parts of the screen that the clock and the home bar are on, as `style.css` knows them.
const unsafe = () => {
  const style = getComputedStyle(document.documentElement)
  const [top, right, bottom, left] = ["top", "right", "bottom", "left"].map((side) => parseFloat(style.getPropertyValue(`--unsafe-${side}`)) || 0)
  return { top: top!, right: right!, bottom: bottom!, left: left! }
}

function view(pressed: HTMLElement) {
  const links = [...(pressed.closest("[data-pictures]") ?? pressed.parentElement!).querySelectorAll<HTMLAnchorElement>("a[data-picture]")]
  const pictures = links.map((link): Shown => {
    const image = link.querySelector("img")
    // One further away may not be loaded yet, and until then takes the screen's size.
    const known = image !== null && image.naturalWidth > 0
    const { picture = "", name = "", caption = "" } = link.dataset
    return { src: link.href, width: known ? image.naturalWidth : innerWidth, height: known ? image.naturalHeight : innerHeight, known, id: picture, name, caption, msrc: known ? link.href : undefined, element: link }
  })
  const viewer = new PhotoSwipe({
    paddingFn: unsafe,
    dataSource: pictures, index: links.indexOf(pressed as HTMLAnchorElement), bgOpacity: 1, loop: false, counter: false, zoom: false, close: false,
    arrowPrev: matchMedia("(pointer: fine)").matches, arrowNext: matchMedia("(pointer: fine)").matches,
    secondaryZoomLevel: (level) => Math.max(1, level.fit * 2.5), maxZoomLevel: (level) => Math.max(3, level.fit * 6),
  })
  viewer.on("loadComplete", ({ content }) => {
    const picture = content.data as Shown
    const image = content.element as HTMLImageElement | undefined
    if (picture.known || !image?.naturalWidth) return
    Object.assign(picture, { width: image.naturalWidth, height: image.naturalHeight, known: true })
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
const round = "pointer-events-auto rounded-full bg-black/50 text-white hover:bg-white/20 hover:text-white dark:hover:bg-white/20"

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
        {pictures.length > 1 && <span className="rounded-full bg-black/50 px-3 py-1.5 text-sm text-white tabular-nums">{at + 1} of {pictures.length}</span>}
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 bg-linear-to-t from-black from-30% to-transparent px-3 pt-12 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        {canShare && <Button variant="ghost" size="icon-lg" className={round} aria-label="Share" disabled={!file} onClick={() => { if (file) void navigator.share({ files: [file] }).catch(() => {}) }}><ShareIcon className="size-5" /></Button>}
        <p role="status" className="min-w-0 flex-1 self-center text-center text-sm text-white wrap-anywhere">{wrong ?? caption}</p>
        <Button nativeButton={false} variant="ghost" size="icon-lg" className={round} aria-label={saved === "saved" ? "Saved" : app?.photos ? "Save to Photos" : "Save"} render={<a {...saves} />}>{saved === "saved" ? <CheckIcon className="size-5" /> : <DownloadIcon className="size-5" />}</Button>
      </div>
    </>
  )
}
