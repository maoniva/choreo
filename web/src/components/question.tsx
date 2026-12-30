import { ArrowUpIcon, CheckIcon } from "lucide-react"
import { useId, useState, type ReactNode } from "react"
import { DeliveryLine } from "@/components/delivery"
import { ButtonLink, useThreadUrl } from "@/components/links"
import { FieldError } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Spinner } from "@/components/ui/spinner"
import { send, useLive, type Post, type Question, type Spec, type Ticket } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { specKeyOf } from "@/lib/posts"
import { useStored } from "@/lib/stored"

type Choice = { value: string; description: string; requireReason: boolean }
// Not an option to pick: writing an answer picks it.
const OTHER: Choice = { value: "Something else", description: "", requireReason: true }

// A question looks like the message it is, with the options in its bubble.
const Asked = ({ title, about, children }: { title: string; about: ReactNode; children: ReactNode }) => (
  <div className="flex w-full max-w-md flex-col gap-2 rounded-xl bg-muted px-3 py-2.5 text-sm">
    <p className="font-medium wrap-anywhere whitespace-pre-line">{title}{about && <span className="font-normal text-muted-foreground"> {about}</span>}</p>
    {children}
  </div>
)

// An agent's question. The work goes on with the recommendation, unless a run waits for the answer.
export function PostedQuestion({ post }: { post: Post }) {
  const { answer } = post
  const spec = specKeyOf(post)
  return (
    <Asked title={post.title} about={post.ticket && (spec ? <TicketLink spec={spec} id={post.ticket} /> : post.ticket)}>
      {answer ? (
        <>
          <p className="flex gap-2 wrap-anywhere"><CheckIcon aria-label="You chose" className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="min-w-0">{answer.choice === OTHER.value && answer.reason ? answer.reason : <>{answer.choice}{answer.reason && <span className="text-muted-foreground"> · {answer.reason}</span>}</>}</span></p>
          {answer.by === "page" && <DeliveryLine of={answer} again={() => send("answer-post", { post: post.key, again: true })} />}
        </>
      ) : post.over ? <p className="text-muted-foreground">No longer waiting for an answer</p> : (
        <AnswerForm id={`post ${post.key}`} choices={[...post.options.map((option) => ({ value: option.label, description: option.description, requireReason: false })), OTHER]}
          recommendation={post.recommendation} why={post.why} waits={post.waits !== null} send={(choice, reason) => send("answer-post", { post: post.key, choice, reason })} />
      )}
    </Asked>
  )
}

// A run's own question, which stands in when its orchestrator has not put it to the owner.
export function RunQuestion({ question, ticket, spec }: { question: Question; ticket: Ticket | null; spec: Spec }) {
  const threadUrl = useThreadUrl()
  const id = `${question.run} ${question.wait}`
  const [sent, setSent] = useState(false)
  const advised = question.choices.some((choice) => choice.value === question.recommendation)
  return (
    <Asked title={question.text} about={ticket && <TicketLink spec={spec.key} id={ticket.id} />}>
      {sent ? <p className="text-muted-foreground">Answer sent. The run picks it up in a moment.</p>
        : question.choices.length === 0 ? spec.coordinator && <ButtonLink size="sm" className="self-start" href={threadUrl(spec.coordinator.threadId)}>Orchestrator</ButtonLink>
        : <AnswerForm id={id} choices={question.choices} recommendation={question.recommendation} advice={advised ? "" : question.recommendation} why={question.why} waits
            send={async (choice, reason) => { const wrong = await send("answer", { run: question.run, wait: question.wait, choice, reason }); if (!wrong) setSent(true); return wrong }} />}
    </Asked>
  )
}

const TicketLink = ({ spec, id }: { spec: string; id: string }) => <a className="underline underline-offset-4" href={hrefTo(spec, "tickets", id)}>{/^\d+$/.test(id) ? `#${id}` : id}</a>

function AnswerForm({ id, choices, recommendation, advice = "", why, waits, send }: {
  id: string; choices: Choice[]; recommendation: string; advice?: string; why: string; waits: boolean
  send: (choice: string, reason: string) => Promise<string | null>
}) {
  const { refresh } = useLive()
  const field = useId()
  const [picked, setPicked] = useStored(`choice ${id}`)
  const [reason, setReason] = useStored(`draft ${id}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Words without an option are an answer of their own, so the option that stands for that is not shown.
  const own = choices.find((choice) => choice.value === OTHER.value)
  const options = choices.filter((choice) => choice !== own)
  const option = options.find((choice) => choice.value === picked)
  const chosen = option ?? (reason.trim() ? own : undefined)
  const ready = chosen !== undefined && !(chosen.requireReason && !reason.trim())
  const submit = async () => {
    if (!ready || busy) return
    setBusy(true)
    const wrong = await send(chosen.value, reason)
    if (!wrong) { setPicked(""); setReason(""); await refresh() }
    setError(wrong)
    setBusy(false)
  }
  return (
    <form className="contents" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      {(advice || why) && <p className="text-muted-foreground wrap-anywhere">{advice && <span className="text-foreground">{advice}{why && ". "}</span>}{why}</p>}
      <RadioGroup aria-label="Options" className="gap-0" value={option?.value ?? null} onValueChange={(value) => { setPicked(String(value)); setError(null) }}>
        {options.map((choice, index) => (
          // Pressed again, it is no longer picked.
          <label key={choice.value} htmlFor={`${field}-${index}`} onClick={(event) => { if (choice === option) { event.preventDefault(); setPicked("") } }} className="-mx-1.5 flex cursor-pointer gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-foreground/5 has-data-checked:bg-foreground/8">
            <RadioGroupItem value={choice.value} id={`${field}-${index}`} className="mt-0.5 border-foreground/25" />
            <span className="min-w-0 flex-1 wrap-anywhere">
              {choice.value}{choice.value === recommendation && <span className="text-xs text-muted-foreground"> · {waits ? "recommended" : "going with this"}</span>}
              {choice.description && <span className="block text-xs text-muted-foreground">{choice.description}</span>}
            </span>
          </label>
        ))}
      </RadioGroup>
      <InputGroup className="rounded-2xl border-foreground/10 bg-background/50 dark:bg-background/40">
        <InputGroupTextarea aria-label="Your own words" placeholder={!option ? "Or your own answer" : option.requireReason ? "Say why" : "Add a note"} rows={1} maxLength={4000}
          className="max-h-40 min-h-0 px-3 py-1.5 text-base leading-5 md:text-sm" value={reason} onChange={(event) => { setReason(event.target.value); setError(null) }} />
        <InputGroupAddon align="inline-end" className="self-end py-1 pr-2.5">
          <InputGroupButton type="submit" size="icon-xs" aria-label="Send answer" disabled={busy || !ready} className="rounded-full bg-blue-600 text-white hover:bg-blue-600/90 hover:text-white disabled:bg-foreground/10 disabled:text-muted-foreground disabled:opacity-100 dark:hover:bg-blue-600/90">{busy ? <Spinner /> : <ArrowUpIcon className="size-4" />}</InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {error && <FieldError>{error}</FieldError>}
    </form>
  )
}
