import { CopyIcon, ReplyIcon } from "lucide-react"
import { useState, type MouseEvent, type ReactNode, type SyntheticEvent } from "react"
import { Artifacts } from "@/components/artifacts"
import { DeliveryLine } from "@/components/delivery"
import { OutLink } from "@/components/links"
import { Prose } from "@/components/prose"
import { PostedQuestion, QuestionSet, RunQuestion } from "@/components/question"
import { Written } from "@/components/ticket-number"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuLabel, ContextMenuTrigger } from "@/components/ui/context-menu"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Message, MessageContent, MessageFooter, MessageHeader } from "@/components/ui/message"
import { send, useNow, type Post, type Spec } from "@/lib/live"
import { inSets, placed, specKeyOf, type Asked, type Said } from "@/lib/posts"
import { hrefTo } from "@/lib/route"
import { cn } from "@/lib/utils"
import { clock, dayOf } from "@/lib/words"
import { useLabel } from "@/lib/workspace"

const PLACE = "scroll-mt-[calc(var(--top)+4.5rem+var(--pinned,0px))]"
type OnReply = (post: Post) => void
// Only a message can be replied to: a question is answered.
const replyTo = (said: Asked, onReply?: OnReply) => (onReply && said.kind === "post" && said.post.kind === "message" ? () => onReply(said.post) : undefined)

// What was said, as in any messaging app: an agent's on the left and the owner's in bubbles on the right, closer together where one goes
// on. Below each is its time, and Reply where one can. With a mouse they show while it is hovered or has the focus. By touch they show below the last one
// before a pause and the agent's last, and a press on any other shows them, until it or another is pressed.
// `className` gives the margins at its sides, and `--gutter` says how wide they are.
export function SaidList({ said, spec, onReply, className, children }: { said: Said[]; spec: Spec; onReply?: OnReply; className?: string; children?: ReactNode }) {
  const now = useNow()
  const [pressed, setPressed] = useState<string | null>(null)
  return (
    <div data-pictures className="@container flex flex-1 flex-col overflow-x-clip">
      <div role="log" aria-label="Messages" className={cn("flex w-full flex-1 flex-col", className)}>
        {placed(inSets(said)).map(({ said, day, timed, starts, name }, index) => {
          const reply = replyTo(said, onReply)
          return (
            <div key={said.id} data-said={said.id} className={cn(PLACE, "relative flex flex-col", index > 0 && (starts ? "mt-7" : said.kind === "reply" ? "mt-5" : "mt-6"))}>
              {day && <Marker className={cn("justify-center pb-3 text-xs font-medium", index > 0 && "pt-2")}><MarkerContent>{dayOf(said.at, now)}</MarkerContent></Marker>}
              {/* Each question of a set can still be gone to. */}
              {said.kind === "set" && said.posts.map((post) => <i key={post.key} data-said={`${post.kind} ${post.key}`} className={cn(PLACE, "absolute top-0")} />)}
              <WithFoot at={said.at} showsByTouch={timed || pressed === said.id} onPress={timed ? undefined : () => setPressed(pressed === said.id ? null : said.id)} onReply={reply} align={said.kind === "reply" ? "end" : "start"}><SaidRow said={said} spec={spec} starts={starts} name={name} onReply={reply} /></WithFoot>
            </div>
          )
        })}
        {children}
      </div>
    </div>
  )
}

// What does something of its own when pressed.
const PRESSED = "a, button, label, input, textarea, video, form, [data-popup-open]"

