import type { Spec } from "@/lib/live"
import { barOf } from "@/lib/words"
import { cn } from "@/lib/utils"

export const FAILED = "[--stage:var(--destructive)] [--stage-bar:var(--destructive)]"
// The whole run, from what landed to what waits. Every part stays wide enough to see.
export function StageBar({ spec, className }: { spec: Spec; className?: string }) {
  const parts = barOf(spec)
  return (
    <div role="img" aria-label={parts.map(({ text }) => text).join(", ")} className={cn("flex h-2 w-full gap-0.5", className)}>
      {parts.map(({ name, stage, size, moves, failed }) => <span key={name} data-stage={stage} className={cn("min-w-2 basis-0 rounded-full bg-(--stage-bar)", moves && "motion-safe:animate-pulse", failed && FAILED)} style={{ flexGrow: size }} />)}
    </div>
  )
}
export function StageCounts({ spec }: { spec: Spec }) {
  return barOf(spec).map(({ name, stage, count, failed }) => (
    <span key={name} data-stage={stage} className={cn(failed && FAILED)}>{count === null ? <span className="font-semibold text-(--stage)">{name}</span> : <><span className="font-semibold text-(--stage) tabular-nums">{count}</span> {name}</>}</span>
  ))
}
