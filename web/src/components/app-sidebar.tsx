import { ActivityIcon, ArrowDownToLineIcon, CheckIcon, ChevronRightIcon, ChevronsUpDownIcon, CircleHelpIcon, FolderIcon, LayersIcon, MessagesSquareIcon, SettingsIcon } from "lucide-react"
import { ButtonLink, OutLink } from "@/components/links"
import { useNeeds } from "@/components/needs"
import { SidebarResizer } from "@/components/sidebar-resizer"
import { StageBar } from "@/components/stage-bar"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuBadge,
  SidebarMenuButton, SidebarMenuItem, useSidebar,
} from "@/components/ui/sidebar"
import { appLink } from "@/lib/app"
import { useLive, type Spec } from "@/lib/live"
import { conversation, waitsForAnswer } from "@/lib/posts"
import { useProject } from "@/lib/project"
import { hrefTo } from "@/lib/route"
import { useUnread } from "@/lib/unread"
import { landedIn, stateOf } from "@/lib/words"

export function AppSidebar({ current }: { current: string | null }) {
  const { state } = useLive()
  const { project } = useProject()
  const { setOpenMobile } = useSidebar()
  const isShown = (spec: Spec) => project === null || spec.project === project
  const past = state.past.filter(isShown)
  const toApp = appLink(state)
  const questions = conversation(state, null, project).filter(waitsForAnswer).length
  const closeAfterLink = (event: React.MouseEvent) => { if ((event.target as Element).closest("a")) setOpenMobile(false) }
  const group = (title: string, status: Spec["status"]) => {
    const specs = state.specs.filter((spec) => spec.status === status && isShown(spec))
    return specs.length > 0 && (
      <SidebarGroup>
        <SidebarGroupLabel>{title}</SidebarGroupLabel>
        <SidebarGroupContent><SidebarMenu>{specs.map((spec) => <SpecItem key={spec.key} spec={spec} active={spec.key === current} />)}</SidebarMenu></SidebarGroupContent>
      </SidebarGroup>
    )
  }
  return (
    <Sidebar>
      <SidebarHeader data-tauri-drag-region="deep" className="pt-[calc(env(safe-area-inset-top)+0.5rem)]"><ProjectSwitcher /></SidebarHeader>
      <SidebarContent onClick={closeAfterLink}>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem><SidebarMenuButton isActive={current === "feed"} render={<a href="#/feed" />}><ActivityIcon />Feed</SidebarMenuButton></SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton isActive={current === "messages"} render={<a href="#/messages" />}><MessagesSquareIcon />Messages</SidebarMenuButton>
              {questions > 0 && <SidebarMenuBadge aria-label={`${questions} open questions`}>{questions}</SidebarMenuBadge>}
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        {group("Running", "running")}{group("Stopped", "stopped")}{group("Up next", "next")}
      </SidebarContent>
      <SidebarFooter className="gap-1 border-t pb-[calc(env(safe-area-inset-bottom)+0.5rem)]" onClick={closeAfterLink}>
        {past.length > 0 && (
          <Collapsible defaultOpen={past.some((spec) => spec.key === current)} className="group/past">
            <SidebarGroupLabel className="w-full" render={<CollapsibleTrigger />}>
              Completed ({past.length})<ChevronRightIcon className="ml-auto transition-transform group-data-open/past:-rotate-90" />
            </SidebarGroupLabel>
            <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-300 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
              <SidebarMenu className="max-h-[45svh] overflow-y-auto overscroll-contain">{past.map((spec) => <SpecItem key={spec.key} spec={spec} active={spec.key === current} />)}</SidebarMenu>
            </CollapsibleContent>
          </Collapsible>
        )}
        <div className="flex items-center gap-1"><Button variant="ghost" size="icon" aria-label="Settings"><SettingsIcon /></Button>{toApp && <ButtonLink variant="ghost" className="ml-auto" href={toApp.href}><ArrowDownToLineIcon />{toApp.label}</ButtonLink>}</div>
      </SidebarFooter>
      <SidebarResizer />
    </Sidebar>
  )
}

function ProjectSwitcher() {
  const { project, projects, setProject } = useProject()
  const choices = [{ name: "All projects", value: null, Icon: LayersIcon }, ...projects.map((name) => ({ name, value: name, Icon: FolderIcon }))]
  const now = choices.find((each) => each.value === project)!
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton aria-label={`Project: ${now.name}`} className="font-medium" />}>
            <now.Icon />{now.name}<ChevronsUpDownIcon className="ml-auto text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-(--anchor-width)">
            {choices.map(({ name, value, Icon }) => <DropdownMenuItem key={name} onClick={() => setProject(value)}><Icon />{name}{value === project && <CheckIcon className="ml-auto" />}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function SpecItem({ spec, active }: { spec: Spec; active: boolean }) {
  const { state } = useLive()
  const needs = useNeeds(spec)
  const unread = useUnread(spec.key, conversation(state, spec))
  const link = spec.status === "next" && spec.url ? <OutLink href={spec.url} /> : <a href={hrefTo(spec.key)} />
  const live = spec.status === "running" || spec.status === "stopped"
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="lg" isActive={active} render={link} className="h-auto">
        <span className="flex w-full min-w-0 flex-col gap-1">
          <span className="truncate font-medium">{spec.title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {spec.label} · {stateOf(spec)}{spec.tickets.length > 0 && ` · ${landedIn(spec)}/${spec.tickets.length} landed`}{live && unread > 0 && ` · ${unread} new`}
          </span>
          {live && spec.tickets.length > 0 && <StageBar spec={spec} className="h-1.5" />}
          {live && needs.length > 0 && <span className="flex items-center gap-1 text-xs font-medium text-destructive"><CircleHelpIcon className="size-3.5" />{needs.length} need{needs.length === 1 ? "s" : ""} you</span>}
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
