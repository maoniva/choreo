import { ArrowDownToLineIcon, CheckIcon, ChevronLeftIcon, CircleCheckIcon, ChevronRightIcon, ChevronsUpDownIcon, CircleHelpIcon, FolderIcon, LayersIcon } from "lucide-react"
import { useRef } from "react"
import { ButtonLink, OutLink } from "@/components/links"
import { useNeeds } from "@/components/needs"
import { NewProject } from "@/components/new-project"
import { SidebarResizer } from "@/components/sidebar-resizer"
import { StageBar } from "@/components/stage-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar"
import { appLink } from "@/lib/app"
import { projectsIn, useLive, useNow, type Project, type Spec } from "@/lib/live"
import { nameIn, useWorkspace } from "@/lib/workspace"
import { hrefTo, projectHref } from "@/lib/route"
import { useSwipeToList } from "@/lib/swipe"
import { useUnread } from "@/lib/unread"
import { cn } from "@/lib/utils"
import { ByDay, ByWorkspace, DoneFold, MeterRoom, NeedsFirst, OwnChoice, type Entry } from "@/prototype/lists"
import { useVariant } from "@/prototype/variants"
import { age, AGENT_STATES, landedIn, stateOf, titleOf } from "@/lib/words"

export function AppSidebar({ current }: { current: string | null }) {
  const { state } = useLive()
  const { workspace } = useWorkspace()
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  const page = useRef<HTMLElement>(null)
  useSwipeToList(page, isMobile, () => setOpenMobile(true))
  const isShown = (each: Spec | Project) => workspace === null || each.workspace === workspace.id
  const projects = projectsIn(state).filter(isShown)
  const specs = state.specs.filter(isShown)
  const past = state.past.filter(isShown)
  const unread = useUnread(specs)
  const pastUnread = useUnread(past)
  const needs = useNeeds(specs)
  const now = useNow()
  const list = useVariant("list")
  const specEntry = (spec: Spec, unread: number, needs: number): Entry => ({
    key: spec.key, workspace: spec.workspace, title: spec.title, at: lastOf(spec), unread,
    is: spec.status === "past" ? "done" : needs > 0 ? "needs" : spec.status === "running" && !spec.phase.startsWith("Waiting for") ? "going" : "quiet",
    row: (more) => <SpecItem key={spec.key} spec={spec} active={spec.key === current} unread={unread} needs={needs} at={lastOf(spec)} {...more} />,
  })
  const projectEntry = (project: Project): Entry => {
    // The state does not say when an agent that works last did something.
    const at = project.agent === "works" ? new Date(now).toISOString() : [project.madeAt, project.news ?? "", project.seenAt ?? "", project.doneAt ?? ""].sort().at(-1)!
    return {
      key: project.id, workspace: project.workspace, title: titleOf(project), at, unread: project.news === null ? 0 : 1,
      is: project.doneAt !== null ? "done" : project.agent === "waits" ? "needs" : project.agent === "works" ? "going" : project.news !== null ? "finished" : "quiet",
      row: (more) => <ProjectItem key={project.id} project={project} active={project.id === current} at={at} {...more} />,
    }
  }
  const entries = [...specs.map((spec, index) => specEntry(spec, unread[index]!, needs[index]!)), ...projects.map(projectEntry), ...past.map((spec, index) => specEntry(spec, pastUnread[index]!, 0))]
  const List = { a: NeedsFirst, b: ByWorkspace, c: ByDay, d: OwnChoice }[list]
  const toApp = appLink(state)
  const closeAfterLink = (event: React.MouseEvent) => { if ((event.target as Element).closest("a")) setOpenMobile(false) }
  const inside = (
    <>
      <SidebarHeader data-tauri-drag-region="deep" className="pt-[calc(env(safe-area-inset-top)+0.5rem)]"><WorkspaceSwitcher /><NewProject /></SidebarHeader>
      <SidebarContent className="scroll-fade-b" onClick={closeAfterLink}>
        <List entries={entries} />
      </SidebarContent>
      <SidebarFooter className="gap-1 border-t pb-[calc(env(safe-area-inset-bottom)+0.5rem)]" onClick={closeAfterLink}>
        {(list === "a" || list === "d") && <DoneFold entries={entries} />}
        {toApp && <ButtonLink variant="ghost" className="self-end" href={toApp.href}><ArrowDownToLineIcon />{toApp.label}</ButtonLink>}
        <MeterRoom />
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

// When something last happened on a spec: a ticket's stage changed, an agent began or ended, or something was asked.
const lastOf = (spec: Spec) => [spec.startedAt, spec.endedAt, ...spec.questions.map((each) => each.askedAt), ...spec.agents.flatMap((each) => [each.startedAt, each.endedAt]),
  ...spec.tickets.flatMap((each) => [each.since, each.took?.to, ...each.questions.map((question) => question.askedAt), ...each.agents.flatMap((agent) => [agent.startedAt, agent.endedAt])])].reduce<string>((last, at) => (at && at > last ? at : last), "")

type More = { at: string; time?: boolean; dim?: boolean }
const Since = ({ at }: { at: string }) => <span className="ml-auto shrink-0 pl-1 text-xs font-normal text-muted-foreground tabular-nums">{age(at, useNow())}</span>
// The workspace, while all of them are shown.
const useOf = () => { const { state } = useLive(); const { workspace } = useWorkspace(); return (each: { workspace: string }) => (workspace === null ? nameIn(state.workspaces, each.workspace) : "") }

// One that no workflow builds.
function ProjectItem({ project, active, at, time, dim }: { project: Project; active: boolean } & More) {
  const of = useOf()
  const isNew = project.news !== null
  const does = project.doneAt !== null ? "Done" : project.agent ? AGENT_STATES[project.agent] : project.leadThread ? "State not known" : "Not started"
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="lg" isActive={active} render={<a href={projectHref(project.id)} />} className={cn("h-auto", dim && "opacity-60")}>
        <span className="flex w-full min-w-0 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-1.5">{isNew && <Dot />}<span className={cn("truncate", isNew ? "font-semibold" : "font-medium")}>{titleOf(project)}</span>{time && <Since at={at} />}</span>
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            {project.doneAt !== null && <CircleCheckIcon className="size-3.5 shrink-0" />}
            <span className="truncate">{of(project) && `${of(project)} · `}<span className={cn(project.agent === "waits" && "font-medium text-destructive")}>{does}</span></span>
            {project.agent === "waits" && <CircleHelpIcon className="size-3.5 shrink-0 text-destructive" />}
          </span>
          {isNew && <span className="sr-only">new</span>}
        </span>
        <ChevronRightIcon className="text-muted-foreground md:hidden" />
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

function SpecItem({ spec, active, unread, needs, at, time, dim }: { spec: Spec; active: boolean; unread: number; needs: number } & More) {
  const of = useOf()
  const link = spec.status === "next" && spec.url ? <OutLink href={spec.url} /> : <a href={hrefTo(spec.key)} />
  const live = spec.status === "running" || spec.status === "stopped"
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="lg" isActive={active} render={link} className={cn("h-auto", dim && "opacity-60")}>
        <span className="flex w-full min-w-0 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-1.5">{unread > 0 && <Dot />}<span className={cn("truncate", unread > 0 ? "font-semibold" : "font-medium")}>{spec.title}</span>{time && <Since at={at} />}</span>
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            {spec.status === "past" && <CircleCheckIcon className="size-3.5 shrink-0" />}
            <span className="truncate">{`${of(spec)} ${spec.label}`.trim()} · {spec.tickets.length > 0 && `${landedIn(spec)}/${spec.tickets.length} · `}{stateOf(spec)}</span>
          </span>
          {live && spec.tickets.length > 0 && <StageBar spec={spec} className="h-[3px]" />}
          {needs > 0 && <span className="flex items-center gap-1 text-xs font-medium text-destructive"><CircleHelpIcon className="size-3.5" />{needs} need{needs === 1 ? "s" : ""} you</span>}
        </span>
        <Unread count={unread} />
        {spec.status !== "next" && <ChevronRightIcon className="text-muted-foreground md:hidden" />}
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
