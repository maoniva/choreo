import { DownloadIcon, FileTextIcon, FilmIcon, LinkIcon, PackageIcon } from "lucide-react"
import type { ReactNode } from "react"
import { Picture } from "@/components/artifacts"
import { pictureLink } from "@/components/viewer"
import { Age, OutLink } from "@/components/links"
import { Row, Rows } from "@/components/section"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { useLive, type Artifact, type Post, type Spec } from "@/lib/live"
import { postsOf } from "@/lib/posts"
import { useLabel } from "@/lib/workspace"

const FILE_ICONS = { video: FilmIcon, download: DownloadIcon } as Record<string, typeof FileTextIcon | undefined>

// A pull request is how the work got in, not something made for the owner. The spec's own is in its pane.
const isPull = (url: string) => /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(url)

// What agents posted that can be opened, whether a link, a photo, a video or another file, newest first.
export function ArtifactsTab({ spec, posts }: { spec?: Spec; posts?: Post[] }) { // PROTOTYPE: also of posts by themselves.
  const { groups } = useLive()
  const rows = (posts ?? postsOf(groups, spec!)).flatMap((post) => [
    ...post.links.filter(({ url }) => !isPull(url)).map(({ label, url }, index) => <LinkRow key={`${post.kind} ${post.key} ${index}`} href={url} title={label}>{post.title && `${post.title} · `}<From post={post} /></LinkRow>),
    ...post.artifacts.map((file) => <File key={file.id} post={post} file={file} />),
  ])
  if (rows.length === 0) return (
    <Empty><EmptyHeader><EmptyMedia variant="icon"><PackageIcon /></EmptyMedia><EmptyTitle>No artifacts yet</EmptyTitle><EmptyDescription>Links, photos, videos and other files show here as agents post them.</EmptyDescription></EmptyHeader></Empty>
  )
  return <div data-pictures><Rows>{rows}</Rows></div>
}

const From = ({ post }: { post: Post }) => { const labelOf = useLabel(); return <>{post.ticket && `${labelOf(post.workspace, post.ticket)} · `}<Age since={post.postedAt} past /></> }

function LinkRow({ href, title, children }: { href: string; title: string; children: ReactNode }) {
  return (
    <Row render={<OutLink href={href} />}>
      <ItemMedia className="size-10 rounded-sm bg-muted" variant="icon"><LinkIcon /></ItemMedia>
      <ItemContent><ItemTitle>{title}</ItemTitle><ItemDescription>{children}</ItemDescription></ItemContent>
    </Row>
  )
}
function File({ post, file }: { post: Post; file: Artifact }) {
  const Icon = FILE_ICONS[file.shown] ?? FileTextIcon
  const src = `/media/${file.id}`
  return (
    <Row render={<a href={src} {...(file.shown === "image" ? pictureLink(file) : file.shown === "download" ? { download: file.name } : { target: "_blank", rel: "noopener" })} />}>
      {file.shown === "image" ? <ItemMedia variant="image" className="relative bg-muted"><Picture src={src} alt="" /></ItemMedia> : <ItemMedia className="size-10 rounded-sm bg-muted" variant="icon"><Icon /></ItemMedia>}
      <ItemContent className="min-w-0"><ItemTitle className="line-clamp-2 wrap-anywhere">{file.caption || file.name}</ItemTitle><ItemDescription className="wrap-anywhere">{file.caption && `${file.name} · `}<From post={post} /></ItemDescription></ItemContent>
    </Row>
  )
}
