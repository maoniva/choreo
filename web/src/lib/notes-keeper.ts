// Saves the notes of one project while they are typed. What the server does not have yet is a draft that the browser keeps, so that it outlasts
// a lost connection and the page. It is this file alone that decides whose text wins, and never by itself where another device saved in between.
import type { Notes, Save, SavedNotes, SaveName } from "../../../src/shared.ts"

const SAVE_MS = 1000 // After the first change that is not saved, so also while the typing goes on.
const AGAIN_MS = 4000

// What the server said to a save, or why it said nothing. Without a `status` nobody heard whether it arrived.
export type Heard = SavedNotes | { problem: string; status?: number }
// `version` is the one that `text` was made from. `after` is the last save of it that was sent and of which no answer was heard, so the server may have it.
type Draft = { text: string; version: number; after: SaveName | null }
export type NotesState = {
  text: string | null // Null until it is known.
  given: number // Another number once `text` came from elsewhere than the editor, which then has to take it.
  // `waiting`: it is sent again by itself. `refused`: only once it changed.
  status: "saved" | "saving" | "waiting" | "refused" | "conflict"
  problem: string | null
  other: Notes | null // What another device saved in between.
}
// `by` names this page among all others.
type Uses = { by: string; save: (text: string, version: number, save: Save) => Promise<Heard>; read: () => string; write: (draft: string) => void }

const draftIn = (kept: string): Draft | null => {
  try {
    const { text, version, after = null } = JSON.parse(kept)
    return typeof text === "string" && typeof version === "number" ? { text, version, after } : null
  } catch { return null }
}

export type Keeper = ReturnType<typeof openKeeper>
export const openKeeper = ({ by, save, read, write }: Uses) => {
  let base: Notes | null = null // What the server last said it has.
  let draft = draftIn(read())
  let other: Notes | null = null
  let problem: { text: string; isRefused: boolean } | null = null
  let number = 0 // Of the last save.
  let sending: string | null = null // The newest text on its way.
  let missed: Notes | null = null // Read while one was.
  let given = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()

  const now = (): NotesState => ({
    text: draft?.text ?? base?.text ?? null, given, problem: draft ? problem?.text ?? null : null, other,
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
  const drop = () => { draft = null; other = null; problem = null; stop() }
  // The server has something else than the draft was made from.
  const meet = (there: Notes) => {
    if (!draft) return
    if (there.text === draft.text) drop()
    else if (there.version === draft.version) other = null
    else if (draft.after) return // It may be this page's own, which the server tells once the draft is sent again.
    else other = there
  }
  // `isNow`: also while another one is on its way, since there may be no later. The server takes the newer one, in whatever order they come.
  const send = async (isNow = false) => {
    if (!draft || other || (sending !== null && !(isNow && sending !== draft.text))) return
    const { text, version, after } = draft
    const mine = (number += 1)
    sending = text
    draft = { ...draft, after: { by, number: mine } }
    changed()
    const heard = await save(text, version, { by, number: mine, after })
    if (mine !== number) return // The newer one's answer says all.
    sending = null
    if ("problem" in heard) {
      if (heard.status === 404) drop()
      else {
        const isRefused = heard.status === 400
        if (isRefused && draft) draft = { ...draft, after } // It did not arrive.
        problem = { text: heard.problem, isRefused: isRefused && draft?.text === text }
      }
    } else {
      problem = null
      base = { text: heard.text, version: heard.version }
      if (draft) draft = { ...draft, after: null, version: heard.saved ? heard.version : version }
      if (heard.saved && draft?.text === text) drop()
      else meet(base)
    }
    changed()
    if (draft && !other && !problem?.isRefused) later(problem ? AGAIN_MS : 0)
    const read = missed
    missed = null
    if (read) receive(read)
  }
  const receive = (there: Notes) => {
    if (sending !== null) { missed = there; return }
    if (base && there.version <= base.version) return
    const before = state.text
    base = there
    meet(there)
    if (!draft && there.text !== before) given += 1
    changed()
    if (draft && !other) later(problem ? AGAIN_MS : 0)
  }
  if (draft) later(0)

  return {
    state: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    // What the editor now holds.
    write: (text: string) => {
      if (text === state.text) return
      if (draft) draft = { ...draft, text }
      else if (base) draft = { text, version: base.version, after: null }
      else return
      if (base && draft.version === base.version && draft.after === null && text === base.text) drop()
      if (problem?.isRefused) problem = null
      changed()
      if (draft) later(SAVE_MS)
    },
    // What the server has, as it was read.
    receive,
    // The owner's choice between the two texts.
    settle: (which: "mine" | "other" | "both") => {
      if (!draft || !other) return
      if (which !== "mine") given += 1
      const text = which === "both" ? `${other.text}\n\n---\n\n${draft.text}` : draft.text
      base = other
      draft = which === "other" ? null : { text, version: other.version, after: null }
      other = null
      problem = null
      changed()
      void send()
    },
    // Now, as the page is left or there is a connection again.
    flush: () => { if (draft && !problem?.isRefused) { stop(); void send(true) } },
    close: stop,
  }
}
