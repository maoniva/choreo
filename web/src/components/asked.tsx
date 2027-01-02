import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { useEffect, useId, useMemo, useState, type ReactNode } from "react"
import { MessageBox } from "@/components/message-box"
import { useSpoken, Written } from "@/components/ticket-number"
import { Button } from "@/components/ui/button"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { send, type Thread } from "@/lib/live"
import { append, read, store, swap, useStored } from "@/lib/stored"
import { answerTo, MAX_MESSAGE, type AnswerDraft, type QuestionPart, type ThreadQuestion } from "../../../src/shared.ts"

// What was picked and written for a question so far, by its parts. `onItsWay`: a page sends it, and holds the lock of the
// question until it has heard how it went. The browser frees that where the page is gone. `problem`: why it did not get there the last time.
type Kept = { question: string; drafts: Record<string, AnswerDraft>; onItsWay: boolean; problem: string }
const keyOf = (project: string) => `answer project ${project}`
const lockOf = (question: string) => `answer to ${question}` // Not of the project, whose agent can ask again before the last answer was heard of.
const readKept = (kept: string) => (kept === "" ? null : (JSON.parse(kept) as Kept))
const writeKept = (kept: Kept) => JSON.stringify(kept)

// What holds for a project's lead thread also while it is left and opened again, since an answer can be on its way meanwhile.
// `shown`: the question that the last read found open. `say`: tells the owner, where the thread is open. `unsaid`: what waits for that.
// `begun`: how many reads of it began, on any page. `heard`: which of them was the last to be heard of.
type LeadThreadState = { begun: number; heard: number; shown: string | null; say: ((what: string) => void) | null; unsaid: string | null }
const leadThreads = new Map<string, LeadThreadState>()
const leadThreadOf = (project: string) => {
  const lead = leadThreads.get(project) ?? { begun: 0, heard: 0, shown: null, say: null, unsaid: null }
  leadThreads.set(project, lead)
  return lead
}

// Gives the owner what they wrote for a question that is no longer open: it goes into the message box, whose text is kept under `draft`, and `say` says why.
// `onRead` is called as each read of the thread begins, and gives what is told its answer.
export function useLeftUnsent({ project, draft, say }: { project: string; draft: string; say: (what: string) => void }) {
  const key = keyOf(project)
  const lead = leadThreadOf(project)
  useEffect(() => {
    lead.say = say
    if (lead.unsaid !== null) say(lead.unsaid)
    lead.unsaid = null
    return () => { lead.say = null }
  }, [lead, say])
  const giveBack = ({ drafts, onItsWay, problem }: Kept) => {
    const all = Object.values(drafts)
    const words = all.map((each) => each.words.trim()).filter(Boolean)
    if (words.length > 0) append(draft, words.join("\n\n"))
    if (words.length === 0 && all.every((each) => each.picked.length === 0)) return
    const what = `${problem || `The question is no longer open, ${onItsWay ? "and your answer may not have arrived" : "so your answer was not sent"}.`}${words.length > 0 ? " What you wrote is in the message box." : ""}`
    if (lead.say) lead.say(what); else lead.unsaid = what
  }
  const onRead = () => {
    const before = read(key)
    const turn = (lead.begun += 1)
    return ({ question }: Thread) => {
      if (turn < lead.heard) return // One that began later knows more. This one can be of a page that was left.
      lead.heard = turn
      const wasShown = lead.shown
      lead.shown = question?.id ?? null
      const text = read(key)
      const kept = readKept(text)
      if (!kept || kept.question === question?.id) return
      // Another tab can write to a question that came after this read began, which then says nothing about it.
      if (kept.question !== wasShown && text !== before) return
      const leave = () => { if (read(key) === text) { store(key, ""); giveBack(kept) } }
      if (!kept.onItsWay) return leave()
      // The page that sends it sees to it. Where that is gone nobody holds the lock.
      void navigator.locks.request(lockOf(kept.question), { ifAvailable: true }, (lock) => { if (lock) leave() })
    }
  }
  // An answer that did not get there stays with its question, unless that one no longer shows, or another is being answered by now.
  const onFailed = (sent: Kept, problem: string) => {
    const failed = { ...sent, onItsWay: false, problem }
    const stays = lead.shown === sent.question && readKept(read(key))?.question === sent.question
    swap(key, writeKept(sent), stays ? writeKept(failed) : "")
    if (!stays) giveBack(failed)
  }
  return { onRead, onFailed }
}

