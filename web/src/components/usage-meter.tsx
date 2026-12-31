import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { useNow, useUsage, type UsageWindow } from "@/lib/live"
import { leftIn, OLD_MS, PACES } from "@/lib/usage"
import { ago, clock, dayOf } from "@/lib/words"

// How much of the week's Claude usage is left. There is none where nothing is known of it.
export function UsageMeter() {
  const usage = useUsage()
  const now = useNow()
  const [open, setOpen] = useState(false)
  const details = useId()
  const week = leftIn(usage?.week ?? null, now)
  if (!usage || (!week && !leftIn(usage.fable, now))) return null
  const old = now - Date.parse(usage.checkedAt) > OLD_MS ? ago(usage.checkedAt, now) : null
  const said = week ? `${week.percent}% of the week left, ${PACES[week.pace].toLowerCase()}` : "the week is not known"
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        openOnHover delay={100} aria-label={`Claude usage: ${said}${old ? `, read ${old}` : ""}`} aria-describedby={open ? details : undefined}
        onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setOpen(true) }} onBlur={() => setOpen(false)}
        render={<Button variant="ghost" size="sm" className="font-normal text-muted-foreground tabular-nums" />}
      >
        <svg viewBox="0 0 18 18" aria-hidden data-usage={week?.pace} className="size-4.5 -rotate-90" fill="none" strokeWidth="3">
          <circle cx="9" cy="9" r="7" className="stroke-foreground/15" />
          {week && <circle cx="9" cy="9" r="7" pathLength="100" strokeDasharray={`${week.percent} 100`} className="stroke-(--usage)" />}
        </svg>
        {week ? `${week.percent}%` : "–"}{old && ` · ${old}`}
      </PopoverTrigger>
      {/* Nothing in it takes the focus, which stays on the ring. */}
      <PopoverContent id={details} side="top" align="start" initialFocus={false} finalFocus={false} className="w-80 gap-3 p-3">
        <PopoverTitle>What is left of Claude's week</PopoverTitle>
        <Left name="All models" window={usage.week} now={now} />
        <Left name="Fable" window={usage.fable} now={now} />
        {old && <p className="text-xs text-muted-foreground">Read {old}</p>}
      </PopoverContent>
    </Popover>
  )
}

// The bar empties from the right, and the line is where it would be if as much were left as of the time.
function Left({ name, window, now }: { name: string; window: UsageWindow | null; now: number }) {
  const left = leftIn(window, now)
  if (!window || !left) return null
  const day = dayOf(window.resetsAt, now)
  return (
    <div role="group" aria-label={name} data-usage={left.pace} className="flex flex-col gap-1.5">
      <div className="flex justify-between gap-2"><span>{name}</span><span className="font-medium tabular-nums">{left.percent}% left</span></div>
      <div role="img" aria-label={`${left.percent}% left, with ${Math.round(left.time)}% of the time left`} className="relative h-2 rounded-full bg-foreground/10">
        <div data-slot="usage-left" className="h-full rounded-full bg-(--usage)" style={{ width: `${left.percent}%` }} />
        <div data-slot="usage-time" className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-popover" style={{ left: `${left.time}%` }} />
      </div>
      <div className="flex flex-wrap justify-between gap-x-2 text-xs whitespace-nowrap text-muted-foreground">
        <span className="font-medium text-(--usage)">{PACES[left.pace]}</span><span>Resets {day === "Today" ? "today" : day}, {clock(window.resetsAt)}</span>
      </div>
    </div>
  )
}
