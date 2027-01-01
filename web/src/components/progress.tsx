import { ChevronDownIcon } from "lucide-react"
import type { ReactNode } from "react"
import { FAILED, StageBar } from "@/components/stage-bar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { Spec } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { cn } from "@/lib/utils"
import { barOf, landedIn, stateOf } from "@/lib/words"

// The progress bar in the header, in the room that `children`, which says where the reader is, leaves: beside it on a wide screen and below
// it on a phone. A press opens the counts. On a phone one on `children` does too, unless that `takesPresses` itself.
export function Progress({ spec, takesPresses, children }: { spec: Spec; takesPresses: boolean; children: ReactNode }) {
  return (
    <div className="@container grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 md:[--label-width:30cqw] md:grid-cols-[fit-content(45%)_minmax(4rem,1fr)_auto]">
      <div className={cn("z-1 col-start-1 row-start-1 min-w-0", !takesPresses && "pointer-events-none")}>{children}</div>
      <DropdownMenu>
        <DropdownMenuTrigger className="relative col-span-full col-start-1 row-span-2 row-start-1 grid grid-cols-subgrid grid-rows-subgrid items-center rounded-sm text-sm outline-none after:absolute after:-inset-x-1.5 after:-inset-y-1 after:rounded-md hover:after:bg-foreground/5 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 md:col-start-2 md:row-span-1">
          <span className="col-start-2 row-start-1 flex items-center gap-1 font-medium text-foreground tabular-nums"><span>{landedIn(spec)}/{spec.tickets.length}</span><ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground" /></span>
          <StageBar spec={spec} className="col-span-full row-start-2 h-1.5 md:col-span-1 md:col-start-1 md:row-start-1 md:h-2" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <p className="px-1.5 py-1 text-xs text-muted-foreground">{stateOf(spec)}</p>
          {barOf(spec).map(({ name, stage, count, failed }) => (
            <DropdownMenuItem key={name} data-stage={stage} className="min-h-8 pointer-coarse:min-h-11" render={<a href={hrefTo(spec.key, "tickets")} />}>
              <i aria-hidden className={cn("size-2.5 rounded-full bg-(--stage-bar)", failed && FAILED)} />
              <span className="first-letter:uppercase">{name}</span>{" "}
              {count !== null && <span className="ml-auto tabular-nums">{count}</span>}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
