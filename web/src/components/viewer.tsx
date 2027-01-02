import { CheckIcon, DownloadIcon, ExternalLinkIcon, ShareIcon, XIcon } from "lucide-react"
import PhotoSwipe from "photoswipe"
import "photoswipe/style.css"
import { useEffect, useState, type MouseEvent } from "react"
import { createRoot, type Root } from "react-dom/client"
import { Button } from "@/components/ui/button"
import { Written } from "@/components/ticket-number"
import { Slide, saves } from "@/components/slide"
import { app } from "@/lib/app"
import { kindOf, type Kind } from "@/lib/artifact"
import type { Artifact } from "@/lib/live"
import { cn } from "@/lib/utils"

declare global { interface WindowEventMap { saved: CustomEvent<"saved" | "failed" | "denied"> } }

// Only a picture is one of PhotoSwipe's own. Others have no size, and get the whole screen.
type Shown = { type: "image" | "slide"; kind: Kind; src: string; width?: number; height?: number; id: string; name: string; caption: string; msrc?: string; element: HTMLElement }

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

// For a link to an artifact of any kind, which opens with all that are around it.
export const artifactLink = (file: Artifact) => {
  const kind = kindOf(file)
  return kind === "image" ? pictureLink(file) : { ...pictureLink(file), "data-picture": undefined, "data-artifact": file.id, "data-kind": kind }
}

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
  const links = [...(pressed.closest("[data-pictures]") ?? pressed.parentElement!).querySelectorAll<HTMLAnchorElement>("a[data-picture], a[data-artifact]")]
  const all = links.map((link): Shown => {
    const { artifact, kind } = link.dataset
    if (artifact) return { type: "slide", kind: kind as Kind, src: link.href, id: artifact, name: link.dataset.name!, caption: link.dataset.caption!, element: link }
    const image = link.querySelector("img")
    const isLoaded = image !== null && image.naturalWidth > 0
    const { picture = "", name = "", caption = "", width, height } = link.dataset
    // One that is not loaded yet has the shape that the server read, or else the screen's until it is.
    const size = isLoaded ? { width: image.naturalWidth, height: image.naturalHeight } : { width: Number(width) || innerWidth, height: Number(height) || innerHeight }
    return { type: "image", kind: "image", src: link.href, ...size, id: picture, name, caption, msrc: isLoaded ? link.href : undefined, element: link }
  })
  const viewer = new PhotoSwipe({
    paddingFn: (_, { type }) => (type === "image" ? around() : { top: 0, right: 0, bottom: 0, left: 0 }),
    dataSource: all, index: links.indexOf(pressed as HTMLAnchorElement), bgOpacity: 1, loop: false, counter: false, zoom: false, close: false,
    arrowPrev: matchMedia("(pointer: fine)").matches, arrowNext: matchMedia("(pointer: fine)").matches,
    secondaryZoomLevel: (level) => Math.max(1, level.fit * 2.5), maxZoomLevel: (level) => Math.max(3, level.fit * 6),
  })
  const roots = new Set<Root>()
  const unmount = (root: Root) => { if (roots.delete(root)) setTimeout(() => root.unmount()) }
  viewer.on("contentLoad", (event) => {
    const { content } = event
    if (content.type !== "slide") return
    event.preventDefault()
    const { kind, src, id, name, caption } = content.data as Shown
    const element = document.createElement("div")
    element.className = "pswp__content flex items-center justify-center px-3 pt-[calc(env(safe-area-inset-top)+3.5rem)] pb-[calc(max(env(safe-area-inset-bottom),0.75rem)+3.25rem)] md:px-20 md:py-16"
    leaveToReader(element)
    const root = createRoot(element)
    roots.add(root)
    root.render(<Slide viewer={viewer} index={content.index} of={{ kind, src, id, name, caption }} />)
    viewer.on("contentDestroy", (gone) => { if (gone.content === content) unmount(root) })
    content.element = element
    content.onLoaded()
  })
  viewer.on("destroy", () => roots.forEach(unmount))
  followFinger(viewer)
  // A picture grows out of its place on the page and goes back there. What is not one fades.
  viewer.on("change", () => { viewer.options.showHideAnimationType = all[viewer.currIndex]!.kind === "image" ? "zoom" : "fade" })
  viewer.on("loadComplete", ({ content }) => {
    const picture = content.data as Shown
    if (picture.kind !== "image") return
    const image = content.element as HTMLImageElement | undefined
    if (!image?.naturalWidth || (picture.width === image.naturalWidth && picture.height === image.naturalHeight)) return
    Object.assign(picture, { width: image.naturalWidth, height: image.naturalHeight })
    viewer.refreshSlideContent(content.index)
  })
  viewer.on("uiRegister", () => viewer.ui!.registerElement({
    name: "tools", appendTo: "root",
    onInit: (element) => {
      const root = createRoot(element)
      root.render(<Tools viewer={viewer} all={all} />)
      roots.add(root)
    },
  }))
  viewer.init()
}

