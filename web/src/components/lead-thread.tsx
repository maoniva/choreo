import { useEffect, useRef, useState } from "react"
import { DeliveryLine } from "@/components/delivery"
import { Lines } from "@/components/description"
import { MessageBox } from "@/components/message-box"
import { Failed } from "@/components/status"
import { AsksInT3, Rows } from "@/components/thread"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { viewPressed } from "@/components/viewer"
import { send, useLive, useThread, type Project } from "@/lib/live"
import { useStaysAtFoot } from "@/lib/screen"
import { useStored } from "@/lib/stored"
import { MAX_MESSAGE } from "../../../src/shared.ts"

// The lead thread of a project, live, with what the owner writes in it below. The first message starts it.
export function LeadThread({ project }: { project: Project }) {
  const { state } = useLive()
  const { page, box, toFoot, holds } = useStaysAtFoot()
  const { id, leadThread: thread } = project
  const { value, failure } = useThread(thread)
  const unsent = state.messages.filter((each) => each.project === id)
  const isStarting = thread === null && unsent.some((each) => each.delivery !== "failed")
  return (
    <div ref={page} className="reading flex flex-1 flex-col">
      {thread === null && unsent.length === 0 ? (
        <Empty><EmptyHeader><EmptyTitle>No thread yet</EmptyTitle><EmptyDescription>Your first message starts an agent.</EmptyDescription></EmptyHeader></Empty>
      ) : (
        <div role="log" data-pictures onClick={viewPressed} onClickCapture={holds} className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 pt-4 pb-8">
          {thread !== null && (value ? <Rows thread={thread} rows={value.rows} /> : failure?.lasting ? <Failed of={failure} /> : <Lines />)}
          {thread !== null && value?.asking && <AsksInT3 thread={thread} />}
          {unsent.map((each) => (
            <Bubble key={each.id} align="end" variant="muted" className="max-w-[92%] sm:max-w-[85%]">
              <BubbleContent className="squircle"><p className="wrap-anywhere whitespace-pre-wrap">{each.text}</p></BubbleContent>
              <DeliveryLine of={each} again={() => send("project/message-again", { id: each.id })} />
            </Bubble>
          ))}
        </div>
      )}
      <div data-slot="chat-room">
        <div ref={box} data-slot="chat-foot" className="pointer-events-none sticky bottom-0 z-10 *:pointer-events-auto pb-[max(env(safe-area-inset-bottom),0.75rem)]">
          <Composer project={id} arrived={unsent.map((each) => each.id)} canSend={!isStarting} onSent={toFoot} />
        </div>
      </div>
    </div>
  )
}

// `arrived`: the messages that Choreo has and T3 Code does not yet.
function Composer({ project, arrived, canSend, onSent }: { project: string; arrived: string[]; canSend: boolean; onSent: () => void }) {
  const { refresh } = useLive()
  // The text stays until Choreo has it, also when the page is loaded again meanwhile.
  const [text, setText] = useStored(`draft project ${project}`)
  // The id under which it last went, and what it said then: what may have arrived goes again under the same one, so it arrives once.
  const [tried, setTried] = useStored(`sending project ${project}`)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const isSending = useRef(false) // A second tap can come before the page shows the first.
  // It did arrive, though its answer was lost, and now shows above.
  const isThere = !sending && tried !== "" && arrived.includes((JSON.parse(tried) as [string, string])[0])
  useEffect(() => {
    if (!isThere) return
    if (text.trim() === (JSON.parse(tried) as [string, string])[1]) setText("")
    setTried(""); setError(null)
  }, [isThere]) // Only as it comes to be there.
  const submit = async () => {
    const said = text.trim()
    if (!said || !canSend || isSending.current) return
    isSending.current = true
    setSending(true); setError(null)
    const [before, same] = tried === "" ? [] : (JSON.parse(tried) as [string, string])
    const id = before !== undefined && same === said ? before : crypto.randomUUID().replaceAll("-", "")
    setTried(JSON.stringify([id, said]))
    const wrong = await send("project/message", { id, project, text: said })
    if (wrong) setError(wrong); else { setText(""); setTried("") }
    isSending.current = false
    setSending(false)
    await refresh()
    if (!wrong) onSent()
  }
  return <MessageBox label="Message to the agent" placeholder="Message the agent" text={text} onText={(to) => { setText(to); setError(null) }} maxLength={MAX_MESSAGE} error={error} sending={sending} canSend={canSend} onSubmit={() => void submit()} />
}
