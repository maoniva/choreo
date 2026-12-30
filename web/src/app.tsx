import { MessageSquareIcon, TriangleAlertIcon } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { Conversation } from "@/components/conversation"
import { ButtonLink, useThreadUrl } from "@/components/links"
import { SpecPage } from "@/components/spec-page"
import { Status, TryAgain } from "@/components/status"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { LiveProvider, useLive, useSpec, type Failure } from "@/lib/live"
import { useRoute } from "@/lib/route"
import { progressOf } from "@/lib/words"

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
  const route = useRoute()
  const threadUrl = useThreadUrl()
  const [small, setSmall] = useState(false)
  const key = route.spec ?? (route.everything ? null : (state.specs.find((spec) => spec.status !== "next")?.key ?? null))
  const { spec, missing, failure } = useSpec(key)
  const title = route.everything ? "All messages" : (spec?.title ?? "Choreo")
  useEffect(() => { document.title = spec ? `${spec.label} ${spec.title}` : title }, [spec, title])
  return (
    <SidebarProvider>
      <AppSidebar current={route.everything ? "messages" : key} />
      <SidebarInset className="min-w-0 pr-[env(safe-area-inset-right)]">
        <header className="sticky top-0 z-20 flex h-(--header) shrink-0 items-center gap-2 border-b bg-background px-4 select-none pt-[env(safe-area-inset-top)]">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-center" />
          {spec && !route.everything ? (
            <>
              <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{small ? <span className="font-medium text-foreground">{spec.title}</span> : `${spec.project} ${spec.label} · ${progressOf(spec)}`}</p>
              <Status />
              {spec.coordinator && <ButtonLink variant="ghost" size="icon" className="-mr-2" aria-label="Orchestrator's thread" title="Orchestrator's thread" href={threadUrl(spec.coordinator.threadId)}><MessageSquareIcon className="size-5" /></ButtonLink>}
            </>
          ) : <><h1 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h1><Status /></>}
        </header>
        {route.everything ? <Conversation spec={null} />
          : spec ? <SpecPage key={spec.key} spec={spec} route={route} small={small} setSmall={setSmall} />
          : key && !missing ? <Loading failure={failure} />
          : <Nothing title={missing ? "There is no such run" : "No workflow is running"}>Pick a past run in the sidebar, or start a workflow in T3 Code.</Nothing>}
      </SidebarInset>
    </SidebarProvider>
  )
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
