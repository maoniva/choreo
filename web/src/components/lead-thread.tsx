import { useEffect, useMemo, useRef, useState } from "react"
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
import { drop, swap, useStored } from "@/lib/stored"
import { MAX_MESSAGE } from "../../../src/shared.ts"

// The lead thread of a project, live, with what the owner writes in it below. The first message starts it.
export function LeadThread({ project }: { project: Project }) {
  // Only a project without a spec starts one. The run of a spec tells the one that it has.
  if (project.leadThread === null && project.spec !== null) return <Empty><EmptyHeader><EmptyTitle>No lead thread</EmptyTitle><EmptyDescription>No thread hears from this run.</EmptyDescription></EmptyHeader></Empty>
  return <Talk project={project} />
}

function Talk({ project }: { project: Project }) {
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

// How the text last went: under which id, what it said, and why that failed. What may have arrived goes again under the same id, so it arrives once.
type Tried = { id: string; said: string; problem: string }
// `arrived`: the messages that Choreo has and T3 Code does not yet.
function Composer({ project, arrived, canSend, onSent }: { project: string; arrived: string[]; canSend: boolean; onSent: () => void }) {
  const { refresh } = useLive()
  // The text stays until Choreo has it, also when the page is loaded again meanwhile.
  const draft = `draft project ${project}`
  const [text, setText] = useStored(draft)
  const sent = `sending project ${project}`
  const [kept, setKept] = useStored(sent)
  const tried = useMemo(() => (kept === "" ? null : (JSON.parse(kept) as Tried)), [kept])
  const [sending, setSending] = useState(false)
  const isSending = useRef(false) // A second tap can come before the page shows the first.
  // It did arrive, though its answer was lost, and now shows above.
  const isThere = !sending && tried !== null && arrived.includes(tried.id)
  useEffect(() => { if (isThere) { drop(draft, tried!.said); setKept("") } }, [isThere]) // Only as it comes to be there.
  const submit = async () => {
    const said = text.trim()
    if (!said || !canSend || isSending.current) return
    isSending.current = true
    setSending(true)
    const id = tried?.said === said ? tried.id : crypto.randomUUID().replaceAll("-", "")
    const keep = (problem: string) => JSON.stringify({ id, said, problem } satisfies Tried)
    const going = keep("")
    setKept(going)
    const wrong = await send("project/message", { id, project, text: said })
    // The page can have been left and opened again meanwhile, with something else written or sent since.
    if (wrong) swap(sent, going, keep(wrong)); else { drop(draft, said); drop(sent, going) }
    isSending.current = false
    setSending(false)
    await refresh()
    if (!wrong) onSent()
  }
  const error = !sending && tried?.said === text.trim() && tried.problem ? tried.problem : null
  return <MessageBox label="Message to the agent" placeholder="Message the agent" text={text} onText={setText} maxLength={MAX_MESSAGE} error={error} sending={sending} canSend={canSend} onSubmit={() => void submit()} />
}
