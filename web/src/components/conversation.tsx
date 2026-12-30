import { ArrowDownIcon, ArrowUpIcon, MessagesSquareIcon, ReplyIcon, XIcon } from "lucide-react"
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { useAlerts } from "@/components/needs"
import { SaidRow } from "@/components/said"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { FieldError } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { send, useLive, useNow, type Post, type Spec } from "@/lib/live"
import { conversation, hasArtifacts, waitsForAnswer, type Said } from "@/lib/posts"
import { cn } from "@/lib/utils"
import { useStaysAtFoot } from "@/lib/screen"
import { useStored } from "@/lib/stored"
import { useSeen } from "@/lib/unread"
import { dayOf, plural } from "@/lib/words"

const FILTERS = { all: { name: "All", takes: () => true }, questions: { name: "Questions", takes: (said: Said) => said.kind === "question" || (said.kind === "post" && said.post.kind === "question") }, artifacts: { name: "Artifacts", takes: hasArtifacts } }
type Filter = keyof typeof FILTERS

// What agents and the owner said on a spec, as a chat. Without a spec: on all of them.
export function Conversation({ spec, project = null }: { spec: Spec | null; project?: string | null }) {
  const { state } = useLive()
  const now = useNow()
  const [filter, setFilter] = useState<Filter>("all")
  const { page, atFoot, toFoot } = useStaysAtFoot()
  const [replyTo, setReplyTo] = useState<Post | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const all = useMemo(() => conversation(state, spec, project), [state, spec, project])
  const shown = all.filter(FILTERS[filter].takes)
  const open = shown.filter(waitsForAnswer)
  const alerts = useAlerts(spec)
  useSeen(spec?.key ?? "messages", all)
  const reply = (post: Post) => { setReplyTo(post); composer.current?.focus() }
  return (
    <div ref={page} className="flex flex-1 flex-col">
      {!spec && (
        <ToggleGroup aria-label="Show" size="sm" variant="outline" className="mx-auto w-full max-w-3xl px-4 pt-3" value={[filter]} onValueChange={([to]) => { if (to) setFilter(to as Filter) }}>
          {Object.entries(FILTERS).map(([value, { name }]) => <ToggleGroupItem key={value} value={value}>{name}</ToggleGroupItem>)}
        </ToggleGroup>
      )}
      {shown.length + alerts.length === 0 ? (
        <Empty><EmptyHeader><EmptyMedia variant="icon"><MessagesSquareIcon /></EmptyMedia><EmptyTitle>{filter === "all" ? "No messages yet" : `No ${filter} yet`}</EmptyTitle>
          <EmptyDescription>What agents post shows here as it comes in.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div role="log" aria-label="Messages" className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 pt-4 pb-6">
          {shown.map((said, index) => {
            const day = dayOf(said.at, now)
            const first = index === 0 || dayOf(shown[index - 1]!.at, now) !== day
            return (
              <div key={said.id} data-said={said.id} className="flex scroll-mt-[calc(var(--header)+4.5rem+var(--pinned,0px))] flex-col gap-6">
                {first && <Marker variant="separator"><MarkerContent>{day}</MarkerContent></Marker>}
                <SaidRow said={said} spec={spec} onReply={reply} />
              </div>
            )
          })}
          {/* They hold now, so they come after all that was said. */}
          {alerts.map(({ id, show }) => <div key={id}>{show}</div>)}
        </div>
      )}
      <div className="sticky bottom-0 z-10 bg-background pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        {!atFoot && (
          <div className="absolute inset-x-0 bottom-full flex justify-center gap-2 pb-2 *:shadow-sm">
            {open.length > 0 && <Button variant="outline" size="sm" className="dark:bg-secondary" onClick={() => document.querySelector(`[data-said="${CSS.escape(open[0]!.id)}"]`)?.scrollIntoView({ behavior: "smooth" })}>{plural(open.length, "open question")}</Button>}
            <Button variant="outline" size="icon-sm" className="dark:bg-secondary" aria-label="Go to the newest" onClick={toFoot}><ArrowDownIcon /></Button>
          </div>
        )}
        {(spec || replyTo) && <Composer input={composer} spec={spec} replyTo={replyTo} setReplyTo={setReplyTo} onSent={toFoot} />}
      </div>
    </div>
  )
}

function Composer({ input, spec, replyTo, setReplyTo, onSent }: {
  input: React.RefObject<HTMLTextAreaElement | null>; spec: Spec | null; replyTo: Post | null; setReplyTo: (to: Post | null) => void; onSent: () => void
}) {
  const { refresh } = useLive()
  const [text, setText] = useStored(`draft spec ${spec?.key ?? "messages"}`)
  const [error, setError] = useState<string | null>(null)
  // From the length at which one line no longer holds it, the text has the whole width and the button goes below it.
  const [wrapsAt, setWrapsAt] = useState(Infinity)
  const tall = replyTo !== null || text.includes("\n") || text.length >= wrapsAt
  useLayoutEffect(() => { if (text === "") setWrapsAt(Infinity); else if (!tall && input.current && input.current.scrollHeight > 50) setWrapsAt(text.length) }, [text, tall, input])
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
    <form className="mx-auto w-full max-w-3xl px-4 pt-1" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      {error && <FieldError className="pb-1">{error}</FieldError>}
      <InputGroup className="composer min-h-[50px]" data-tall={tall || undefined}>
        {replyTo && (
          <InputGroupAddon align="block-start" className="pt-3 pr-3 pl-4.5">
            <ReplyIcon /><span className="min-w-0 flex-1 truncate">{replyTo.title}</span>
            <InputGroupButton size="icon-xs" aria-label="Do not reply to this message" onClick={() => setReplyTo(null)}><XIcon /></InputGroupButton>
          </InputGroupAddon>
        )}
        <InputGroupTextarea ref={input} aria-label="Message to the orchestrator" placeholder={heard ? "Message the orchestrator" : "No thread hears from this run"} disabled={!heard} rows={1} maxLength={4000}
          className={cn("max-h-40 min-h-0 px-4.5 text-base leading-6 md:text-base", tall ? "pt-3 pb-0" : "py-[13px]")}
          value={text} onChange={(event) => { setText(event.target.value); setError(null) }}
          onKeyDown={(event) => {
            const keyboard = matchMedia("(pointer: fine)").matches
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && keyboard) { event.preventDefault(); void submit() }
          }} />
        <InputGroupAddon align={tall ? "block-end" : "inline-end"} className={tall ? "justify-end px-[9px] pt-1 pb-[9px]" : "py-0 pr-[13px]"}>
          <InputGroupButton type="submit" size="icon-sm" className="size-8 rounded-full bg-blue-600 text-white hover:bg-blue-600/90 hover:text-white disabled:bg-foreground/10 disabled:text-muted-foreground disabled:opacity-100 dark:hover:bg-blue-600/90" aria-label="Send" disabled={!text.trim() || !heard}><ArrowUpIcon className="size-5" /></InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
