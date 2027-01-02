// What a ticket of the open spec is called: by the number of the order in which it started, once it did, and before by the tracker's.
import { addressIn, LINK_TO, MOST_WORDS, type Ticket } from "../../../src/shared.ts"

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
const ISSUE = /\/(?:issues?|pulls?|discussions|merge_requests)\/([A-Z]+-\d+|\d+)(?=[/?#>]|$)/
export const numbersAt = (url: string, numbers: Numbers): Numbers => {
  const id = ISSUE.exec(url)?.[1]
  const own = id === undefined ? undefined : numbers.all.find(({ label }) => label.replace("#", "") === id)
  if (!own || (url.startsWith(own.url) && /^([/?#>]|$)/.test(url.slice(own.url.length)))) return numbers
  return numbersFrom(numbers.all.filter((each) => each !== own))
}

// What a pattern finds in a text from `from` on, and the text between, in turn.
function* segments(text: string, pattern: RegExp, from = 0): Generator<string | RegExpExecArray> {
  let at = from
  for (const found of text.matchAll(pattern)) {
    if (found.index < at) continue
    yield text.slice(at, found.index)
    yield found
    at = found.index + found[0].length
  }
  yield text.slice(at)
}
// A link as Markdown writes it, which has no end where the text was cut in its address or its title.
const LINK = new RegExp(String.raw`\[([^\]\n]{1,${MOST_WORDS}})\]\(${LINK_TO}(?:(\))|(?:(?<=\s)(?:"[^"\n]*|'[^'\n]*))?$)`, "g")
const SEEN = 200 // So much of what is before a text tells whether a number at its start can be one.
const split = (text: string, { all, label }: Numbers, before: string): (string | Numbered)[] => {
  if (label === null) return [text]
  const start = before.slice(-SEEN)
  return [...segments(start + text, label, start.length)].map((each) => (typeof each === "string" ? each : all.find(({ label }) => label === each[0])!))
}
// A text, with each tracker's number of a ticket that started as that ticket. A link that is written out stays so, or shows only its words with
// `hidesAddresses`. `before` is what the reader sees before the text.
export const partsOf = (text: string, numbers: Numbers, { before = "", hidesAddresses = false } = {}): (string | Numbered)[] => {
  const parts: (string | Numbered)[] = []
  let seen = before
  for (const each of segments(text, LINK)) {
    if (typeof each === "string") { parts.push(...split(each, numbers, seen)); seen += each; continue }
    const [whole, words = "", to = "", end] = each
    const said = split(words, end ? numbersAt(addressIn(to), numbers) : NONE, seen)
    parts.push(...(hidesAddresses ? said : ["[", ...said, whole.slice(words.length + 1)]))
    seen += words
  }
  return parts.filter((part) => part !== "")
}

export const heardAs = ({ order, title }: Numbered) => `ticket ${order}${title && `, ${title}`}`
// For where words are only heard.
export const spoken = (text: string, numbers: Numbers) => partsOf(text, numbers).map((part) => (typeof part === "string" ? part : heardAs(part))).join("")
// What the circle of a number has, beside its class, here and in `markdown.ts`. `beside`: the title is next to it, so that it is not heard twice and needs no tooltip.
export const circleOf = (of: Numbered, beside = false) => ({
  role: "img", "aria-label": beside ? `ticket ${of.order}` : heardAs(of), ...(beside ? {} : { title: `${of.label} ${of.title}` }), "data-order": of.order,
})
