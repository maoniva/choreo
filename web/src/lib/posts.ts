import type { OpenQuestion, Post, Reply, Spec, State, Ticket } from "./live"
import { move } from "./stored.ts"

export type Said =
  | { kind: "post"; id: string; at: string; post: Post }
  | { kind: "reply"; id: string; at: string; reply: Reply; to: Post | null }
  | { kind: "question"; id: string; at: string; question: OpenQuestion; ticket: Ticket | null }

// Questions asked one after the other, which are answered together.
export type Asked = Said | { kind: "set"; id: string; at: string; posts: Post[] }

const keyOf = (of: { workspace: string; spec: string | null }) => (of.spec === null ? null : `${of.workspace}-${of.spec}`)
export const postsOf = (state: State, spec: Spec) => state.posts.filter((post) => keyOf(post) === spec.key)
export const specKeyOf = keyOf

// Under which this browser keeps what is picked and written for a question, until it is sent.
export const draftOf = ({ workspace, key }: Pick<Post, "workspace" | "key">) => `post ${workspace} ${key}`
// Before two workspaces could use the same key, it was kept under the key alone, which
// was then the oldest one's. Posts come newest first.
export const keepDrafts = (posts: Post[]) => {
  for (const post of posts.toReversed()) if (post.kind === "question") for (const what of ["choice", "draft"]) move(`${what} post ${post.key}`, `${what} ${draftOf(post)}`)
}

const undelivered = (post: Post) => post.answer?.by === "page" && post.answer.delivery !== "sent"
export const isOpen = (post: Post) => post.kind === "question" && !post.over && (!post.answer || undelivered(post))
export const blockingIn = (posts: Post[]) => posts.filter((post) => isOpen(post) && post.waits !== null)

// Everything said on a spec, oldest first as in any chat.
export const conversation = (state: State, spec: Spec): Said[] => {
  const isOf = (each: { workspace: string; spec: string | null }) => keyOf(each) === spec.key
  const posts = state.posts.filter(isOf)
  const byKey = new Map(state.posts.filter((post) => post.workspace === spec.workspace && post.kind !== "attachment").map((post) => [post.key, post]))
  const replies = state.replies.filter(isOf)
  const asked = [
    ...spec.questions.map((question) => ({ question, ticket: null })),
    ...spec.tickets.flatMap((ticket) => ticket.questions.map((question) => ({ question, ticket }))),
  ]
  return [
    ...posts.map((post): Said => ({ kind: "post", id: `${post.kind} ${post.key}`, at: post.postedAt, post })),
    ...replies.map((reply): Said => ({ kind: "reply", id: reply.id, at: reply.at, reply, to: reply.to === null ? null : (byKey.get(reply.to) ?? null) })),
    ...asked.map(({ question, ticket }): Said => ({ kind: "question", id: `${question.run} ${question.wait}`, at: question.askedAt, question, ticket })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

// How each thing said stands to those around it. Where a `day` starts its date shows, and where it is `timed` its time: the
// last thing before a pause or of all, and the last of an agent's. Where someone else `starts`, or the same one on something
// else, there is room between them. `name` is a writer's, where it is not the orchestrator or the last one.
export type Placed = { said: Asked; day: boolean; timed: boolean; starts: boolean; name: string | null }
const PAUSE_MS = 60 * 60_000
const SET = 3
export const inSets = (all: Said[]): Asked[] => {
  const of = (said: Said) => (said.kind === "post" && said.post.kind === "question" ? JSON.stringify([said.post.workspace, said.post.spec, said.post.run, said.post.from]) : null)
  const rows: Asked[] = []
  for (let from = 0, to = 1; from < all.length; from = to, to += 1) {
    while (to < all.length && of(all[from]!) !== null && of(all[to]!) === of(all[from]!) && Date.parse(all[to]!.at) - Date.parse(all[to - 1]!.at) < PAUSE_MS) to += 1
    const { id, at } = all[from]!
    if (to - from < SET) rows.push(...all.slice(from, to))
    else rows.push({ kind: "set", id: `set ${id}`, at, posts: all.slice(from, to).flatMap((said) => (said.kind === "post" ? said.post : [])) })
  }
  return rows
}
export const placed = (all: Asked[]): Placed[] => {
  let writer = ""
  const newestOfAgents = all.findLastIndex((said) => said.kind !== "reply")
  const isNewDay = (said: Asked, before: Asked | undefined) => !before || new Date(said.at).toDateString() !== new Date(before.at).toDateString()
  const isAfterPause = (said: Asked, before: Asked | undefined) => !before || isNewDay(said, before) || Date.parse(said.at) - Date.parse(before.at) >= PAUSE_MS
  return all.map((said, index) => {
    const before = all[index - 1]
    const after = all[index + 1]
    const pause = isAfterPause(said, before)
    const subject = (of: Asked) => (of.kind === "post" && of.post.kind !== "question" ? [of.post.from, keyOf(of.post), of.post.ticket].join(" ") : of.kind === "reply" ? "owner" : of.id)
    const starts = !before || pause || subject(said) !== subject(before)
    const from = said.kind === "post" && said.post.kind !== "question" && !/^orchestrator$/i.test(said.post.from) ? said.post.from : ""
    const name = from !== "" && (pause || from !== writer) ? from : null
    if (said.kind === "post") writer = from
    return { said, day: isNewDay(said, before), timed: !after || isAfterPause(after, said) || index === newestOfAgents, starts, name }
  })
}
export const waitsForAnswer = (said: Said) => said.kind === "question" || (said.kind === "post" && isOpen(said.post))
export const isTheirs = (said: Said) => said.kind !== "reply"