// What is read or used in the viewer, which takes the mouse, the wheel and the keys up and down for itself.
const readIn = ({ target }: Event) => (target as Element).closest<HTMLElement>("[data-reads]")
const VIDEO_CONTROLS = 64
function leaveToReader(element: HTMLElement) {
  element.addEventListener("pointerdown", (event) => {
    const reads = readIn(event)
    // A finger goes on to the next one, but for where it moves through a video.
    if (reads && (event.pointerType === "mouse" || (reads.matches("video") && event.clientY > reads.getBoundingClientRect().bottom - VIDEO_CONTROLS))) event.stopPropagation()
  })
  element.addEventListener("wheel", (event) => { if (readIn(event)) event.stopPropagation() })
  element.addEventListener("keydown", (event) => { if (/^Arrow(Up|Down)$/.test(event.key) && readIn(event)) event.stopPropagation() })
}
function followFinger(viewer: PhotoSwipe) {
  let from: PointerEvent | null = null
  // While something is dragged no frame takes the mouse, which would keep the end of it to itself (`style.css`).
  const setDragged = (is: boolean) => viewer.element?.classList.toggle("is-dragged", is)
  viewer.on("pointerDown", () => setDragged(true))
  viewer.on("pointerUp", () => setDragged(false))
  viewer.on("pointerDown", ({ originalEvent }) => { from = readIn(originalEvent) ? originalEvent as PointerEvent : null })
  // Up and down it scrolls what is read, which neither moves nor closes the viewer.
  viewer.on("pointerMove", (event) => {
    const { clientX, clientY } = event.originalEvent as PointerEvent
    if (from && !viewer.gestures.isDragging && Math.abs(clientY - from.clientY) >= Math.abs(clientX - from.clientX)) event.preventDefault()
  })
  viewer.on("tapAction", (event) => { if ((event.originalEvent.target as Element).closest("a, video")) event.preventDefault() })
}

const canShare = typeof navigator.canShare === "function"
// Seen on a white picture and on the black around it.
const solid = "bg-neutral-800/90 text-white"
const round = cn("pointer-events-auto rounded-full hover:bg-neutral-700 hover:text-white dark:hover:bg-neutral-700", solid)

const wrongOr = (saved: "saved" | "failed" | "denied" | null, about: string) =>
  saved === "denied" ? "Allow Choreo to add photos in the iPhone's Settings" : saved === "failed" ? "This could not be saved" : about

function Tools({ viewer, all }: { viewer: PhotoSwipe; all: Shown[] }) {
  const [at, setAt] = useState(viewer.currIndex)
  const [file, setFile] = useState<File | null>(null)
  const [saved, setSaved] = useState<"saved" | "failed" | "denied" | null>(null)
  const { kind, id, src, name, caption } = all[at]!
  useEffect(() => { viewer.on("change", () => setAt(viewer.currIndex)) }, [viewer])
  // Ready before it is asked for, since only a press may open what shares it.
  useEffect(() => {
    setFile(null); setSaved(null)
    if (!canShare || kind !== "image") return
    const stop = new AbortController()
    fetch(src, { signal: stop.signal }).then(async (got) => { if (got.ok) { const blob = await got.blob(); setFile(new File([blob], name, { type: blob.type })) } }).catch(() => {})
    return () => stop.abort()
  }, [kind, src, name])
  useEffect(() => {
    const heard = ({ detail }: WindowEventMap["saved"]) => setSaved(detail)
    addEventListener("saved", heard)
    return () => removeEventListener("saved", heard)
  }, [])
  const toPhotos = app?.photos === true && kind === "image"
  const told = wrongOr(saved, kind === "image" ? caption : caption || name)
  return (
    <>
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-3 pt-[calc(env(safe-area-inset-top)+0.25rem)]">
        <Button variant="ghost" size="icon-lg" className={round} aria-label="Close" onClick={() => viewer.close()}><XIcon className="size-5" /></Button>
        {all.length > 1 && <span className={cn("rounded-full px-3 py-1.5 text-sm tabular-nums", solid)}>{at + 1} of {all.length}</span>}
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        {canShare && kind === "image" && <Button variant="ghost" size="icon-lg" className={round} aria-label="Share" disabled={!file} onClick={() => { if (file) void navigator.share({ files: [file] }).catch(() => {}) }}><ShareIcon className="size-5" /></Button>}
        <p role="status" className="flex min-w-0 flex-1 justify-center text-sm">{told && <span className={cn("rounded-[1.125rem] px-3.5 py-2 text-center wrap-anywhere", solid)}><Written>{told}</Written></span>}</p>
        {kind === "image" || kind === "video"
          ? <Button nativeButton={false} variant="ghost" size="icon-lg" className={round} aria-label={saved === "saved" ? "Saved" : toPhotos ? "Save to Photos" : "Save"} render={<a {...(toPhotos ? { href: `choreo:save/${id}` } : saves(src, name))} />}>{saved === "saved" ? <CheckIcon className="size-5" /> : <DownloadIcon className="size-5" />}</Button>
          : kind !== "download" && <Button nativeButton={false} variant="ghost" size="icon-lg" className={round} aria-label="Open by itself" render={<a href={src} target="_blank" rel="noopener" />}><ExternalLinkIcon className="size-5" /></Button>}
      </div>
    </>
  )
}
