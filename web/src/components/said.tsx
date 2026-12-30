import { DownloadIcon, ReplyIcon } from "lucide-react"
import { Artifacts } from "@/components/artifacts"
import { DeliveryLine } from "@/components/delivery"
import { ButtonLink } from "@/components/links"
import { Prose } from "@/components/prose"
import { PostedQuestion, RunQuestion } from "@/components/question"
import { Badge } from "@/components/ui/badge"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Message, MessageContent, MessageFooter, MessageHeader } from "@/components/ui/message"
import { send, useLive, type Post, type Spec } from "@/lib/live"
import { specKeyOf, type Said } from "@/lib/posts"
import { hrefTo } from "@/lib/route"
import { clock } from "@/lib/words"

// One thing said in a conversation: an agent's on the left, the owner's on the right.
export function SaidRow({ said, spec, onReply }: { said: Said; spec: Spec | null; onReply?: (post: Post) => void }) {
  if (said.kind === "reply") {
    const { reply, to } = said
    return (
      <Message align="end">
        <MessageContent>
          <Bubble align="end"><BubbleContent>
            {to && <span className="mb-1 block border-l-2 border-primary-foreground/40 pl-2 text-xs opacity-80">{to.title}</span>}
            <span className="whitespace-pre-line">{reply.text}</span>
          </BubbleContent></Bubble>
          <MessageFooter className="gap-1.5"><DeliveryLine of={reply} again={() => send("reply", { again: reply.id })} />{clock(reply.at)}</MessageFooter>
        </MessageContent>
      </Message>
    )
  }
  if (said.kind === "question") return spec && <RunQuestion question={said.question} ticket={said.ticket} spec={spec} />
  const { post } = said
  if (post.kind === "question") return <PostedQuestion post={post} />
  return <PostRow post={post} showSpec={spec === null} onReply={onReply} />
}

function PostRow({ post, showSpec, onReply }: { post: Post; showSpec: boolean; onReply?: (post: Post) => void }) {
  const { state } = useLive()
  const key = specKeyOf(post)
  const title = showSpec && key ? ([...state.specs, ...state.past].find((spec) => spec.key === key)?.title ?? post.spec) : null
  const link = "underline underline-offset-4"
  return (
    <Message>
      <MessageContent>
        <MessageHeader className="flex-wrap gap-x-1.5">
          <span>{post.from || (post.kind === "attachment" ? "Files" : "Agent")}</span>
          {key && title && <a className={link} href={hrefTo(key, "messages")}>{title}</a>}
          {post.ticket && (key ? <a className={link} href={hrefTo(key, "messages", post.ticket)}>{/^\d+$/.test(post.ticket) ? `#${post.ticket}` : post.ticket}</a> : post.ticket)}
          <span>{clock(post.postedAt)}</span>
          {post.replaced && <Badge variant="outline">Replaced by a newer build</Badge>}
        </MessageHeader>
        {(post.kind === "message" || post.title) && (
          <Bubble variant="muted" className="max-w-[92%] sm:max-w-[80%]"><BubbleContent className={post.replaced ? "text-muted-foreground" : ""}>
            <p className="font-medium">{post.title}</p>
            {post.text && <Prose className="mt-1" text={post.text} links={!post.replaced} />}
          </BubbleContent></Bubble>
        )}
        <PostLinks post={post} />
        <Artifacts of={post.artifacts} />
        {onReply && post.kind === "message" && <MessageFooter className="px-1"><Button variant="ghost" size="xs" onClick={() => onReply(post)}><ReplyIcon />Reply</Button></MessageFooter>}
      </MessageContent>
    </Message>
  )
}

export function PostLinks({ post }: { post: Post }) {
  if (post.links.length === 0) return null
  const build = post.replaces !== null
  return (
    <div className="flex flex-wrap gap-2">
      {post.links.map((each, index) => each.url
        ? <ButtonLink key={index} href={each.url} size="default" variant={build ? "default" : "outline"}>{build && <DownloadIcon />}{each.label}</ButtonLink>
        : <Button key={index} variant="outline" disabled>{each.label}</Button>)}
    </div>
  )
}
