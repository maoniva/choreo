import { useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { useNow, useUsage, type UsageWindow } from "@/lib/live"
import { leftIn, PACES } from "@/lib/usage"
import { ago, dayAndClock } from "@/lib/words"

// How much of the week's Claude usage is left. There is none where nothing is known of it.
export function UsageMeter() {
  const usage = useUsage()
  const now = useNow()
  const [by, setBy] = useState<"hover" | "focus" | "press" | null>(null) // What opened the details, or null while they are closed.
  const ring = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  // A press in the details takes the focus there.
  const closeOnLeave = ({ relatedTarget: to }: React.FocusEvent) => { if (!ring.current?.contains(to) && !popup.current?.contains(to)) setBy(null) }
  const details = useId()
  const week = leftIn(usage?.week ?? null, now)
  if (!usage || (!week && !leftIn(usage.fable, now))) return null
  const said = week ? `${week.percent}% of the week left, ${PACES[week.pace].toLowerCase()}` : "the week is not known"
  return (
    <Popover
      open={by !== null}
      onOpenChange={(opens, { reason }) => setBy((known) => {
        if (opens) return reason === "trigger-hover" ? "hover" : "press"
        if (known === "hover" && reason === "trigger-press") return "press" // They stay, also once the mouse is elsewhere.
        return known === "press" && reason === "trigger-hover" ? known : null
      })}
    >
      <PopoverTrigger
        ref={ring} openOnHover delay={100} aria-label={`Claude usage: ${said}`} aria-describedby={by ? details : undefined}
        onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setBy("focus") }}
        onBlur={closeOnLeave}
        render={<Button variant="ghost" size="sm" className="max-w-full font-normal text-muted-foreground tabular-nums" />}
      >
        <svg viewBox="0 0 18 18" aria-hidden data-usage={week?.pace} className="size-4.5 -rotate-90" fill="none" strokeWidth="3">
          <circle cx="9" cy="9" r="7" className="stroke-foreground/15" />
          {week && <circle cx="9" cy="9" r="7" pathLength="100" strokeDasharray={`${week.left} 100`} className="stroke-(--usage)" />}
        </svg>
        <span className="truncate">{week ? `${week.percent}%` : "–"}</span>
      </PopoverTrigger>
      {/* The focus stays on the ring as it opens. */}
      <PopoverContent ref={popup} id={details} onBlur={closeOnLeave} side="top" align="start" initialFocus={false} finalFocus={false} className="w-80 gap-3 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <PopoverTitle>What is left of Claude's week</PopoverTitle>
          <span className="text-xs whitespace-nowrap text-muted-foreground"><span className="sr-only">Last checked </span>{ago(usage.checkedAt, now)}</span>
        </div>
        <Left name="All models" window={usage.week} now={now} />
        <Left name="Fable" window={usage.fable} now={now} />
      </PopoverContent>
    </Popover>
  )
}

// The bar empties from the right, and the line is where it would be if as much were left as of the time.
function Left({ name, window, now }: { name: string; window: UsageWindow | null; now: number }) {
  const left = leftIn(window, now)
  if (!window || !left) return null
  return (
    <div role="group" aria-label={name} data-usage={left.pace} className="flex flex-col gap-1.5">
      <div className="flex justify-between gap-2"><span>{name}</span><span className="font-medium tabular-nums">{left.percent}% left</span></div>
      <div role="img" aria-label={`${left.percent}% left, with ${Math.round(left.time)}% of the time left`} className="relative h-2 rounded-full bg-foreground/10">
        <div data-slot="usage-left" className="h-full rounded-full bg-(--usage)" style={{ width: `${left.left}%` }} />
        <div data-slot="usage-time" className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-popover" style={{ left: `${left.time}%` }} />
      </div>
      <div className="flex flex-wrap justify-between gap-x-2 text-xs whitespace-nowrap text-muted-foreground">
        <span className="font-medium text-(--usage)">{PACES[left.pace]}</span><span>Resets {dayAndClock(window.resetsAt, now)}</span>
      </div>
    </div>
  )
}
