import { MessageSquareIcon } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { Conversation } from "@/components/conversation"
import { ButtonLink, useThreadUrl } from "@/components/links"
import { SpecPage } from "@/components/spec-page"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { LiveProvider, useLive, useSpec } from "@/lib/live"
import { useRoute } from "@/lib/route"
import { useFitToScreen } from "@/lib/screen"
import { stateOf } from "@/lib/words"

export function App() {
  return (
    <TooltipProvider>
      <LiveProvider waiting={(error) => <div className="flex h-svh"><Nothing title={error ?? "Loading…"}>{error ? null : <Spinner />}</Nothing></div>}>
        <Shell />
      </LiveProvider>
    </TooltipProvider>
  )
}

function Shell() {
  const { state, error } = useLive()
  const route = useRoute()
  const threadUrl = useThreadUrl()
  const chat = route.everything || route.tab === "messages"
  useFitToScreen(chat)
  const [small, setSmall] = useState(false)
  const key = route.spec ?? (route.everything ? null : (state.specs.find((spec) => spec.status !== "next")?.key ?? null))
  const { spec, missing } = useSpec(key)
  const title = route.everything ? "All messages" : (spec?.title ?? "Choreo")
  useEffect(() => { document.title = spec ? `${spec.label} ${spec.title}` : title }, [spec, title])
  return (
    <SidebarProvider className={chat ? "h-(--seen-height,100svh) min-h-0 overflow-hidden" : ""}>
      <AppSidebar current={route.everything ? "messages" : key} />
      <SidebarInset className="min-h-0 min-w-0 pr-[env(safe-area-inset-right)]">
        <header className="sticky top-0 z-20 flex h-(--header) shrink-0 items-center gap-2 border-b bg-background px-4 select-none pt-[env(safe-area-inset-top)]">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-center" />
          {spec && !route.everything ? (
            <>
              <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{spec.project} {spec.label}{small ? <span className="font-medium text-foreground"> {spec.title}</span> : ` · ${stateOf(spec)}`}</p>
              {spec.coordinator && <ButtonLink href={threadUrl(spec.coordinator.threadId)}><MessageSquareIcon />Orchestrator</ButtonLink>}
            </>
          ) : <h1 className="truncate text-sm font-medium">{title}</h1>}
        </header>
        {error && <Alert variant="destructive" className="m-2 w-auto"><AlertDescription>{error}</AlertDescription></Alert>}
        {route.everything ? <Conversation spec={null} />
          : spec ? <SpecPage key={spec.key} spec={spec} route={route} small={small} setSmall={setSmall} />
          : key && !missing ? <Nothing title="Loading this run…"><Spinner /></Nothing>
          : <Nothing title={missing ? "There is no such run" : "No workflow is running"}>Pick a past run in the sidebar, or start a workflow in T3 Code.</Nothing>}
      </SidebarInset>
    </SidebarProvider>
  )
}

function Nothing({ title, children }: { title: string; children: ReactNode }) {
  return <Empty><EmptyHeader><EmptyTitle>{title}</EmptyTitle><EmptyDescription>{children}</EmptyDescription></EmptyHeader></Empty>
}
