import { ArrowUpIcon, MessagesSquareIcon, XIcon } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { SaidRow } from "@/components/said"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { FieldError } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Marker, MarkerContent } from "@/components/ui/marker"
import {
  MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport, useMessageScroller, useMessageScrollerVisibility,
} from "@/components/ui/message-scroller"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { send, useLive, useNow, type Post, type Spec } from "@/lib/live"
import { conversation, hasArtifacts, waitsForAnswer, type Said } from "@/lib/posts"
import { useStored } from "@/lib/stored"
import { useSeen } from "@/lib/unread"
import { dayOf, plural } from "@/lib/words"

const FILTERS = { all: { name: "All", takes: () => true }, questions: { name: "Questions", takes: (said: Said) => said.kind === "question" || (said.kind === "post" && said.post.kind === "question") }, artifacts: { name: "Artifacts", takes: hasArtifacts } }
type Filter = keyof typeof FILTERS

// What agents and the owner said on a spec, as a chat. Without a spec: on all of them.
export function Conversation({ spec }: { spec: Spec | null }) {
  const [filter, setFilter] = useState<Filter>("all")
  return (
    <MessageScrollerProvider key={filter} autoScroll defaultScrollPosition="end">
      <Transcript spec={spec} filter={filter} setFilter={setFilter} />
    </MessageScrollerProvider>
  )
}

function Transcript({ spec, filter, setFilter }: { spec: Spec | null; filter: Filter; setFilter: (to: Filter) => void }) {
  const { state } = useLive()
  const now = useNow()
  const { scrollToMessage, scrollToEnd } = useMessageScroller()
  const { visibleMessageIds } = useMessageScrollerVisibility()
  const [replyTo, setReplyTo] = useState<Post | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const all = useMemo(() => conversation(state, spec), [state, spec])
  const shown = all.filter(FILTERS[filter].takes)
  const open = shown.filter(waitsForAnswer)
  useSeen(spec?.key ?? "messages", all)
  const reply = (post: Post) => { setReplyTo(post); composer.current?.focus() }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!spec && (
        <ToggleGroup aria-label="Show" size="sm" variant="outline" className="mx-auto w-full max-w-3xl px-4 py-2" value={[filter]} onValueChange={([to]) => { if (to) setFilter(to as Filter) }}>
          {Object.entries(FILTERS).map(([value, { name }]) => <ToggleGroupItem key={value} value={value}>{name}</ToggleGroupItem>)}
        </ToggleGroup>
      )}
      {shown.length === 0 ? (
        <Empty><EmptyHeader><EmptyMedia variant="icon"><MessagesSquareIcon /></EmptyMedia><EmptyTitle>{filter === "all" ? "No messages yet" : `No ${filter} yet`}</EmptyTitle>
          <EmptyDescription>What agents post shows here as it comes in.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <MessageScroller className="flex-1">
          <MessageScrollerViewport aria-label="Messages">
            <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 pt-4 pb-6">
              {shown.map((said, index) => {
                const day = dayOf(said.at, now)
                const first = index === 0 || dayOf(shown[index - 1]!.at, now) !== day
                return (
                  <MessageScrollerItem key={said.id} messageId={said.id} className="flex flex-col gap-6 p-px [content-visibility:visible]">
                    {first && <Marker variant="separator"><MarkerContent>{day}</MarkerContent></Marker>}
                    <SaidRow said={said} spec={spec} onReply={reply} />
                  </MessageScrollerItem>
                )
              })}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
          {open.length > 0 && !open.some((said) => visibleMessageIds.includes(said.id)) && <Button variant="secondary" size="sm" className="absolute top-2 left-1/2 -translate-x-1/2 border-border shadow-sm" onClick={() => scrollToMessage(open[0]!.id, { align: "start" })}>{plural(open.length, "open question")}</Button>}
        </MessageScroller>
      )}
      {(spec || replyTo) && <Composer input={composer} spec={spec} replyTo={replyTo} setReplyTo={setReplyTo} onSent={() => scrollToEnd()} />}
    </div>
  )
}

function Composer({ input, spec, replyTo, setReplyTo, onSent }: {
  input: React.RefObject<HTMLTextAreaElement | null>; spec: Spec | null; replyTo: Post | null; setReplyTo: (to: Post | null) => void; onSent: () => void
}) {
  const { refresh } = useLive()
  const [text, setText] = useStored(`draft spec ${spec?.key ?? "messages"}`)
  const [error, setError] = useState<string | null>(null)
  const heard = replyTo !== null || spec?.coordinator !== null
  const submit = async () => {
    const said = text.trim()
    if (!said || !heard) return
    const to = replyTo
    const going = send("reply", to ? { to: to.key, text: said } : { project: spec!.project.toLowerCase(), spec: spec!.id, text: said })
    setText(""); setReplyTo(null); setError(null)
    // It shows as being sent as soon as Choreo has it, which is well before the orchestrator does.
    setTimeout(() => void refresh().then(onSent), 150)
    const wrong = await going
    if (wrong) { setText(said); setReplyTo(to); setError(wrong) }
    await refresh()
  }
  return (
    <form className="mx-auto w-full max-w-3xl px-4 pt-1 pb-[max(env(safe-area-inset-bottom),0.75rem)]" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      {error && <FieldError className="pb-1">{error}</FieldError>}
      <InputGroup>
        {replyTo && (
          <InputGroupAddon align="block-start" className="border-b">
            <span className="min-w-0 flex-1 truncate">Replying to {replyTo.title}</span>
            <InputGroupButton size="icon-xs" aria-label="Do not reply to this message" onClick={() => setReplyTo(null)}><XIcon /></InputGroupButton>
          </InputGroupAddon>
        )}
        <InputGroupTextarea ref={input} aria-label="Message to the orchestrator" placeholder={heard ? "Message the orchestrator" : "No thread hears from this run"} disabled={!heard} rows={1} maxLength={4000} className="max-h-40 min-h-10"
          value={text} onChange={(event) => { setText(event.target.value); setError(null) }}
          onKeyDown={(event) => {
            const keyboard = matchMedia("(pointer: fine)").matches
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && keyboard) { event.preventDefault(); void submit() }
          }} />
        <InputGroupAddon align="inline-end" className="self-end pb-1.5"><InputGroupButton type="submit" variant="default" size="icon-sm" aria-label="Send" disabled={!text.trim() || !heard}><ArrowUpIcon /></InputGroupButton></InputGroupAddon>
      </InputGroup>
    </form>
  )
}
