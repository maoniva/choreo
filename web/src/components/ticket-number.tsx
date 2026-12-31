// PROTOTYPE of issue 71, throwaway: a ticket's number as each variant has it, wherever the page names a ticket.
import type { ReactNode } from "react"
import { knownTicket, shortName, useVariant } from "@/lib/numbers"
import { cn } from "@/lib/utils"

export const Bead = ({ id, times = 1, className }: { id: string; times?: number; className?: string }) => {
  const ticket = knownTicket(id)
  const started = ticket?.order != null
  return (
    <span data-stage={ticket?.stage} className={cn("inline-flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full px-1 align-[-0.2em] text-[0.6875rem] leading-none font-semibold tabular-nums", started ? "bg-(--stage) text-background" : "border border-dashed border-(--stage) text-(--stage)", className)}>
      {started ? shortName(id, "C", times) : ""}
    </span>
  )
}
// A: always the same quiet circle, since the icon and the line have the stage's colour.
export const CIRCLE = "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-foreground/10 px-1 text-[0.6875rem] leading-none font-semibold text-foreground tabular-nums"
export const Circle = ({ children }: { children: ReactNode }) => <span className={CIRCLE}>{children}</span>
export function TicketNumber({ id, label, times }: { id: string; label: string; times?: number }) {
  const variant = useVariant()
  const ticket = knownTicket(id)
  if (!ticket || ticket.order === null) return <span data-of={id} className="font-normal text-muted-foreground">{variant === "C" && ticket && <Bead id={id} className="mr-1" />}{label}</span>
  if (variant === "A") return <span data-of={id} className="inline-flex shrink-0 align-middle"><Circle>{ticket.order}</Circle></span>
  if (variant === "C") return <span data-of={id}><Bead id={id} times={times ?? ticket.runs} /></span>
  return <span data-of={id}><span className="font-semibold tabular-nums">{ticket.order}</span>{variant === "B" && <span className="font-normal text-muted-foreground"> {label}</span>}</span>
}
