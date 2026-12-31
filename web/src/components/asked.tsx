import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react"
import { MessageBox } from "@/components/message-box"
import { Button } from "@/components/ui/button"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { send, type Thread } from "@/lib/live"
import { ANSWER_KEYS, append, read, store, swap, useStored } from "@/lib/stored"
import { answerTo, MAX_MESSAGE, type AnswerDraft, type QuestionPart, type ThreadQuestion } from "../../../src/shared.ts"

// What was picked and written for a question so far, by its parts. `onItsWay`: a page sends it, and holds the lock of the
// question until it has heard how it went. The browser frees that where the page is gone. `problem`: why it did not get there the last time. `by`: the tab that it was last changed in.
type Kept = { question: string; by: string; drafts: Record<string, AnswerDraft>; onItsWay: boolean; problem: string }
const keyOf = (project: string) => `${ANSWER_KEYS}${project}`
const lockOf = (question: string) => `answer to ${question}` // Not of the project, whose agent can ask again before the last answer was heard of.
const readKept = (kept: string) => (kept === "" ? null : (JSON.parse(kept) as Kept))

// The same after the page was loaded again.
const TAB = (() => {
  const made = crypto.randomUUID()
  try { const known = sessionStorage.getItem("tab") ?? made; sessionStorage.setItem("tab", known); return known } catch { return made }
})()
// Held by a tab while it shows the project's lead thread, and so sees for itself when its question closes.
const watchOf = (project: string, tab: string) => `${tab} watches ${project}`

// Says so when a question that the owner was answering is no longer open. What they wrote goes into the message box, whose text is kept under `draft`.
// The tab they wrote in does that, or another where that one does not show the project now. Gives what each read of the thread has to call as it begins.
export function useLeftUnsent({ project, draft, say }: { project: string; draft: string; say: (what: string) => void }) {
  const key = keyOf(project)
  const shown = useRef<string | null>(null) // The question that the last read found open.
  useEffect(() => {
    let leaves = new AbortController()
    const watch = () => {
      leaves.abort()
      if (document.hidden) return
      const { signal } = (leaves = new AbortController())
      const left = () => new Promise<void>((done) => { if (signal.aborted) done(); else signal.addEventListener("abort", () => done()) })
      navigator.locks.request(watchOf(project, TAB), { signal }, left).catch(() => {}) // Left before it was held.
    }
    watch()
    document.addEventListener("visibilitychange", watch)
    return () => { leaves.abort(); document.removeEventListener("visibilitychange", watch) }
  }, [project])
  return () => {
    const before = read(key)
    return ({ question }: Thread) => {
      const wasShown = shown.current
      shown.current = question?.id ?? null
      const text = read(key)
      const kept = readKept(text)
      if (!kept || kept.question === question?.id) return
      // Another tab can write to a question that came after this read began, which then says nothing about it.
      if (kept.question !== wasShown && text !== before) return
      const { drafts, problem, onItsWay, by } = kept
      const giveBack = () => {
        if (read(key) !== text) return
        const all = Object.values(drafts)
        const words = all.map((each) => each.words.trim()).filter(Boolean)
        if (words.length > 0) append(draft, words.join("\n\n"))
        if (words.length > 0 || all.some((each) => each.picked.length > 0))
          say(`${problem || `The question is no longer open, ${onItsWay ? "and your answer may not have arrived" : "so your answer was not sent"}.`}${words.length > 0 ? " What you wrote is in the message box." : ""}`)
        store(key, "")
      }
      // While another page holds the lock, it is that one's to do. The next read asks again.
      const unlessHeld = (lock: string, then: () => unknown) => void navigator.locks.request(lock, { ifAvailable: true }, (free) => (free ? then() : undefined))
      const inPlace = () => { if (by === TAB) giveBack(); else unlessHeld(watchOf(project, by), giveBack) }
      // Whoever sends it changes what is kept once it has heard. Where that page is gone, nobody will.
      if (onItsWay) unlessHeld(lockOf(kept.question), inPlace); else inPlace()
    }
  }
}

