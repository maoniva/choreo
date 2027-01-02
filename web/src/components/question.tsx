import { ArrowRightIcon, ArrowUpIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, ListChecksIcon } from "lucide-react"
import { useId, useState, type ReactNode } from "react"
import { DeliveryLine } from "@/components/delivery"
import { ButtonLink, useThreadUrl } from "@/components/links"
import { Written } from "@/components/ticket-number"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { FieldError } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Spinner } from "@/components/ui/spinner"
import { send, useLive, type OpenQuestion, type Post, type Spec, type Ticket } from "@/lib/live"
import { sendsWith } from "@/lib/keys"
import { hrefTo } from "@/lib/route"
import { draftOf, specKeyOf } from "@/lib/posts"
import { store, useAllStored, useStored } from "@/lib/stored"
import { plural } from "@/lib/words"
import { useLabel } from "@/lib/workspace"

type Choice = { value: string; description: string; requireReason: boolean }
// Not an option to pick: writing an answer picks it.
const OTHER: Choice = { value: "Something else", description: "", requireReason: true }

// A question has a card of its own, which holds the options too.
const Frame = ({ children }: { children: ReactNode }) => <div className="squircle flex w-full max-w-md flex-col gap-2 rounded-xl bg-muted px-3 py-2.5 text-sm leading-relaxed">{children}</div>
const Title = ({ children, about }: { children: string; about: ReactNode }) => <p className="font-medium wrap-anywhere whitespace-pre-line"><Written>{children}</Written>{about && <span className="font-normal text-muted-foreground"> {about}</span>}</p>
const ticketOf = (post: Post) => { const spec = specKeyOf(post); return post.ticket && (spec ? <TicketLink spec={spec} workspace={post.workspace} id={post.ticket} /> : post.ticket) }

const choicesOf = (post: Post): Choice[] => [...post.options.map((option) => ({ value: option.label, description: option.description, requireReason: false })), OTHER]
const Chosen = ({ choice, reason }: { choice: string; reason: string }) => (
  <span className="min-w-0 wrap-anywhere">{choice === OTHER.value && reason ? <Written>{reason}</Written> : <><Written>{choice}</Written>{reason && <span className="text-muted-foreground"> · <Written>{reason}</Written></span>}</>}</span>
)
const again = (posts: Post[]) => send("answer-posts", { answers: posts.map(({ workspace, key }) => ({ workspace, post: key, again: true })) })

// An agent's question. The work goes on with the recommendation, unless a run waits for the answer.
export function PostedQuestion({ post }: { post: Post }) {
  const { answer } = post
  return (
    <Frame>
      <Title about={ticketOf(post)}>{post.title}</Title>
      {answer ? (
        <>
          <p className="flex gap-2"><CheckIcon aria-label="You chose" className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><Chosen {...answer} /></p>
          {answer.by === "page" && <DeliveryLine of={answer} again={() => again([post])} />}
        </>
      ) : post.over ? <p className="text-muted-foreground">No longer waiting for an answer</p> : (
        <AnswerForm id={draftOf(post)} choices={choicesOf(post)} recommendation={post.recommendation} why={post.why} waits={post.waits !== null}
          send={(choice, reason) => send("answer-posts", { answers: [{ workspace: post.workspace, post: post.key, choice, reason }] })} />
      )}
    </Frame>
  )
}

const REVIEW = "review"
const NEXT_MS = 220 // Long enough to see what was picked.

