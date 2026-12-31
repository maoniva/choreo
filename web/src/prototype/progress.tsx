// PROTOTYPE, throwaway (issue #73). Where a project's progress bar and its counts live.
import { ChevronDownIcon } from "lucide-react"
import { countsInOrder, StageBar } from "@/components/stage-bar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useLive, type Spec } from "@/lib/live"
import { hrefTo } from "@/lib/route"
import { landedIn, stateOf } from "@/lib/words"
import { nameIn } from "@/lib/workspace"
import { useVariant } from "./variants"

export const shareOf = (spec: Spec) => `${landedIn(spec)}/${spec.tickets.length}`
// Edge to edge, as the line that a header or a row of tabs has there anyway.
export const EdgeBar = ({ spec, className = "" }: { spec: Spec; className?: string }) => <StageBar spec={spec} className={`h-1 gap-px *:rounded-none ${className}`} />

// A: always there, at the foot of the header.
export function HeaderEdge({ spec }: { spec: Spec }) {
  if (useVariant("bar") !== "a" || spec.tickets.length === 0) return null
  return <EdgeBar spec={spec} className="absolute inset-x-0 -bottom-px" />
}

// B: how many landed, on the tab of the tickets, since the counts scroll away.
export function TicketsCount({ spec }: { spec: Spec }) {
  if (useVariant("bar") !== "b" || spec.tickets.length === 0) return null
  return <span className="text-xs font-normal text-muted-foreground tabular-nums">{shareOf(spec)}</span>
}

// C: in the header itself. A press gives the counts, each of which leads to the tickets.
export function HeaderProgress({ spec, small }: { spec: Spec; small: boolean }) {
  const { state } = useLive()
  const name = small ? spec.title : `${nameIn(state.workspaces, spec.workspace)} ${spec.label}`
  return (
    <div className="flex min-w-0 flex-1">
      <DropdownMenu>
        <DropdownMenuTrigger className="-mx-2 flex min-w-0 flex-1 flex-col gap-1.5 rounded-md px-2 py-1 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring md:flex-row md:items-center md:gap-3" aria-label="Progress">
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground max-md:w-full md:contents">
            <span className={`truncate md:max-w-[45%] ${small ? "font-medium text-foreground" : ""}`}>{name}</span>
            <span className="shrink-0 font-medium text-foreground tabular-nums max-md:ml-auto md:order-1">{shareOf(spec)}</span>
            <ChevronDownIcon className="size-3.5 shrink-0 md:order-2" />
          </span>
          <StageBar spec={spec} className="h-1 md:h-1.5 md:w-auto md:min-w-0 md:flex-1" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <p className="px-2 py-1.5 text-xs text-muted-foreground">{stateOf(spec)}</p>
          <CountRows spec={spec} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
const CountRows = ({ spec }: { spec: Spec }) => countsInOrder(spec).map(({ stage, name, count }) => (
  <DropdownMenuItem key={stage} data-stage={stage} render={<a href={hrefTo(spec.key, "tickets")} />}>
    <i className="size-2.5 rounded-full bg-(--stage-bar)" />{name}<span className="ml-auto tabular-nums">{count}</span>
  </DropdownMenuItem>
))
