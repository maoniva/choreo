// Saves the notes of one project while they are typed. What the server does not have yet is a draft that the browser keeps, so that it outlasts
// a lost connection and the page. Where another device saved in between, both texts are kept.
import type { Notes, SavedNotes, SaveName } from "../../../src/shared.ts"

const SAVE_MS = 1000 // After the first change that is not saved, so also while the typing goes on.
const AGAIN_MS = 4000

// What the server said to a save, or why it said nothing. Without a `status` nobody heard whether it arrived.
export type Heard = SavedNotes | { problem: string; status?: number }
// `version` is the one that `text` was made from. `by` names the draft and `number` its last save, both only until an answer is heard. With 0 nothing is on its way.
// A second tab of this browser that opens meanwhile goes on with the same draft, so what is then typed in both can be lost in one.
type Draft = Notes & SaveName
export type NotesState = {
  text: string | null // Null until it is known.
  given: number // Another number once `text` came from elsewhere than the editor, which then has to take it.
  // `waiting`: it is sent again by itself. `refused`: only once it changed.
  status: "saved" | "saving" | "waiting" | "refused"
  problem: string | null
}
type Uses = { save: (text: string, version: number, name: SaveName) => Promise<Heard>; read: () => string; write: (draft: string) => void }

const draftIn = (kept: string): Draft | null => {
  try {
    const { text, version, by, number } = JSON.parse(kept)
    return typeof text === "string" && typeof version === "number" && typeof by === "string" && typeof number === "number" ? { text, version, by, number } : null
  } catch { return null }
}

const draftOf = (text: string, version: number): Draft => ({ text, version, by: crypto.randomUUID(), number: 0 })
// Both versions of all from the first paragraph that differs to the last, one after the other.
const merged = (theirs: string, mine: string): string => {
  const [one, two] = [theirs.split("\n\n"), mine.split("\n\n")]
  const least = Math.min(one.length, two.length)
  let start = 0
  while (start < least && one[start] === two[start]) start += 1
  let end = 0
  while (end < least - start && one.at(-1 - end) === two.at(-1 - end)) end += 1
  return [...one.slice(0, one.length - end), ...two.slice(start)].join("\n\n")
}

export type Keeper = ReturnType<typeof openKeeper>
export const openKeeper = ({ save, read, write }: Uses) => {
  let base: Notes | null = null // What the server last said it has.
  let draft = draftIn(read())
  let problem: { text: string; isRefused: boolean } | null = null
  let turn = 0 // Which save is the newest of this page.
  let sending: string | null = null // The newest text on its way.
  let missed: Notes | null = null // Read while one was.
  let given = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()

  const now = (): NotesState => ({
    text: draft?.text ?? base?.text ?? null, given, problem: draft ? problem?.text ?? null : null,
    status: !draft ? "saved" : problem?.isRefused ? "refused" : problem ? "waiting" : "saving",
  })
  let state = now()
  const changed = () => {
    write(draft ? JSON.stringify(draft) : "")
    state = now()
    for (const listener of listeners) listener()
  }
  const later = (ms: number) => { timer ??= setTimeout(() => { timer = undefined; void send() }, ms) }
  const stop = () => { clearTimeout(timer); timer = undefined }
  const drop = () => { draft = null; problem = null; stop() }
  // What the server now has, which may be something else than the draft was made from.
  // The same text ends the draft, though one of its saves whose answer was lost may still arrive and make another version. What is typed before that is then
  // merged with the page's own text, so a paragraph can be there twice. It is rare, and nothing is lost.
  const meet = (there: Notes) => {
    if (!draft) return
    if (there.text === draft.text) drop()
    else if (there.version !== draft.version && draft.number === 0) { draft = draftOf(merged(there.text, draft.text), there.version); given += 1 }
    // Otherwise it may be the draft's own save, which the server tells once it is sent again.
  }
  // `isNow`: also while another one is on its way, since there may be no later. The server takes the newer one, in whatever order they come.
  const send = async (isNow = false) => {
    if (!draft || (sending !== null && !(isNow && sending !== draft.text))) return
    draft = { ...draft, number: draft.number + 1 }
    const { text, version, by, number } = draft
    const mine = (turn += 1)
    sending = text
    changed()
    const heard = await save(text, version, { by, number })
    if (mine !== turn) return // The newer one's answer says all.
    sending = null
    if ("problem" in heard) {
      if (heard.status === 404) drop()
      else {
        const isRefused = heard.status === 400
        problem = { text: heard.problem, isRefused: isRefused && draft?.text === text }
      }
    } else {
      problem = null
      base = { text: heard.text, version: heard.version }
      if (draft) draft = draftOf(draft.text, heard.saved ? heard.version : version)
      meet(base)
    }
    changed()
    if (draft && !problem?.isRefused) later(problem ? AGAIN_MS : 0)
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
    if (draft) later(problem ? AGAIN_MS : 0)
  }
  if (draft) later(0)

  return {
    state: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    // What the editor now holds.
    write: (text: string) => {
      if (text === state.text) return
      if (draft) draft = { ...draft, text }
      else if (base) draft = draftOf(text, base.version)
      else return
      if (base && draft.version === base.version && draft.number === 0 && text === base.text) drop()
      if (problem?.isRefused) problem = null
      changed()
      if (draft) later(SAVE_MS)
    },
    // What the server has, as it was read.
    receive,
    // Now, as the page is left or there is a connection again.
    flush: () => { if (draft && !problem?.isRefused) { stop(); void send(true) } },
    close: stop,
  }
}
