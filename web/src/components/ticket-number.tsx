import { Fragment, useSyncExternalStore } from "react"
import type { Ticket } from "@/lib/live"
import { circleOf, NONE, numbersAt, numbersFrom, partsOf, spoken, type Numbers } from "@/lib/numbers"

// The numbers of the open spec, for all that shows on the page. Not a context, since the viewer is outside of it.
let numbers = NONE
const listeners = new Set<() => void>()
// Changes nothing while they are the same, which the state is read every few seconds to find out.
export const showNumbers = (tickets: Ticket[]) => {
  const next = numbersFrom(tickets)
  if (JSON.stringify(next.all) === JSON.stringify(numbers.all)) return
  numbers = next
  listeners.forEach((changed) => changed())
}
const subscribe = (changed: () => void) => { listeners.add(changed); return () => { listeners.delete(changed) } }
export const useNumbers = (): Numbers => useSyncExternalStore(subscribe, () => numbers)
export const useSpoken = () => { const now = useNumbers(); return (text: string) => spoken(text, now) }

// A text with the tracker's number of each ticket that started as the number of its order, in a circle (`ticket-number` in style.css). The text in the
// page stays the tracker's, for what is copied. `beside`: the title of the ticket is next to it. `to`: where a link with these words leads.
// `hidesAddresses`: a link in the text shows only its words.
export function Written({ children, beside = false, to, hidesAddresses }: { children: string; beside?: boolean; to?: string; hidesAddresses?: boolean }) {
  const all = useNumbers()
  return partsOf(children, to === undefined ? all : numbersAt(to, all), { hidesAddresses }).map((part, index) => (typeof part === "string" ? <Fragment key={index}>{part}</Fragment>
    : <span key={index} className="ticket-number" {...circleOf(part, beside)}><span>{part.label}</span></span>))
}

// What is copied has the tracker's numbers as plain text, also where the look goes along.
export const copyPlainly = (event: ClipboardEvent) => {
  const selection = getSelection()
  if (!selection || selection.isCollapsed || !event.clipboardData) return
  const copied = document.createElement("div")
  for (let at = 0; at < selection.rangeCount; at += 1) copied.append(selection.getRangeAt(at).cloneContents())
  const circles = copied.querySelectorAll(".ticket-number")
  if (circles.length === 0) return
  for (const each of circles) each.replaceWith(each.textContent)
  event.clipboardData.setData("text/plain", selection.toString())
  event.clipboardData.setData("text/html", copied.innerHTML)
  event.preventDefault()
}
