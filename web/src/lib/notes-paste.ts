// Makes ready what is pasted as html, before the editor takes from it what the notes can hold. The page's security policy keeps every style out,
// also those of a page that is only read, so what a style says of bold and italic, as in Google Docs, is put in tags.
export const withoutStyles = (html: string): string => {
  const renamed = html.replace(/<style\b[^]*?(?:<\/style\s*>|$)/gi, "").replace(/<[a-z][^>]*>/gi, (tag) => tag.replace(/\sstyle\s*=/gi, " data-style="))
  const { body } = new DOMParser().parseFromString(renamed, "text/html")
  for (const each of body.querySelectorAll<HTMLElement>("[data-style]")) {
    const style = each.dataset.style!.toLowerCase()
    const weight = /font-weight:\s*(\w+)/.exec(style)?.[1]
    delete each.dataset.style
    const wrap = (tag: string) => { const made = document.createElement(tag); made.append(...each.childNodes); each.append(made) }
    if (/^(b|strong)$/i.test(each.tagName)) { if (weight === "normal" || Number(weight) <= 400) each.replaceWith(...each.childNodes) }
    else if (/^(span|p|li|div)$/i.test(each.tagName)) {
      if (/^bold/.test(weight ?? "") || Number(weight) >= 600) wrap("strong")
      if (/font-style:\s*italic/.test(style)) wrap("em")
    }
  }
  return body.innerHTML
}
