import { ArrowDownToLineIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, ChevronsUpDownIcon, CircleHelpIcon, FolderIcon, LayersIcon, SettingsIcon } from "lucide-react"
import { useRef } from "react"
import { ButtonLink, OutLink } from "@/components/links"
import { useNeeds } from "@/components/needs"
import { SidebarResizer } from "@/components/sidebar-resizer"
import { StageBar } from "@/components/stage-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar"
import { appLink } from "@/lib/app"
import { useLive, type Spec } from "@/lib/live"
import { useWorkspace } from "@/lib/workspace"
import { hrefTo } from "@/lib/route"
import { useSwipeToList } from "@/lib/swipe"
import { useUnread } from "@/lib/unread"
import { cn } from "@/lib/utils"
import { landedIn, stateOf } from "@/lib/words"

export function AppSidebar({ current }: { current: string | null }) {
  const { state } = useLive()
  const { workspace } = useWorkspace()
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  const page = useRef<HTMLElement>(null)
  useSwipeToList(page, isMobile, () => setOpenMobile(true))
  const isShown = (spec: Spec) => workspace === null || spec.workspace === workspace.id
  const specs = state.specs.filter(isShown)
  const past = state.past.filter(isShown)
  const unread = useUnread(specs)
  const pastUnread = useUnread(past)
  const pastUnreadInAll = pastUnread.reduce((sum, each) => sum + each, 0)
  const toApp = appLink(state)
  const closeAfterLink = (event: React.MouseEvent) => { if ((event.target as Element).closest("a")) setOpenMobile(false) }
  const inside = (
    <>
      <SidebarHeader data-tauri-drag-region="deep" className="pt-[calc(env(safe-area-inset-top)+0.5rem)]"><WorkspaceSwitcher /></SidebarHeader>
      <SidebarContent className="scroll-fade-b" onClick={closeAfterLink}>
        {specs.length > 0 && <SidebarGroup><SidebarMenu>{specs.map((spec, index) => <SpecItem key={spec.key} spec={spec} active={spec.key === current} unread={unread[index]!} />)}</SidebarMenu></SidebarGroup>}
      </SidebarContent>
      <SidebarFooter className="gap-1 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]" onClick={closeAfterLink}>
        {past.length > 0 && (
          <Collapsible defaultOpen={past.some((spec) => spec.key === current)} className="group/past">
            <SidebarGroupLabel className="w-full" render={<CollapsibleTrigger />}>
              Done ({past.length})<span className="ml-auto" /><Unread count={pastUnreadInAll} /><ChevronRightIcon className="ml-1.5 transition-transform group-data-open/past:rotate-90" />
            </SidebarGroupLabel>
            <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-300 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
              <SidebarMenu className="max-h-[45svh] scroll-fade-y overflow-y-auto overscroll-contain">{past.map((spec, index) => <SpecItem key={spec.key} spec={spec} active={spec.key === current} unread={pastUnread[index]!} />)}</SidebarMenu>
            </CollapsibleContent>
          </Collapsible>
        )}
        <div className="flex items-center gap-1"><Button variant="ghost" size="icon" aria-label="Settings"><SettingsIcon /></Button>{toApp && <ButtonLink variant="ghost" className="ml-auto" href={toApp.href}><ArrowDownToLineIcon />{toApp.label}</ButtonLink>}</div>
      </SidebarFooter>
    </>
  )
  if (isMobile) return <nav ref={page} data-slot="list-page" data-open={openMobile || undefined} aria-label="Runs"><Sidebar collapsible="none" className="w-full">{inside}</Sidebar></nav>
  return <Sidebar>{inside}<SidebarResizer /></Sidebar>
}

// Hides the sidebar or shows it, and on a phone goes back to the page that it is there.
export function ToList() {
  const { isMobile, setOpenMobile } = useSidebar()
  if (!isMobile) return <SidebarTrigger className="-ml-1" />
  return <Button variant="ghost" size="icon" className="-ml-3" aria-label="All runs" onClick={() => setOpenMobile(true)}><ChevronLeftIcon className="size-6" /></Button>
}

function WorkspaceSwitcher() {
  const { workspace, workspaces, setWorkspace } = useWorkspace()
  const choices = [{ name: "All projects", value: null, Icon: LayersIcon }, ...workspaces.map((each) => ({ name: each.name, value: each, Icon: FolderIcon }))]
  const now = choices.find((each) => each.value === workspace)!
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton aria-label={`Project: ${now.name}`} className="font-medium" />}>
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

function SpecItem({ spec, active, unread }: { spec: Spec; active: boolean; unread: number }) {
  const needs = useNeeds(spec)
  const link = spec.status === "next" && spec.url ? <OutLink href={spec.url} /> : <a href={hrefTo(spec.key)} />
  const live = spec.status === "running" || spec.status === "stopped"
  return (
    <SidebarMenuItem>
      <SidebarMenuButton size="lg" isActive={active} render={link} className="h-auto">
        <span className="flex w-full min-w-0 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-1.5">{unread > 0 && <i aria-hidden className="size-2 shrink-0 rounded-full bg-blue-600" />}<span className={cn("truncate", unread > 0 ? "font-semibold" : "font-medium")}>{spec.title}</span></span>
          <span className="truncate text-xs text-muted-foreground">
            {spec.label} · {stateOf(spec)}{spec.tickets.length > 0 && ` · ${landedIn(spec)}/${spec.tickets.length} landed`}
          </span>
          {live && spec.tickets.length > 0 && <StageBar spec={spec} className="h-1.5" />}
          {live && needs > 0 && <span className="flex items-center gap-1 text-xs font-medium text-destructive"><CircleHelpIcon className="size-3.5" />{needs} need{needs === 1 ? "s" : ""} you</span>}
        </span>
        <Unread count={unread} />
        {spec.status !== "next" && <ChevronRightIcon className="text-muted-foreground md:hidden" />}
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
