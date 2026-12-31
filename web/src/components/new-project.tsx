import { FolderIcon, PlusIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { FieldError } from "@/components/ui/field"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { send, useLive } from "@/lib/live"
import { projectHref } from "@/lib/route"
import { byName, useWorkspace } from "@/lib/workspace"
import type { ShownWorkspace } from "../../../src/shared.ts"

// Makes a project in the workspace that is tapped, and opens it.
export function NewProject() {
  const { state, refresh } = useLive()
  const { workspace: kept, setWorkspace } = useWorkspace()
  const { setOpenMobile } = useSidebar()
  const [making, setMaking] = useState(false)
  const [error, setError] = useState<{ of: string; text: string } | null>(null)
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
    setMaking(true); setError(null)
    const id = unsure.current.get(workspace.id) ?? crypto.randomUUID().replaceAll("-", "")
    unsure.current.set(workspace.id, id)
    const wrong = await send("project/add", { id, workspace: workspace.id })
    if (wrong) setError({ of: id, text: wrong })
    else {
      unsure.current.delete(workspace.id)
      await refresh()
      if (kept && kept.id !== workspace.id) setWorkspace(workspace) // Else the list would not have it.
      location.hash = projectHref(id)
      setOpenMobile(false)
    }
    isMaking.current = false
    setMaking(false)
  }
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton disabled={making} />}>{making ? <Spinner /> : <PlusIcon />}New project</DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-(--anchor-width)">
            {state.workspaces.toSorted(byName).map((each) => <DropdownMenuItem key={each.id} onClick={() => void make(each)}><FolderIcon />{each.name}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        {error && <FieldError className="px-2 pt-1">{error.text}</FieldError>}
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