function WithFoot({ at, showsByTouch, onPress, onReply, align, children }: { at: string; showsByTouch: boolean; onPress?: () => void; onReply?: () => void; align: "start" | "end"; children: ReactNode }) {
  const press = (event: MouseEvent) => {
    if ((event.target as Element).closest(PRESSED) || getSelection()?.isCollapsed === false) return
    onPress?.()
  }
  return (
    <div className="group/said relative">
      <div onClick={onPress && press}>{children}</div>
      {/* In the room before the next one, so that nothing moves for it. For a finger Reply reaches further, but not up over the message. Hidden, it is still there for a screen reader and the keyboard. */}
      <div data-slot="said-foot" data-shows={showsByTouch || undefined} className={cn(
        "pointer-events-none absolute top-full flex h-5 items-center gap-1 text-xs text-muted-foreground tabular-nums opacity-0 transition-opacity duration-200",
        "has-focus-visible:pointer-events-auto has-focus-visible:opacity-100 pointer-coarse:data-shows:pointer-events-auto pointer-coarse:data-shows:opacity-100",
        "pointer-fine:group-focus-within/said:pointer-events-auto pointer-fine:group-focus-within/said:opacity-100 pointer-fine:group-hover/said:pointer-events-auto pointer-fine:group-hover/said:opacity-100",
        align === "end" ? "right-1" : "left-0")}>
        <time dateTime={at}>{clock(at)}</time>
        {onReply && <Button variant="ghost" size="icon-xs" className="relative size-5 pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:top-0 pointer-coarse:after:-bottom-2" aria-label="Reply" onClick={onReply}><ReplyIcon /></Button>}
      </div>
    </div>
  )
}

function SaidRow({ said, spec, starts, name, onReply }: { said: Asked; spec: Spec; starts: boolean; name: string | null; onReply?: () => void }) {
  if (said.kind === "reply") {
    const { reply, to } = said
    return (
      <Message align="end">
        <MessageContent className="gap-1">
          <WithMenu align="end" at={said.at} text={reply.text} className="max-w-[92%] sm:max-w-[80%]">
            <Bubble align="end" className="max-w-full"><BubbleContent className="squircle">
              {to && <span className="mb-1 block border-l-2 border-primary-foreground/40 pl-2 text-xs opacity-80"><Written>{to.title}</Written></span>}
              <span className="whitespace-pre-line"><Written>{reply.text}</Written></span>
            </BubbleContent></Bubble>
          </WithMenu>
          {reply.delivery !== "sent" && <MessageFooter><DeliveryLine of={reply} again={() => send("reply", { again: reply.id })} /></MessageFooter>}
        </MessageContent>
      </Message>
    )
  }
  if (said.kind === "set") return <QuestionSet posts={said.posts} />
  if (said.kind === "question") return <RunQuestion question={said.question} ticket={said.ticket} spec={spec} />
  const { post } = said
  if (post.kind === "question") return <PostedQuestion post={post} />
  return <PostRow post={post} starts={starts} name={name} onReply={onReply} />
}

function PostRow({ post, starts, name, onReply }: { post: Post; starts: boolean; name: string | null; onReply?: () => void }) {
  const labelOf = useLabel()
  const key = specKeyOf(post)
  const link = "underline underline-offset-4"
  // Whom or what it is about is said once, where someone starts.
  const about = starts ? [
    name && <span key="name"><Written>{name}</Written></span>,
    post.ticket && (key ? <a key="ticket" className={link} href={hrefTo(key, "chat", post.ticket)}><Written>{labelOf(post.workspace, post.ticket)}</Written></a> : <span key="ticket">{post.ticket}</span>),
  ].filter(Boolean) : []
  return (
    <Message>
      <MessageContent className="gap-2">
        {about.length > 0 && <MessageHeader className="flex-wrap gap-x-1.5 px-0">{about}</MessageHeader>}
        {(post.kind === "message" || post.title) && (
          <WithMenu at={post.postedAt} text={[post.title, post.text].filter(Boolean).join("\n\n")} onReply={onReply} className="max-w-full sm:max-w-[80%]">
            <Bubble variant="ghost"><BubbleContent className="border-0">
              <p className={cn(post.text && "font-semibold")}><Written>{post.title}</Written></p>
              {post.text && <Prose className="mt-1" text={post.text} />}
            </BubbleContent></Bubble>
          </WithMenu>
        )}
        {post.links.map((each, index) => (
          <Bubble key={index} variant="ghost" className="sm:max-w-[80%]"><BubbleContent className="border-0">
            <OutLink className="text-link hover:underline wrap-anywhere" href={each.url}><Written to={each.url}>{each.label}</Written></OutLink>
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

// A bubble with what can be done with it: in a menu on a right click or a long press.
function WithMenu({ at, text, align = "start", onReply, className, children }: { at: string; text: string; align?: "start" | "end"; onReply?: () => void; className: string; children: ReactNode }) {
  const now = useNow()
  return (
    <div data-slot="with-menu" className={cn("w-fit min-w-0", align === "end" && "self-end", className)}>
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
    </div>
  )
}
