import { FolderIcon, PlusIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { FieldError } from "@/components/ui/field"
import { useSidebar } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { send, useLive } from "@/lib/live"
import { projectHref } from "@/lib/route"
import { byName } from "@/lib/workspace"
import type { ShownWorkspace } from "../../../src/shared.ts"

const DOUBLE_TAP_MS = 500

// Makes a project in the workspace that is tapped, and opens it.
export function NewProject() {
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
    const wrong = await send("project/add", { id, workspace: workspace.id })
    if (wrong) setError({ of: id, text: wrong })
    else {
      unsure.current.delete(workspace.id)
      await refresh()
      location.hash = projectHref(id)
      setOpenMobile(false)
    }
    isMaking.current = false
    setMaking(false)
  }
  return (
    <div className="pointer-events-none absolute inset-x-4 bottom-4 z-20 flex flex-col items-end gap-2 *:pointer-events-auto">
      {/* The menu closes on the first tap, so a second would open what lies under it. */}
      {isTapped && createPortal(<div aria-hidden className="fixed inset-0 z-50" />, document.body)}
      {error && <FieldError className="rounded-md border bg-popover px-3 py-2 shadow-md">{error.text}</FieldError>}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button size="icon" disabled={making} aria-label="New project" title="New project" className="size-11 rounded-full shadow-lg max-md:size-14 [&_svg]:size-5! max-md:[&_svg]:size-6!" />}>{making ? <Spinner /> : <PlusIcon />}</DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" sideOffset={8} className="w-56">
          <DropdownMenuGroup><DropdownMenuLabel>New project in</DropdownMenuLabel>
            {state.workspaces.toSorted(byName).map((each) => <DropdownMenuItem key={each.id} onClick={() => void make(each)}><FolderIcon />{each.name}</DropdownMenuItem>)}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
