import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

// Where something is and how it stands: "Workspace / #12 · Stopped", without what is not given. Where the line is full the workspace
// is cut first, down to 3rem, and then the state, so that the number stays in sight.
// What it is in has to be a container (`@container`): of its width the number, or the name of a branch in its place, gets `--label` at most.
export function Path({ workspace, label, children, className }: { workspace: string | null; label?: string; children?: ReactNode; className?: string }) {
  const part = "min-w-0 overflow-hidden text-ellipsis" // Not `truncate`, which drops the spaces beside the signs.
  return (
    <span className={cn("flex min-w-0 whitespace-pre", className)}>
      {/* A short one is not as wide as 3rem, and gets no gap after it. */}
      {workspace && <span className="shrink-[999999] overflow-hidden text-ellipsis" style={{ minWidth: `min(3rem, ${workspace.length * 0.4}em)` }}>{workspace}</span>}
      {label && <span className={cn(part, "max-w-(--label,40cqw) shrink-0")}>{workspace && " / "}{label}</span>}
      {children && <span className={part}>{(workspace || label) && " · "}{children}</span>}
    </span>
  )
}
