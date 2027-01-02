import { ChevronRightIcon, CircleCheckIcon, CircleDashedIcon, CircleXIcon, ClockIcon, ExternalLinkIcon } from "lucide-react"
import { useId, useState } from "react"
import type { Shown } from "@/components/description"
import { OutLink } from "@/components/links"
import { Badge } from "@/components/ui/badge"
import { useDetails, useLive, useNow } from "@/lib/live"
import { cn } from "@/lib/utils"
import { lasting, took } from "@/lib/words"
import { siteIn } from "@/lib/workspace"
import type { Check } from "../../../src/shared.ts"

const GREEN = "text-green-700 dark:text-green-400"
// What failed comes first.
const CHECKS = [
  { state: "failed", name: "failed", Icon: CircleXIcon, colour: "text-destructive" },
  { state: "pending", name: "running", Icon: CircleDashedIcon, colour: "text-muted-foreground" },
  { state: "waiting", name: "waiting", Icon: ClockIcon, colour: "text-muted-foreground" },
  { state: "passed", name: "passed", Icon: CircleCheckIcon, colour: GREEN },
] as const
const STATES: Record<string, string> = { OPEN: "Open", MERGED: "Merged", CLOSED: "Closed" }
const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring/50"

// How a pull request stands, in one row of the header, where it stays while the description scrolls. `label` is what it is called, such as "PR #77".
export function PullRow({ of, url, label }: { of: Shown; url: string; label: string }) {
  const site = siteIn(useLive().state.workspaces, url)
  const { value } = useDetails(of)
  const pull = value?.pull
  const [open, setOpen] = useState(false)
  const list = useId()
  const checks = pull?.checks ?? []
  return (
    <div data-slot="pull-row" className="border-t px-4 py-1.5">
      <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
        <OutLink href={url} aria-label={`Open ${label} in ${site}`} className={cn("relative flex h-7 items-center gap-1 rounded-md font-medium tabular-nums after:absolute after:-inset-x-1 after:-inset-y-2 hover:underline", FOCUS)}>
          {label.replace(/^PR /, "")}<ExternalLinkIcon aria-hidden className="size-3.5 text-muted-foreground" />
        </OutLink>
        {value && pull && (
          <>
            <Badge variant="secondary" className="h-6">{pull.draft && value.state === "OPEN" ? "Draft" : (STATES[value.state] ?? value.state)}</Badge>
            {checks.length > 0 && <ChecksBadge checks={checks} open={open} list={list} onPress={() => setOpen(!open)} />}
            <span className="ml-auto text-xs tabular-nums"><span className={GREEN}>+{pull.added}</span> <span className="text-destructive">−{pull.removed}</span></span>
          </>
        )}
      </div>
      {open && checks.length > 0 && <CheckList id={list} checks={checks} />}
    </div>
  )
}

// What failed, what runs and what waits, or else how many passed.
function ChecksBadge({ checks, open, list, onPress }: { checks: Check[]; open: boolean; list: string; onPress: () => void }) {
  const counts = CHECKS.map((each) => ({ ...each, count: checks.filter(({ state }) => state === each.state).length })).filter(({ count }) => count > 0)
  const { Icon, colour } = counts[0]!
  const said = counts.filter(({ state }, index) => state !== "passed" || index === 0).map(({ count, name }) => `${count} ${name}`).join(", ")
  return (
    <button type="button" aria-label={`Checks: ${said}`} aria-expanded={open} aria-controls={open ? list : undefined} onClick={onPress}
      className={cn("relative flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium tabular-nums after:absolute after:-inset-x-1 after:-inset-y-2.5 hover:bg-muted aria-expanded:bg-muted", FOCUS)}>
      <Icon aria-hidden className={cn("size-3.5", colour)} />{said}<ChevronRightIcon aria-hidden className={cn("size-3.5 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-90")} />
    </button>
  )
}

function CheckList({ id, checks }: { id: string; checks: Check[] }) {
  const now = useNow()
  return (
    // Its room at the top is padding, since `useSmallHead` counts its height, which leaves out a margin.
    <ul id={id} data-slot="checks-list" aria-label="Checks" className="-mx-1 pt-1 max-h-[45dvh] overflow-y-auto overscroll-contain">
      {CHECKS.flatMap(({ state, name, Icon, colour }) => checks.filter((check) => check.state === state).map((check, index) => {
        const row = "flex min-h-8 items-center gap-2 rounded-md px-1 pointer-coarse:min-h-11"
        const shown = (
          <>
            <Icon role="img" aria-label={name} className={cn("size-4 shrink-0", colour)} />
            <span className="min-w-0 flex-1 truncate">{check.name}</span>
            {check.from && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{check.to ? took({ from: check.from, to: check.to }) : `for ${lasting({ from: check.from, to: new Date(now).toISOString() })}`}</span>}
          </>
        )
        return <li key={`${state} ${index}`}>{check.url ? <OutLink href={check.url} className={cn(row, "hover:bg-muted focus-visible:ring-inset", FOCUS)}>{shown}</OutLink> : <div className={row}>{shown}</div>}</li>
      }))}
    </ul>
  )
}
