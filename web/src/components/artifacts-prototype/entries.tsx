// PROTOTYPE: files and links as one kind of thing.
import { AppWindowIcon, DownloadIcon, FileTextIcon, FilmIcon, ImageIcon, LinkIcon } from "lucide-react"
import type { Post, State } from "@/lib/live"

export type Kind = "image" | "video" | "page" | "document" | "download" | "link"
export type Entry = {
  id: string; kind: Kind; name: string; caption: string; href: string; extension: string
  post: string // The key of the post it came in.
  ticket: string | null; label: string; at: string; title: string // `title`: what the post says they are.
}
export const KINDS: Record<Kind, { one: string; many: string; Icon: typeof LinkIcon }> = {
  image: { one: "Picture", many: "Pictures", Icon: ImageIcon }, video: { one: "Video", many: "Videos", Icon: FilmIcon },
  page: { one: "Web page", many: "Web pages", Icon: AppWindowIcon }, document: { one: "Document", many: "Documents", Icon: FileTextIcon },
  link: { one: "Link", many: "Links", Icon: LinkIcon }, download: { one: "Download", many: "Downloads", Icon: DownloadIcon },
}
export const hostOf = ({ href }: Entry) => (href.startsWith("itms-services:") ? "Install on iPhone" : new URL(href).host.replace(/^www\./, ""))
export const nameOf = (entry: Entry) => entry.caption || entry.name

const isPull = (url: string) => /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(url)
// Newest post first, and what is in one post in the order it was given.
export const entriesOf = (posts: Post[], workspaces: State["workspaces"]): Entry[] => posts.flatMap((post) => {
  const label = post.ticket === null ? "" : `${workspaces.find(({ id }) => id === post.workspace)?.prefix ?? ""}${post.ticket}`
  const about = { post: `${post.kind} ${post.key}`, ticket: post.ticket, label, at: post.postedAt, title: post.title }
  return [
    ...post.artifacts.map((file): Entry => ({
      ...about, id: file.id, name: file.name, caption: file.caption, href: `/media/${file.id}`, extension: /\.(\w{1,6})$/.exec(file.name)?.[1]?.toLowerCase() ?? "file",
      kind: file.shown === "open" ? (file.type.startsWith("text/html") ? "page" : "document") : file.shown,
    })),
    ...post.links.filter(({ url }) => !isPull(url)).map(({ label: name, url }, at): Entry => ({ ...about, id: `${post.key}-${at}`, kind: "link", name, caption: "", href: url, extension: "" })),
  ]
})

// A long name keeps its end, which says what it is, as in the Finder.
export function Name({ entry, lines = "line-clamp-2" }: { entry: Entry; lines?: string }) {
  if (entry.caption || entry.kind === "link") return <span className={`${lines} wrap-anywhere`}>{nameOf(entry)}</span>
  const cut = Math.max(0, entry.name.length - 9)
  return <span title={entry.name} className="flex max-w-full"><span className="truncate">{entry.name.slice(0, cut)}</span><span className="shrink-0 whitespace-pre">{entry.name.slice(cut)}</span></span>
}
