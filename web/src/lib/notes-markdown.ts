// What the notes can hold, and how that is written as Markdown and read back.
import { InputRule, Node as TiptapNode, type Extensions } from "@tiptap/core"
import Code from "@tiptap/extension-code"
import { TaskItem, TaskList } from "@tiptap/extension-list"
import { Fragment, type Mark, type Node, type Schema, type Slice } from "@tiptap/pm/model"
import StarterKit from "@tiptap/starter-kit"
import MarkdownIt from "markdown-it"
import { defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer, type MarkdownSerializerState } from "prosemirror-markdown"

type Token = ReturnType<InstanceType<typeof MarkdownIt>["parse"]>[number]
// The serializer keeps these to itself in its types.
type State = MarkdownSerializerState & { inAutolink?: boolean }

export const isLink = (url: string) => /^(https?:\/\/|mailto:)/i.test(url)

// --- What there is

// `- ` has made a list by the time that `[ ] ` is typed, which Tiptap makes a checklist of only outside of one. In one, `[x] ` ticks the item.
const Task = TaskItem.extend({
  addInputRules() {
    return [...(this.parent?.() ?? []), new InputRule({
      find: /^\[([ xX]?)\] $/,
      handler: ({ range, match, chain, state }) => {
        const item = state.doc.resolve(range.from).node(-1)?.type.name
        if (item !== "listItem" && item !== "taskItem") return null
        const made = chain().deleteRange(range)
        if (item === "listItem") made.toggleTaskList()
        if (/x/i.test(match[1]!)) made.updateAttributes("taskItem", { checked: true })
        made.run()
      },
    })]
  },
})
const LinkSigns = TiptapNode.create({
  name: "linkSigns",
  addInputRules() {
    return [new InputRule({
      find: /(?<!!)\[([^[\]]+)\]\(([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)$/,
      handler: ({ range, match, state }) => {
        const [, text, href] = match
        if (!isLink(href!)) return null
        const link = state.schema.marks.link!
        state.tr.replaceWith(range.from, range.to, state.schema.text(text!, [link.create({ href })])).removeStoredMark(link)
      },
    })]
  },
})

export const EXTENSIONS: Extensions = [
  // Markdown has no underline. Code is the innermost mark there, and may be in a link or bold.
  StarterKit.configure({
    underline: false, code: false,
    link: { openOnClick: false, defaultProtocol: "https", isAllowedUri: isLink, shouldAutoLink: isLink, HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" } },
  }),
  Code.extend({ excludes: "", priority: 1 }), TaskList, Task.configure({ nested: true }), LinkSigns,
]

// --- Reading

// html stays the text that it is, and so do pictures and links that are none here, such as `javascript:`.
const reader = new MarkdownIt("commonmark", { html: false, linkify: true }).enable(["linkify", "strikethrough"]).disable("image")
reader.validateLink = isLink
reader.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false }).add("ftp:", null).add("//", null)

reader.normalizeLinkText = (address) => address // An address shows as it was written.
// `writeApart` puts this between two marks that would not be read as such right beside each other. It is nothing, and goes again here.
const APART = "&#8203;"
reader.core.ruler.before("text_join", "apart", ({ tokens }) => {
  for (const { children } of tokens) for (const each of children ?? []) if (each.type === "text_special" && each.markup === APART) each.content = ""
})

// Makes a checklist of the items that begin with `[ ]` or `[x]`. A list with both kinds becomes one list after another.
const TASK = /^\[([ xX])\](?:\s+|$)/
reader.core.ruler.after("inline", "tasks", ({ tokens, Token }) => {
  const made: Token[] = []
  const lists: { open: Token; isBullet: boolean; isTask: boolean | null; items: { isTask: boolean }[] }[] = []
  tokens.forEach((token, at) => {
    const list = lists.at(-1)
    if (token.type === "bullet_list_open" || token.type === "ordered_list_open") lists.push({ open: token, isBullet: token.type === "bullet_list_open", isTask: null, items: [] })
    else if (token.type === "list_item_open") {
      const words = tokens[at + 2]
      const found = list!.isBullet && words?.type === "inline" ? TASK.exec(words.content) : null
      const isTask = found !== null
      if (list!.isTask === null) { list!.isTask = isTask; if (isTask) list!.open.type = "task_list_open" }
      else if (list!.isTask !== isTask) {
        made.push(new Token(list!.isTask ? "task_list_close" : "bullet_list_close", "ul", -1), new Token(isTask ? "task_list_open" : "bullet_list_open", "ul", 1))
        list!.isTask = isTask
      }
      list!.items.push({ isTask })
      if (found) {
        token.type = "task_item_open"
        token.meta = { checked: found[1] !== " " }
        const first = words!.children![0]
        if (first) first.content = first.content.replace(TASK, "")
      }
    } else if (token.type === "list_item_close") { if (list!.items.pop()!.isTask) token.type = "task_item_close" }
    else if (token.type === "bullet_list_close" || token.type === "ordered_list_close") { if (lists.pop()!.isTask) token.type = "task_list_close" }
    made.push(token)
  })
  tokens.splice(0, tokens.length, ...made)
})

const parsers = new WeakMap<Schema, MarkdownParser>()
const parserOf = (schema: Schema) => {
  const known = parsers.get(schema)
  if (known) return known
  const made = new MarkdownParser(schema, reader, {
    paragraph: { block: "paragraph" }, blockquote: { block: "blockquote" }, hr: { node: "horizontalRule" }, hardbreak: { node: "hardBreak" },
    heading: { block: "heading", getAttrs: ({ tag }) => ({ level: Number(tag.slice(1)) }) },
    bullet_list: { block: "bulletList" }, list_item: { block: "listItem" }, task_list: { block: "taskList" },
    ordered_list: { block: "orderedList", getAttrs: (token) => ({ start: Number(token.attrGet("start") ?? 1) }) },
    task_item: { block: "taskItem", getAttrs: ({ meta }) => meta },
    code_block: { block: "codeBlock", noCloseToken: true }, fence: { block: "codeBlock", noCloseToken: true, getAttrs: ({ info }) => ({ language: info.trim() || null }) },
    strong: { mark: "bold" }, em: { mark: "italic" }, s: { mark: "strike" }, code_inline: { mark: "code", noCloseToken: true },
    link: { mark: "link", getAttrs: (token) => ({ href: token.attrGet("href"), title: token.attrGet("title") }) },
  })
  // A new line stays one, where Markdown itself has a space. The parser keeps its handlers to itself in its types.
  const { tokenHandlers } = made as unknown as { tokenHandlers: Record<string, (state: { addText: (text: string) => void }) => void> }
  tokenHandlers.softbreak = (state) => state.addText("\n")
  parsers.set(schema, made)
  return made
}
export const fromMarkdown = (text: string, schema: Schema): Node => parserOf(schema).parse(text)

// --- Writing

const LISTS: Record<string, string> = { bulletList: "bullet", taskList: "bullet", orderedList: "ordered" }
// Lists right after each other would be read as one, so every second one has another sign.
const isSecond = (parent: Node, index: number) => {
  const kind = LISTS[parent.child(index).type.name]
  let before = 0
  for (let at = index - 1; at >= 0; at -= 1) {
    const each = parent.child(at)
    if (LISTS[each.type.name] === kind) before += 1
    else if (each.type.name !== "paragraph" || each.childCount > 0) break
  }
  return before % 2 === 1
}

// Puts a backslash before each sign that would be read as formatting, and writes the first space of a line as a number, or it would be lost or begin code.
// A single _ within a word is none, but __ can be.
const escaped = (text: string, startsLine: boolean) => {
  const inside = text.replace(/[`*\\~[\]_]|<(?=[a-z/!?])|&(?=#?\w+;)/gi, (sign, at: number) => (sign === "_" && /[^\W_]/.test(text[at - 1] ?? "") && /[^\W_]/.test(text[at + 1] ?? "") ? sign : `\\${sign}`)).replace(/[ \t]+(?=\n)/g, "")
  return inside.split("\n").map((line, at) => (at === 0 && !startsLine ? line
    : line.replace(/^(\s*)(?=>|#{1,6}(?:\s|$)|[-+](?:\s|$)|-[-\s]*$|=+\s*$)/, "$1\\").replace(/^(\s*\d{1,9})(?=[.)](?:\s|$))/, "$1\\")
      .replace(/^\s/, (space) => `&#${space.charCodeAt(0)};`))).join("\n")
}
// An address in it would be read as a link with the backslashes in it, so it is written as the link that it will be.
const AUTOLINK = /^(?:https?|mailto):[^\s<>]*$/i
// The reader finds addresses in two ways: `match` wants a space or some signs before one, and its rule at each `://` takes one after any sign that is not of a word, as in `a=https:`.
const addressesIn = (text: string) => {
  const found = (reader.linkify.match(text) ?? []).map(({ index, raw }) => ({ index, raw }))
  for (const { index, 0: scheme } of text.matchAll(/(?<![a-z\d+.-])[a-z][a-z\d+.-]*(?=:\/\/)/gi)) {
    const raw = reader.linkify.matchAtStart(text.slice(index))?.raw
    if (raw && raw.length > scheme.length) found.push({ index, raw })
  }
  return found.filter(({ raw }) => AUTOLINK.test(raw)).sort((a, b) => a.index - b.index)
}
const plain = (text: string, startsLine: boolean) => {
  let out = ""
  let at = 0
  for (const { index, raw } of addressesIn(text)) {
    if (index < at) continue
    out += `${escaped(text.slice(at, index), startsLine && at === 0)}<${raw}>`
    at = index + raw.length
  }
  return out + escaped(text.slice(at), startsLine && at === 0)
}
const wordsOf = (node: Node, startsLine: boolean) => (node.marks.some((mark) => mark.type.name === "link") ? escaped : plain)(node.text!, startsLine)
const isBalanced = (href: string) => /^[^()]*(\([^()]*\)[^()]*)*$/.test(href)
const linkTo = (mark: Mark) => {
  const href = String(mark.attrs.href).replace(/\s/g, encodeURIComponent).replace(/[\\<>]|&(?=#?\w+;)/g, "\\$&").replace(/[()]/g, isBalanced(String(mark.attrs.href)) ? "$&" : "\\$&")
  return mark.attrs.title ? `${href} "${String(mark.attrs.title).replace(/\s+/g, " ").replace(/[\\"]/g, "\\$&")}"` : href
}

// A link whose text is its address.
const isPlainLink = (mark: Mark, parent: Node, index: number) => {
  const { text, marks } = parent.child(index)
  return !mark.attrs.title && text !== undefined && AUTOLINK.test(text) && reader.normalizeLink(text) === mark.attrs.href && marks.at(-1) === mark
    && !(index + 1 < parent.childCount && mark.isInSet(parent.child(index + 1).marks))
}
const isBreak = (node: Node | null | undefined) => node?.type.name === "hardBreak"

const { nodes, marks } = defaultMarkdownSerializer
const lineWriter = new MarkdownSerializer({
  paragraph: nodes.paragraph!, hardBreak: nodes.hard_break!,
  text: (state: State, node, parent, index) => state.text(state.inAutolink ? node.text! : wordsOf(node, index === 0 || isBreak(parent.child(index - 1))), false),
}, {
  bold: marks.strong!, italic: marks.em!, code: marks.code!, strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
  link: {
    open: (state: State, mark, parent, index) => ((state.inAutolink = isPlainLink(mark, parent, index)) ? "<" : "["),
    close: (state: State, mark) => { const isPlain = state.inAutolink; state.inAutolink = undefined; return isPlain ? ">" : `](${linkTo(mark)})` },
    mixable: true,
  },
}, { hardBreakNodeName: "hardBreak" })

const has = (node: Node, name: string) => node.marks.some((mark) => mark.type.name === name)
const linkOf = (node: Node | undefined) => node?.marks.find((mark) => mark.type.name === "link")
const codeOf = (text: string) => {
  const fence = "`".repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length)) + 1)
  const isPadded = /^`|`$/.test(text) || (/^ .* $/s.test(text) && text.trim() !== "")
  return isPadded ? `${fence} ${text} ${fence}` : fence + text + fence
}
// Closes all marks before it opens the next, with APART between them. Harder to read than what `lineWriter` makes, but always read back the same.
const writeApart = (line: Node): string => {
  let out = ""
  line.forEach((node, _, at) => {
    const before = at > 0 ? line.child(at - 1) : undefined
    const after = at + 1 < line.childCount ? line.child(at + 1) : undefined
    if (!node.isText) { if (after) out += "\\\n"; return }
    const startsLine = !before || isBreak(before)
    const link = linkOf(node)
    if (!startsLine) out += APART
    if (link && isPlainLink(link, line, at)) { out += `<${node.text}>`; return }
    if (link && linkOf(before) !== link) out += "["
    const signs = [["bold", "**"], ["italic", "*"], ["strike", "~~"]].filter(([name]) => has(node, name!)).map(([, sign]) => sign!)
    // Spaces at an end of a mark are written as numbers, or the mark would not begin or end there.
    const words = has(node, "code") ? codeOf(node.text!) : signs.length === 0 ? wordsOf(node, startsLine)
      : wordsOf(node, startsLine).replace(/^\s|\s$/g, (space) => `&#${space.charCodeAt(0)};`)
    out += signs.join("") + words + signs.toReversed().join("")
    if (link && linkOf(after) !== link) out += `](${linkTo(link)})`
  })
  return out
}
// What can be told of a line by looking at it: each sign with its marks. Of a space only whether it is code.
const lookOf = (line: Node) => {
  const look: { sign: string; marks: string; href: string }[] = []
  line.forEach((node) => {
    const marks = ["bold", "italic", "strike", "code"].filter((name) => has(node, name)).join()
    const href = String(linkOf(node)?.attrs.href ?? "")
    for (const sign of isBreak(node) ? ["break"] : node.text!) look.push({ sign, marks: /^(\s|break)$/.test(sign) && !has(node, "code") ? "" : marks, href })
  })
  while (look.at(-1)?.marks === "" && /^(\s|break)$/.test(look.at(-1)!.sign)) look.pop()
  return look
}
const isSame = (line: Node, text: string) => {
  const back = fromMarkdown(text, line.type.schema)
  if (back.childCount !== 1 || back.firstChild!.type.name !== "paragraph") return false
  const [wanted, found] = [lookOf(line), lookOf(back.firstChild!)]
  // An address without a link becomes one.
  return wanted.length === found.length && wanted.every(({ sign, marks, href }, at) => sign === found[at]!.sign && marks === found[at]!.marks && (href === "" || href === found[at]!.href))
}
// The words of a paragraph or a heading. A node never changes, so each is written and checked once, and typing in long notes stays quick.
const written = new WeakMap<Node, string>()
const lineOf = (node: Node): string => {
  const known = written.get(node)
  if (known !== undefined) return known
  // A heading is one line.
  const { schema } = node.type
  const words: Node[] = []
  const isHeading = node.type.name === "heading"
  node.forEach((each) => words.push(!isHeading ? each : isBreak(each) ? schema.text(" ") : schema.text(each.text!.replace(/\n/g, " "), each.marks)))
  // Markdown has no line break at the end, so the first one after the last word goes, with what is behind it.
  const last = words.findLastIndex((each) => !isBreak(each) && (has(each, "code") || /\S/.test(each.text!)))
  const end = words.findIndex((each, at) => at > last && isBreak(each))
  if (end >= 0) words.length = end
  const line = schema.nodes.paragraph!.create(null, Fragment.from(words))
  const first = lineWriter.serialize(schema.topNodeType.create(null, line))
  let made = line.childCount === 0 || isSame(line, first) ? first : writeApart(line)
  if (isHeading) made = made.replace(/(^|\s)(#+\s*)$/, "$1\\$2")
  written.set(node, made)
  return made
}
const writeLine = (state: MarkdownSerializerState, node: Node) => { const line = lineOf(node); if (line !== "") state.text(line, false); state.closeBlock(node) }

type Writes = (typeof MarkdownSerializer.prototype.nodes)[string]
// Right below words, a list that begins so, or with another number than 1, would be read as more words. `write` puts an empty line there.
const beginsEmpty = (list: Node) => list.type.name !== "taskList" && list.firstChild?.firstChild?.childCount === 0
const bullets: Writes = (state, node, parent, index) => {
  const sign = isSecond(parent, index) ? "* " : "- "
  if (sign === "* " || beginsEmpty(node)) state.write()
  state.renderList(node, "  ", () => sign)
}
const writer = new MarkdownSerializer({
  paragraph: writeLine, blockquote: nodes.blockquote!, listItem: nodes.list_item!,
  taskItem: (state, node) => { state.write(`[${node.attrs.checked ? "x" : " "}] `); state.renderContent(node) },
  horizontalRule: (state, node) => { state.write("---"); state.closeBlock(node) },
  heading: (state, node) => { state.write(`${"#".repeat(node.attrs.level)} `); writeLine(state, node) },
  codeBlock: (state, node) => {
    const longest = Math.max(2, ...[...node.textContent.matchAll(/`{3,}/g)].map(([run]) => run.length))
    const fence = "`".repeat(longest + 1)
    state.write(`${fence}${String(node.attrs.language ?? "").replace(/[`\n]/g, "")}\n`)
    state.text(node.textContent, false)
    state.write("\n")
    state.write(fence)
    state.closeBlock(node)
  },
  bulletList: bullets, taskList: bullets,
  orderedList: (state, node, parent, index) => {
    const start = Number(node.attrs.start ?? 1)
    const sign = isSecond(parent, index) ? ")" : "."
    if (sign === ")" || start !== 1 || beginsEmpty(node)) state.write()
    state.renderList(node, " ".repeat(String(start + node.childCount - 1).length + 2), (at) => `${start + at}${sign} `)
  },
}, {})

export const toMarkdown = (doc: Node): string => writer.serialize(doc, { tightLists: true }).replace(/\n+$/, "")
// Of what is copied. A part of one line is only its words, without the sign of the heading, list or quote that it is in, and code is as it is.
export const partToMarkdown = ({ content, openStart, openEnd }: Slice, schema: Schema): string => {
  let part = content
  for (let depth = Math.min(openStart, openEnd); depth > 0 && part.childCount === 1; depth -= 1) {
    const { type, content: inside } = part.firstChild!
    if (type.spec.code) return inside.textBetween(0, inside.size)
    if (type.isTextblock) {
      // Its first spaces begin no line, so they are copied as they are.
      let spaces = ""
      for (const each of inside.content) {
        if (!each.isText || has(each, "code")) break
        const found = /^\s*/.exec(each.text!)![0]
        spaces += found
        if (found !== each.text) break
      }
      return spaces + toMarkdown(schema.topNodeType.create(null, schema.nodes.paragraph!.create(null, inside.cut(spaces.length))))
    }
    part = inside
  }
  return toMarkdown(schema.topNodeType.create(null, content))
}
