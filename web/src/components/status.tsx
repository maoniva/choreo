import { RotateCwIcon, TriangleAlertIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { DetailSheet } from "@/components/detail-sheet"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useBehind, useLive, type Failure } from "@/lib/live"
import { clock } from "@/lib/words"

export function TryAgain({ of }: { of: Failure[] }) {
  const [busy, setBusy] = useState(false)
  return <Button variant="outline" size="sm" disabled={busy} onClick={async () => { setBusy(true); await Promise.all(of.map((each) => each.retry())); setBusy(false) }}>{busy ? <Spinner /> : <RotateCwIcon />}Try again</Button>
}

// In the place of what could not be loaded.
export const Failed = ({ of }: { of: Failure }) => (
  <div role="alert" className="flex items-center gap-3">
    <TriangleAlertIcon className="size-4 shrink-0 text-destructive" />
    <p className="min-w-0 flex-1 text-muted-foreground wrap-anywhere">{of.message}</p>
    <TryAgain of={[of]} />
  </div>
)

// On a phone the list of projects hides the header with its mark, so it has the spinner too.
export const Loading = () => useBehind().length > 0 && <Spinner className="mx-1 text-muted-foreground" />

// Whether what is on the page is up to date. It has room in the header only while it shows.
export function Status({ runnerProblem }: { runnerProblem: string | null }) {
  const { state } = useLive()
  const [open, setOpen] = useState(false)
  const behind = useBehind()
  const failures = behind.filter((each) => each !== "slow")
  const lasting = failures.filter((each) => each.lasting)
  const messages = [...new Set([...lasting.map((each) => `${each.message} This page shows what was there at ${clock(each.since)}.`), ...(runnerProblem ? [`${runnerProblem}. Runs may be old, missing or without their tickets.`] : []), ...(state.projectsProblem ? [`${state.projectsProblem}. ${runnerProblem ? "Messages" : "Runs and messages"} still show.`] : []), ...(state.problem ? [`${state.problem}. Titles and checks may be old.`] : [])])]
  return (
    <>
      {(messages.length > 0 || behind.length > 0) && <div className="flex size-8 shrink-0 items-center justify-center">
        {messages.length > 0 ? <Button variant="ghost" size="icon" aria-label="Not up to date" onClick={() => setOpen(true)}><TriangleAlertIcon className="size-5 text-destructive" /></Button> : <Spinner className="text-muted-foreground" />}
      </div>}
      <DetailSheet open={open} onClose={() => setOpen(false)} title={messages.length > 0 ? "Not up to date" : "Up to date again"}>
        <div className="flex flex-col items-start gap-4 p-4 pt-0">
          {messages.map((message) => <p key={message} className="wrap-anywhere">{message}</p>)}
          {messages.length > 0 && <p className="text-muted-foreground">Choreo keeps trying by itself.</p>}
          {lasting.length > 0 && <TryAgain of={lasting} />}
        </div>
      </DetailSheet>
    </>
  )
}

// The name of a step or an agent, which a light passes over while it runs. It fades the text in the dark as well, where
// brighter would not show on white.
export const Title = ({ running, children }: { running: boolean; children: ReactNode }) => (
  running ? <span><span className="shimmer shimmer-color-foreground/25">{children}</span><span className="sr-only"> (running)</span></span> : <>{children}</>
)
