// PROTOTYPE: one artifact, large, whatever it is. The viewer and the gallery both show this.
import { DownloadIcon, ExternalLinkIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { hostOf, KINDS, nameOf, type Entry } from "./entries"
import { Text, Thumb, useText } from "./thumb"

export const isTouch = () => matchMedia("(pointer: coarse)").matches
export const opens = (entry: Entry) => entry.kind === "download" ? { download: entry.name } : entry.href.startsWith("itms-services:") ? {} : { target: "_blank", rel: "noopener" }

function Document({ entry }: { entry: Entry }) {
  const text = useText(entry, true)
  return <div data-reads className="h-full w-full max-w-3xl touch-pan-y overflow-y-auto overscroll-contain rounded-lg bg-white p-5 text-left text-sm text-neutral-900 shadow-sm ring-1 ring-black/10 sm:p-10 dark:bg-neutral-900 dark:text-neutral-100 dark:ring-white/15">{text !== null && <Text entry={entry} text={text} />}</div>
}

export function Slide({ entry }: { entry: Entry }) {
  const { kind, href } = entry
  if (kind === "image") return <img src={href} alt={nameOf(entry)} draggable={false} className="max-h-full max-w-full rounded-sm object-contain" />
  if (kind === "video") return <video data-reads src={href} controls playsInline preload="metadata" className="max-h-full max-w-full rounded-lg bg-black" />
  if (kind === "document" && entry.extension !== "pdf") return <Document entry={entry} />
  // A finger on a frame is the frame's, so there it only shows, and going on to the next still works. A phone draws only the first page of a PDF.
  if (kind === "page" || (kind === "document" && !isTouch())) return <iframe data-reads src={href} title={nameOf(entry)} className="size-full max-w-6xl rounded-lg border-0 bg-white shadow-sm ring-1 ring-black/10 pointer-coarse:pointer-events-none" />
  return (
    <div className="flex max-w-full flex-col items-center gap-4 p-6 text-center">
      <div className="relative size-44"><Thumb entry={entry} whole /></div>
      <div className="max-w-sm wrap-anywhere"><p className="font-medium">{nameOf(entry)}</p><p className="text-sm opacity-60">{kind === "link" ? hostOf(entry) : entry.caption ? entry.name : KINDS[kind].one}</p></div>
      <Button data-reads nativeButton={false} render={<a href={href} {...opens(entry)} />}>{kind === "download" ? <><DownloadIcon />Download</> : <><ExternalLinkIcon />Open</>}</Button>
    </div>
  )
}
