import type { Spec } from "@/lib/live"
import { stageCounts } from "@/lib/words"
import { cn } from "@/lib/utils"

// From what is done to what waits.
const ORDER = ["landed", "building", "review", "merging", "queued"]
export const countsInOrder = (spec: Spec) => stageCounts(spec).sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage))
// How many tickets each group of stages holds, landed first. Every group that has any stays wide enough to see.
export function StageBar({ spec, className }: { spec: Spec; className?: string }) {
  const counts = countsInOrder(spec)
  return (
    <div role="img" aria-label={counts.map(({ count, name }) => `${count} ${name.toLowerCase()}`).join(", ")} className={cn("flex h-2 w-full gap-0.5", className)}>
      {counts.map(({ stage, count }) => <span key={stage} data-stage={stage} className="min-w-2 basis-0 rounded-full bg-(--stage-bar)" style={{ flexGrow: count }} />)}
    </div>
  )
}
export function StageCounts({ spec }: { spec: Spec }) {
  return countsInOrder(spec).map(({ stage, count, name }) => (
    <span key={stage} data-stage={stage}><span className="font-semibold text-(--stage) tabular-nums">{count}</span> {name.toLowerCase()}</span>
  ))
}
