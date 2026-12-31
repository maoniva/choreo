// Saves the notes of one project while they are typed. What the server does not have yet is a draft that the browser keeps, so that it outlasts
// a lost connection and the page. It is this file alone that decides whose text wins, and never by itself where another device saved in between.
import type { Notes, SavedNotes } from "../../../src/shared.ts"

const SAVE_MS = 1000 // After the first change that is not saved, so also while the typing goes on.
const AGAIN_MS = 4000

// What the server said to a save, or why it said nothing. Without a `status` nobody heard whether it arrived.
export type Heard = SavedNotes | { problem: string; status?: number }
// `version` is the one that `text` was made from. `sent` was sent and no answer heard, so the server may have it.
type Draft = { text: string; version: number; sent: string | null }
export type NotesState = {
  text: string | null // Null until it is known.
  given: number // Another number once `text` came from elsewhere than the editor, which then has to take it.
  // `waiting`: it is sent again by itself. `refused`: only once it changed.
  status: "saved" | "saving" | "waiting" | "refused" | "conflict"
  problem: string | null
  other: Notes | null // What another device saved in between.
}
type Uses = { save: (text: string, version: number) => Promise<Heard>; read: () => string; write: (draft: string) => void }

const draftIn = (kept: string): Draft | null => {
  try {
    const { text, version, sent = null } = JSON.parse(kept)
    return typeof text === "string" && typeof version === "number" ? { text, version, sent } : null
  } catch { return null }
}

export type Keeper = ReturnType<typeof openKeeper>
export const openKeeper = ({ save, read, write }: Uses) => {
  let base: Notes | null = null // What the server last said it has.
  let draft = draftIn(read())
  let other: Notes | null = null
  let problem: { text: string; isRefused: boolean } | null = null
  let isSending = false
  let given = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()

  const now = (): NotesState => ({
    text: draft?.text ?? base?.text ?? null, given, problem: problem?.text ?? null, other,
    status: !draft ? "saved" : other ? "conflict" : problem?.isRefused ? "refused" : problem ? "waiting" : "saving",
  })
  let state = now()
  const changed = () => {
    write(draft ? JSON.stringify(draft) : "")
    state = now()
    for (const listener of listeners) listener()
  }
  const later = (ms: number) => { timer ??= setTimeout(() => { timer = undefined; void send() }, ms) }
  const stop = () => { clearTimeout(timer); timer = undefined }

  // The server has something else than the draft was made from. That is this page's own where the answer to its save was lost.
  const meet = (there: Notes) => {
    if (!draft) return
    if (there.text === draft.text) { draft = null; other = null }
    else if (there.version === draft.version) other = null
    else if (there.text === draft.sent) { draft = { ...draft, version: there.version, sent: null }; other = null }
    else other = there
  }
  const send = async () => {
    if (isSending || !draft || other) return
    isSending = true
    // One whose answer was lost goes again before what was typed since, so that only one text can be on its way.
    const text = draft.sent ?? draft.text
    draft = { ...draft, sent: text }
    changed()
    const heard = await save(text, draft.version)
    isSending = false
    if ("problem" in heard) {
      if (heard.status === 404) draft = null
      else {
        // Refused, it did not arrive.
        const isRefused = heard.status === 400
        if (isRefused && draft) draft = { ...draft, sent: null }
        problem = { text: heard.problem, isRefused: isRefused && draft?.text === text }
      }
    } else {
      problem = null
      base = { text: heard.text, version: heard.version }
      if (heard.saved && draft) draft = draft.text === text ? null : { ...draft, version: heard.version, sent: null }
      else meet(base)
    }
    changed()
    if (draft && !other && !problem?.isRefused) later(problem ? AGAIN_MS : 0)
  }
  if (draft) later(0)

  return {
    state: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    // What the editor now holds.
    write: (text: string) => {
      if (text === state.text) return
      if (draft) draft = { ...draft, text }
      else if (base) draft = { text, version: base.version, sent: null }
      else return
      if (base && draft.version === base.version && draft.sent === null && text === base.text) { draft = null; problem = null; stop() }
      if (problem?.isRefused) problem = null
      changed()
      if (draft) later(SAVE_MS)
    },
    // What the server has, as it was read.
    receive: (there: Notes) => {
      if (isSending || (base && there.version <= base.version)) return
      const before = state.text
      base = there
      meet(there)
      if (!draft && there.text !== before) given += 1
      changed()
      if (draft && !other) later(0)
    },
    // The owner's choice between the two texts.
    settle: (which: "mine" | "other" | "both") => {
      if (!draft || !other) return
      if (which !== "mine") given += 1
      const text = which === "both" ? `${other.text}\n\n---\n\n${draft.text}` : draft.text
      base = other
      draft = which === "other" ? null : { text, version: other.version, sent: null }
      other = null
      problem = null
      changed()
      void send()
    },
    // Now, as the page is left or there is a connection again.
    flush: () => { if (draft && !problem?.isRefused) { stop(); void send() } },
    close: stop,
  }
}
