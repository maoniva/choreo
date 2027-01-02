// Markdown to html for text that agents write. Every character of theirs is escaped, so no html of theirs
// gets through, and only web addresses become links.
import { addressIn, LINK_TO, MOST_WORDS } from "../../../src/shared.ts";
import { circleOf, NONE, numbersAt, partsOf, spoken, type Numbers } from "./numbers.ts";

export const esc = (text: unknown) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// A picture first, then code, and so on. A picture shows when `pictures` says under which id it is served.
const INLINE = new RegExp([
  String.raw`!\[([^\]\n]{0,${MOST_WORDS}})\]\(${LINK_TO}\)`,
  "`([^`\\n]+)`",
  String.raw`\*\*(\S(?:[^\n]*?\S)?)\*\*`,
  String.raw`\[([^\]\n]{1,${MOST_WORDS}})\]\(${LINK_TO}\)`,
  String.raw`(?<![\w*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])`,
  /(https?:\/\/[^\s<>()\[\]`"]*[^\s<>()\[\]`".,;:!?'*])/.source,
].join("|"), "g");
const isWebAddress = (url: string) => { try { return ["https:", "http:"].includes(new URL(url).protocol); } catch { return false; } };

// `before` is what the reader sees before the text.
const numbered = (text: string, numbers: Numbers, before = "") => partsOf(text, numbers, { before }).map((part) => {
  if (typeof part === "string") return esc(part);
  const has = Object.entries(circleOf(part)).map(([name, value]) => `${name}="${esc(value)}"`).join(" ");
  return `<span class="ticket-number" ${has}><span>${esc(part.label)}</span></span>`;
}).join("");

type Pictures = Record<string, string>;
// `words` is what the reader sees of it, with a space for a picture that is shown, so that a number can start right after it.
type Shown = { html: string; words: string };
const shownPicture = (alt: string, source: string, links: boolean, pictures: Pictures, numbers: Numbers): Shown => {
  const id = Object.hasOwn(pictures, source) ? pictures[source]! : null;
  const name = source.split(/[/\\]/).at(-1)!;
  if (id && /^[0-9a-f]{32}$/.test(id)) return { words: " ", html: `<a data-picture="${id}" data-name="${esc(name)}" data-caption="${esc(alt)}" href="/media/${id}" target="_blank" rel="noopener"><img src="/media/${id}" alt="${esc(alt ? spoken(alt, numbers) : name)}"></a>` };
  const isLink = links && isWebAddress(source);
  const words = alt || (isLink ? source : name);
  const inner = alt ? numbered(alt, numbersAt(source, numbers)) : esc(words);
  return { words, html: isLink ? `<a class="link" href="${esc(source)}" target="_blank" rel="noopener">${inner}</a>` : inner };
};
const inline = (text: string, links: boolean, pictures: Pictures, numbers: Numbers, before = ""): Shown => {
  let out = "";
  let seen = before;
  let at = 0;
  for (const found of text.matchAll(INLINE)) {
    const [whole, alt, source, code, bold, label, url, italic, bare] = [...found] as [string, ...(string | undefined)[]];
    out += numbered(text.slice(at, found.index), numbers, seen);
    seen += text.slice(at, found.index);
    at = found.index + whole.length;
    const within = (words: string, links: boolean, numbers: Numbers) => inline(words, links, pictures, numbers, seen);
    let shown: Shown;
    if (source !== undefined) { shown = shownPicture(alt!, addressIn(source), links, pictures, numbers); out += shown.html; }
    else if (code !== undefined) { shown = { html: esc(code), words: code }; out += `<code>${shown.html}</code>`; }
    else if (bold !== undefined) { shown = within(bold, links, numbers); out += `<strong>${shown.html}</strong>`; }
    else if (italic !== undefined) { shown = within(italic, links, numbers); out += `<em>${shown.html}</em>`; }
    else {
      const to = url === undefined ? bare! : addressIn(url);
      shown = bare === undefined ? within(label!, false, numbersAt(to, numbers)) : { html: esc(bare), words: bare };
      const inner = shown.html;
      if (links && isWebAddress(to)) out += `<a class="link" href="${esc(to)}" target="_blank" rel="noopener">${inner}</a>`;
      // A file on the computer of the one who wrote it.
      else if (/^(\/(?!\/)|file:\/\/\/)/.test(to)) out += `<span title="${esc(to)}">${inner}</span>`;
      else if (links) { shown = { html: esc(whole), words: whole }; out += shown.html; }
      else out += inner;
    }
    seen += shown.words;
  }
  return { html: out + numbered(text.slice(at), numbers, seen), words: seen.slice(before.length) + text.slice(at) };
};

const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll("\\|", "|"));
const depthOf = (line: string) => /^\s*/.exec(line)![0].replace(/\t/g, "    ").length;

export const markdown = (source: string, pictures: Pictures = {}, numbers: Numbers = NONE) => {
  const lines = String(source ?? "").replace(/\r\n?/g, "\n").replace(/^<!--[^]*?-->$/gm, "").split("\n");
  const say = (text: string) => inline(text, true, pictures, numbers).html;
  let at = 0;

  const list = (): string => {
    const mark = ITEM.exec(lines[at]!)![2]!;
    const depth = depthOf(lines[at]!);
    const tag = /\d/.test(mark) ? "ol" : "ul";
    const start = tag === "ol" && parseInt(mark, 10) !== 1 ? ` start="${parseInt(mark, 10)}"` : "";
    let items = "";
    while (at < lines.length) {
      const item = ITEM.exec(lines[at]!);
      if (!item || depthOf(lines[at]!) !== depth || /\d/.test(item[2]!) !== (tag === "ol")) break;
      const task = /^\[([ xX])\]\s+(.*)$/.exec(item[3]!);
      let body = task ? `${task[1] === " " ? "☐" : "☑"} ${say(task[2]!)}` : say(item[3]!);
      at += 1;
      while (at < lines.length) {
        const next = lines[at]!;
        if (ITEM.test(next)) { if (depthOf(next) <= depth) break; body += list(); }
        else if (next.trim() !== "" && depthOf(next) > depth) { body += ` ${say(next.trim())}`; at += 1; }
        else if (next.trim() === "" && ITEM.test(lines[at + 1] ?? "") && depthOf(lines[at + 1]!) >= depth) at += 1;
        else break;
      }
      items += `<li>${body}</li>`;
    }
    return `<${tag}${start}>${items}</${tag}>`;
  };

  let out = "";
  while (at < lines.length) {
    const line = lines[at]!;
    const fence = /^\s*(```+|~~~+)/.exec(line);
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (line.trim() === "") at += 1;
    else if (fence) {
      const code: string[] = [];
      for (at += 1; at < lines.length && !lines[at]!.trim().startsWith(fence[1]!); at += 1) code.push(lines[at]!);
      at += 1;
      out += `<pre><code>${esc(code.join("\n"))}</code></pre>`;
    } else if (heading) { const level = heading[1]!.length <= 2 ? 4 : 5; out += `<h${level}>${say(heading[2]!)}</h${level}>`; at += 1; }
    else if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { out += "<hr>"; at += 1; }
    else if (ITEM.test(line)) out += list();
    else if (line.includes("|") && TABLE_RULE.test(lines[at + 1] ?? "")) {
      const row = (text: string, tag: string) => `<tr>${cells(text).map((cell) => `<${tag}>${say(cell)}</${tag}>`).join("")}</tr>`;
      out += `<div><table><thead>${row(line, "th")}</thead><tbody>`;
      for (at += 2; at < lines.length && lines[at]!.includes("|"); at += 1) out += row(lines[at]!, "td");
      out += "</tbody></table></div>";
    }
    else if (/^\s{0,3}>/.test(line)) {
      const quote: string[] = [];
      for (; at < lines.length && /^\s{0,3}>/.test(lines[at]!); at += 1) quote.push(say(lines[at]!.replace(/^\s{0,3}>\s?/, "")));
      out += `<blockquote>${quote.join("<br>")}</blockquote>`;
    } else {
      const words: string[] = [];
      do { words.push(say(lines[at]!.trim())); at += 1; }
      while (at < lines.length && lines[at]!.trim() !== "" && !ITEM.test(lines[at]!) && !/^\s*(```|~~~|#{1,6}\s|>)/.test(lines[at]!));
      out += `<p>${words.join("<br>")}</p>`;
    }
  }
  return out;
};
