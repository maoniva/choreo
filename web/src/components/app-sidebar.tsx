import { ArrowDownToLineIcon, ChevronLeftIcon, ChevronRightIcon, CircleHelpIcon } from "lucide-react"
import { useLayoutEffect, useRef } from "react"
import { ButtonLink, OutLink } from "@/components/links"
import { useNeeds } from "@/components/needs"
import { NewProjectBar, showMade } from "@/components/new-project"
import { Path } from "@/components/path"
import { PullToRefresh } from "@/components/pull-to-refresh"
import { SidebarResizer } from "@/components/sidebar-resizer"
import { Loading } from "@/components/status"
import { StageBar } from "@/components/stage-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenuButton, SidebarMenuItem, SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { UsageMeter } from "@/components/usage-meter"
import { WorkspaceFold, type Entry } from "@/components/workspace-fold"
import { appLink } from "@/lib/app"
import { hasPage, projectsIn, useLive, type Project, type Spec } from "@/lib/live"
import { hrefTo, projectHref } from "@/lib/route"
import { useSwipeToList } from "@/lib/swipe"
import { useUnread } from "@/lib/unread"
import { cn } from "@/lib/utils"
import { landedIn, projectState, stateOf, titleOf } from "@/lib/words"
import { byName } from "@/lib/workspace"
import { waitsOnOthers } from "../../../src/shared.ts"

// Where in its workspace each comes.
const placeOf = ({ doneAt, agent, news }: Project): Entry["is"] => (doneAt !== null ? "done" : agent === "waits" ? "needs" : agent === "works" ? "going" : news !== null ? "finished" : "rest")
const placeOfSpec = (spec: Spec, needs: number, unread: number): Entry["is"] => {
  const { status } = spec
  if (status === "past") return "done"
  if (needs > 0) return "needs"
  if (status === "running") return waitsOnOthers(spec) ? "rest" : "going"
  return unread > 0 ? "finished" : "rest"
}

export function AppSidebar({ current }: { current: string | null }) {
  const { state } = useLive()
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  const page = useRef<HTMLElement>(null)
  useSwipeToList(page, isMobile, () => setOpenMobile(true))
  const specs = [...state.specs, ...state.past]
  const unread = useUnread(specs)
  const needs = useNeeds(specs)
  const entries = [
    ...projectsIn(state).map((project): Entry => ({
      workspace: project.workspace, is: placeOf(project), at: project.doneAt ?? project.activeAt ?? project.madeAt, isNew: project.news !== null,
      item: <ProjectItem key={project.id} project={project} active={project.id === current} />,
    })),
    ...specs.map((spec, index): Entry => ({
      workspace: spec.workspace, is: placeOfSpec(spec, needs[index]!, unread[index]!), at: spec.status === "past" ? spec.endedAt ?? spec.startedAt : spec.activeAt, isNew: unread[index]! > 0,
      item: <SpecItem key={spec.key} spec={spec} active={spec.key === current} unread={unread[index]!} needs={needs[index]!} />,
    })),
  ]
  const toApp = appLink(state)
  const closeAfterLink = (event: React.MouseEvent) => { if ((event.target as Element).closest("a")) setOpenMobile(false) }
  const inside = (
    <>
      {/* Only room: for an iPhone's status bar, and for the buttons of the Mac's window (style.css), which is dragged by it. */}
      <SidebarHeader data-tauri-drag-region="deep" className="p-0 pt-[env(safe-area-inset-top)]" />
      {/* What gets the focus scrolls clear of the heading at the top. */}
      <SidebarContent className="scroll-fade-b scroll-pt-10 max-md:scroll-pt-12" onClick={closeAfterLink}>
        <PullToRefresh />
        {state.workspaces.toSorted(byName).map((workspace) => {
          const own = entries.filter((each) => each.workspace === workspace.id)
          return own.length > 0 && <WorkspaceFold key={workspace.id} workspace={workspace} entries={own} />
        })}
      </SidebarContent>
      <SidebarFooter className="gap-1 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]" onClick={closeAfterLink}>
        <NewProjectBar>
          {/* Where the sidebar is too narrow for both, the link is above the meter. */}
          <div className="flex min-w-0 flex-1 flex-wrap-reverse gap-1 *:h-8">
            <UsageMeter />
            {isMobile && <Loading />}
            {toApp && <ButtonLink variant="ghost" className="ml-auto" href={toApp.href}><ArrowDownToLineIcon />{toApp.label}</ButtonLink>}
          </div>
        </NewProjectBar>
      </SidebarFooter>
    </>
  )
  if (isMobile) return <nav ref={page} data-slot="list-page" data-open={openMobile || undefined} aria-label="Projects"><Sidebar collapsible="none" className="w-full">{inside}</Sidebar></nav>
  return <Sidebar>{inside}<SidebarResizer /></Sidebar>
}

