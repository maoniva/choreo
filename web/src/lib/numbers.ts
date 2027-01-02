// What a ticket of the open spec is called: by the number of the order in which it started, once it did, and before by the tracker's.
import type { Ticket } from "../../../src/shared.ts"

export type Numbered = { label: string; order: number; title: string; url: string }
export type Numbers = { all: Numbered[]; label: RegExp | null }

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&")
export const numbersFrom = (tickets: Pick<Ticket, "label" | "order" | "title" | "url">[]): Numbers => {
  const all = tickets.flatMap(({ label, order, title, url }) => (order === null ? [] : [{ label, order, title, url }]))
  // Not where it is only a part of a word, a path or an address, such as another repository's `owner/name#12`.
  return { all, label: all.length === 0 ? null : new RegExp(`(?<![\\w/#&-])(?:${all.map(({ label }) => escaped(label)).join("|")})(?!\\w|-\\w)`, "g") }
}
export const NONE = numbersFrom([])

// A text, with each tracker's number of a ticket that started as that ticket.
export const partsOf = (text: string, { all, label }: Numbers): (string | Numbered)[] => {
  if (label === null) return [text]
  const parts: (string | Numbered)[] = []
  let at = 0
  for (const found of text.matchAll(label)) {
    parts.push(text.slice(at, found.index), all.find((each) => each.label === found[0])!)
    at = found.index + found[0].length
  }
  return [...parts, text.slice(at)].filter((part) => part !== "")
}
// Those that the words of a link can name, which are of where it leads.
export const numbersAt = (url: string, { all }: Numbers): Numbers => {
  const is = all.find((each) => url.startsWith(each.url) && /^([/?#]|$)/.test(url.slice(each.url.length)))
  return is ? numbersFrom([is]) : NONE
}

export const heardAs = ({ order, title }: Numbered) => `ticket ${order}${title && `, ${title}`}`
// For where words are only heard.
export const spoken = (text: string, numbers: Numbers) => partsOf(text, numbers).map((part) => (typeof part === "string" ? part : heardAs(part))).join("")
