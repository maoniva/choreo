import { useId, useState, type ReactNode } from "react"
import { Age, ButtonLink, useThreadUrl } from "@/components/links"
import { DeliveryLine } from "@/components/delivery"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel, FieldTitle } from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { send, useLive, type Post, type Question, type Spec, type Ticket } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { specKeyOf } from "@/lib/posts"
import { useStored } from "@/lib/stored"

type Choice = { value: string; description: string; requireReason: boolean }
const OTHER: Choice = { value: "Something else", description: "Write your answer below", requireReason: true }

// An agent's question. The work goes on with the recommendation, unless a run waits for the answer.
export function PostedQuestion({ post }: { post: Post }) {
  const { answer } = post
  const spec = specKeyOf(post)
  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <CardTitle className="wrap-anywhere whitespace-pre-line">{post.title}</CardTitle>
        <CardDescription>
          {[post.from, post.ticket && (spec ? <TicketLink key="t" spec={spec} id={post.ticket} /> : post.ticket), <Age key="a" since={post.postedAt} past />].filter(Boolean).map((each, index) => <span key={index}>{index > 0 && " · "}{each}</span>)}
        </CardDescription>
      </CardHeader>
      {answer ? (
        <CardContent className="flex flex-col gap-1">
          <p className="wrap-anywhere">You chose <span className="font-medium">{answer.choice}</span>{answer.reason && `: ${answer.reason}`}</p>
          {answer.choice !== post.recommendation && <p className="text-muted-foreground">The recommendation was {post.recommendation}.</p>}
          {answer.by === "chat" ? <p className="text-xs text-muted-foreground">Answered in chat</p> : <DeliveryLine of={answer} again={() => send("answer-post", { post: post.key, again: true })} />}
        </CardContent>
      ) : post.over ? <CardContent className="text-muted-foreground">No longer waiting for an answer</CardContent> : (
        <AnswerForm id={`post ${post.key}`} choices={[...post.options.map((option) => ({ value: option.label, description: option.description, requireReason: false })), OTHER]}
          recommendation={post.recommendation} why={post.why} waits={post.waits !== null} send={(choice, reason) => send("answer-post", { post: post.key, choice, reason })} />
      )}
    </Card>
  )
}

// A run's own question, which stands in when its orchestrator has not put it to the owner.
export function RunQuestion({ question, ticket, spec }: { question: Question; ticket: Ticket | null; spec: Spec }) {
  const threadUrl = useThreadUrl()
  const id = `${question.run} ${question.wait}`
  const [sent, setSent] = useState(false)
  const advised = question.choices.some((choice) => choice.value === question.recommendation)
  const orchestrator = spec.coordinator && <ButtonLink size="default" href={threadUrl(spec.coordinator.threadId)}>Orchestrator</ButtonLink>
  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <CardTitle className="wrap-anywhere whitespace-pre-line">{question.text}</CardTitle>
        <CardDescription>A run asks{ticket && <> on <TicketLink spec={spec.key} id={ticket.id} /></>} · <Age since={question.askedAt} past /></CardDescription>
      </CardHeader>
      {sent ? <CardContent className="text-muted-foreground">Answer sent. The run picks it up in a moment.</CardContent>
        : question.choices.length === 0 ? <CardFooter>{orchestrator}</CardFooter>
        : <AnswerForm id={id} choices={question.choices} recommendation={question.recommendation} advice={advised ? "" : question.recommendation} why={question.why} waits beside={orchestrator}
            send={async (choice, reason) => { const wrong = await send("answer", { run: question.run, wait: question.wait, choice, reason }); if (!wrong) setSent(true); return wrong }} />}
    </Card>
  )
}

const TicketLink = ({ spec, id }: { spec: string; id: string }) => <a className="font-medium underline underline-offset-4" href={hrefTo(spec, "tickets", id)}>{/^\d+$/.test(id) ? `#${id}` : id}</a>

function AnswerForm({ id, choices, recommendation, advice = "", why, waits, beside, send }: {
  id: string; choices: Choice[]; recommendation: string; advice?: string; why: string; waits: boolean; beside?: ReactNode
  send: (choice: string, reason: string) => Promise<string | null>
}) {
  const { refresh } = useLive()
  const field = useId()
  const [picked, setPicked] = useStored(`choice ${id}`)
  const [reason, setReason] = useStored(`draft ${id}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Words without a choice are an answer of their own.
  const chosen = choices.find((choice) => choice.value === picked) ?? (reason.trim() ? choices.find((choice) => choice.requireReason) : undefined)
  const submit = async () => {
    if (!chosen || busy) return
    setBusy(true)
    const wrong = await send(chosen.value, reason)
    if (!wrong) { setPicked(""); setReason(""); await refresh() }
    setError(wrong)
    setBusy(false)
  }
  return (
    <form className="contents" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <CardContent className="flex flex-col gap-3">
        {advice && <p><span className="font-medium">Recommendation:</span> {advice}</p>}
        {why && <p className="text-muted-foreground wrap-anywhere">{why}</p>}
        <RadioGroup aria-label="Options" value={chosen?.value ?? null} onValueChange={(value) => { setPicked(String(value)); setError(null) }}>
          {choices.map((choice, index) => (
            <FieldLabel key={choice.value} htmlFor={`${field}-${index}`}>
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldTitle className="flex-wrap">{choice.value}{choice.value === recommendation && <Badge variant="secondary">{waits ? "Recommended" : "Going with this"}</Badge>}</FieldTitle>
                  {(choice.requireReason ? OTHER.description : choice.description) && <FieldDescription>{choice.requireReason ? OTHER.description : choice.description}</FieldDescription>}
                </FieldContent>
                <RadioGroupItem value={choice.value} id={`${field}-${index}`} />
              </Field>
            </FieldLabel>
          ))}
        </RadioGroup>
        <Field data-invalid={error !== null}>
          <Textarea aria-label="Your own words" placeholder="Add a note, or answer in your own words" maxLength={4000} value={reason} onChange={(event) => { setReason(event.target.value); setError(null) }} />
          {error && <FieldError>{error}</FieldError>}
        </Field>
      </CardContent>
      <CardFooter className="gap-2">
        <Button type="submit" disabled={busy || !chosen || (chosen.requireReason && !reason.trim())}>{busy && <Spinner />}Send answer</Button>{beside}
      </CardFooter>
    </form>
  )
}
