import { ChevronRightIcon } from "lucide-react"
import { useRef, type ComponentProps, type PointerEvent, type ReactNode } from "react"
import { OutLink } from "@/components/links"
import { StageIcon } from "@/components/stage-icon"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Item, ItemGroup } from "@/components/ui/item"
import { cn } from "@/lib/utils"
import type { Stage } from "@/lib/live"
import { scroller } from "@/lib/screen"
import { useStored } from "@/lib/stored"
import type { StageGroup } from "@/lib/words"

// A band over the full width that folds what is under it. What the reader folds stays so. What it is in is a container, and where that is
// narrower than 40rem, as on a phone, it goes from edge to edge.
// A stage's band floats under the tabs while its tickets scroll, until the next one pushes it away.
export function Section({ title, count, stage, folded = false, children }: {
  title: string; count?: number; stage?: Stage; folded?: boolean; children: ReactNode
}) {
  const [stored, setStored] = useStored(`section ${title}`)
  const start = !stored ? !folded : stored === "open"
  const band = useRef<HTMLDivElement>(null)
  // Folded while it floats, the page goes back to where the section starts, or it would show what comes far below.
  const toStart = () => {
    const floats = band.current!.getBoundingClientRect().top - band.current!.parentElement!.getBoundingClientRect().top
    if (floats > 0) scroller(band.current).scrollBy({ top: -floats, behavior: "instant" })
  }
  return (
    <Collapsible defaultOpen={start} onOpenChange={(open) => { if (!open) toStart(); setStored(open ? "open" : "folded") }} data-stage={stage} className="group/section">
      <div ref={band} className="group-data-stage/section:sticky group-data-stage/section:top-[calc(var(--top)+var(--stuck))] group-data-stage/section:z-5 group-data-stage/section:bg-background @min-[40rem]:group-data-stage/section:-mt-2 @min-[40rem]:group-data-stage/section:pt-2 pointer-events-none">{/* What it has above it lies over the row before, which is still to be pressed there. */}
        <CollapsibleTrigger className="pointer-events-auto flex h-9 w-full items-center gap-2 bg-muted px-3 text-sm font-medium outline-none select-none active:brightness-95 pointer-coarse:h-11 dark:active:brightness-125 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset group-data-stage/section:bg-(--stage)/12 group-data-stage/section:text-(--stage) @min-[40rem]:rounded-md">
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
// For an item that can be pressed as a whole, by itself or by what is `data-whole` in it: see `soft-row` in style.css, which takes the place of the item's own.
export const SOFT = "soft-row focus-visible:border-transparent focus-visible:ring-0 [a]:hover:bg-transparent"
// What covers such an item and takes its press: a link with `href`, else a button. The link cannot be dragged, or a press that drifts a little would
// open nothing.
export const Whole = ({ name, href, onPress, className }: { name: string; className?: string } & ({ href: string; onPress?: never } | { href?: never; onPress: () => void })) => {
  const own = { "data-whole": true, "aria-label": name, className: cn("absolute inset-0 outline-none", className) }
  return href === undefined ? <button type="button" {...own} onClick={onPress} /> : <OutLink {...own} href={href} draggable={false} />
}
// For a row with the title of a ticket in it, as `data-title` or as an item's: a tooltip with all of that, only where it is cut off.
export const tipsWhereCut = (title: string) => ({
  onPointerEnter: ({ currentTarget: row }: PointerEvent<HTMLElement>) => {
    const shown = row.querySelector<HTMLElement>("[data-title], [data-slot=item-title]")
    const isCut = shown !== null && (shown.scrollWidth > shown.clientWidth || shown.scrollHeight > shown.clientHeight + 8) // A number in it can be a little higher than its line.
    if (isCut) row.title = title; else row.removeAttribute("title")
  },
})
// Makes the room of a button large enough for a finger, counted from inside its border: 44 pixels for the size `xs`, the smallest. The
// second, from the size `sm` on, takes less above, where something else is near.
export const FINGER = "relative after:absolute after:-inset-[11px]"
export const FINGER_BELOW = cn(FINGER, "after:-top-[7px]")
// For the size `icon`: its 30 pixels inside the border and 7 on each side. Only by touch, so that a mouse points at what it sees.
export const FINGER_ICON = "relative after:absolute pointer-coarse:after:-inset-[7px]"
// Rows over the full width with a line between them.
export const Rows = ({ children }: { children: ReactNode }) => <ItemGroup className="gap-0! divide-y">{children}</ItemGroup>
export const Row = ({ className, ...props }: ComponentProps<typeof Item>) => <div role="listitem"><Item className={cn(SOFT, "px-3", className)} {...props} /></div>
export const StageSection = ({ group, ...props }: { group: StageGroup; count: number; folded?: boolean; children: ReactNode }) => <Section title={group.name} stage={group.as} {...props} />
