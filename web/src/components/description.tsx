import { ExternalLinkIcon } from "lucide-react"
import { useLayoutEffect, useRef, useState, type MouseEvent } from "react"
import { Age, ButtonLink } from "@/components/links"
import { Prose } from "@/components/prose"
import { Failed } from "@/components/status"
import { Written } from "@/components/ticket-number"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useDetails, useLive } from "@/lib/live"
import { hrefTo, SPEC } from "@/lib/route"
import { cn } from "@/lib/utils"
import { plural } from "@/lib/words"
import { siteIn } from "@/lib/workspace"

export type Shown = { spec: string; ticket: string | null; view: "issue" | "pull" }
export function Outside({ url }: { url: string }) {
  const site = siteIn(useLive().state.workspaces, url)
  return <ButtonLink variant="ghost" className="-mr-2 text-muted-foreground" aria-label={`Open in ${site}`} href={url}>{site}<ExternalLinkIcon /></ButtonLink>
}

// In the place of text on its way.
export const Lines = () => <div className="flex flex-col gap-2" aria-label="Loading">{["w-full", "w-11/12", "w-2/3"].map((width) => <Skeleton key={width} className={cn("h-4", width)} />)}</div>

// What a ticket, a spec or a pull request says of itself, read once it is on screen. A long one is folded, unless it is shown `whole`.
export function Description({ of, url, whole = false }: { of: Shown; url: string; whole?: boolean }) {
  const { state } = useLive()
  const { value, failure } = useDetails(of)
  if (!value) return failure?.lasting ? <Failed of={failure} /> : <Lines />
  if (value.body === null) return <p className="text-muted-foreground">Choreo cannot read descriptions in {siteIn(state.workspaces, url)}.</p>
  return value.body.trim() === "" ? <p className="text-muted-foreground">It has no description.</p> : <Words text={value.body} whole={whole} />
}

// The pane of what an address names, where Choreo has one.
function usePaneOf() {
  const { state } = useLive()
  return (url: string) => {
    for (const spec of [...state.specs, ...state.past]) {
      if (spec.url === url) return hrefTo(spec.key, "tickets", SPEC)
      if (spec.pr?.url === url) return hrefTo(spec.key, "tickets", SPEC, true)
      for (const ticket of spec.tickets) if (ticket.url === url || ticket.pr?.url === url) return hrefTo(spec.key, "tickets", ticket.id, ticket.url !== url)
    }
    return null
  }
}

// Markdown of the tracker's, whose links to what Choreo shows open it here.
export function Words({ text, whole }: { text: string; whole: boolean }) {
  const words = useRef<HTMLDivElement>(null)
  const paneOf = usePaneOf()
  const follow = (event: MouseEvent) => {
    const pane = paneOf((event.target as Element).closest("a")?.href ?? "")
    if (pane) { event.preventDefault(); location.hash = pane }
  }
  const [open, setOpen] = useState(whole)
  const [more, setMore] = useState(false)
  useLayoutEffect(() => { const { current } = words; if (current && !open) setMore(current.scrollHeight > current.clientHeight + 4) }, [text, open])
  return (
    <div className="flex flex-col items-start gap-1">
      <div ref={words} onClick={follow} className={cn("w-full", !open && "max-h-50 overflow-hidden")}><Prose text={text} /></div>
      {more && <Button variant="link" size="sm" className="px-0" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : "Show more"}</Button>}
    </div>
  )
}

// What a pull request says of itself. Its `PullRow` is above, where it stays.
export function PullRequest({ of, url }: { of: Shown; url: string }) {
  const { value } = useDetails(of)
  return (
    <>
      {value?.pull && (
        <div className="flex flex-col gap-1">
          <p className="font-medium wrap-anywhere"><Written>{value.title}</Written></p>
          <p className="text-muted-foreground wrap-anywhere">{value.pull.from} into {value.pull.into} · {plural(value.pull.files, "file")} · opened <Age since={value.at} past /></p>
        </div>
      )}
      <Description of={of} url={url} whole />
    </>
  )
}
