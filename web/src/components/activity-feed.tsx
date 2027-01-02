import { BanIcon, CircleHelpIcon, OctagonAlertIcon, PlayIcon, TriangleAlertIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Pane } from "@/components/pane"
import { Written } from "@/components/ticket-number"
import { Badge } from "@/components/ui/badge"
import { useSpec, type Activity } from "@/lib/live"
import { findingsIn, plural } from "@/lib/words"
import { cn } from "@/lib/utils"

export const KIND_ICONS = { stopped: OctagonAlertIcon, question: CircleHelpIcon, run: PlayIcon, stage: PlayIcon, warning: TriangleAlertIcon }

// What happened on the spec itself. A past spec comes without its tickets until it is read on its own.
export function EventPane({ opened }: { opened: Activity | null }) {
  const last = useRef(opened)
  if (opened) last.current = opened
  const shown = last.current
  const { spec, failure } = useSpec(shown?.spec ?? null)
  if (!shown) return null
  const subject = spec && { ticket: null, event: shown, view: shown.notes.length > 0 ? "update" as const : "issue" as const }
  return <Pane spec={spec} subject={opened && subject} waiting={opened && !spec ? { title: shown.title, failure } : null} onClose={() => history.back()} />
}

export const alarmsIn = ({ kind }: Activity) => kind === "stopped" || kind === "warning"

export const hasFindings = (notes: Activity["notes"]) => { const { blocking, suggestions } = findingsIn(notes); return blocking + suggestions > 0 }
// How many findings of each kind a review has.
export function Findings({ of }: { of: Activity["notes"] }) {
  const { blocking, suggestions } = findingsIn(of)
  const count = (some: number, name: string, Icon: typeof BanIcon, colour = "") => some > 0 && (
    <span role="img" aria-label={name} title={name} className="inline-flex items-center gap-1 tabular-nums"><Icon aria-hidden className={cn("size-3", colour)} />{some}</span>
  )
  return (
    <span className="inline-flex gap-2 align-bottom">
      {count(blocking, `${blocking} blocking`, BanIcon, "text-destructive/70")}
      {count(suggestions, plural(suggestions, "suggestion"), TriangleAlertIcon)}
    </span>
  )
}

// What came with a step, such as a review's findings, in full.
export const Notes = ({ of }: { of: Activity["notes"] }) => (
  <ul className="flex flex-col divide-y">
    {of.map((note, index) => (
      <li key={index} className="flex flex-col items-start gap-1.5 py-3 first:pt-0">
        {note.label && <Badge variant={note.label === "Blocking" ? "destructive" : "secondary"}>{note.label}</Badge>}
        <p className="whitespace-pre-line wrap-anywhere"><Written>{note.text}</Written></p>
      </li>
    ))}
  </ul>
)

// What is opened over the page. The back gesture closes it, as it does a ticket, but not one that closes a thread read over it. It is there again once
// the reader comes back to its step of the history, as from a ticket that a thread led to.
export function useOpened<Of = Activity>() {
  const [opened, setOpened] = useState<{ of: Of; place: number } | null>(null)
  const [isThere, setIsThere] = useState(false)
  useEffect(() => {
    if (!opened) return
    const look = () => setIsThere((history.state as { opened?: number } | null)?.opened === opened.place)
    window.addEventListener("popstate", look)
    return () => window.removeEventListener("popstate", look)
  }, [opened])
  return [isThere && opened ? opened.of : null, (of: Of) => { const place = Date.now(); history.pushState({ opened: place }, ""); setOpened({ of, place }); setIsThere(true) }] as const
}
