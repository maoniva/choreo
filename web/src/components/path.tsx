import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

// Where something is and how it stands: "Workspace / #12 · Stopped", without what is not given. What is too long is cut by itself, so
// that a long workspace leaves the number and the state in sight.
export function Path({ workspace, label, children, className }: { workspace: string | null; label?: string; children?: ReactNode; className?: string }) {
  const part = "overflow-hidden text-ellipsis" // Not `truncate`, which drops the spaces beside the signs.
  const held = (label || children) && "max-w-2/5 shrink-0"
  return (
    <span className={cn("flex min-w-0 whitespace-pre", className)}>
      {workspace && <span className={cn(part, held)}>{workspace}</span>}
      {label && <span className={cn(part, held)}>{workspace && " / "}{label}</span>}
      {children && <span className={cn("min-w-0", part)}>{(workspace || label) && " · "}{children}</span>}
    </span>
  )
}
