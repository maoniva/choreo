import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useLive, type Delivery } from "@/lib/live"

// What the owner wrote while it is on its way to the orchestrator, or did not get there, or may have. Nothing once it did.
export function DeliveryLine({ of, again }: { of: Delivery; again: () => Promise<string | null> }) {
  const { refresh } = useLive()
  const [busy, setBusy] = useState(false)
  if (of.delivery === "sent") return null
  if (of.delivery === "sending") return <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner className="size-3" />Sending…</p>
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-destructive">
      <span className="min-w-0 flex-1">{of.delivery === "unsure" ? "This may have arrived" : "Not delivered"}{of.problem && `: ${of.problem}`}.</span>
      <Button variant="outline" size="xs" disabled={busy} onClick={async () => { setBusy(true); await again(); await refresh(); setBusy(false) }}>{busy && <Spinner />}Send again</Button>
    </div>
  )
}
