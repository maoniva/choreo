import { DownloadIcon, FileTextIcon, ImageOffIcon } from "lucide-react"
import { useState } from "react"
import { useSpoken, Written } from "@/components/ticket-number"
import { Attachment, AttachmentContent, AttachmentDescription, AttachmentGroup, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@/components/ui/attachment"
import { pictureLink } from "@/components/viewer"
import { Spinner } from "@/components/ui/spinner"
import { app } from "@/lib/app"
import type { Artifact } from "@/lib/live"
import { cn } from "@/lib/utils"
import type { Shape } from "../../../src/shared.ts"

// Its frame is `relative`, and holds the mark of a picture still on its way or one that cannot be shown.
export function Picture({ src, alt, onSize }: { src: string; alt: string; onSize?: (size: Shape) => void }) {
  const [is, setIs] = useState<"loading" | "shown" | "failed">("loading")
  return (
    <>
      <img src={src} alt={alt} loading="lazy" className={cn(is !== "shown" && "opacity-0")} onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => { setIs("shown"); onSize?.({ width, height }) }} onError={() => setIs("failed")} />
      {is !== "shown" && <span className="absolute inset-0 flex items-center justify-center text-muted-foreground">{is === "loading" ? <Spinner /> : <ImageOffIcon role="img" aria-label="Could not be loaded" className="size-4" />}</span>}
    </>
  )
}

// As wide as the picture in it will be, before it is loaded: 13rem high, and at most 18rem wide. One whose shape is not known gets its width as it loads.
const roomFor = ({ width, height }: Shape) => (width === null ? undefined : { width: `min(18rem, ${(13 * width) / height}rem)` })

// Whether `loaded` is the shape of `own` but for rounding: each of its sides can be a pixel off. That is much of a small side, as where a
// browser makes a dense photo of 33 by 100 one of 17 by 50.
export const isAlike = (own: Shape, loaded: Shape) => own.width !== null && loaded.width !== null && own.width * (loaded.height - 1) <= (loaded.width + 1) * own.height && own.width * (loaded.height + 1) >= (loaded.width - 1) * own.height

function Photo({ of }: { of: Artifact }) {
  // Once it is loaded it is its own shape that counts, should the server have read another. What is only rounded otherwise moves nothing.
  const [loaded, setLoaded] = useState<Shape | null>(null)
  const shape = loaded?.width && !isAlike(of, loaded) ? loaded : of
  const src = `/media/${of.id}`
  const title = useSpoken()(of.caption || of.name)
  return (
    <a href={src} {...pictureLink(of)} aria-label={`Open ${title}`} style={roomFor(shape)} className={cn("relative block h-52 rounded-xl outline-none [-webkit-touch-callout:none] focus-visible:ring-[3px] focus-visible:ring-ring/50 has-[span]:bg-muted [&_img]:h-full [&_img]:rounded-xl [&_img]:object-cover", shape.width === null ? "w-fit has-[span]:min-w-24 [&_img]:w-auto [&_img]:max-w-72" : "[&_img]:w-full")}>
      <Picture src={src} alt={title} onSize={setLoaded} />
    </a>
  )
}

export function Artifacts({ of }: { of: Artifact[] }) {
  const spoken = useSpoken()
  const pictures = of.filter((each) => each.shown === "image")
  const videos = of.filter((each) => each.shown === "video")
  const files = of.filter((each) => each.shown !== "image" && each.shown !== "video")
  const src = (each: Artifact) => `/media/${each.id}`
  return (
    <>
      {pictures.length > 0 && (
        // It starts where the text does and scrolls from one edge to the other, out over the list's margins (`--gutter`).
        <div className="relative -mx-(--gutter)">
        <AttachmentGroup className="scroll-fade-none scroll-px-(--gutter) px-(--gutter)">
          {pictures.map((each) => (
            <figure key={each.id} className="flex-none snap-start has-[figcaption]:min-w-40">
              <Photo of={each} />
              {/* It adds nothing to the width, which is the picture's, or 10rem below a narrower one. */}
              {each.caption && <figcaption className="pt-1 text-[13px] wrap-anywhere text-muted-foreground contain-inline-size"><Written>{each.caption}</Written></figcaption>}
            </figure>
          ))}
        </AttachmentGroup>
        {/* The edge of the screen stays the page's, for the swipe to the list of runs. */}
        <span aria-hidden className="absolute inset-y-0 left-0 w-(--gutter) touch-pan-y md:hidden" />
        </div>
      )}
      {videos.map((each) => (
        <figure key={each.id} className="w-full max-w-sm">
          <video className="max-h-96 w-full rounded-xl border bg-muted" width={each.width ?? undefined} height={each.height ?? undefined} src={src(each)} controls playsInline preload="metadata" />
          {each.caption && <figcaption className="px-1 pt-1 text-[13px] text-muted-foreground"><Written>{each.caption}</Written></figcaption>}
        </figure>
      ))}
      {files.map((each) => { // The app leaves a download to the browser too.
        const download = each.shown === "download"
        return (
          <Attachment key={each.id} className="border-0 bg-transparent p-0! focus-within:ring-0 has-focus-visible:ring-3 has-[>a,>button]:hover:bg-transparent">
            <AttachmentMedia className="w-5 bg-transparent">{download ? <DownloadIcon /> : <FileTextIcon />}</AttachmentMedia>
            <AttachmentContent><AttachmentTitle className="group-hover/attachment:underline"><Written>{each.caption || each.name}</Written></AttachmentTitle><AttachmentDescription>{each.caption ? each.name : download ? "Download" : "Open"}</AttachmentDescription></AttachmentContent>
            <AttachmentTrigger render={<a href={src(each)} aria-label={`${download ? "Download" : "Open"} ${spoken(each.caption || each.name)}`} {...(download && !app ? { download: each.name } : { target: "_blank", rel: "noopener" })} />} />
          </Attachment>
        )
      })}
    </>
  )
}
