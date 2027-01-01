import { FolderIcon, PlusIcon } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { FINGER_ICON } from "@/components/section"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { FieldError } from "@/components/ui/field"
import { useSidebar } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { send, useLive } from "@/lib/live"
import { projectHref } from "@/lib/route"
import { store } from "@/lib/stored"
import { cn } from "@/lib/utils"
import { byName, foldKey } from "@/lib/workspace"
import type { ShownWorkspace } from "../../../src/shared.ts"

const DOUBLE_TAP_MS = 500

// The project made here last, until the list shows it.
let made: string | null = null
// Brings its row into view in the list, once it is there: its workspace can be far down.
export const showMade = (id: string, row: HTMLElement) => {
  const scroller = row.closest("[data-slot=sidebar-content]")
  if (id !== made || !scroller) return
  made = null
  const [list, own] = [scroller.getBoundingClientRect(), row.getBoundingClientRect()]
  // Only the list: `scrollIntoView` could move the page too, over which the list slides on a phone.
  scroller.scrollTop += own.top - list.top - (list.height - own.height) / 2
}

// A bar with a plus at its right, beside what it is given. The plus makes a project in the workspace that is tapped, and opens it.
export function NewProjectBar({ children }: { children: ReactNode }) {
  const { state, refresh } = useLive()
  const { setOpenMobile } = useSidebar()
  const [making, setMaking] = useState(false)
  const [error, setError] = useState<{ of: string; text: string } | null>(null)
  const [isTapped, setIsTapped] = useState(false)
  const isMaking = useRef(false) // A second tap can come before the page shows the first.
  // What may or may not have been made is asked for again under the same id, so it is made once. Once it shows, it was, and the next is another.
  const unsure = useRef(new Map<string, string>())
  useEffect(() => {
    const isThere = (id: string) => state.projects.some((each) => each.id === id)
    for (const [workspace, id] of unsure.current) if (isThere(id)) unsure.current.delete(workspace)
    if (error && isThere(error.of)) setError(null)
  }, [state.projects, error])
  const make = async (workspace: ShownWorkspace) => {
    if (isMaking.current) return
    isMaking.current = true
    setIsTapped(true)
    setTimeout(() => setIsTapped(false), DOUBLE_TAP_MS)
    setMaking(true); setError(null)
    const id = unsure.current.get(workspace.id) ?? crypto.randomUUID().replaceAll("-", "")
    unsure.current.set(workspace.id, id)
    made = id
    const wrong = await send("project/add", { id, workspace: workspace.id })
    if (wrong) setError({ of: id, text: wrong })
    else {
      unsure.current.delete(workspace.id)
      await refresh()
      store(foldKey(workspace.id), "") // Else the list would not show it.
      location.hash = projectHref(id)
      setOpenMobile(false)
    }
    isMaking.current = false
    setMaking(false)
  }
  return (
    <>
      {/* The menu closes on the first tap, so a second would open what lies under it. */}
      {isTapped && createPortal(<div aria-hidden className="fixed inset-0 z-50" />, document.body)}
      {error && <FieldError className="px-2 py-1">{error.text}</FieldError>}
      <div className="flex items-end gap-2">
        {children}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="New project" disabled={making} className={cn("ml-auto", FINGER_ICON)} />}>{making ? <Spinner /> : <PlusIcon />}</DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" className="w-auto max-w-(--available-width) min-w-48">
            {state.workspaces.toSorted(byName).map((each) => <DropdownMenuItem key={each.id} onClick={() => void make(each)}><FolderIcon />{each.name}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  )
}
