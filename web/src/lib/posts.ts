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
export const waitsForAnswer = (said: Said) => said.kind === "question" || (said.kind === "post" && isOpen(said.post))
export const hasArtifacts = (said: Said) => said.kind === "post" && said.post.artifacts.length > 0
export const isTheirs = (said: Said) => said.kind !== "reply"
