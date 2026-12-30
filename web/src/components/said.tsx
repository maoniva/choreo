import { CopyIcon, DownloadIcon, ReplyIcon } from "lucide-react"
import { useRef, type ReactNode, type SyntheticEvent } from "react"
import { Artifacts } from "@/components/artifacts"
import { DeliveryLine } from "@/components/delivery"
import { ButtonLink, OutLink } from "@/components/links"
import { Prose } from "@/components/prose"
import { PostedQuestion, QuestionSet, RunQuestion } from "@/components/question"
import { Badge } from "@/components/ui/badge"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuLabel, ContextMenuTrigger } from "@/components/ui/context-menu"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Message, MessageContent, MessageFooter, MessageHeader } from "@/components/ui/message"
import { send, useLive, useNow, type Post, type Spec } from "@/lib/live"
import { inSets, placed, specKeyOf, type Asked, type Said } from "@/lib/posts"
import { hrefTo } from "@/lib/route"
import { useSwipeAside } from "@/lib/swipe"
import { cn } from "@/lib/utils"
import { clock, dayOf } from "@/lib/words"

const PLACE = "scroll-mt-[calc(var(--top)+4.5rem+var(--pinned,0px))]"
type OnReply = (post: Post) => void

// What was said, as in any messaging app: an agent's on the left and the owner's on the right, close together where one goes
// on, and a time only after a pause. The time of each shows on hover, in its menu, or when all of it is pulled to the left.
export function SaidList({ said, spec, onReply, className, children }: { said: Said[]; spec: Spec | null; onReply?: OnReply; className?: string; children?: ReactNode }) {
  const now = useNow()
  const list = useRef<HTMLDivElement>(null)
  useSwipeAside(list)
  return (
    <div className="flex flex-1 touch-pan-y flex-col overflow-x-clip">
      <div ref={list} role="log" aria-label="Messages" className={cn("group/log flex w-full flex-1 flex-col transition-[translate] duration-200 ease-out data-pulled:transition-none", className)}>
        {placed(inSets(said)).map(({ said, pause, starts, name }, index) => (
          <div key={said.id} data-said={said.id} className={cn(PLACE, "relative flex flex-col", index > 0 && (starts ? "mt-4" : "mt-1"))}>
            {pause && <Marker className={cn("justify-center pb-3 text-xs", index > 0 && "pt-2")}><MarkerContent><span className="font-medium">{dayOf(said.at, now)}</span> {clock(said.at)}</MarkerContent></Marker>}
            {/* Each question of a set can still be gone to. */}
            {said.kind === "set" && said.posts.map((post) => <i key={post.key} data-said={`${post.kind} ${post.key}`} className={cn(PLACE, "absolute top-0")} />)}
            <SaidRow said={said} spec={spec} starts={starts} name={name} onReply={onReply} />
            <time aria-hidden dateTime={said.at} className="absolute bottom-2 left-full ml-5 text-xs whitespace-nowrap text-muted-foreground tabular-nums opacity-0 transition-opacity group-data-pulled/log:opacity-100">{clock(said.at)}</time>
          </div>
        ))}
        {children}
      </div>
    </div>
  )
}

function SaidRow({ said, spec, starts, name, onReply }: { said: Asked; spec: Spec | null; starts: boolean; name: string | null; onReply?: OnReply }) {
  if (said.kind === "reply") {
    const { reply, to } = said
    return (
      <Message align="end">
        <MessageContent className="gap-1">
          <WithMenu align="end" at={said.at} text={reply.text} className="max-w-[92%] sm:max-w-[80%]">
            <Bubble align="end" className="max-w-full"><BubbleContent className="squircle">
              {to && <span className="mb-1 block border-l-2 border-primary-foreground/40 pl-2 text-xs opacity-80">{to.title}</span>}
              <span className="whitespace-pre-line">{reply.text}</span>
            </BubbleContent></Bubble>
          </WithMenu>
          {reply.delivery !== "sent" && <MessageFooter><DeliveryLine of={reply} again={() => send("reply", { again: reply.id })} /></MessageFooter>}
        </MessageContent>
      </Message>
    )
  }
  if (said.kind === "set") return <QuestionSet posts={said.posts} />
  if (said.kind === "question") return spec && <RunQuestion question={said.question} ticket={said.ticket} spec={spec} />
  const { post } = said
  if (post.kind === "question") return <PostedQuestion post={post} />
  return <PostRow post={post} showSpec={spec === null} starts={starts} name={name} onReply={onReply} />
}

