import { ImageOffIcon, LinkIcon, PackageIcon, PlayIcon, SmartphoneIcon } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"
import { isAlike, Picture } from "@/components/artifacts"
import { OutLink } from "@/components/links"
import { useSpoken, Written } from "@/components/ticket-number"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { SmallPage, SmallText, useIsNear } from "@/components/small"
import { artifactLink } from "@/components/viewer"
import { canFrame, kindOf } from "@/lib/artifact"
import { useLive, useNow, type Artifact, type Post, type Spec } from "@/lib/live"
import { postsOf } from "@/lib/posts"
import { cn } from "@/lib/utils"
import { GAP, inRows, type Placed } from "@/lib/wall"
import { clock, dayOf, playingTime } from "@/lib/words"
import { useLabel } from "@/lib/workspace"
import type { Link, Shape } from "../../../src/shared.ts"

export type Entry = { id: string; ratio: number } & ({ link: Link; file: null } | { link: null; file: Artifact })

// A pull request is how the work got in, not something made for the owner. The spec's own is in its pane.
const isPull = ({ url }: Link) => /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(url)
const LYING = 4 / 3, STANDING = 3 / 4
// It stays so whatever is loaded later, so that no row changes.
const ratioOf = (file: Artifact) => {
  if (file.width !== null) return file.width / file.height
  if (file.shown === "video") return 16 / 9
  return file.shown === "image" || file.type.startsWith("text/html") ? LYING : STANDING
}
export const entriesOf = (post: Post): Entry[] => [
  ...post.links.filter((link) => !isPull(link)).map((link, index) => ({ id: `link ${index}`, ratio: LYING, link, file: null })),
  ...post.artifacts.map((file) => ({ id: file.id, ratio: ratioOf(file), link: null, file })),
]

type Shown = { post: Post; entries: Entry[] }

// What agents posted that can be opened, whether a link, a photo, a video or another file. What came in one post stands together, the newest first.
export function ArtifactsTab({ spec }: { spec: Spec }) {
  const { groups } = useLive()
  const posts = postsOf(groups, spec).map((post) => ({ post, entries: entriesOf(post) })).filter(({ entries }) => entries.length > 0)
  if (posts.length === 0) return (
    <Empty><EmptyHeader><EmptyMedia variant="icon"><PackageIcon /></EmptyMedia><EmptyTitle>No artifacts yet</EmptyTitle><EmptyDescription>Links, photos, videos and other files show here as agents post them.</EmptyDescription></EmptyHeader></Empty>
  )
  return <Wall posts={posts} />
}

function Wall({ posts }: { posts: Shown[] }) {
  const now = useNow()
  const labelOf = useLabel()
  const spoken = useSpoken()
  const { ruler, width } = useWidth()
  const dayAt = (index: number) => (posts[index] ? dayOf(posts[index].post.postedAt, now) : null)
  return (
    <div data-pictures data-wall className="px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+2.5rem)] text-sm">
      <div ref={ruler} />
      {width > 0 && posts.map(({ post, entries }, index) => (
        <section key={`${post.kind} ${post.key}`} aria-label={spoken(post.title) || dayAt(index)!} className="not-last:pb-9">
          {dayAt(index) !== dayAt(index - 1) && <Marker className="justify-center pb-3 text-xs font-medium"><MarkerContent>{dayAt(index)}</MarkerContent></Marker>}
          <div className="flex items-baseline gap-2 pb-2.5">
            {post.title && <h2 className="min-w-0 font-semibold wrap-anywhere"><Written>{post.title}</Written></h2>}
            <p className="shrink-0 text-xs text-muted-foreground tabular-nums">{post.ticket && <><Written>{labelOf(post.workspace, post.ticket)}</Written> · </>}<time dateTime={post.postedAt} title={new Date(post.postedAt).toLocaleString()}>{clock(post.postedAt)}</time></p>
          </div>
          <Tiles of={entries} width={width} />
        </section>
      ))}
    </div>
  )
}

// How wide what it measures is.
function useWidth() {
  const ruler = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    // Hidden, it has no width, and the wall stays as it was.
    const look = () => { const { width } = ruler.current!.getBoundingClientRect(); if (width > 0) setWidth(width) }
    look()
    const resized = new ResizeObserver(look)
    resized.observe(ruler.current!)
    return () => resized.disconnect()
  }, [])
  return { ruler, width }
}
const Tiles = ({ of, width }: { of: Entry[]; width: number }) => <div className="flex flex-wrap gap-y-4" style={{ columnGap: GAP }}>{inRows(of, width).map((each) => <Tile key={each.of.id} placed={each} />)}</div>
// What came in one post, wherever that shows by itself.
export function PostTiles({ of }: { of: Entry[] }) {
  const { ruler, width } = useWidth()
  return <div data-pictures className="text-sm"><div ref={ruler} />{width > 0 && <Tiles of={of} width={width} />}</div>
}

