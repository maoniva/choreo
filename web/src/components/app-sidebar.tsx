import { ChevronRightIcon, CircleHelpIcon, MessagesSquareIcon } from "lucide-react"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Field, FieldLabel } from "@/components/ui/field"
import { Progress } from "@/components/ui/progress"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuBadge,
  SidebarMenuButton, SidebarMenuItem, useSidebar,
} from "@/components/ui/sidebar"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { OutLink, useOpensIn } from "@/components/links"
import { useNeeds } from "@/components/needs"
import { useUnread } from "@/lib/unread"
import { useLive, type Spec } from "@/lib/live"
import { conversation, isOpen } from "@/lib/posts"
import { hrefTo } from "@/lib/route"
import { landedIn, stateOf } from "@/lib/words"

export function AppSidebar({ current }: { current: string | null }) {
  const { state } = useLive()
  const { setOpenMobile } = useSidebar()
  const [opensIn, setOpensIn] = useOpensIn()
  const questions = state.posts.filter(isOpen).length
  const group = (title: string, status: Spec["status"]) => {
    const specs = state.specs.filter((spec) => spec.status === status)
    return specs.length > 0 && (
      <SidebarGroup>
        <SidebarGroupLabel>{title}</SidebarGroupLabel>
        <SidebarGroupContent><SidebarMenu>{specs.map((spec) => <SpecItem key={spec.key} spec={spec} active={spec.key === current} />)}</SidebarMenu></SidebarGroupContent>
      </SidebarGroup>
    )
  }
  return (
    <Sidebar>
      <SidebarHeader className="px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] font-medium">Choreo</SidebarHeader>
      <SidebarContent onClick={(event) => { if ((event.target as Element).closest("a")) setOpenMobile(false) }}>
        {group("Running", "running")}{group("Stopped", "stopped")}{group("Up next", "next")}
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton isActive={current === "messages"} render={<a href="#/messages" />}><MessagesSquareIcon />All messages</SidebarMenuButton>
              {questions > 0 && <SidebarMenuBadge aria-label={`${questions} open questions`}>{questions}</SidebarMenuBadge>}
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <Collapsible defaultOpen={state.past.some((spec) => spec.key === current)} className="group/past">
          <SidebarGroup>
            <SidebarGroupLabel render={<CollapsibleTrigger />}>
              Past runs ({state.past.length})<ChevronRightIcon className="ml-auto transition-transform group-data-open/past:rotate-90" />
            </SidebarGroupLabel>
            <CollapsibleContent>
              <SidebarMenu>{state.past.map((spec) => <SpecItem key={spec.key} spec={spec} active={spec.key === current} />)}</SidebarMenu>
            </CollapsibleContent>
          </SidebarGroup>
        </Collapsible>
      </SidebarContent>
      <SidebarFooter className="pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
        {state.problem && <p className="px-2 text-xs text-muted-foreground">{state.problem}. Titles and checks may be old.</p>}
        <Field className="gap-1.5 p-2">
          <FieldLabel id="opens-in" className="text-xs text-muted-foreground">Open T3 Code threads in</FieldLabel>
          <ToggleGroup aria-labelledby="opens-in" variant="outline" size="sm" className="w-full" value={[opensIn]} onValueChange={([to]) => { if (to) setOpensIn(to) }}>
            <ToggleGroupItem value="app" className="flex-1">The app</ToggleGroupItem>
            <ToggleGroupItem value="browser" className="flex-1">The browser</ToggleGroupItem>
          </ToggleGroup>
        </Field>
      </SidebarFooter>
    </Sidebar>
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
          {live && spec.tickets.length > 0 && <Progress value={(landedIn(spec) / spec.tickets.length) * 100} aria-label="Tickets landed" />}
          {live && needs.length > 0 && <span className="flex items-center gap-1 text-xs font-medium text-destructive"><CircleHelpIcon className="size-3.5" />{needs.length} need{needs.length === 1 ? "s" : ""} you</span>}
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}