// What the lead thread's agent asks, in the place of the message box. A question with several parts shows one at a time and is sent whole.
export function Asked({ project, question, refresh, onFailed, beside }: { project: string; question: ThreadQuestion; refresh: () => Promise<void>; onFailed: ReturnType<typeof useLeftUnsent>["onFailed"]; beside: ReactNode }) {
  const key = keyOf(project)
  const [text, setText] = useStored(key)
  const kept = useMemo(() => { const found = readKept(text); return found?.question === question.id ? found : null }, [text, question.id])
  const [at, setAt] = useState(0)
  const [sending, setSending] = useState(false)
  const { parts } = question
  const draftOf = (part: QuestionPart): AnswerDraft => kept?.drafts[part.id] ?? { picked: [], words: part.initial }
  const isAnswered = (part: QuestionPart) => answerTo(part, draftOf(part)) !== null
  const part = parts[at]!
  const draft = draftOf(part)
  const change = (to: Partial<AnswerDraft>) => setText(writeKept({ question: question.id, drafts: { ...kept?.drafts, [part.id]: { ...draft, ...to } }, onItsWay: false, problem: "" }))
  const left = parts.findIndex((each) => !isAnswered(each))
  const next = at < parts.length - 1 ? at + 1 : left >= 0 && left !== at ? left : null // Null once it can be sent.
  const submit = async () => {
    if (sending || !isAnswered(part)) return
    if (next !== null) return setAt(next)
    setSending(true)
    const drafts = Object.fromEntries(parts.map((each) => [each.id, draftOf(each)]))
    const answer: Kept = { question: question.id, drafts, onItsWay: true, problem: "" }
    const going = writeKept(answer)
    await navigator.locks.request(lockOf(question.id), async () => {
      if (read(key) !== text) return refresh() // It was sent before the project was left and opened again, and that has been heard of by now.
      store(key, going)
      const wrong = await send("project/answer", { project, question: question.id, answers: drafts })
      if (wrong) onFailed(answer, wrong)
      await refresh()
      if (!wrong) swap(key, going, "")
    })
    setSending(false)
  }
  return (
    <MessageBox name="The agent's question" label="Your own words" placeholder={part.options.length === 0 ? "Your answer" : draft.picked.length > 0 ? "Add a note" : "Or your own answer"}
      text={draft.words} onText={(words) => change({ words })} hasText={part.takesWords} maxLength={MAX_MESSAGE} error={kept?.problem || null} sending={sending}
      ready={isAnswered(part)} submit={next === null ? { label: "Send answer" } : { label: "Next", icon: <ArrowRightIcon className="size-5" /> }} beside={beside} onSubmit={() => void submit()}
      above={
        <div className="flex w-full flex-col gap-1 px-4.5 pt-3 text-sm leading-relaxed">
          <div className="flex min-h-6 items-center text-[13px] text-muted-foreground">
            <span className="min-w-0 flex-1 truncate"><Written>{part.header}</Written></span>
            {parts.length > 1 && <>
              <Button type="button" variant="ghost" size="icon-xs" aria-label="The part before" disabled={at === 0} onClick={() => setAt(at - 1)}><ChevronLeftIcon /></Button>
              <span className="min-w-12 text-center tabular-nums" aria-live="polite">{at + 1} of {parts.length}</span>
              <Button type="button" variant="ghost" size="icon-xs" className="-mr-1" aria-label="The next part" disabled={at === parts.length - 1} onClick={() => setAt(at + 1)}><ChevronRightIcon /></Button>
            </>}
          </div>
          {/* So low on a phone that the field below it still shows over the keyboard. */}
          <div key={part.id} className="-mx-1.5 flex max-h-[min(26svh,15rem)] flex-col gap-1 overflow-y-auto overscroll-contain px-1.5 md:max-h-[45svh]">
            <p className="font-medium wrap-anywhere whitespace-pre-line"><Written>{part.text}</Written></p>
            <Options part={part} picked={draft.picked} disabled={sending} onPick={(picked) => change({ picked })} />
          </div>
        </div>
      } />
  )
}

function Options({ part: { options, several, text }, picked, disabled, onPick }: { part: QuestionPart; picked: string[]; disabled: boolean; onPick: (picked: string[]) => void }) {
  const field = useId()
  const spoken = useSpoken()
  if (options.length === 0) return null
  const rows = options.map(({ value, label, description }, index) => {
    const isPicked = picked.includes(value)
    return (
      // Pressed again, it is no longer picked.
      <label key={value} htmlFor={`${field}-${index}`} onClick={(event) => { if (!several && isPicked && !disabled) { event.preventDefault(); onPick([]) } }}
        className="-mx-1.5 flex cursor-pointer gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-foreground/5 has-checked:bg-foreground/8 has-data-checked:bg-foreground/8">
        {several
          ? <input type="checkbox" id={`${field}-${index}`} checked={isPicked} disabled={disabled} onChange={() => onPick(isPicked ? picked.filter((each) => each !== value) : [...picked, value])} className="mt-0.5 size-4 shrink-0 accent-blue-600" />
          : <RadioGroupItem value={value} id={`${field}-${index}`} className="mt-0.5 border-foreground/25" />}
        <span className="min-w-0 flex-1 wrap-anywhere"><Written>{label}</Written>{description && <span className="block text-[13px] text-muted-foreground"><Written>{description}</Written></span>}</span>
      </label>
    )
  })
  return several ? <div role="group" aria-label={spoken(text)} className="flex flex-col">{rows}</div>
    : <RadioGroup aria-label={spoken(text)} className="gap-0" disabled={disabled} value={picked[0] ?? null} onValueChange={(value) => onPick([String(value)])}>{rows}</RadioGroup>
}