function Tile({ placed: { of: { link, file }, width, rowHeight, height } }: { placed: Placed<Entry> }) {
  const name = link ? link.label : file.caption || file.name
  const own = {
    "data-tile": true, style: { width }, className: "group/tile flex shrink-0 flex-col gap-1.5 text-[13px] leading-snug outline-none",
    children: <>
      {/* One that is lower than its row stands on the same line as the others. */}
      <span className="flex items-end" style={{ height: rowHeight }}>
        <span data-frame style={{ height }} className="relative block w-full overflow-hidden rounded-lg ring-1 ring-black/10 transition-[filter] group-hover/tile:brightness-95 group-focus-visible/tile:ring-3 group-focus-visible/tile:ring-ring dark:ring-white/15 dark:group-hover/tile:brightness-110">
          {link ? <Site url={link.url} /> : <Small of={file} width={width} height={height} />}
        </span>
      </span>
      <span className="line-clamp-2 wrap-anywhere" title={name}><Written to={link?.url}>{name}</Written></span>
    </>,
  }
  if (link) return <OutLink href={link.url} {...own} />
  return <a href={srcOf(file)} {...artifactLink(file)} {...own} />
}
const srcOf = ({ id }: Artifact) => `/media/${id}`

function Small({ of, width, height }: { of: Artifact; width: number; height: number }) {
  const room = { width, height }
  const ending = <Ending of={of} />
  switch (kindOf(of)) {
    case "image": return <Photo of={of} />
    case "video": return <Film of={of} />
    case "page": return canFrame ? <SmallPage id={of.id} {...room} /> : ending
    case "text": return <SmallText src={srcOf(of)} {...room} otherwise={ending} />
    default: return ending
  }
}

// One whose shape was not known, or turns out to be another, is whole in the room it has. A very tall one is else cut at its foot.
const isWhole = (file: Artifact, loaded: Shape | null) => file.width === null || (loaded !== null && !isAlike(file, loaded))

function Photo({ of }: { of: Artifact }) {
  const [loaded, setLoaded] = useState<Shape | null>(null)
  return <span className={cn("absolute inset-0 has-[span]:bg-muted [&_img]:size-full [&_img]:object-cover [&_img]:object-top", isWhole(of, loaded) && "bg-muted [&_img]:object-contain [&_img]:object-center")}><Picture src={srcOf(of)} alt="" onSize={setLoaded} /></span>
}

function Film({ of }: { of: Artifact }) {
  const frame = useRef<HTMLVideoElement>(null)
  const isNear = useIsNear(frame)
  const [loaded, setLoaded] = useState<Shape | null>(null)
  const [seconds, setSeconds] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-muted text-muted-foreground">
      {/* Safari shows a frame only of a video that is to begin at a time. */}
      <video ref={frame} src={isNear ? `${srcOf(of)}#t=0.001` : undefined} preload="metadata" muted playsInline tabIndex={-1} aria-hidden className={cn("pointer-events-none absolute inset-0 size-full", isWhole(of, loaded) ? "object-contain" : "object-cover object-top")} onError={() => setFailed(true)}
        onLoadedMetadata={({ currentTarget: { duration, videoWidth: width, videoHeight: height } }) => { setSeconds(duration); if (width > 0) setLoaded({ width, height }) }} />
      {failed ? <ImageOffIcon role="img" aria-label="Could not be loaded" className="size-4" /> : <span className="relative flex size-9 items-center justify-center rounded-full bg-black/55 text-white"><PlayIcon role="img" aria-label="Video" className="size-4 translate-x-px fill-current" /></span>}
      {seconds !== null && Number.isFinite(seconds) && <span className="absolute right-1.5 bottom-1.5 rounded bg-black/60 px-1 text-[11px] leading-4 font-medium text-white tabular-nums">{playingTime(seconds)}</span>}
    </span>
  )
}

const plain = "absolute inset-0 flex flex-col items-center justify-center gap-2 px-2"
function Ending({ of: { name } }: { of: Artifact }) {
  const ending = /\.(\w{1,20})$/.exec(name)?.[1] ?? "file"
  return <span className={cn(plain, "bg-muted font-mono font-semibold text-muted-foreground uppercase", ending.length > 7 ? "text-xs" : "text-xl")}><span className="max-w-full truncate">{ending}</span></span>
}
function Site({ url }: { url: string }) {
  const { protocol, host } = new URL(url)
  const isInstall = protocol === "itms-services:"
  const Icon = isInstall ? SmartphoneIcon : LinkIcon
  return <span className={cn(plain, "bg-link/10 text-xs font-medium text-link")}><Icon className="size-6" /><span className="max-w-full truncate">{isInstall ? "Install on iPhone" : host.replace(/^www\./, "")}</span></span>
}
