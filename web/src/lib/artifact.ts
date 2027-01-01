// What kind of thing an artifact is on the page, and how what is in it gets there.
import { useEffect, useState } from "react"
import { app } from "@/lib/app"
import type { Artifact } from "@/lib/live"

export type Kind = "image" | "video" | "page" | "pdf" | "text" | "download"
export const kindOf = ({ shown, type }: Artifact): Kind =>
  shown !== "open" ? shown : type.startsWith("text/html") ? "page" : type === "application/pdf" ? "pdf" : "text"

// An app from before this would open each frame in a browser.
export const canFrame = !app || app.frames === true
export const framedSrc = (id: string) => `/framed/${id}`

// Reads at most the first `bytes` of a text. `isCut`: there is more of it.
export type Text = { text: string; isCut: boolean }
export function useText(src: string, bytes: number, on = true) {
  const [text, setText] = useState<Text | "failed" | null>(null)
  useEffect(() => {
    if (!on) return
    const stop = new AbortController()
    fetch(src, { signal: stop.signal, headers: { range: `bytes=0-${bytes - 1}` } }).then(async (got) => {
      if (!got.ok) throw new Error(`${got.status}`)
      const size = Number(got.headers.get("content-range")?.split("/")[1])
      // A letter that is cut in two at the end is left out, and so are the colours of a log.
      const text = new TextDecoder().decode(await got.arrayBuffer(), { stream: true }).replace(/\x1b\[[\d;]*[A-Za-z]/g, "")
      setText({ text, isCut: size > bytes })
    }).catch(() => { if (!stop.signal.aborted) setText("failed") })
    return () => stop.abort()
  }, [src, bytes, on])
  return text
}
