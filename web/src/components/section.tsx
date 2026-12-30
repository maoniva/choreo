import { ChevronRightIcon } from "lucide-react"
import { useRef, type ComponentProps, type ReactNode } from "react"
import { StageIcon } from "@/components/stage-icon"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Item, ItemGroup } from "@/components/ui/item"
import { cn } from "@/lib/utils"
import type { Stage } from "@/lib/live"
import { useStored } from "@/lib/stored"
import type { StageGroup } from "@/lib/words"

// A band over the page's full width that folds what is under it. What the reader folds stays so, unless `forget`.
// A stage's band floats under the tabs while its tickets scroll, until the next one pushes it away.
export function Section({ title, count, stage, folded = false, forget = false, children }: {
  title: string; count?: number; stage?: Stage; folded?: boolean; forget?: boolean; children: ReactNode
}) {
  const [stored, setStored] = useStored(`section ${title}`)
  const start = forget || !stored ? !folded : stored === "open"
  const band = useRef<HTMLDivElement>(null)
  // Folded while it floats, the page goes back to where the section starts, or it would show what comes far below.
  const toStart = () => {
    const floats = band.current!.getBoundingClientRect().top - band.current!.parentElement!.getBoundingClientRect().top
    if (floats > 0) window.scrollBy({ top: -floats, behavior: "instant" })
  }
  return (
    <Collapsible defaultOpen={start} onOpenChange={(open) => { if (!open) toStart(); if (!forget) setStored(open ? "open" : "folded") }} data-stage={stage} className="group/section">
      <div ref={band} className="group-data-stage/section:sticky group-data-stage/section:top-[calc(var(--header)+2.5rem+1px)] group-data-stage/section:z-5 group-data-stage/section:bg-background sm:group-data-stage/section:-mt-2 sm:group-data-stage/section:pt-2">
        <CollapsibleTrigger className="flex h-9 w-full items-center gap-2 bg-muted px-4 text-sm font-medium outline-none select-none active:brightness-95 dark:active:brightness-125 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset group-data-stage/section:bg-(--stage)/12 group-data-stage/section:text-(--stage) sm:rounded-md">
          {stage && <StageIcon stage={stage} className="size-4" />}
          {title}
          {count !== undefined && <span className="font-normal text-muted-foreground tabular-nums">{count}</span>}
          <ChevronRightIcon className="ml-auto size-4 text-muted-foreground transition-transform group-data-open/section:rotate-90" />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">{children}</CollapsibleContent>
    </Collapsible>
  )
}
// Rows over the full width with a line between them.
export const Rows = ({ children }: { children: ReactNode }) => <ItemGroup className="gap-0! divide-y">{children}</ItemGroup>
export const Row = ({ className, ...props }: ComponentProps<typeof Item>) => <div role="listitem"><Item className={cn("relative rounded-none px-4 has-[a[data-whole]:active]:bg-muted [a]:active:bg-muted", className)} {...props} /></div>
export const StageSection = ({ group, ...props }: { group: StageGroup; count: number; folded?: boolean; children: ReactNode }) => <Section title={group.name} stage={group.as} {...props} />
