import { useMemo } from "react"
import { IN_WORDS } from "@/components/ticket-number"
import { knownTicket, openKey, renamed } from "@/lib/numbers"
import { hrefTo } from "@/lib/route"
import { cn } from "@/lib/utils"
import { markdown } from "@/lib/markdown"

// `markdown` escapes every character of the writer's, so none of their html gets here.
const NONE = {}
export function Prose({ text, pictures = NONE, className }: { text: string; pictures?: Record<string, string>; className?: string }) {
  // PROTOTYPE: what agents write of a ticket shows by the variant's name for it, as a link.
  const html = useMemo(() => ({ __html: markdown(text, pictures).replace(/#(\d{4})\b/g, (whole, id: string) => (knownTicket(id) ? `<a${knownTicket(id)!.order !== null ? ` class="${IN_WORDS} align-middle no-underline!"` : ""} href="${hrefTo(openKey(), "chat", id)}">${renamed(whole)}</a>` : whole)) }), [text, pictures])
  return <div className={cn("prose", className)} dangerouslySetInnerHTML={html} />
}
