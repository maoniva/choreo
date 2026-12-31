import { SquareArrowOutUpRightIcon, TriangleAlertIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AppSidebar, ToList } from "@/components/app-sidebar"
import { FootPlace } from "@/components/foot"
import { Age, ButtonLink, useThreadUrl } from "@/components/links"
import { Path } from "@/components/path"
import { useSidebarWidth } from "@/components/sidebar-resizer"
import { ProjectPage } from "@/components/project-page"
import { SpecPage } from "@/components/spec-page"
import { Status, TryAgain } from "@/components/status"
import { ThreadPane } from "@/components/thread"
import { Badge } from "@/components/ui/badge"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { app, useNewestPage } from "@/lib/app"
import { hasPage, LiveProvider, OpenSpec, keySince, projectOf, projectsIn, useLive, useSpec, type Failure, type Project } from "@/lib/live"
import { keepDrafts } from "@/lib/posts"
import { hrefTo, projectHref, renameTo, replaceWith, useRoute, useThreadRoute } from "@/lib/route"
import { progressOf, projectState, titleOf } from "@/lib/words"
import { nameIn, useWorkspace } from "@/lib/workspace"

export function App() {
  return (
    <TooltipProvider>
      <LiveProvider waiting={(failure) => <div className="flex h-svh"><Loading failure={failure} /></div>}>
        <Shell />
      </LiveProvider>
    </TooltipProvider>
  )
}

