// PROTOTYPE: what stands for each kind. Pictures and videos are themselves, html is the page itself made small, text is its first lines
// on a sheet, and what has no look of its own is a sheet with its ending or a card with its site.
import { ImageOffIcon, LinkIcon, PlayIcon, SmartphoneIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Prose } from "@/components/prose"
import { cn } from "@/lib/utils"
import { hostOf, type Entry } from "./entries"

const PAGE = 900 // How wide a page takes its window to be.
const SHEET = 420

// What is inside is laid out `width` wide and made as small as its frame.
function Scaled({ width, children }: { width: number; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ scale: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const look = () => { const { clientWidth, clientHeight } = frame.current!; if (clientWidth > 0) setSize({ scale: clientWidth / width, height: (clientHeight * width) / clientWidth }) }
    const resized = new ResizeObserver(look)
    resized.observe(frame.current!)
    look()
    return () => resized.disconnect()
  }, [width])
  return <div ref={frame} className="absolute inset-0 overflow-hidden">{size && <div className="origin-top-left" style={{ width, height: size.height, transform: `scale(${size.scale})` }}>{children}</div>}</div>
}

const texts = new Map<string, Promise<string>>()
export function useText({ id, href }: Entry, all = false) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    const key = `${id} ${all}`
    if (!texts.has(key)) texts.set(key, fetch(href, all ? {} : { headers: { range: "bytes=0-1500" } }).then((got) => got.text()))
    void texts.get(key)!.then(setText)
  }, [id, href, all])
  return text
}
export const Text = ({ entry, text }: { entry: Entry; text: string }) => entry.extension === "md" ? <Prose text={text} /> : <pre className="font-mono text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere">{text}</pre>
function Lines({ entry }: { entry: Entry }) {
  const text = useText(entry)
  return <Scaled width={SHEET}><div className="p-9 text-lg">{text !== null && <Text entry={entry} text={text} />}</div></Scaled>
}

const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`
const sheet = "relative overflow-hidden bg-white text-neutral-800 shadow-sm ring-1 ring-black/10 dark:bg-neutral-900 dark:text-neutral-200 dark:ring-white/15"

// `whole` shows all of it within its frame, and otherwise it fills the frame.
export function Thumb({ entry, whole = false }: { entry: Entry; whole?: boolean }) {
  const { kind, href, extension } = entry
  const [failed, setFailed] = useState(false)
  const [length, setLength] = useState<number | null>(null)
  const [shape, setShape] = useState(16 / 9)
  const fits = whole ? "max-h-full max-w-full rounded-md object-contain shadow-sm ring-1 ring-black/10 dark:ring-white/15" : "size-full object-cover"
  const frame = (inner: ReactNode) => <span aria-hidden className={cn("pointer-events-none absolute inset-0 flex items-center justify-center select-none", whole && "p-[6%]")}>{inner}</span>
  if (failed) return frame(<span className="flex flex-col items-center gap-1 text-muted-foreground"><ImageOffIcon className="size-6" /></span>)
  if (kind === "image") return frame(<img src={href} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} className={cn(fits, !whole && "object-top")} />)
  if (kind === "video") return frame(
    <span className={cn("relative flex", whole ? (shape < 1 ? "h-full" : "w-full") : "size-full")} style={whole ? { aspectRatio: shape } : {}}>
      <video src={`${href}#t=0.9`} preload="metadata" muted playsInline onLoadedMetadata={({ currentTarget: { duration, videoWidth, videoHeight } }) => { setLength(duration); if (videoHeight) setShape(videoWidth / videoHeight) }} className={cn(fits, whole && "size-full")} />
      <span className="absolute inset-0 m-auto flex size-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm"><PlayIcon className="size-4 translate-x-px fill-current" /></span>
      {length !== null && <span className="absolute right-1.5 bottom-1.5 rounded bg-black/60 px-1 text-[11px] leading-4 font-medium text-white tabular-nums">{time(length)}</span>}
    </span>)
  if (kind === "page") return frame(<span className={cn(sheet, whole ? "aspect-[4/3] w-full rounded-md" : "size-full")}><Scaled width={PAGE}><iframe src={href} sandbox="" loading="lazy" tabIndex={-1} title="" className="size-full border-0 bg-white" /></Scaled></span>)
  if (kind === "document" && extension !== "pdf") return frame(<span className={cn(sheet, whole ? "aspect-[3/4] h-full rounded-md" : "size-full")}><Lines entry={entry} /></span>)
  if (kind === "link") {
    const Icon = href.startsWith("itms-services:") ? SmartphoneIcon : LinkIcon
    return frame(<span className={cn("@container flex flex-col items-center justify-center gap-[8%] bg-link/10 text-link", whole ? "aspect-[4/3] w-full rounded-md ring-1 ring-link/25" : "size-full")}><Icon className="size-[clamp(1rem,22cqw,2.25rem)]" /><span className="max-w-full truncate px-2 text-[clamp(9px,8cqw,14px)] font-medium">{hostOf(entry)}</span></span>)
  }
  // A PDF or a download: only its ending is known.
  return frame(<span className={cn("@container flex items-center justify-center", whole ? cn(sheet, "aspect-[3/4] h-full rounded-md [clip-path:polygon(0_0,72%_0,100%_21%,100%_100%,0_100%)]") : "size-full bg-muted")}>
    {whole && <span className="absolute top-0 right-0 aspect-square w-[28%] bg-neutral-200 dark:bg-neutral-700" />}
    <span className="font-mono text-[clamp(10px,24cqw,2rem)] font-semibold text-muted-foreground uppercase">{extension}</span>
  </span>)
}
