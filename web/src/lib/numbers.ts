// PROTOTYPE of issue 71, throwaway: what a ticket is called, by the order in which the tickets started.
import type { Spec, Ticket } from "./live"

// The tickets of the open spec by id, with the number each got when it first started. One that starts again keeps it.
export type Known = Ticket & { order: number | null }
let known = new Map<string, Known>()
let key = ""
export const learn = (spec: Spec) => {
  key = spec.key
  const order = new Map(spec.tickets.filter((each) => each.firstAt).toSorted((a, b) => a.firstAt!.localeCompare(b.firstAt!)).map((each, index) => [each.id, index + 1]))
  known = new Map(spec.tickets.map((each) => [each.id, { ...each, order: order.get(each.id) ?? null }]))
}
export const knownTicket = (id: string | null | undefined) => (id ? known.get(id) ?? null : null)
export const openKey = () => key
// 6, or #1203 before it started.
export const shortName = (id: string) => { const ticket = known.get(id); return ticket?.order != null ? String(ticket.order) : ticket?.label ?? `#${id}` }
// The numbers of the tracker in a sentence, as Choreo calls them.
export const renamed = (text: string) => text.replace(/#(\d+)\b/g, (whole, id: string) => (known.has(id) ? shortName(id) : whole))