// Questions asked in a row, one at a time. What is picked is kept until all of it is looked over and sent as one.
export function QuestionSet({ posts }: { posts: Post[] }) {
  const { refresh } = useLive()
  const open = posts.filter((post) => !post.answer && !post.over)
  const answered = posts.filter((post) => post.answer)
  const picked = useAllStored(open.map((post) => `choice ${draftOf(post)}`))
  const reasons = useAllStored(open.map((post) => `draft ${draftOf(post)}`))
  const [at, setAt] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const drafts = open.map((post, index) => ({ post, reason: reasons[index]!, chosen: decided(choicesOf(post), picked[index]!, reasons[index]!) }))
  const left = drafts.filter(({ chosen }) => !chosen)
  const ready = drafts.filter(({ chosen }) => chosen)
  const [first] = useState(() => (left[0] && ready.length > 0 ? left[0].post.key : null)) // Where the reader had got to.
  const found = open.findIndex((post) => post.key === (at ?? first))
  const index = found >= 0 ? found : at === REVIEW || left.length === 0 ? open.length : 0
  const current = drafts[index]
  const go = (to: number) => { setError(null); setAt(open[to]?.key ?? REVIEW) }
  const next = () => { const to = drafts.findIndex(({ chosen }, each) => each > index && !chosen); go(to < 0 ? open.length : to) }
  const submit = async () => {
    setBusy(true)
    const wrong = await send("answer-posts", { answers: ready.map(({ post, chosen, reason }) => ({ workspace: post.workspace, post: post.key, choice: chosen!.value, reason })) })
    if (!wrong) { for (const { post } of ready) { store(`choice ${draftOf(post)}`, ""); store(`draft ${draftOf(post)}`, "") } setAt(null) }
    await refresh()
    setError(wrong)
    setBusy(false)
  }
  const name = posts[0]!.from || "Questions"
  // They are sent at different times or in several messages, so how far they came can differ. What may have arrived is never sent
  // again along with what did not.
  const delivery = (["failed", "unsure", "sending"] as const).map((state) => {
    const those = answered.filter(({ answer }) => answer?.by === "page" && answer.delivery === state)
    const first = those[0]?.answer
    return first?.by === "page" && <DeliveryLine key={state} of={first} again={() => again(those)} />
  })
  const done = answered.length > 0 && (
    <Collapsible className="group/done flex flex-col">
      <CollapsibleTrigger className="flex items-center gap-2 text-left text-muted-foreground outline-none focus-visible:underline">
        <CheckIcon className="size-4" />{open.length === 0 && <span className="font-medium text-foreground"><Written>{name}</Written></span>}{plural(answered.length, "question")} answered<ChevronRightIcon className="ml-auto size-4 transition-transform group-data-open/done:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2 pt-2 pl-6">
        {answered.map((post) => <div key={post.key} className="flex flex-col"><span className="text-[13px] text-muted-foreground wrap-anywhere"><Written>{post.title}</Written></span><Chosen {...post.answer!} /></div>)}
      </CollapsibleContent>
    </Collapsible>
  )
  if (open.length === 0) return <Frame>{done || <p className="text-muted-foreground">{name}: no longer waiting for an answer</p>}{delivery}</Frame>
  return (
    <Frame>
      <div className="-my-1 flex items-center text-[13px] text-muted-foreground">
        <span className="min-w-0 flex-1 truncate"><Written>{name}</Written></span>
        <Button variant="ghost" size="icon-xs" aria-label="The question before" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeftIcon /></Button>
        <span className="min-w-14 text-center tabular-nums" aria-live="polite">{current ? `${index + 1} of ${open.length}` : "Answers"}</span>
        <Button variant="ghost" size="icon-xs" aria-label="The next question" disabled={!current} onClick={() => go(index + 1)}><ChevronRightIcon /></Button>
        <Button variant="ghost" size="icon-xs" className="-mr-1 ml-1" aria-label="All answers" disabled={!current} onClick={() => go(open.length)}><ListChecksIcon /></Button>
      </div>
      {current ? (
        <>
          <Title about={ticketOf(current.post)}>{current.post.title}</Title>
          <AnswerForm key={current.post.key} id={draftOf(current.post)} choices={choicesOf(current.post)} recommendation={current.post.recommendation} why={current.post.why} waits={current.post.waits !== null} next={next} />
        </>
      ) : (
        <>
          <div className="flex flex-col">
            {drafts.map(({ post, chosen, reason }, each) => (
              <button key={post.key} type="button" onClick={() => go(each)} className="-mx-1.5 flex flex-col rounded-md px-1.5 py-1 text-left outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5">
                <span className="text-[13px] text-muted-foreground wrap-anywhere"><Written>{post.title}</Written></span>
                {chosen ? <Chosen choice={chosen.value} reason={reason.trim()} /> : <span className="text-muted-foreground italic">Not answered</span>}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" className="rounded-full bg-blue-600 text-white hover:bg-blue-600/90" disabled={busy || ready.length === 0} onClick={() => void submit()}>{busy && <Spinner />}Send {plural(ready.length, "answer")}</Button>
            {left.length > 0 && <Button size="sm" variant="ghost" className="rounded-full" disabled={busy} onClick={() => { for (const { post } of left) store(`choice ${draftOf(post)}`, post.recommendation) }}>{ready.length > 0 ? "Accept the rest" : "Accept all"}</Button>}
          </div>
          {error && <FieldError>{error}</FieldError>}
        </>
      )}
      {done}{delivery}
    </Frame>
  )
}

// A run's own question, which stands in when its orchestrator has not put it to the owner.
export function RunQuestion({ question, ticket, spec }: { question: OpenQuestion; ticket: Ticket | null; spec: Spec }) {
  const threadUrl = useThreadUrl()
  const id = `${question.run} ${question.wait}`
  const [sent, setSent] = useState(false)
  const thread = question.hearer ?? spec.leadThread?.threadId
  const advised = question.choices.some((choice) => choice.value === question.recommendation)
  return (
    <Frame>
      <Title about={ticket && <TicketLink spec={spec.key} workspace={spec.workspace} id={ticket.id} />}>{question.text}</Title>
      {sent ? <p className="text-muted-foreground">Answer sent. The run picks it up in a moment.</p>
        : question.choices.length === 0 ? thread && <ButtonLink size="sm" className="self-start" href={thread === spec.leadThread?.threadId ? hrefTo(spec.key, "thread") : threadUrl(thread)}>Orchestrator</ButtonLink>
        : <AnswerForm id={id} choices={question.choices} recommendation={question.recommendation} advice={advised ? "" : question.recommendation} why={question.why} waits
            send={async (choice, reason) => { const wrong = await send("answer", { run: question.run, wait: question.wait, choice, reason }); if (!wrong) setSent(true); return wrong }} />}
    </Frame>
  )
}

function TicketLink({ spec, workspace, id }: { spec: string; workspace: string; id: string }) {
  const labelOf = useLabel()
  return <a className="underline underline-offset-4" href={hrefTo(spec, "tickets", id)}><Written>{labelOf(workspace, id)}</Written></a>
}

// What it comes to, if it is an answer yet. Words without an option are one of their own.
const decided = (choices: Choice[], picked: string, reason: string) => {
  const said = reason.trim() !== ""
  const chosen = choices.find((choice) => choice.value === picked && choice.value !== OTHER.value) ?? (said ? choices.find((choice) => choice.value === OTHER.value) : undefined)
  return chosen && (!chosen.requireReason || said) ? chosen : undefined
}

// With `next` the answer is only kept, and it goes on to what comes next.
function AnswerForm({ id, choices, recommendation, advice = "", why, waits, ...to }: {
  id: string; choices: Choice[]; recommendation: string; advice?: string; why: string; waits: boolean
} & ({ send: (choice: string, reason: string) => Promise<string | null>; next?: undefined } | { next: () => void })) {
  const { refresh } = useLive()
  const field = useId()
  const [picked, setPicked] = useStored(`choice ${id}`)
  const [reason, setReason] = useStored(`draft ${id}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The option that stands for words of one's own is not shown: writing picks it.
  const options = choices.filter((choice) => choice.value !== OTHER.value)
  const option = options.find((choice) => choice.value === picked)
  const chosen = decided(choices, picked, reason)
  const submit = async () => {
    if (!chosen || busy) return
    if (to.next) return to.next()
    setBusy(true)
    const wrong = await to.send(chosen.value, reason)
    if (!wrong) { setPicked(""); setReason(""); await refresh() }
    setError(wrong)
    setBusy(false)
  }
  return (
    <form className="contents" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      {(advice || why) && <p className="text-muted-foreground wrap-anywhere">{advice && <span className="text-foreground"><Written>{advice}</Written>{why && ". "}</span>}<Written>{why}</Written></p>}
      <RadioGroup aria-label="Options" className="gap-0" value={option?.value ?? null} onValueChange={(value) => { setPicked(String(value)); setError(null) }}>
        {options.map((choice, index) => (
          // Pressed again, it is no longer picked. The arrow keys only pick, so that they do not run through the questions.
          <label key={choice.value} htmlFor={`${field}-${index}`} onClick={(event) => {
            if (choice === option) { event.preventDefault(); setPicked("") } else if (to.next && event.detail > 0) setTimeout(to.next, NEXT_MS)
          }} className="-mx-1.5 flex cursor-pointer gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-foreground/5 has-data-checked:bg-foreground/8">
            <RadioGroupItem value={choice.value} id={`${field}-${index}`} className="mt-0.5 border-foreground/25" />
            <span className="min-w-0 flex-1 wrap-anywhere">
              <Written>{choice.value}</Written>{choice.value === recommendation && <span className="text-[13px] text-muted-foreground"> · {waits ? "recommended" : "going with this"}</span>}
              {choice.description && <span className="block text-[13px] text-muted-foreground"><Written>{choice.description}</Written></span>}
            </span>
          </label>
        ))}
      </RadioGroup>
      <InputGroup className="rounded-2xl border-foreground/10 bg-background/50 dark:bg-background/40">
        <InputGroupTextarea aria-label="Your own words" placeholder={!option ? "Or your own answer" : option.requireReason ? "Say why" : "Add a note"} rows={1} maxLength={4000}
          className="max-h-40 min-h-0 px-3 py-1.5 text-base leading-5 md:text-sm" value={reason} onChange={(event) => { setReason(event.target.value); setError(null) }}
          onKeyDown={sendsWith(() => void submit())} />
        <InputGroupAddon align="inline-end" className="self-end py-1 pr-2.5">
          <InputGroupButton type="submit" size="icon-xs" aria-label={to.next ? "Next" : "Send answer"} disabled={busy || !chosen} className="rounded-full bg-blue-600 text-white hover:bg-blue-600/90 hover:text-white disabled:bg-foreground/10 disabled:text-muted-foreground disabled:opacity-100 dark:hover:bg-blue-600/90">{busy ? <Spinner /> : to.next ? <ArrowRightIcon className="size-4" /> : <ArrowUpIcon className="size-4" />}</InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {error && <FieldError>{error}</FieldError>}
    </form>
  )
}