function PostRow({ post, showSpec, starts, name, onReply }: { post: Post; showSpec: boolean; starts: boolean; name: string | null; onReply?: OnReply }) {
  const { state } = useLive()
  const key = specKeyOf(post)
  const title = showSpec && key ? ([...state.specs, ...state.past].find((spec) => spec.key === key)?.title ?? post.spec) : null
  const link = "underline underline-offset-4"
  // Whom or what it is about is said once, where someone starts.
  const about = starts ? [
    name && <span key="name">{name}</span>,
    key && title && <a key="spec" className={link} href={hrefTo(key, "chat")}>{title}</a>,
    post.ticket && (key ? <a key="ticket" className={link} href={hrefTo(key, "chat", post.ticket)}>{/^\d+$/.test(post.ticket) ? `#${post.ticket}` : post.ticket}</a> : <span key="ticket">{post.ticket}</span>),
  ].filter(Boolean) : []
  return (
    <Message>
      <MessageContent className="gap-1">
        {(about.length > 0 || post.replaced) && <MessageHeader className="flex-wrap gap-x-1.5">{about}{post.replaced && <Badge variant="outline">Replaced by a newer build</Badge>}</MessageHeader>}
        {(post.kind === "message" || post.title) && (
          <WithMenu at={post.postedAt} text={[post.title, post.text].filter(Boolean).join("\n\n")} onReply={onReply && post.kind === "message" ? () => onReply(post) : undefined} className="max-w-[92%] sm:max-w-[80%]">
            <Bubble variant="muted" className="max-w-full"><BubbleContent className={cn("squircle", post.replaced && "text-muted-foreground")}>
              <p className="font-medium">{post.title}</p>
              {post.text && <Prose className="mt-1" text={post.text} links={!post.replaced} />}
            </BubbleContent></Bubble>
          </WithMenu>
        )}
        {post.links.map((each, index) => (
          <Bubble key={index} variant="muted" className="max-w-[92%] sm:max-w-[80%]"><BubbleContent className="squircle">
            {each.url ? <OutLink className="font-medium underline underline-offset-4 wrap-anywhere" href={each.url}>{each.label}</OutLink> : <span className="text-muted-foreground">{each.label}</span>}
          </BubbleContent></Bubble>
        ))}
        <Artifacts of={post.artifacts} />
      </MessageContent>
    </Message>
  )
}

// A link, or words the reader has selected, keep the menu of the browser.
const keepsOwnMenu = (event: SyntheticEvent) => {
  const selected = event.type === "contextmenu" && getSelection()?.isCollapsed === false
  if (selected || (event.target as Element).closest("a")) event.stopPropagation()
}

// A bubble with what can be done with it: in a menu on a right click or a long press, and beside it under a mouse.
function WithMenu({ at, text, align = "start", onReply, className, children }: { at: string; text: string; align?: "start" | "end"; onReply?: () => void; className: string; children: ReactNode }) {
  const now = useNow()
  return (
    <div data-slot="with-menu" className={cn("group/said relative w-fit min-w-0", align === "end" && "self-end", className)}>
      <ContextMenu>
        <ContextMenuTrigger className="block transition-transform duration-200 select-text data-popup-open:scale-[0.98] pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]">
          <div onContextMenu={keepsOwnMenu} onTouchStart={keepsOwnMenu}>{children}</div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuGroup>
            <ContextMenuLabel>{dayOf(at, now)} {clock(at)}</ContextMenuLabel>
            {onReply && <ContextMenuItem onClick={onReply}><ReplyIcon />Reply</ContextMenuItem>}
            <ContextMenuItem onClick={() => void navigator.clipboard.writeText(text)}><CopyIcon />Copy</ContextMenuItem>
          </ContextMenuGroup>
        </ContextMenuContent>
      </ContextMenu>
      <div className={cn("absolute inset-y-0 flex items-center gap-1 px-1.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums opacity-0 transition-opacity group-hover/said:opacity-100 focus-within:opacity-100 pointer-coarse:sr-only", align === "end" ? "right-full" : "left-full")}>
        {onReply && <Button variant="ghost" size="icon-xs" aria-label="Reply" onClick={onReply}><ReplyIcon /></Button>}
        <time dateTime={at}>{clock(at)}</time>
      </div>
    </div>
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
