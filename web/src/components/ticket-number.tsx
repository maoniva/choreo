// PROTOTYPE of issue 71, throwaway: a ticket's number in a circle, wherever the page names a ticket, or the tracker's while it has none.
import { knownTicket } from "@/lib/numbers"

// Always the same quiet circle, since the icon and the line have the stage's colour.
const ROUND = "inline-flex shrink-0 items-center justify-center rounded-full bg-foreground/10 px-1 leading-none font-semibold text-foreground tabular-nums"
export const CIRCLE = `${ROUND} h-6 min-w-6 text-xs`
export const IN_WORDS = `${ROUND} h-5 min-w-5 text-[0.6875rem]` // Between words that people write, where a line is no higher.
export function TicketNumber({ id, label }: { id: string; label: string }) {
  const order = knownTicket(id)?.order ?? null
  return order === null ? <span className="font-normal text-muted-foreground">{label}</span> : <span className="inline-flex shrink-0 align-middle"><span className={CIRCLE}>{order}</span></span>
}
