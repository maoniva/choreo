// PROTOTYPE: the viewer of `viewer.tsx`, for every kind and not only for pictures.
import { DownloadIcon, ExternalLinkIcon, XIcon } from "lucide-react"
import PhotoSwipe from "photoswipe"
import "photoswipe/style.css"
import { useEffect, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { KINDS, nameOf, type Entry } from "./entries"
import { isTouch, opens, Slide } from "./slide"

export function view(entries: Entry[], at: Entry, box?: (entry: Entry) => HTMLElement | null) {
  const wide = matchMedia("(min-width: 768px)").matches
  const items = entries.map((entry) => {
    const image = entry.kind === "image" ? (box?.(entry)?.querySelector("img") ?? null) : null
    const known = image !== null && image.naturalWidth > 0
    return entry.kind === "image"
      ? { entry, src: entry.href, width: known ? image.naturalWidth : innerWidth, height: known ? image.naturalHeight : innerHeight, known, msrc: known ? entry.href : undefined, element: image ?? undefined }
      : { entry, type: "slide", width: innerWidth, height: innerHeight, known: true }
  })
  const viewer = new PhotoSwipe({
    dataSource: items, index: entries.indexOf(at), bgOpacity: 1, loop: false, counter: false, zoom: false, close: false,
    arrowPrev: !isTouch(), arrowNext: !isTouch(), showHideAnimationType: at.kind === "image" ? "zoom" : "fade",
    paddingFn: (_, item) => (item.type === "slide" || !wide ? { top: 0, bottom: 0, left: 0, right: 0 } : { top: 80, bottom: 80, left: 80, right: 80 }),
    secondaryZoomLevel: (level) => Math.max(1, level.fit * 2.5), maxZoomLevel: (level) => Math.max(3, level.fit * 6),
  })
  const roots = new Map<HTMLElement, Root>()
  viewer.on("contentLoad", (event) => {
    const { content } = event
    if (content.type !== "slide") return
    event.preventDefault()
    const element = document.createElement("div")
    element.className = "dark flex items-center justify-center text-white"
    Object.assign(element.style, { width: "100vw", height: "100dvh", padding: wide ? "72px 88px" : "60px 12px 92px" })
    // What is read or played in takes the mouse for itself. A finger still goes on to the next one.
    for (const name of ["pointerdown", "wheel", "click"]) element.addEventListener(name, (each) => { if ((!isTouch() || name === "click") && (each.target as Element).closest("[data-reads]")) each.stopPropagation() })
    const root = createRoot(element)
    root.render(<Slide entry={content.data.entry} />)
    roots.set(element, root)
    content.element = element
    content.onLoaded()
  })
  viewer.on("contentDeactivate", ({ content }) => content.element?.querySelector("video")?.pause())
  viewer.on("loadComplete", ({ content }) => {
    const image = content.element as HTMLImageElement | undefined
    if (content.data.known || !image?.naturalWidth) return
    Object.assign(content.data, { width: image.naturalWidth, height: image.naturalHeight, known: true })
    viewer.refreshSlideContent(content.index)
  })
  viewer.on("uiRegister", () => viewer.ui!.registerElement({
    name: "tools", appendTo: "root",
    onInit: (element) => { const root = createRoot(element); roots.set(element, root); root.render(<Tools viewer={viewer} entries={entries} />) },
  }))
  viewer.on("destroy", () => setTimeout(() => roots.forEach((root) => root.unmount())))
  viewer.init()
}

const solid = "bg-neutral-800/90 text-white"
const round = cn("pointer-events-auto rounded-full hover:bg-neutral-700 hover:text-white dark:hover:bg-neutral-700", solid)
function Tools({ viewer, entries }: { viewer: PhotoSwipe; entries: Entry[] }) {
  const [at, setAt] = useState(viewer.currIndex)
  const [all, setAll] = useState(false)
  useEffect(() => { viewer.on("change", () => { setAt(viewer.currIndex); setAll(false) }) }, [viewer])
  const entry = entries[at]!
  const about = [entry.label, KINDS[entry.kind].one].filter(Boolean).join(" · ")
  return (
    <>
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
        <Button variant="ghost" size="icon-lg" className={round} aria-label="Close" onClick={() => viewer.close()}><XIcon className="size-5" /></Button>
        {entries.length > 1 && <span className={cn("rounded-full px-3 py-1.5 text-sm tabular-nums", solid)}>{at + 1} of {entries.length}</span>}
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        <span className="size-9 shrink-0" />
        <p className="flex min-w-0 flex-1 justify-center text-sm"><button type="button" onClick={() => setAll(!all)} className={cn("pointer-events-auto min-w-0 rounded-[1.125rem] px-3.5 py-1.5 text-center", solid)}><span className={cn("wrap-anywhere", !all && "line-clamp-2")}>{nameOf(entry)}</span><span className="block text-xs text-white/60">{about}</span></button></p>
        <Button nativeButton={false} variant="ghost" size="icon-lg" className={round} aria-label={entry.kind === "image" || entry.kind === "video" || entry.kind === "download" ? "Save" : "Open"}
          render={<a href={entry.href} {...(entry.kind === "image" || entry.kind === "video" ? { download: entry.name } : opens(entry))} />}>{["image", "video", "download"].includes(entry.kind) ? <DownloadIcon className="size-5" /> : <ExternalLinkIcon className="size-5" />}</Button>
      </div>
    </>
  )
}
