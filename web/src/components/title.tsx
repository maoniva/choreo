import { PencilIcon } from "lucide-react"
import { useSyncExternalStore, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { send, TIMEOUT_MS, useLive, type Project } from "@/lib/live"
import { titleOf } from "@/lib/words"
import { MAX_TITLE } from "../../../src/shared.ts"

// A title that is being changed. `before`: what the field was opened on, since the title can be changed elsewhere meanwhile. Null once a new one was sent, which may have arrived, also where the field was closed since and opened again before the page knows.
// `isSaving`: it is on its way, so it is not sent again, as when Enter is followed by leaving the field. `opened`: which opening of the field it is of, which typing keeps.
// `isTouched`: something was typed in it or sent from it. Else leaving the field only closes it.
type Change = { opened: symbol; isTouched: boolean; text: string; before: string | null; error: string | null; isSaving: boolean }
// By project, and not in the field itself: the page of a project becomes another one when its run begins, and what is typed goes on there.
const changes = new Map<string, Change>()
// The last title of each project that was sent. The next one waits for it, or they could arrive the other way round.
const sending = new Map<string, Promise<string | null>>()
const sendTitle = (id: string, title: string) => {
  const sent = (sending.get(id) ?? Promise.resolve()).then(() => send("project/rename", { id, title }, TIMEOUT_MS))
  sending.set(id, sent)
  return sent
}
// How many titles of each project were sent that the page has not read the outcome of.
const unsettled = new Map<string, number>()
const addUnsettled = (id: string, by: 1 | -1) => void unsettled.set(id, (unsettled.get(id) ?? 0) + by)
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const keep = (id: string, to: Change | null) => {
  if (to) changes.set(id, to); else changes.delete(id)
  for (const listener of listeners) listener()
}

// The heading of a project, which becomes a field once its button is pressed. Enter and leaving the field keep what is in it, and Escape does not.
// Left empty, a project with a spec gets the title of its issue again, which the field shows meanwhile, and any other has to have one.
export function Title({ project, children }: { project: Project; children: ReactNode }) {
  const { refresh } = useLive()
  const { id } = project
  const change = useSyncExternalStore(subscribe, () => changes.get(id) ?? null)
  if (change === null) return (
    <>
      {children}
      <Button variant="ghost" size="icon" aria-label="Change the title" title="Change the title" onClick={() => keep(id, { opened: Symbol(), isTouched: false, text: project.title, before: unsettled.get(id) ? null : project.title, error: null, isSaving: false })}><PencilIcon /></Button>
    </>
  )
  const save = async () => {
    const newest = changes.get(id) // A press can come before the page shows the last one.
    if (!newest || newest.isSaving) return
    const title = newest.text.trim()
    if (title === newest.before) return keep(id, null)
    if (title === "" && project.spec === null) return keep(id, { ...newest, error: "Give it a title." })
    const sent = { ...newest, before: null, isTouched: true, isSaving: true }
    keep(id, sent)
    addUnsettled(id, 1)
    const error = await sendTitle(id, title)
    const read = refresh().finally(() => addUnsettled(id, -1))
    if (!error) await read // After an error it may have arrived all the same. It can be sent again before the page knows.
    const now = changes.get(id)
    // More can have been typed meanwhile, or the field closed and opened again, which this says nothing of.
    if (now?.opened === sent.opened) keep(id, now === sent && !error ? null : { ...now, error, isSaving: false })
  }
  return (
    <form className="min-w-0 flex-1" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <Input autoFocus aria-label="Title" aria-invalid={change.error !== null} placeholder={titleOf({ title: (project.spec !== null && project.specTitle) || "" })} maxLength={MAX_TITLE} enterKeyHint="done" autoComplete="off"
        value={change.text} onChange={(event) => keep(id, { ...change, isTouched: true, text: event.target.value, error: null })}
        onBlur={() => { if (changes.get(id)?.isTouched) void save(); else keep(id, null) }} onKeyDown={(event) => { if (event.key === "Escape") keep(id, null) }} />
      {change.error && <FieldError className="pt-1">{change.error}</FieldError>}
    </form>
  )
}
