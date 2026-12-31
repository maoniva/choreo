import { MessagesSquareIcon, ReplyIcon, XIcon } from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { MessageBox } from "@/components/message-box"
import { useAlerts } from "@/components/needs"
import { SaidList } from "@/components/said"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group"
import { useSidebar } from "@/components/ui/sidebar"
import { send, useLive, type Post, type Spec } from "@/lib/live"
import { conversation, waitsForAnswer } from "@/lib/posts"
import { glide, scroller, useStaysAtFoot } from "@/lib/screen"
import { useStored } from "@/lib/stored"
import { useSeen } from "@/lib/unread"
import { plural } from "@/lib/words"

const goTo = (id: string) => {
  const said = document.querySelector(`[data-said="${CSS.escape(id)}"]`)
  const page = scroller(said)
  // Where the page starts on the screen: below the header, if only a part of it scrolls.
  const start = page === document.documentElement ? 0 : page.getBoundingClientRect().top
  if (said) glide(page.scrollTop + said.getBoundingClientRect().top - start - parseFloat(getComputedStyle(said).scrollMarginTop), said)
}

// What agents and the owner said on a spec, as a chat.
export function Conversation({ spec }: { spec: Spec }) {
  const { groups } = useLive()
  const { page, box, atFoot, toFoot } = useStaysAtFoot()
  const [replyTo, setReplyTo] = useState<Post | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const said = useMemo(() => conversation(groups, spec), [groups, spec])
  const open = said.filter(waitsForAnswer)
  const alerts = useAlerts(spec)
  // On a phone the list of specs can lie over it.
  const { isMobile, openMobile } = useSidebar()
  useSeen(spec.key, said, !(isMobile && openMobile))
  const reply = (post: Post) => { setReplyTo(post); composer.current?.focus() }
  return (
    <div ref={page} className="reading flex flex-1 flex-col">
      {said.length + alerts.length === 0 ? (
        <Empty><EmptyHeader><EmptyMedia variant="icon"><MessagesSquareIcon /></EmptyMedia><EmptyTitle>No messages yet</EmptyTitle>
          <EmptyDescription>What agents post shows here as it comes in.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <SaidList said={said} spec={spec} onReply={reply} className="mx-auto max-w-3xl px-4 pt-4 pb-8 [--gutter:max(1rem,calc(50cqw-23rem))]">
          {/* They hold now, so they come after all that was said. */}
          {alerts.map(({ id, show }) => <div key={id} className="not-first:mt-6">{show}</div>)}
        </SaidList>
      )}
      {/* What was said goes on behind the box, down to the foot of the screen. */}
      <div data-slot="chat-room">
      <div ref={box} data-slot="chat-foot" className="pointer-events-none sticky bottom-0 z-10 *:pointer-events-auto pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        {!atFoot && open.length > 0 && (
          <div className="pointer-events-none! absolute inset-x-0 bottom-full flex justify-center pb-2 *:pointer-events-auto *:shadow-sm">
            <Button variant="outline" size="sm" className="dark:bg-secondary" onClick={() => goTo(open[0]!.id)}>{plural(open.length, "open question")}</Button>
          </div>
        )}
        <Composer input={composer} spec={spec} replyTo={replyTo} setReplyTo={setReplyTo} onSent={toFoot} />
      </div>
      </div>
    </div>
  )
}

function Composer({ input, spec, replyTo, setReplyTo, onSent }: {
  input: React.RefObject<HTMLTextAreaElement | null>; spec: Spec; replyTo: Post | null; setReplyTo: (to: Post | null) => void; onSent: () => void
}) {
  const { refresh } = useLive()
  const [text, setText] = useStored(`draft spec ${spec.key}`)
  const [error, setError] = useState<string | null>(null)
  const heard = replyTo !== null || spec.leadThread !== null
  // What may or may not have arrived goes again under the same name, so it arrives once.
  const unsure = useRef<{ id: string; same: string } | null>(null)
  const latest = useRef(text)
  latest.current = text
  const submit = async () => {
    const said = text.trim()
    if (!said || !heard) return
    const to = replyTo
    const about = to ? { workspace: to.workspace, to: to.key, text: said } : { workspace: spec.workspace, spec: spec.id, text: said }
    const same = JSON.stringify(about)
    const id = unsure.current?.same === same ? unsure.current.id : crypto.randomUUID().replaceAll("-", "")
    const going = send("reply", { ...about, id })
    setText(""); setReplyTo(null); setError(null)
    // It shows as being sent as soon as Choreo has it, which is well before the orchestrator does.
    setTimeout(() => void refresh().then(onSent), 150)
    const wrong = await going
    unsure.current = wrong ? { id, same } : null
    // Not over what was typed meanwhile.
    if (wrong) { if (latest.current === "") { setText(said); setReplyTo(to) } setError(wrong) }
    await refresh()
  }
  return (
    <MessageBox input={input} label="Message to the orchestrator" placeholder={heard ? "Message the orchestrator" : "No thread hears from this run"} disabled={!heard} maxLength={4000}
      text={text} onText={(to) => { setText(to); setError(null) }} error={error} onSubmit={() => void submit()}
      above={replyTo && (
        <InputGroupAddon align="block-start" className="pt-3 pr-3 pl-4.5">
          <ReplyIcon /><span className="min-w-0 flex-1 truncate">{replyTo.title}</span>
          <InputGroupButton size="icon-xs" aria-label="Do not reply to this message" onClick={() => setReplyTo(null)}><XIcon /></InputGroupButton>
        </InputGroupAddon>
      )} />
  )
}