// Hides the sidebar or shows it, and on a phone goes back to the page that it is there.
export function ToList() {
  const { isMobile, setOpenMobile } = useSidebar()
  if (!isMobile) return <SidebarTrigger className="-ml-1" />
  return <Button variant="ghost" size="icon" className="-ml-3" aria-label="All projects" onClick={() => setOpenMobile(true)}><ChevronLeftIcon className="size-6" /></Button>
}

const Unread = ({ count, className }: { count: number; className?: string }) => count > 0 && <Badge className={cn("h-5 min-w-5 bg-blue-600 px-1.5 text-white tabular-nums", className)} aria-label={`${count} unread`}>{count}</Badge>

const ROW = "h-auto min-h-11 rounded-none px-4 py-3 focus-visible:ring-inset"
// Beside a title, for what is new.
const Dot = () => <i aria-hidden data-news className="size-2 shrink-0 rounded-full bg-blue-600" />

// One that no workflow builds.
function ProjectItem({ project, active }: { project: Project; active: boolean }) {
  const row = useRef<HTMLLIElement>(null)
  useLayoutEffect(() => showMade(project.id, row.current!), [project.id])
  const isNew = project.news !== null
  const does = projectState(project)
  const waits = project.doneAt === null && project.agent === "waits"
  return (
    <SidebarMenuItem ref={row}>
      <SidebarMenuButton size="lg" isActive={active} render={<a href={projectHref(project.id)} />} className={ROW}>
        <span className="flex w-full min-w-0 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-1.5">{isNew && <Dot />}<span className={cn("truncate", isNew ? "font-semibold" : "font-medium")}>{titleOf(project)}</span></span>
          {does && <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            {waits && <CircleHelpIcon className="size-3.5 shrink-0 text-destructive" />}
            <span className={cn("truncate", waits && "font-medium text-destructive")}>{does}</span>
          </span>}
          {isNew && <span className="sr-only">new</span>}
        </span>
        <ChevronRightIcon className="text-muted-foreground md:hidden" />
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

function SpecItem({ spec, active, unread, needs }: { spec: Spec; active: boolean; unread: number; needs: number }) {
  const { state } = useLive()
  const isOpenable = hasPage(state, spec)
  const link = isOpenable ? <a href={hrefTo(spec.key)} /> : <OutLink href={spec.url!} />
  const live = spec.status === "running" || spec.status === "stopped"
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="lg" isActive={active} render={link} className={ROW}>
        <span className="flex w-full min-w-0 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-1.5">{unread > 0 && <Dot />}<span className={cn("truncate", unread > 0 ? "font-semibold" : "font-medium")}>{spec.title}</span></span>
          <Path workspace={null} label={spec.label} className="@container text-xs text-muted-foreground">{stateOf(spec)}{spec.tickets.length > 0 && ` · ${landedIn(spec)}/${spec.tickets.length}`}</Path>
          {live && spec.tickets.length > 0 && <StageBar spec={spec} className="h-[5px]" />}
          {needs > 0 && <span className="flex items-center gap-1 text-xs font-medium text-destructive"><CircleHelpIcon className="size-3.5" />{needs} need{needs === 1 ? "s" : ""} you</span>}
        </span>
        <Unread count={unread} />
        {isOpenable && <ChevronRightIcon className="text-muted-foreground md:hidden" />}
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
