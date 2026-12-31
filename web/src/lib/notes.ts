import { useEffect, useSyncExternalStore } from "react"
import { saveNotes, useNotesRead } from "@/lib/live"
import { openKeeper, type Keeper } from "@/lib/notes-keeper"

// The keeper of each project's notes. It goes on when their tab is closed, so that what is not saved yet still is.
const keepers = new Map<string, Keeper>()
const PREFIX = "notes:"
const PAGE = crypto.randomUUID()
const keeperOf = (project: string): Keeper => {
  const known = keepers.get(project)
  if (known) return known
  const key = PREFIX + project
  let mine = "" // Another tab of this browser has its draft under the same key, which only it takes away.
  const made = openKeeper({
    by: PAGE, save: (text, version, save) => saveNotes({ project, text, version, save }),
    read: () => { try { return (mine = localStorage.getItem(key) ?? "") } catch { return "" } },
    write: (draft) => {
      try { if (draft !== "") localStorage.setItem(key, draft); else if (localStorage.getItem(key) === mine) localStorage.removeItem(key) } catch { /* Kept until the page closes. */ }
      mine = draft
    },
  })
  keepers.set(project, made)
  return made
}

// Sends what an earlier page left unsaved, and what this one has as it is left or once there is a connection again.
export function keepNotesSaved() {
  try { for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) keeperOf(key.slice(PREFIX.length)) } catch { /* This browser keeps nothing. */ }
  const flush = () => { for (const keeper of keepers.values()) keeper.flush() }
  addEventListener("online", flush)
  addEventListener("pagehide", flush)
  document.addEventListener("visibilitychange", flush)
}

export function useNotes(project: string) {
  const keeper = keeperOf(project)
  const state = useSyncExternalStore(keeper.subscribe, keeper.state)
  const { value, failure } = useNotesRead(project)
  useEffect(() => { if (value) keeper.receive(value) }, [keeper, value])
  useEffect(() => () => keeper.flush(), [keeper])
  return { ...state, failure, write: keeper.write, settle: keeper.settle }
}
