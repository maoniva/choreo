import { useMemo } from "react"
import { CIRCLE } from "@/components/ticket-number"
import { knownTicket, openKey, renamed, useVariant } from "@/lib/numbers"
import { hrefTo } from "@/lib/route"
import { cn } from "@/lib/utils"
import { markdown } from "@/lib/markdown"

// `markdown` escapes every character of the writer's, so none of their html gets here.
const NONE = {}
export function Prose({ text, pictures = NONE, className }: { text: string; pictures?: Record<string, string>; className?: string }) {
  const variant = useVariant() // PROTOTYPE: what agents write of a ticket shows by the variant's name for it, as a link.
  const html = useMemo(() => ({ __html: markdown(text, pictures).replace(/#(\d{4})\b/g, (whole, id: string) => (knownTicket(id) ? `<a data-of="${id}"${variant === "A" && knownTicket(id)!.order !== null ? ` class="${CIRCLE} align-middle no-underline!"` : ""} href="${hrefTo(openKey(), "chat", id)}">${renamed(whole, variant)}</a>` : whole)) }), [text, pictures, variant])
  return <div className={cn("prose", className)} dangerouslySetInnerHTML={html} />
}
