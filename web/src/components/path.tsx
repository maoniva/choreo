import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

// Where something is and how it stands: "Workspace / #12 · Stopped", without what is not given. Where the line is full the workspace
// is cut first, down to 3rem, and then the state, so that the number stays in sight.
export function Path({ workspace, label, children, className }: { workspace: string | null; label?: string; children?: ReactNode; className?: string }) {
  const part = "min-w-0 overflow-hidden text-ellipsis" // Not `truncate`, which drops the spaces beside the signs.
  return (
    <span className={cn("@container flex min-w-0 whitespace-pre", className)}>
      {workspace && <span className={part}>{workspace}</span>}
      {(label || children) && (
        <span className={cn("flex shrink-0", workspace ? "max-w-[calc(100cqw-3rem)]" : "max-w-full")}>
          {label && <span className={cn(part, "max-w-[40cqw] shrink-0")}>{workspace && " / "}{label}</span>}
          {children && <span className={part}>{(workspace || label) && " · "}{children}</span>}
        </span>
      )}
    </span>
  )
}