function Shell() {
  const { state } = useLive()
  useNewestPage(state)
  const route = useRoute()
  const { workspace } = useWorkspace()
  const sidebar = useSidebarWidth()
  const [small, setSmall] = useState(false)
  const isKept = (each: { workspace: string }) => workspace === null || each.workspace === workspace.id
  const projects = projectsIn(state)
  const since = keySince(state, route.spec)
  // Without an address, what shows stays on the page while it goes on, also once its own run or another one begins.
  const lastShown = useRef<{ project: string | null; key: string } | null>(null)
  const goesOn = (each: Project) => each.doneAt === null && isKept(each)
  // No spec builds it, or one that is still among those that go on.
  const isOfNoneOrLiveSpec = (each: Project) => each.spec === null || state.specs.some((spec) => spec.key === keySince(state, each.id))
  const stays = state.projects.find((each) => each.id === lastShown.current?.project && goesOn(each) && isOfNoneOrLiveSpec(each))
  const areUnread = state.projects.length === 0 // While the projects cannot be read there are none, which says nothing.
  const first = () => {
    if (stays) return keySince(state, stays.id) ?? stays.id
    // Where no project was known as it showed, the spec's key is what is known of it.
    const last = areUnread || lastShown.current?.project === null ? state.specs.find((each) => each.key === lastShown.current?.key && isKept(each)) : undefined
    if (last && (projectOf(state, last.key)?.doneAt ?? null) === null) return last.key
    const spec = state.specs.find((each) => hasPage(state, each) && isKept(each))
    return spec?.key ?? projects.find(goesOn)?.id ?? null
  }
  // The key of a spec or the id of a project without one.
  const key = since ?? route.spec ?? first()
  const project = projects.find((each) => each.id === key) ?? null
  useEffect(() => {
    if (route.spec !== null) lastShown.current = null
    else if (key === null) { if (!areUnread) lastShown.current = null }
    else lastShown.current = { project: areUnread ? (lastShown.current?.project ?? null) : ((project ?? projectOf(state, key))?.id ?? null), key }
  }, [route.spec, project, state, key, areUnread])
  const { spec, missing, failure, runnerProblem, own } = useSpec(project ? null : key)
  const isOld = since !== null && since !== route.spec
  useLayoutEffect(() => { if (isOld) renameTo(hrefTo(since!, route.tab, route.ticket, route.pull)) }, [isOld, since, route.tab, route.ticket, route.pull])
  // The lead thread is read in its tab, also where a link or an address from before names it as any other thread. A project whose
  // runs are gone has no page, so no tab either.
  const opened = project ?? ([...state.specs, ...state.past].some((each) => each.key === key) ? projectOf(state, key) : null)
  const lead = opened?.leadThread ?? null
  const isLeadNamed = useThreadRoute() === lead && lead !== null
  useLayoutEffect(() => { if (isLeadNamed) replaceWith(project ? projectHref(project.id) : hrefTo(key!, "thread")) }, [isLeadNamed, project, key])
  // Those of the open spec by themselves: each list has the oldest question of a key, newest first.
  useEffect(() => { keepDrafts(state.posts); if (own) keepDrafts(own.state.posts) }, [state.posts, own])
  useEffect(() => { document.title = `${state.preview ? "Preview: " : ""}${spec ? `${spec.label} ${spec.title}` : project ? titleOf(project) : "Choreo"}` }, [spec, project, state.preview])
  const shown = spec ? { title: spec.title, workspace: spec.workspace, label: spec.label, state: progressOf(spec), since: spec.startedAt }
    : project && { title: titleOf(project), workspace: project.workspace, state: projectState(project), since: project.madeAt }
  // In the iPhone app it is in the page, which does not scroll itself. In a browser that would move it with the page, so it is beside that.
  const isInner = app?.keyboard === true
  const [place, setPlace] = useState<HTMLElement | null>(null)
  const foot = useMemo(() => ({ place }), [place])
  const footPlace = <div ref={setPlace} data-slot="foot-place" className="pointer-events-none pr-[env(safe-area-inset-right)]" />
  return (
    <OpenSpec own={own}>
    <SidebarProvider style={sidebar.style} className="data-resizing:cursor-col-resize data-resizing:select-none data-resizing:[&_[data-slot=sidebar-container]]:transition-none data-resizing:[&_[data-slot=sidebar-gap]]:transition-none">
      <AppSidebar current={key} />
      <SidebarInset className="min-w-0 pr-[env(safe-area-inset-right)]">
        <header data-slot="page-header" data-tauri-drag-region="deep" className="sticky top-0 z-20 flex h-(--header) shrink-0 items-center gap-2 border-b bg-background px-4 select-none pt-[env(safe-area-inset-top)]">
          <ToList />
          {state.preview && <Badge variant="destructive" title="A second Choreo, with work that is not finished. What you send from it does reach the agents.">Preview</Badge>}
          <Separator orientation="vertical" className="mr-2 max-md:hidden data-vertical:h-4 data-vertical:self-center" />
          {shown ? (
            <>
              <div className="min-w-0 flex-1 text-sm text-muted-foreground">
                {small ? <button type="button" data-shows-top title="Show the top part" className="block max-w-full truncate rounded-sm font-medium text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{shown.title}</button> : <Path workspace={nameIn(state.workspaces, shown.workspace)} label={shown.label}>{shown.state}</Path>}
              </div>
              <span className="shrink-0 text-xs text-muted-foreground max-md:hidden"><Age since={shown.since} /></span>
              <Status runnerProblem={runnerProblem} />
              {lead && <InT3 thread={lead} />}
            </>
          ) : <><h1 className="min-w-0 flex-1 truncate text-sm font-medium">Choreo</h1><Status runnerProblem={runnerProblem} /></>}
        </header>
        <FootPlace value={foot}>
        <div data-slot="page-scroll" className="flex flex-1 flex-col">
        {spec ? <SpecPage key={spec.key} spec={spec} route={route} small={small} setSmall={setSmall} />
          : project ? <ProjectPage key={project.id} project={project} setSmall={setSmall} />
          : key && !missing ? <Loading failure={failure} />
          : runnerProblem ? <Nothing title="The runs cannot be shown">{runnerProblem}. The projects that Choreo knows are still in the sidebar.</Nothing>
          : missing && state.projectsProblem ? <Nothing title="This cannot be shown">{state.projectsProblem}.</Nothing>
          : <Nothing title={missing ? "There is no such project" : "Nothing goes on"}>Pick a project in the sidebar, or start a new one.</Nothing>}
        </div>
        </FootPlace>
        {isInner && footPlace}
      </SidebarInset>
      {!isInner && footPlace}
      <ThreadPane lead={lead} />
    </SidebarProvider>
    </OpenSpec>
  )
}

function InT3({ thread }: { thread: string }) {
  const threadUrl = useThreadUrl()
  return <ButtonLink variant="ghost" size="icon" className="-mr-2" aria-label="Open in T3 Code" title="Open in T3 Code" href={threadUrl(thread)}><SquareArrowOutUpRightIcon /></ButtonLink>
}

function Loading({ failure }: { failure: Failure | null }) {
  if (!failure?.lasting) return <Empty><Spinner className="size-6 text-muted-foreground" /></Empty>
  return (
    <Empty role="alert">
      <EmptyHeader><EmptyMedia variant="icon"><TriangleAlertIcon className="text-destructive" /></EmptyMedia><EmptyTitle>This could not be loaded</EmptyTitle><EmptyDescription>{failure.message}</EmptyDescription></EmptyHeader>
      <EmptyContent><TryAgain of={[failure]} /></EmptyContent>
    </Empty>
  )
}

function Nothing({ title, children }: { title: string; children: ReactNode }) {
  return <Empty><EmptyHeader><EmptyTitle>{title}</EmptyTitle><EmptyDescription>{children}</EmptyDescription></EmptyHeader></Empty>
}
