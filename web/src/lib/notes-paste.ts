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

// Code editors put beside a text the same in html, with only its colours. The text then says more, since the signs of Markdown are in it.
// `mode` is what VS Code says of the text: code in some language is no Markdown.
export const isOnlyColoured = (html: string, mode: string): boolean => {
  let language: string | null = null
  try { language = (JSON.parse(mode) as { mode?: string } | null)?.mode ?? null } catch { /* It is from elsewhere. */ }
  if (language !== null) return language === "markdown" || language === "plaintext"
  // As JetBrains' editors do. They do not say the language, so code from there is taken for Markdown too.
  if (/<pre style="background-color:[^"]*font-family:/i.test(html)) return true
  if (/<(?!\/?(?:html|head|body|meta|div|span|br)\b)\/?[a-z]/i.test(html)) return false
  // Bold may be one of the colours, but only in an editor, which has its font or its spaces on what is around it all.
  const outer = /<[^>]*\sstyle="([^"]*)"/i.exec(html)?.[1] ?? ""
  return /font-family:[^;]*(?:mono|menlo|consolas|courier)|white-space:\s*pre\s*(?:;|$)/i.test(outer) || !/font-weight:\s*(?:bold|[6-9]00)|font-style:\s*italic/i.test(html)
}
