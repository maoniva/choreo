import { PencilIcon } from "lucide-react"
import { useSyncExternalStore, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { send, useLive, type Project } from "@/lib/live"
import { titleOf } from "@/lib/words"
import { MAX_TITLE } from "../../../src/shared.ts"

// A title that is being changed. `before`: what the field was opened on, since the title can be changed elsewhere meanwhile. Null once a new one was sent, which may have arrived.
// `isSaving`: it is on its way, so it is not sent again, as when Enter is followed by leaving the field.
type Change = { text: string; before: string | null; error: string | null; isSaving: boolean }
// By project, and not in the field itself: the page of a project becomes another one when its run begins, and what is typed goes on there.
const changes = new Map<string, Change>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const keep = (id: string, to: Change | null) => {
  if (to) changes.set(id, to); else changes.delete(id)
  for (const listener of listeners) listener()
}

// The heading of a project, which becomes a field once its button is pressed. Enter and leaving the field keep what is in it, and Escape does not.
export function Title({ project, children }: { project: Project; children: ReactNode }) {
  const { refresh } = useLive()
  const { id } = project
  const change = useSyncExternalStore(subscribe, () => changes.get(id) ?? null)
  if (change === null) return (
    <>
      {children}
      <Button variant="ghost" size="icon" aria-label="Change the title" title="Change the title" onClick={() => keep(id, { text: project.title, before: project.title, error: null, isSaving: false })}><PencilIcon /></Button>
    </>
  )
  const save = async () => {
    const change = changes.get(id) // The newest, since a press can come before the page shows the last one.
    if (!change || change.isSaving) return
    const title = change.text.trim()
    if (title === change.before) return keep(id, null)
    if (title === "") return keep(id, { ...change, error: "Give it a title." })
    const sent = { ...change, before: null, isSaving: true }
    keep(id, sent)
    const error = await send("project/rename", { id, title })
    if (!error) await refresh()
    const now = changes.get(id)
    if (now) keep(id, now === sent && !error ? null : { ...now, error, isSaving: false }) // More can have been typed meanwhile.
    if (error) void refresh() // It may have arrived. It can be sent again before the page knows.
  }
  return (
    <form className="min-w-0 flex-1" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <Input autoFocus aria-label="Title" aria-invalid={change.error !== null} placeholder={titleOf({ title: "" })} maxLength={MAX_TITLE} enterKeyHint="done" autoComplete="off"
        value={change.text} onChange={(event) => keep(id, { ...change, text: event.target.value, error: null })}
        onBlur={() => void save()} onKeyDown={(event) => { if (event.key === "Escape") keep(id, null) }} />
      {change.error && <FieldError className="pt-1">{change.error}</FieldError>}
    </form>
  )
}
