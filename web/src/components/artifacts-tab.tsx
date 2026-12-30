import { CircleDotIcon, DownloadIcon, FileTextIcon, FilmIcon, GitPullRequestIcon, LinkIcon, PackageIcon } from "lucide-react"
import type { ReactNode } from "react"
import { Age, OutLink } from "@/components/links"
import { Prose } from "@/components/prose"
import { PostLinks } from "@/components/said"
import { Row, Rows, Section } from "@/components/section"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { useLive, type Artifact, type Post, type Spec } from "@/lib/live"
import { postsOf } from "@/lib/posts"

const FILE_ICONS = { video: FilmIcon, download: DownloadIcon } as Record<string, typeof FileTextIcon | undefined>

// Everything of a spec that can be opened: its builds, its links and the files agents attached.
export function ArtifactsTab({ spec }: { spec: Spec }) {
  const { state } = useLive()
  const posts = postsOf(state, spec)
  const builds = posts.filter((post) => post.replaces !== null)
  const files = posts.flatMap((post) => post.artifacts.map((file) => ({ post, file })))
  const linked = posts.filter((post) => post.replaces === null).flatMap((post) => post.links.flatMap(({ label, url }) => (url ? [{ post, label, url }] : [])))
  const links = (spec.url ? 1 : 0) + (spec.pr ? 1 : 0) + linked.length
  if (builds.length + files.length + links === 0) return (
    <Empty><EmptyHeader><EmptyMedia variant="icon"><PackageIcon /></EmptyMedia><EmptyTitle>No artifacts yet</EmptyTitle><EmptyDescription>Builds, links and files show here as agents post them.</EmptyDescription></EmptyHeader></Empty>
  )
  return (
    <>
      {builds.length > 0 && <Section title="Builds" count={builds.length}><Rows>{builds.map((post) => <Build key={post.key} post={post} />)}</Rows></Section>}
      {links > 0 && (
        <Section title="Links" count={links}>
          <Rows>
            {spec.url && <LinkRow href={spec.url} icon={<CircleDotIcon />} title={`Spec ${spec.label}`}>{spec.title}</LinkRow>}
            {spec.pr && <LinkRow href={spec.pr.url} icon={<GitPullRequestIcon />} title={spec.pr.label}>The spec's pull request</LinkRow>}
            {linked.map(({ post, label, url }, index) => <LinkRow key={index} href={url} icon={<LinkIcon />} title={label}>{post.title && `${post.title} · `}<From post={post} /></LinkRow>)}
          </Rows>
        </Section>
      )}
      {files.length > 0 && <Section title="Files" count={files.length}><Rows>{files.map(({ post, file }) => <File key={file.id} post={post} file={file} />)}</Rows></Section>}
    </>
  )
}

const From = ({ post }: { post: Post }) => <>{post.ticket && `${/^\d+$/.test(post.ticket) ? "#" : ""}${post.ticket} · `}<Age since={post.postedAt} past /></>

function Build({ post }: { post: Post }) {
  return (
    <Row>
      <ItemContent className="min-w-40">
        <ItemTitle className={post.replaced ? "line-clamp-3 text-muted-foreground" : "line-clamp-3"}>{post.title}</ItemTitle>
        <ItemDescription>{post.replaced ? "Replaced by a newer build" : "Newest"} · <Age since={post.postedAt} past /></ItemDescription>
      </ItemContent>
      {!post.replaced && <PostLinks post={post} />}
      {!post.replaced && post.text && <Prose className="basis-full" text={post.text} />}
    </Row>
  )
}
function LinkRow({ href, icon, title, children }: { href: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Row render={<OutLink href={href} />}>
      <ItemMedia variant="icon">{icon}</ItemMedia>
      <ItemContent><ItemTitle>{title}</ItemTitle><ItemDescription>{children}</ItemDescription></ItemContent>
    </Row>
  )
}
function File({ post, file }: { post: Post; file: Artifact }) {
  const Icon = FILE_ICONS[file.shown] ?? FileTextIcon
  const src = `/media/${file.id}`
  return (
    <Row render={<a href={src} {...(file.shown === "download" ? { download: file.name } : { target: "_blank", rel: "noopener" })} />}>
      {file.shown === "image" ? <ItemMedia variant="image"><img src={src} alt="" loading="lazy" /></ItemMedia> : <ItemMedia className="size-10 rounded-sm bg-muted" variant="icon"><Icon /></ItemMedia>}
      <ItemContent className="min-w-0"><ItemTitle className="line-clamp-2 wrap-anywhere">{file.caption || file.name}</ItemTitle><ItemDescription className="wrap-anywhere">{file.caption && `${file.name} · `}<From post={post} /></ItemDescription></ItemContent>
    </Row>
  )
}
