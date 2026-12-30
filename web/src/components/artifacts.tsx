import { DownloadIcon, FileTextIcon } from "lucide-react"
import { Attachment, AttachmentContent, AttachmentDescription, AttachmentGroup, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@/components/ui/attachment"
import type { Artifact } from "@/lib/live"

export function Artifacts({ of }: { of: Artifact[] }) {
  const pictures = of.filter((each) => each.shown === "image")
  const videos = of.filter((each) => each.shown === "video")
  const files = of.filter((each) => each.shown !== "image" && each.shown !== "video")
  const src = (each: Artifact) => `/media/${each.id}`
  return (
    <>
      {pictures.length > 0 && (
        <AttachmentGroup className="w-full">
          {pictures.map((each) => (
            <Attachment key={each.id} orientation="vertical" className="w-40 has-data-[slot=attachment-content]:w-40">
              <AttachmentMedia variant="image"><img src={src(each)} alt={each.caption || each.name} loading="lazy" /></AttachmentMedia>
              <AttachmentContent><AttachmentTitle className="whitespace-normal">{each.caption || each.name}</AttachmentTitle></AttachmentContent>
              <AttachmentTrigger render={<a href={src(each)} target="_blank" rel="noopener" aria-label={`Open ${each.caption || each.name}`} />} />
            </Attachment>
          ))}
        </AttachmentGroup>
      )}
      {videos.map((each) => (
        <figure key={each.id} className="w-full max-w-sm">
          <video className="max-h-96 w-full rounded-xl border bg-muted" src={src(each)} controls playsInline preload="metadata" />
          {each.caption && <figcaption className="px-1 pt-1 text-xs text-muted-foreground">{each.caption}</figcaption>}
        </figure>
      ))}
      {files.map((each) => {
        const download = each.shown === "download"
        return (
          <Attachment key={each.id}>
            <AttachmentMedia>{download ? <DownloadIcon /> : <FileTextIcon />}</AttachmentMedia>
            <AttachmentContent><AttachmentTitle>{each.caption || each.name}</AttachmentTitle><AttachmentDescription>{each.caption ? each.name : download ? "Download" : "Open"}</AttachmentDescription></AttachmentContent>
            <AttachmentTrigger render={<a href={src(each)} aria-label={`${download ? "Download" : "Open"} ${each.caption || each.name}`} {...(download ? { download: each.name } : { target: "_blank", rel: "noopener" })} />} />
          </Attachment>
        )
      })}
    </>
  )
}
