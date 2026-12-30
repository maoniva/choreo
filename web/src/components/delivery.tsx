import { useState } from "react"
import { OutLink, useThreadUrl } from "@/components/links"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useLive, useNow, type Delivery } from "@/lib/live"

const STUCK_MS = 90_000

// How far what the owner wrote has come on its way to the orchestrator.
export function DeliveryLine({ of, again }: { of: Delivery; again: () => Promise<string | null> }) {
  const { refresh } = useLive()
  const now = useNow()
  const threadUrl = useThreadUrl()
  const [busy, setBusy] = useState(false)
  if (of.delivery === "sent") return <p className="text-xs text-muted-foreground">Sent to {of.thread ? <OutLink className="underline underline-offset-4" href={threadUrl(of.thread)}>the orchestrator</OutLink> : "the orchestrator"}</p>
  if (of.delivery === "sending" && now - Date.parse(of.at) < STUCK_MS) return <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner className="size-3" />Sending…</p>
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-destructive">
      <span className="min-w-0 flex-1">Not delivered{of.problem && `: ${of.problem}`}.</span>
      <Button variant="outline" size="xs" disabled={busy} onClick={async () => { setBusy(true); await again(); await refresh(); setBusy(false) }}>{busy && <Spinner />}Send again</Button>
    </div>
  )
}
