import { ArrowDownToLineIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, ChevronsUpDownIcon, CircleHelpIcon, FolderIcon, LayersIcon } from "lucide-react"
import { useRef } from "react"
import { ButtonLink, OutLink } from "@/components/links"
import { useNeeds } from "@/components/needs"
import { NewProject } from "@/components/new-project"
import { Path } from "@/components/path"
import { PullToRefresh } from "@/components/pull-to-refresh"
import { SidebarResizer } from "@/components/sidebar-resizer"
import { Loading } from "@/components/status"
import { StageBar } from "@/components/stage-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar"
import { UsageMeter } from "@/components/usage-meter"
import { appLink } from "@/lib/app"
import { hasPage, projectsIn, useLive, type Project, type Spec } from "@/lib/live"
import { nameIn, useWorkspace } from "@/lib/workspace"
import { hrefTo, projectHref } from "@/lib/route"
import { useSwipeToList } from "@/lib/swipe"
import { useUnread } from "@/lib/unread"
import { cn } from "@/lib/utils"
import { landedIn, projectState, stateOf, titleOf } from "@/lib/words"

export function AppSidebar({ current }: { current: string | null }) {
  const { state } = useLive()
  const { workspace } = useWorkspace()
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  const page = useRef<HTMLElement>(null)
  useSwipeToList(page, isMobile, () => setOpenMobile(true))
  const isShown = (each: Spec | Project) => workspace === null || each.workspace === workspace.id
  const projects = projectsIn(state).filter(isShown)
  const goingOn = projects.filter((each) => each.doneAt === null)
  const done = projects.filter((each) => each.doneAt !== null)
  const specs = state.specs.filter(isShown)
  const past = state.past.filter(isShown)
  const unread = useUnread(specs)
  const pastUnread = useUnread(past)
  const pastUnreadInAll = pastUnread.reduce((sum, each) => sum + each, 0) + done.filter((each) => each.news !== null).length
  const needs = useNeeds(specs)
  const projectItem = (project: Project) => <ProjectItem key={project.id} project={project} active={project.id === current} />
  const specItem = (spec: Spec, unread: number, needs: number) => <SpecItem key={spec.key} spec={spec} active={spec.key === current} unread={unread} needs={needs} />
  // What waits for the owner comes first, and the rest stays as it was.
  const entries = [
    ...goingOn.map((project) => ({ waits: project.agent === "waits", item: projectItem(project) })),
    ...specs.map((spec, index) => ({ waits: needs[index]! > 0, item: specItem(spec, unread[index]!, needs[index]!) })),
  ].sort((a, b) => Number(b.waits) - Number(a.waits))
  // The newest first.
  const over = [
    ...done.map((project) => ({ at: project.doneAt!, item: projectItem(project) })),
    ...past.map((spec, index) => ({ at: spec.endedAt ?? spec.startedAt, item: specItem(spec, pastUnread[index]!, 0) })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  const toApp = appLink(state)
  const closeAfterLink = (event: React.MouseEvent) => { if ((event.target as Element).closest("a")) setOpenMobile(false) }
  const inside = (
    <>
      <SidebarHeader data-tauri-drag-region="deep" className="pt-[calc(env(safe-area-inset-top)+0.5rem)]"><WorkspaceSwitcher /><NewProject /></SidebarHeader>
      <SidebarContent className="scroll-fade-b" onClick={closeAfterLink}>
        <PullToRefresh />
        {entries.length > 0 && <SidebarGroup><SidebarMenu>{entries.map(({ item }) => item)}</SidebarMenu></SidebarGroup>}
      </SidebarContent>
      <SidebarFooter className="gap-1 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]" onClick={closeAfterLink}>
        {over.length > 0 && (
          <Collapsible defaultOpen={past.some((spec) => spec.key === current) || done.some((project) => project.id === current)} className="group/past">
            <SidebarGroupLabel className="w-full" render={<CollapsibleTrigger />}>
              Done ({over.length})<span className="ml-auto" /><Unread count={pastUnreadInAll} /><ChevronRightIcon className="ml-1.5 transition-transform group-data-open/past:rotate-90" />
            </SidebarGroupLabel>
            <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-300 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
              <SidebarMenu className="max-h-[45svh] scroll-fade-y overflow-y-auto overscroll-contain">{over.map(({ item }) => item)}</SidebarMenu>
            </CollapsibleContent>
          </Collapsible>
        )}
        <div className="flex flex-wrap items-center justify-between gap-1 empty:hidden">
          <UsageMeter />
          {isMobile && <Loading />}
          {toApp && <ButtonLink variant="ghost" className="ml-auto" href={toApp.href}><ArrowDownToLineIcon />{toApp.label}</ButtonLink>}
        </div>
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

function WorkspaceSwitcher() {
  const { workspace, workspaces, setWorkspace } = useWorkspace()
  const choices = [{ name: "All workspaces", value: null, Icon: LayersIcon }, ...workspaces.map((each) => ({ name: each.name, value: each, Icon: FolderIcon }))]
  const now = choices.find((each) => each.value === workspace)!
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton aria-label={`Workspace: ${now.name}`} className="font-medium" />}>
            <now.Icon />{now.name}<ChevronsUpDownIcon className="ml-auto text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-(--anchor-width)">
            {choices.map(({ name, value, Icon }) => <DropdownMenuItem key={name} onClick={() => setWorkspace(value)}><Icon />{name}{value === workspace && <CheckIcon className="ml-auto" />}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

const Unread = ({ count, className }: { count: number; className?: string }) => count > 0 && <Badge className={cn("h-5 min-w-5 bg-blue-600 px-1.5 text-white tabular-nums", className)} aria-label={`${count} unread`}>{count}</Badge>

// Beside a title, for what is new.
const Dot = () => <i aria-hidden data-news className="size-2 shrink-0 rounded-full bg-blue-600" />

// The name of an entry's workspace, or null where the sidebar keeps to one.
function useShownWorkspaceName(id: string) {
  const { state } = useLive()
  return useWorkspace().workspace === null ? nameIn(state.workspaces, id) : null
}

// One that no workflow builds.
function ProjectItem({ project, active }: { project: Project; active: boolean }) {
  const workspace = useShownWorkspaceName(project.workspace)
  const isNew = project.news !== null
  const does = projectState(project)
  const waits = project.doneAt === null && project.agent === "waits"
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="lg" isActive={active} render={<a href={projectHref(project.id)} />} className="h-auto">
        <span className="flex w-full min-w-0 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-1.5">{isNew && <Dot />}<span className={cn("truncate", isNew ? "font-semibold" : "font-medium")}>{titleOf(project)}</span></span>
          {(does || workspace) && <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            {waits && <CircleHelpIcon className="size-3.5 shrink-0 text-destructive" />}
            <span className="truncate">{does && <><span className={cn(waits && "font-medium text-destructive")}>{does}</span>{workspace && " · "}</>}{workspace}</span>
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
  const workspace = useShownWorkspaceName(spec.workspace)
  const isOpenable = hasPage(state, spec)
  const link = isOpenable ? <a href={hrefTo(spec.key)} /> : <OutLink href={spec.url!} />
  const live = spec.status === "running" || spec.status === "stopped"
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="lg" isActive={active} render={link} className="h-auto">
        <span className="flex w-full min-w-0 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-1.5">{unread > 0 && <Dot />}<span className={cn("truncate", unread > 0 ? "font-semibold" : "font-medium")}>{spec.title}</span></span>
          <Path workspace={workspace} label={spec.label} className="text-xs text-muted-foreground">{stateOf(spec)}{spec.tickets.length > 0 && ` · ${landedIn(spec)}/${spec.tickets.length}`}</Path>
          {live && spec.tickets.length > 0 && <StageBar spec={spec} className="h-1" />}
          {needs > 0 && <span className="flex items-center gap-1 text-xs font-medium text-destructive"><CircleHelpIcon className="size-3.5" />{needs} need{needs === 1 ? "s" : ""} you</span>}
        </span>
        <Unread count={unread} />
        {isOpenable && <ChevronRightIcon className="text-muted-foreground md:hidden" />}
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