// What the lead thread's agent asks, in the place of the message box. A question with several parts shows one at a time and is sent whole.
export function Asked({ project, question, refresh, beside }: { project: string; question: ThreadQuestion; refresh: () => Promise<void>; beside: ReactNode }) {
  const key = keyOf(project)
  const [text, setText] = useStored(key)
  const kept = useMemo(() => { const found = readKept(text); return found?.question === question.id ? found : null }, [text, question.id])
  const [at, setAt] = useState(0)
  const [sending, setSending] = useState(false)
  // What another tab sends cannot be changed here, until that one has heard or is gone.
  const [lost, setLost] = useState("") // What was on its way from a page that is gone.
  const onItsWay = kept?.onItsWay ?? false
  const busy = sending || (onItsWay && lost !== text)
  useEffect(() => {
    if (!onItsWay) return
    const leaves = new AbortController()
    navigator.locks.request(lockOf(question.id), { signal: leaves.signal }, () => { if (!leaves.signal.aborted) setLost(text) }).catch(() => {}) // It changed before that.
    return () => leaves.abort()
  }, [onItsWay, text, question.id])
  const { parts } = question
  const draftOf = (part: QuestionPart): AnswerDraft => kept?.drafts[part.id] ?? { picked: [], words: part.initial }
  const isAnswered = (part: QuestionPart) => answerTo(part, draftOf(part)) !== null
  const part = parts[at]!
  const draft = draftOf(part)
  const change = (to: Partial<AnswerDraft>) => setText(JSON.stringify({ question: question.id, by: TAB, drafts: { ...kept?.drafts, [part.id]: { ...draft, ...to } }, onItsWay: false, problem: "" } satisfies Kept))
  const left = parts.findIndex((each) => !isAnswered(each))
  const next = at < parts.length - 1 ? at + 1 : left >= 0 && left !== at ? left : null // Null once it can be sent.
  const submit = async () => {
    if (busy || !isAnswered(part)) return
    if (next !== null) return setAt(next)
    setSending(true)
    const drafts = Object.fromEntries(parts.map((each) => [each.id, draftOf(each)]))
    const as = (onItsWay: boolean, problem: string) => JSON.stringify({ question: question.id, by: TAB, drafts, onItsWay, problem } satisfies Kept)
    const going = as(true, "")
    await navigator.locks.request(lockOf(question.id), async () => {
      if (read(key) !== text) return refresh() // Another tab sent it meanwhile, or something later is kept.
      store(key, going)
      const wrong = await send("project/answer", { project, question: question.id, answers: drafts })
      if (wrong) swap(key, going, as(false, wrong))
      await refresh()
      if (!wrong) swap(key, going, "")
    })
    setSending(false)
  }
  return (
    <MessageBox name="The agent's question" label="Your own words" placeholder={part.options.length === 0 ? "Your answer" : draft.picked.length > 0 ? "Add a note" : "Or your own answer"}
      text={draft.words} onText={(words) => change({ words })} hasText={part.takesWords} maxLength={MAX_MESSAGE} error={kept?.problem || null} sending={busy}
      ready={isAnswered(part)} submit={next === null ? { label: "Send answer" } : { label: "Next", icon: <ArrowRightIcon className="size-5" /> }} beside={beside} onSubmit={() => void submit()}
      above={
        <div className="flex w-full flex-col gap-1 px-4.5 pt-3 text-sm leading-relaxed">
          <div className="flex min-h-6 items-center text-[13px] text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">{part.header}</span>
            {parts.length > 1 && <>
              <Button type="button" variant="ghost" size="icon-xs" aria-label="The part before" disabled={at === 0} onClick={() => setAt(at - 1)}><ChevronLeftIcon /></Button>
              <span className="min-w-12 text-center tabular-nums" aria-live="polite">{at + 1} of {parts.length}</span>
              <Button type="button" variant="ghost" size="icon-xs" className="-mr-1" aria-label="The next part" disabled={at === parts.length - 1} onClick={() => setAt(at + 1)}><ChevronRightIcon /></Button>
            </>}
          </div>
          {/* So low on a phone that the field below it still shows over the keyboard. */}
          <div key={part.id} className="-mx-1.5 flex max-h-[min(26svh,15rem)] flex-col gap-1 overflow-y-auto overscroll-contain px-1.5 md:max-h-[45svh]">
            <p className="font-medium wrap-anywhere whitespace-pre-line">{part.text}</p>
            <Options part={part} picked={draft.picked} disabled={busy} onPick={(picked) => change({ picked })} />
          </div>
        </div>
      } />
  )
}

function Options({ part: { options, several, text }, picked, disabled, onPick }: { part: QuestionPart; picked: string[]; disabled: boolean; onPick: (picked: string[]) => void }) {
  const field = useId()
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
        <span className="min-w-0 flex-1 wrap-anywhere">{label}{description && <span className="block text-[13px] text-muted-foreground">{description}</span>}</span>
      </label>
    )
  })
  return several ? <div role="group" aria-label={text} className="flex flex-col">{rows}</div>
    : <RadioGroup aria-label={text} className="gap-0" disabled={disabled} value={picked[0] ?? null} onValueChange={(value) => onPick([String(value)])}>{rows}</RadioGroup>
}
