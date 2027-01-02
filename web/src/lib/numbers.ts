// What a ticket of the open spec is called: by the number of the order in which it started, once it did, and before by the tracker's.
import type { Ticket } from "../../../src/shared.ts"

export type Numbered = { label: string; order: number; title: string; url: string }
export type Numbers = { all: Numbered[]; label: RegExp | null }

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&")
// Where a number can start: not within a word, a path or an address, nor after another repository's name, as in `owner/name#12`. It can follow others that it
// is joined to, as in `#12/#13`, and where it has a sign of its own also one word, as in `PR/#12`, which is taken for a word also where it is a folder.
const JOINED = String.raw`(?:(?:#\d+|[A-Z]+-\d+)[/-])*`
const BEFORE = String.raw`(?<=(?<![\w/#&-])${JOINED})`
const BEFORE_SIGN = String.raw`(?<=(?<![\w/#&-])(?:(?<![.:~@=,?%])[A-Za-z]+[/-])?${JOINED})`
const AFTER = String.raw`(?!\w|-(?![A-Z]+-\d)\w)`
export const numbersFrom = (tickets: Pick<Ticket, "label" | "order" | "title" | "url">[]): Numbers => {
  const all = tickets.flatMap(({ label, order, title, url }) => (order === null ? [] : [{ label, order, title, url }]))
  const labels = all.map(({ label }) => `${label.startsWith("#") ? BEFORE_SIGN : BEFORE}${escaped(label)}`)
  return { all, label: all.length === 0 ? null : new RegExp(`(?:${labels.join("|")})${AFTER}`, "g") }
}
export const NONE = numbersFrom([])

// Those that the words of a link can name. Where it leads to an issue or a pull request that is no ticket here, its number is not that of ours.
const ISSUE = /\/(?:issues?|pulls?|discussions|merge_requests)\/([A-Z]+-\d+|\d+)(?=[/?#]|$)/
export const numbersAt = (url: string, numbers: Numbers): Numbers => {
  const id = ISSUE.exec(url)?.[1]
  const own = id === undefined ? undefined : numbers.all.find(({ label }) => label.replace("#", "") === id)
  if (!own || (url.startsWith(own.url) && /^([/?#]|$)/.test(url.slice(own.url.length)))) return numbers
  return numbersFrom(numbers.all.filter((each) => each !== own))
}

// A text with links in it as Markdown writes them, in its parts: the words of each link with where it leads, and what is between them.
const LINK = /\[([^\]\n]+)\]\(([^\s)]*)\)/g
export const linksIn = (text: string): { text: string; to: string | null }[] => {
  const parts: { text: string; to: string | null }[] = []
  let at = 0
  for (const found of text.matchAll(LINK)) {
    parts.push({ text: text.slice(at, found.index), to: null }, { text: found[1]!, to: found[2]! })
    at = found.index + found[0].length
  }
  return [...parts, { text: text.slice(at), to: null }].filter((part) => part.text !== "")
}

const split = (text: string, { all, label }: Numbers): (string | Numbered)[] => {
  if (label === null) return [text]
  const parts: (string | Numbered)[] = []
  let at = 0
  for (const found of text.matchAll(label)) {
    parts.push(text.slice(at, found.index), all.find((each) => each.label === found[0])!)
    at = found.index + found[0].length
  }
  return [...parts, text.slice(at)]
}
// A text, with each tracker's number of a ticket that started as that ticket. A link that is written out stays so.
export const partsOf = (text: string, numbers: Numbers): (string | Numbered)[] =>
  linksIn(text).flatMap(({ text, to }) => (to === null ? split(text, numbers) : ["[", ...split(text, numbersAt(to, numbers)), `](${to})`])).filter((part) => part !== "")

export const heardAs = ({ order, title }: Numbered) => `ticket ${order}${title && `, ${title}`}`
// For where words are only heard.
export const spoken = (text: string, numbers: Numbers) => partsOf(text, numbers).map((part) => (typeof part === "string" ? part : heardAs(part))).join("")
// What the circle of a number has, beside its class, here and in `markdown.ts`. `beside`: the title is next to it, so that it is not heard twice.
export const circleOf = (of: Numbered, beside = false) => ({
  role: "img", "aria-label": beside ? `ticket ${of.order}` : heardAs(of), title: beside ? of.label : `${of.label} ${of.title}`, "data-order": of.order,
})
