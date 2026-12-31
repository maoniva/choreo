// PROTOTYPE, throwaway, for https://github.com/maoniva/choreo/issues/72: three looks of the artifacts panel in the real page, switched
// with ?variant=. A is a Finder: everything is a tile, grouped by ticket. B is a wall of photos by day, with the files as rows below.
// D is between those two: names below, own shapes, no boxes, by post as in the chat. C is a gallery: one large, the rest small beside or below it. "now" is the list as it is.
import { useMemo } from "react"
import { ArtifactsTab } from "@/components/artifacts-tab"
import { useLive, type Post, type Project, type Spec } from "@/lib/live"
import { postsOf } from "@/lib/posts"
import { entriesOf, type Entry } from "./entries"
import { Blend } from "./blend"
import { Finder } from "./finder"
import { Gallery } from "./gallery"
import { useParam } from "./params"
import { Wall } from "./wall"

export type Looks = { entries: Entry[]; tickets: Map<string, string> | null } // The titles of the tickets, or null for a project without any.

export function SpecArtifacts({ spec }: { spec: Spec }) {
  const { groups } = useLive()
  const posts = postsOf(groups, spec)
  const tickets = useMemo(() => new Map(spec.tickets.map(({ id, label, title }) => [id, `${label} ${title}`])), [spec])
  return <Look posts={posts} tickets={tickets} />
}
export function ProjectArtifacts({ project }: { project: Project }) {
  const { state } = useLive()
  return <Look posts={state.posts.filter((post) => post.project === project.id)} tickets={null} />
}

function Look({ posts, tickets }: { posts: Post[]; tickets: Looks["tickets"] }) {
  const [variant] = useParam("variant", "A")
  const { state } = useLive()
  const known = posts.map(({ key, postedAt }) => key + postedAt).join()
  const entries = useMemo(() => entriesOf(posts, state.workspaces), [known])
  if (variant === "now") return <div className="mx-auto flex w-full max-w-4xl flex-col pb-16 sm:px-4 sm:pt-3"><ArtifactsTab posts={posts} /></div>
  const Shown = variant === "B" ? Wall : variant === "C" ? Gallery : variant === "D" ? Blend : Finder
  return <Shown entries={entries} tickets={tickets} />
}
