import { PencilIcon, Trash2Icon } from "lucide-react"
import { useRef, useState, type ReactNode } from "react"
import { Age, ButtonLink } from "@/components/links"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useSidebar } from "@/components/ui/sidebar"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { send, useLive, type Project } from "@/lib/live"
import { projectHref, replaceWith, threadHref, useProjectTab, type ProjectTab } from "@/lib/route"
import { titleOf } from "@/lib/words"
import { nameIn } from "@/lib/workspace"

const tab = "h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-1px]"

// A project that no workflow builds.
export function ProjectPage({ project }: { project: Project }) {
  const { state } = useLive()
  return (
    <Tabs value={useProjectTab()} onValueChange={(to) => replaceWith(projectHref(project.id, to as ProjectTab))} className="flex-1 gap-0">
      <div className="flex flex-col gap-2 px-4 pt-3">
        <div className="flex items-start gap-1">
          <Title project={project} />
          {project.leadThread === null && <Delete project={project} />}
        </div>
        <div className="flex justify-between gap-3 text-xs text-muted-foreground"><p>{nameIn(state.workspaces, project.workspace)}</p><Age since={project.madeAt} /></div>
      </div>
      <div className="sticky top-(--top) z-10 shrink-0 border-b bg-background px-4">
        <TabsList variant="line" className="w-full justify-start gap-7 p-0 group-data-horizontal/tabs:h-10">
          <TabsTrigger className={tab} value="thread">Thread</TabsTrigger>
          <TabsTrigger className={tab} value="notes">Notes</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="thread" className="flex flex-col">
        {project.leadThread === null ? <Nothing>No thread yet</Nothing> : <Empty><ButtonLink href={threadHref(project.leadThread)}>Open the thread</ButtonLink></Empty>}
      </TabsContent>
      <TabsContent value="notes" className="flex flex-col"><Nothing>No notes yet</Nothing></TabsContent>
    </Tabs>
  )
}
const Nothing = ({ children }: { children: ReactNode }) => <Empty><EmptyHeader><EmptyTitle>{children}</EmptyTitle></EmptyHeader></Empty>

// The title, which becomes a field once it is pressed. Enter and leaving the field keep what is in it, and Escape does not.
function Title({ project }: { project: Project }) {
  const { refresh } = useLive()
  const [text, setText] = useState<string | null>(null) // Null while it is not being changed.
  const [error, setError] = useState<string | null>(null)
  const isSaving = useRef(false) // Enter can be followed by leaving the field.
  const close = () => { setText(null); setError(null) }
  const save = async () => {
    if (text === null || isSaving.current) return
    const title = text.trim()
    if (title === project.title) return close()
    if (title === "") return setError("Give it a title.")
    isSaving.current = true
    const wrong = await send("project/rename", { id: project.id, title })
    if (wrong) setError(wrong)
    else { await refresh(); close() }
    isSaving.current = false
  }
  if (text === null) return (
    <>
      <h1 className="min-w-0 flex-1 py-0.5 font-heading text-lg leading-snug font-semibold text-balance wrap-anywhere">{titleOf(project)}</h1>
      <Button variant="ghost" size="icon" aria-label="Change the title" title="Change the title" onClick={() => setText(project.title)}><PencilIcon /></Button>
    </>
  )
  return (
    <form className="min-w-0 flex-1" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <Input autoFocus aria-label="Title" aria-invalid={error !== null} placeholder={titleOf({ title: "" })} maxLength={200} enterKeyHint="done" autoComplete="off"
        value={text} onChange={(event) => { setText(event.target.value); setError(null) }}
        onBlur={() => void save()} onKeyDown={(event) => { if (event.key === "Escape") close() }} />
      {error && <FieldError className="pt-1">{error}</FieldError>}
    </form>
  )
}

function Delete({ project }: { project: Project }) {
  const { refresh } = useLive()
  const { setOpenMobile } = useSidebar()
  const [open, setOpen] = useState(false)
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
  return (
    <AlertDialog open={open} onOpenChange={(to) => { setOpen(to); if (to) setError(null) }}>
      <AlertDialogTrigger render={<Button variant="ghost" size="icon" aria-label="Delete the project" title="Delete the project" />}><Trash2Icon /></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">Delete “{titleOf(project)}”?</AlertDialogTitle>
          <AlertDialogDescription>It cannot be brought back.</AlertDialogDescription>
          {error && <FieldError>{error}</FieldError>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={deleting} onClick={() => void remove()}>Delete</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
