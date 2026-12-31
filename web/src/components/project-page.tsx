import { CircleCheckIcon, Trash2Icon } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { Confirm } from "@/components/confirm"
import { Dock, useHasDock } from "@/components/dock"
import { LeadThread } from "@/components/lead-thread"
import { Age } from "@/components/links"
import { Notes } from "@/components/notes"
import { Tabbed } from "@/components/tabbed"
import { Title } from "@/components/title"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { useSidebar } from "@/components/ui/sidebar"
import { TabsContent } from "@/components/ui/tabs"
import { send, useLive, type Project } from "@/lib/live"
import { PROJECT_TABS, projectHref, replaceWith, useProjectTab, type ProjectTab, type Tab } from "@/lib/route"
import { useNewsSeen } from "@/lib/unread"
import { cn } from "@/lib/utils"
import { titleOf } from "@/lib/words"

// A project that no workflow builds.
export function ProjectPage({ project, setSmall }: { project: Project; setSmall: (to: boolean) => void }) {
  // On a phone the list can lie over it.
  const { isMobile, openMobile } = useSidebar()
  useNewsSeen(project, !(isMobile && openMobile))
  const hasDock = useHasDock()
  const tab = useProjectTab()
  const hrefOf = (to: Tab) => projectHref(project.id, to as ProjectTab)
  const show = useCallback((tab: Tab) => (tab === "notes" ? <Notes key={project.id} project={project.id} /> : <LeadThread project={project} />), [project])
  return hasDock ? (
    <div className="flex h-[calc(100svh-var(--header))] flex-none flex-col">
      <DockedHead project={project} setSmall={setSmall} />
      <Dock tabs={PROJECT_TABS} tab={tab} hrefOf={hrefOf} kept="layout project" show={show} />
    </div>
  ) : (
    <Tabbed tabs={PROJECT_TABS} tab={tab} hrefOf={hrefOf} setSmall={setSmall} top={<Head project={project} />}>
      {(panel) => PROJECT_TABS.map((each) => <TabsContent key={each} data-panel={each} value={each} className={cn("flex flex-col", panel)}>{show(each)}</TabsContent>)}
    </Tabbed>
  )
}

function DockedHead({ project, setSmall }: { project: Project; setSmall: (to: boolean) => void }) {
  useEffect(() => setSmall(false), [setSmall])
  return <div className="shrink-0"><Head project={project} /></div>
}

function Head({ project }: { project: Project }) {
  const { state } = useLive()
  const done = useDone(project)
  const canDelete = project.leadThread === null && !state.messages.some((each) => each.project === project.id && each.delivery !== "failed")
  return (
    <div data-slot="page-head" className="flex flex-col gap-2 px-4 pt-3">
      <div className="flex items-start gap-1">
        <Title project={project}><h1 className="min-w-0 flex-1 py-0.5 font-heading text-lg leading-snug font-semibold text-balance wrap-anywhere">{titleOf(project)}</h1></Title>
        {project.doneAt === null && <Button variant="ghost" size="icon" aria-label="Mark as done" title="Mark as done" disabled={done.busy} onClick={done.mark}><CircleCheckIcon /></Button>}
        <Delete project={project} can={canDelete} />
      </div>
      {done.error && <FieldError>{done.error}</FieldError>}
      <div className="self-end text-xs text-muted-foreground md:hidden"><Age since={project.madeAt} /></div>
    </div>
  )
}

// Moves the project to Done. A message in it brings it back, so nothing asks first.
function useDone({ id }: Project) {
  const { refresh } = useLive()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mark = async () => {
    setBusy(true); setError(null)
    const wrong = await send("project/done", { id })
    if (wrong) setError(wrong); else await refresh()
    setBusy(false)
  }
  return { busy, error, mark: () => void mark() }
}

// Once it cannot be deleted any more this goes, but not while it is open, where it says why.
function Delete({ project, can }: { project: Project; can: boolean }) {
  const [isOpen, setIsOpen] = useState(false)
  const { refresh } = useLive()
  const { setOpenMobile } = useSidebar()
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remove = async () => {
    setDeleting(true); setError(null)
    const wrong = await send("project/delete", { id: project.id })
    setDeleting(false)
    if (wrong) return setError(wrong)
    replaceWith("#/")
    setOpenMobile(true)
    await refresh()
  }
  if (!can && !isOpen) return null
  return (
    <Confirm title={`Delete “${titleOf(project)}”?`} text="Its notes go too, and it cannot be brought back." action="Delete" busy={deleting} error={error} onOpen={(to) => { setIsOpen(to); if (to) setError(null) }} onConfirm={() => void remove()}
      trigger={<Button variant="ghost" size="icon" aria-label="Delete the project" title="Delete the project"><Trash2Icon /></Button>} />
  )
}
