import type { Post, Question, Reply, Spec, State, Ticket } from "./live"

export type Said =
  | { kind: "post"; id: string; at: string; post: Post }
  | { kind: "reply"; id: string; at: string; reply: Reply; to: Post | null }
  | { kind: "question"; id: string; at: string; question: Question; ticket: Ticket | null }

const keyOf = (of: { project: string; spec: string | null }) => (of.spec === null ? null : `${of.project}-${of.spec}`)
export const postsOf = (state: State, spec: Spec) => state.posts.filter((post) => keyOf(post) === spec.key)
export const specKeyOf = keyOf

const undelivered = (post: Post) => post.answer?.by === "page" && post.answer.delivery !== "sent"
export const isOpen = (post: Post) => post.kind === "question" && !post.over && (!post.answer || undelivered(post))
export const blockingIn = (posts: Post[]) => posts.filter((post) => isOpen(post) && post.waits !== null)

// Everything said on a spec, on all of a project, or on all of them, oldest first as in any chat.
export const conversation = (state: State, spec: Spec | null, project: string | null = null): Said[] => {
  const isOf = (each: { project: string; spec: string | null }) => (spec ? keyOf(each) === spec.key : project === null || each.project === project.toLowerCase())
  const posts = state.posts.filter(isOf)
  const byKey = new Map(state.posts.map((post) => [post.key, post]))
  const replies = state.replies.filter(isOf)
  const asked = !spec ? [] : [
    ...spec.questions.map((question) => ({ question, ticket: null })),
    ...spec.tickets.flatMap((ticket) => ticket.questions.map((question) => ({ question, ticket }))),
  ]
  return [
    ...posts.map((post): Said => ({ kind: "post", id: `${post.kind} ${post.key}`, at: post.postedAt, post })),
    ...replies.map((reply): Said => ({ kind: "reply", id: reply.id, at: reply.at, reply, to: reply.to === null ? null : (byKey.get(reply.to) ?? null) })),
    ...asked.map(({ question, ticket }): Said => ({ kind: "question", id: `${question.run} ${question.wait}`, at: question.askedAt, question, ticket })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

// How each thing said stands to the one before it. After a pause its time shows, and where someone else starts, or the same
// one on something else, there is room between them. `name` is a writer's, where it is not the orchestrator or the last one.
export type Placed = { said: Said; pause: boolean; starts: boolean; name: string | null }
const PAUSE_MS = 60 * 60_000
export const placed = (all: Said[]): Placed[] => {
  let last = ""
  return all.map((said, index) => {
    const before = all[index - 1]
    const pause = !before || Date.parse(said.at) - Date.parse(before.at) >= PAUSE_MS || new Date(said.at).toDateString() !== new Date(before.at).toDateString()
    const subject = (of: Said) => (of.kind === "post" && of.post.kind !== "question" ? [of.post.from, keyOf(of.post), of.post.ticket].join(" ") : of.kind === "reply" ? "owner" : of.id)
    const starts = pause || subject(said) !== subject(before)
    const from = said.kind === "post" && said.post.kind !== "question" && !/^orchestrator$/i.test(said.post.from) ? said.post.from : ""
    const name = from !== "" && (pause || from !== last) ? from : null
    if (said.kind === "post") last = from
    return { said, pause, starts, name }
  })
}
export const waitsForAnswer = (said: Said) => said.kind === "question" || (said.kind === "post" && isOpen(said.post))
export const hasArtifacts = (said: Said) => said.kind === "post" && said.post.artifacts.length > 0
export const isTheirs = (said: Said) => said.kind !== "reply"
