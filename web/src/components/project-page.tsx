import { CircleCheckIcon, PencilIcon, Trash2Icon } from "lucide-react"
import { useCallback, useRef, useState } from "react"
import { ProjectArtifacts } from "@/components/artifacts-prototype"
import { Confirm } from "@/components/confirm"
import { Dock, useHasDock } from "@/components/dock"
import { LeadThread } from "@/components/lead-thread"
import { Age } from "@/components/links"
import { Notes } from "@/components/notes"
import { TabRow } from "@/components/tab-row"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useSidebar } from "@/components/ui/sidebar"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { send, useLive, type Project } from "@/lib/live"
import { PROJECT_TABS, projectHref, replaceWith, useProjectTab, type ProjectTab, type Tab } from "@/lib/route"
import { useNewsSeen } from "@/lib/unread"
import { titleOf } from "@/lib/words"
import { nameIn } from "@/lib/workspace"
import { MAX_TITLE } from "../../../src/shared.ts"

// A project that no workflow builds.
export function ProjectPage({ project }: { project: Project }) {
  // On a phone the list can lie over it.
  const { isMobile, openMobile } = useSidebar()
  useNewsSeen(project, !(isMobile && openMobile))
  const hasDock = useHasDock()
  const tab = useProjectTab()
  const hrefOf = (to: Tab) => projectHref(project.id, to as ProjectTab)
  const show = useCallback((tab: Tab) => (tab === "artifacts" ? <ProjectArtifacts project={project} /> : tab === "notes" ? <Notes key={project.id} project={project.id} /> : <LeadThread project={project} />), [project])
  if (hasDock) return (
    <div className="flex h-[calc(100svh-var(--header))] flex-none flex-col">
      <div className="shrink-0"><Head project={project} /></div>
      <Dock tabs={PROJECT_TABS} tab={tab} hrefOf={hrefOf} kept="layout project" show={show} />
    </div>
  )
  return (
    <Tabs value={tab} onValueChange={(to) => replaceWith(hrefOf(to as Tab))} className="flex-1 gap-0">
      <Head project={project} />
      <div className="sticky top-(--top) z-10 shrink-0 border-b bg-background"><TabRow tabs={PROJECT_TABS} open={tab} /></div>
      {PROJECT_TABS.map((each) => <TabsContent key={each} data-panel={each} value={each} className="flex flex-col">{show(each)}</TabsContent>)}
    </Tabs>
  )
}

function Head({ project }: { project: Project }) {
  const { state } = useLive()
  const done = useDone(project)
  const canDelete = project.leadThread === null && !state.messages.some((each) => each.project === project.id && each.delivery !== "failed")
  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      <div className="flex items-start gap-1">
        <Title project={project} />
        {project.doneAt === null && <Button variant="ghost" size="icon" aria-label="Mark as done" title="Mark as done" disabled={done.busy} onClick={done.mark}><CircleCheckIcon /></Button>}
        <Delete project={project} can={canDelete} />
      </div>
      {done.error && <FieldError>{done.error}</FieldError>}
      <div className="flex justify-between gap-3 text-xs text-muted-foreground"><p>{nameIn(state.workspaces, project.workspace)}{project.doneAt !== null && " · Done"}</p><Age since={project.madeAt} /></div>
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

// The title, which becomes a field once it is pressed. Enter and leaving the field keep what is in it, and Escape does not.
function Title({ project }: { project: Project }) {
  const { refresh } = useLive()
  const [text, setText] = useState<string | null>(null) // Null while it is not being changed.
  const [error, setError] = useState<string | null>(null)
  const before = useRef<string | null>(null) // What the field was opened on, since the title can be changed elsewhere meanwhile. Null once a new one was sent, which may have arrived.
  const isSaving = useRef(false) // Enter can be followed by leaving the field.
  const close = () => { setText(null); setError(null) }
  const save = async () => {
    if (text === null || isSaving.current) return
    const title = text.trim()
    if (title === before.current) return close()
    if (title === "") return setError("Give it a title.")
    isSaving.current = true
    before.current = null
    const wrong = await send("project/rename", { id: project.id, title })
    // One that failed may have arrived. It can be sent again before the page knows.
    if (wrong) { setError(wrong); void refresh() }
    else { await refresh(); close() }
    isSaving.current = false
  }
  if (text === null) return (
    <>
      <h1 className="min-w-0 flex-1 py-0.5 font-heading text-lg leading-snug font-semibold text-balance wrap-anywhere">{titleOf(project)}</h1>
      <Button variant="ghost" size="icon" aria-label="Change the title" title="Change the title" onClick={() => { before.current = project.title; setText(project.title) }}><PencilIcon /></Button>
    </>
  )
  return (
    <form className="min-w-0 flex-1" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <Input autoFocus aria-label="Title" aria-invalid={error !== null} placeholder={titleOf({ title: "" })} maxLength={MAX_TITLE} enterKeyHint="done" autoComplete="off"
        value={text} onChange={(event) => { setText(event.target.value); setError(null) }}
        onBlur={() => void save()} onKeyDown={(event) => { if (event.key === "Escape") close() }} />
      {error && <FieldError className="pt-1">{error}</FieldError>}
    </form>
  )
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
