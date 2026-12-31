// What the editor of the notes holds, as Markdown and back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { getSchema } from "@tiptap/core";
import { Node } from "@tiptap/pm/model";
import { EXTENSIONS, fromMarkdown, partToMarkdown, toMarkdown } from "../web/src/lib/notes-markdown.ts";

const schema = getSchema(EXTENSIONS);
const again = (text: string) => toMarkdown(fromMarkdown(text, schema));
const doc = (...content: object[]) => Node.fromJSON(schema, { type: "doc", content });
const says = (text: string, ...marks: string[]) => ({ type: "text", text, marks: marks.map((type) => ({ type })) });
const paragraph = (...content: object[]) => ({ type: "paragraph", content });
const kinds = (text: string) => { const found = new Set<string>(); fromMarkdown(text, schema).descendants((node) => { found.add(node.type.name); for (const mark of node.marks) found.add(mark.type.name); }); return [...found].sort().join(" "); };

const KINDS: [string, string, string][] = [
  ["headings", "# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six", "heading text"],
  ["bold and italic", "Some **bold**, some *italic* and some ***both***", "bold italic paragraph text"],
  ["struck out", "Not ~~this~~", "paragraph strike text"],
  ["a list", "- One\n- Two\n  - Inside\n    - Deeper\n- Three", "bulletList listItem paragraph text"],
  ["a numbered list", "1. One\n2. Two\n   1. Inside\n3. Three", "listItem orderedList paragraph text"],
  ["a list that starts later", "9. Nine\n10. Ten", "listItem orderedList paragraph text"],
  ["a checklist", "- [ ] To do\n- [x] Done\n  - [ ] Inside", "paragraph taskItem taskList text"],
  ["an empty item to do", "- [ ] \n- [x] Done", "paragraph taskItem taskList text"],
  ["a list in a checklist", "- [ ] To do\n  - As a list", "bulletList listItem paragraph taskItem taskList text"],
  ["links", "[Choreo](https://example.com/a_(b)?c=d \"Title\") and <https://example.com/x_y_z>", "link paragraph text"],
  ["a formatted link", "[**bold** and `code`](https://example.com)", "bold code link paragraph text"],
  ["a quote", "> Said\n>\n> - with a list", "blockquote bulletList listItem paragraph text"],
  ["code in a line", "Run `npm test` or `` a ` b `` or **`bold`**", "bold code paragraph text"],
  ["a block of code", "```ts\nconst a = \"**\";\n\n  b();\n```", "codeBlock text"],
  ["a block of code with a fence in it", "````md\n```\nx\n```\n````", "codeBlock text"],
  ["code in a list", "- One\n\n  ```\n  code\n    deeper\n  ```\n- Two", "bulletList codeBlock listItem paragraph text"],
  ["a line across", "Above\n\n---\n\nBelow", "horizontalRule paragraph text"],
  ["a break in a line", "One\\\nTwo\nThree", "hardBreak paragraph text"],
  ["a list that starts later in another", "- One\n\n  3. Three", "bulletList listItem orderedList paragraph text"],
  ["two lists after each other", "- One\n\n* Two\n\n- [ ] Three\n\n1. Four\n\n1) Five", "bulletList listItem orderedList paragraph taskItem taskList text"],
];
for (const [name, text, has] of KINDS) test(`${name} comes back the same`, () => { assert.equal(again(text), text); assert.equal(kinds(text), has); });

test("what was typed without meaning any formatting stays plain", () => {
  for (const text of ["x.__init__()", "see __init__.py", "a__b__c", "a___b", "*a* _b_ **c** `d` ~~e~~ [f](g.test)", "# a", "- a", "+ a", "* a", "-", "1. a", "12) a", "> a", "---", "***", "===", "- - -", "```", "~~~", "<b>a</b>", "</b>",
    "&amp; &#42; & b", "a\\b", "[ ] a", "[x]: a.test", "![a](c.png)", "a_b_c", "2 * 3 * 4", "|a|b|", "Hi! [there]"]) {
    for (const made of [doc(paragraph(says(text))), doc(paragraph(says("x"), { type: "hardBreak" }, says(text))), doc(paragraph(says(`x\n${text}`))), doc({ type: "bulletList", content: [{ type: "listItem", content: [paragraph(says(text))] }] })])
      assert.deepEqual(fromMarkdown(toMarkdown(made), schema).toJSON(), made.toJSON(), toMarkdown(made));
  }
  const heading = doc({ type: "heading", attrs: { level: 2 }, content: [says("In C #")] });
  assert.deepEqual(fromMarkdown(toMarkdown(heading), schema).toJSON(), heading.toJSON());
});

test("an address that is no link yet comes back as it was typed, as a link to it", () => {
  for (const address of ["https://example.com/~me", "https://example.com/_a_/b*c*", "https://example.com/?b[]=1&amp;c=2", "https://example.com/a%20b", "https://example.com/ä"]) {
    for (const text of [address, `See ${address}, or not`, `(${address})`, ...["url=", "a|", "~", "→", "_", "`", "ä"].map((before) => before + address)]) {
      const back = fromMarkdown(toMarkdown(doc(paragraph(says(text)))), schema);
      assert.equal(back.textContent, text);
      back.descendants((node) => { for (const mark of node.marks) assert.equal(mark.attrs.href, encodeURI(address).replaceAll("%2520", "%20")); });
      assert.match(JSON.stringify(back.toJSON()), /"link"/);
      assert.equal(toMarkdown(fromMarkdown(toMarkdown(back), schema)), toMarkdown(back));
    }
  }
});

test("an address right after a sign comes back as it was typed, and a line break after it is no part of it", () => {
  for (const text of ["url=https://example.com/_next/a", "url=https://example.com/*", "url=https://example.com/a[1]", "a=https://example.com/_b_&c=(https://example.com/_d_)", "xhttps://example.com/_a_", "9https://example.com/*"]) {
    const back = fromMarkdown(toMarkdown(doc(paragraph(says(text)))), schema);
    assert.equal(back.textContent, text);
    assert.equal(toMarkdown(fromMarkdown(toMarkdown(back), schema)), toMarkdown(back));
  }
  const back = fromMarkdown(toMarkdown(doc(paragraph(says("url=https://example.com/a"), { type: "hardBreak" }, says("next")))), schema).firstChild!;
  assert.deepEqual([back.child(1).text, back.child(1).marks[0]?.attrs.href, back.child(2).type.name, back.child(3).text], ["https://example.com/a", "https://example.com/a", "hardBreak", "next"]);
});

test("spaces at the start of a line stay, and make no code of it", () => {
  for (const text of ["    four spaces", "\ta tab", " one", "    - a", "  # a"]) for (const made of [doc(paragraph(says(text))), doc(paragraph(says(text, "bold"))), doc(paragraph(says("x"), { type: "hardBreak" }, says(text))), doc(paragraph(says(`x  \n${text}`)))]) {
    const back = fromMarkdown(toMarkdown(made), schema);
    assert.equal(back.firstChild!.type.name, "paragraph");
    assert.equal(back.textContent, made.textContent.replace("x  \n", "x\n"), toMarkdown(made));
  }
});

// The kinds of each sign, without what cannot be seen: whether a space is bold.
const marksOf = (node: Node) => { const all: string[] = []; node.descendants((each) => { if (each.isText) for (const sign of each.text!) all.push(sign + (/\s/.test(sign) ? "" : each.marks.map((mark) => mark.type.name).sort().join())); }); return all; };
test("marks right against other text and against each other stay what they are", () => {
  const kinds = [[], ["bold"], ["italic"], ["strike"], ["code"], ["bold", "italic"], ["italic", "strike"], ["bold", "code"]];
  const words = ["b", "b.", "(b)", " b", "b "];
  for (const one of kinds) for (const two of kinds) for (const first of words) for (const second of words) {
    const made = doc(paragraph(says("a"), says(first, ...one), says(second, ...two), says("c")));
    assert.deepEqual(marksOf(fromMarkdown(toMarkdown(made), schema)), marksOf(made), toMarkdown(made));
  }
  assert.equal(toMarkdown(doc(paragraph(says("a "), says("b", "bold"), says(" c")))), "a **b** c"); // Nothing is added where it is not needed.
  const code = doc(paragraph(says(" a ", "code")));
  assert.equal(fromMarkdown(toMarkdown(code), schema).textContent, " a ");
});

test("a part of one line is copied without the sign of its block, and more than that with them", () => {
  const all = fromMarkdown("## Buy milk\n\n- [ ] milk\n- [ ] **oat** milk\n\n> milk\n\n```\nmilk * 2\n```", schema);
  const parts: string[] = [];
  all.descendants((node, at) => { if (node.isTextblock) { const from = at + 1 + node.textContent.lastIndexOf("milk"); parts.push(partToMarkdown(all.slice(from, from + 4, true), schema)); } });
  assert.deepEqual(parts, ["milk", "milk", "milk", "milk", "milk"]);
  assert.equal(partToMarkdown(all.slice(0, all.content.size, true), schema), toMarkdown(all));
  const list = all.child(1);
  const start = all.firstChild!.nodeSize;
  assert.equal(partToMarkdown(all.slice(start + 3, start + list.nodeSize - 3, true), schema), "- [ ] milk\n- [ ] **oat** milk");
});

test("line breaks at the end of a line leave nothing behind", () => {
  const lineBreak = { type: "hardBreak" };
  for (const kind of [{ type: "paragraph" }, { type: "heading", attrs: { level: 2 } }]) for (const end of [[lineBreak], [lineBreak, lineBreak], [lineBreak, says(" "), lineBreak]])
    for (const words of [[says("x")], [says("a"), says("b.", "bold"), says("c", "italic")]]) assert.equal(fromMarkdown(toMarkdown(doc({ ...kind, content: [...words, ...end] })), schema).textContent.trimEnd(), words.map((each) => each.text).join(""));
  assert.equal(toMarkdown(doc(paragraph(says("x"), lineBreak, lineBreak))), "x");
  assert.equal(toMarkdown(doc(paragraph(says("x"), lineBreak, lineBreak, says("y")))), "x\\\n\\\ny");
});

test("spaces in code at the end of a line stay", () => {
  for (const code of [" ", "  ", "a "]) for (const end of [[], [{ type: "hardBreak" }], [says(" "), { type: "hardBreak" }]]) {
    const back = fromMarkdown(toMarkdown(doc(paragraph(says("Split on "), says(code, "code"), ...end))), schema).firstChild!;
    assert.deepEqual([back.child(1).text, back.child(1).marks[0]?.type.name], [code, "code"]);
  }
});

test("a part of a line that ends with a space is copied with that space", () => {
  for (const text of ["Buy oat milk", "Buy **oat** milk", "Buy `oat` milk", "Buy [oat](https://example.com) milk"]) {
    const all = fromMarkdown(text, schema);
    assert.equal(partToMarkdown(all.slice(5, 9, true), schema), text.slice(4, -4));
  }
});

test("a part of a line that begins with a space is copied with that space", () => {
  for (const [text, copied] of [["Buy oat milk", " oat"], ["Buy** oat** milk", " oat"], ["Buy ** oat** milk", " oat"]] as const) {
    const all = fromMarkdown(text, schema);
    const from = 1 + all.textContent.indexOf(" oat");
    assert.equal(partToMarkdown(all.slice(from, from + 4, true), schema), copied);
  }
  const bold = doc(paragraph(says("Buy"), says(" oat", "bold")));
  assert.equal(partToMarkdown(bold.slice(4, 8, true), schema), " **oat**");
  assert.equal(partToMarkdown(doc(paragraph(says("Buy "), says(" oat", "bold"))).slice(4, 9, true), schema), "  **oat**");
});

test("bold beside other signs stays bold", () => {
  for (const content of [[says("Note:", "bold"), says(" text")], [says("Note:", "bold"), says("text")], [says("a"), says("(b)", "italic"), says("c")], [says("a "), says(" b ", "bold"), says("c")]]) {
    const back = fromMarkdown(toMarkdown(doc(paragraph(...content))), schema);
    const marked = (node: Node) => { let text = ""; node.descendants((each) => { if (each.marks.length > 0) text += each.text; }); return text.trim(); };
    assert.equal(marked(back), marked(doc(paragraph(...content))), toMarkdown(doc(paragraph(...content))));
    assert.equal(back.textContent, doc(paragraph(...content)).textContent);
  }
});

test("Markdown brings in no html, no picture, and no link but to the web or a mail address", () => {
  const texts = ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "![a](https://remote.test/a.png)", "[a](javascript:alert(1))", "[a](data:text/html,x)", "[a](/api/state)", "[a](file:///etc/passwd)"];
  for (const text of texts) {
    const made = fromMarkdown(text, schema);
    made.descendants((node) => { for (const mark of node.marks) assert.match(mark.attrs.href, /^https:/); });
    assert.deepEqual(fromMarkdown(toMarkdown(made), schema).toJSON(), made.toJSON(), text);
  }
  assert.match(fromMarkdown(texts[2]!, schema).textContent, /a/);
  assert.equal(fromMarkdown(texts[3]!, schema).textContent, texts[3]); // Nothing of it is lost.
  assert.match(kinds("[a](mailto:a@example.com)"), /link/);
  assert.match(kinds("See https://example.com/a for more"), /link/);
  assert.doesNotMatch(kinds("See README.md and example.com"), /link/);
});

test("what the editor has no kind for stays as text", () => {
  const table = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  assert.equal(fromMarkdown(table, schema).textContent, table);
  assert.equal(again(again(table)), again(table));
});

test("a list with both kinds of item becomes two", () => {
  assert.equal(kinds("- [ ] a\n- b"), "bulletList listItem paragraph taskItem taskList text");
  assert.equal(again("- [ ] a\n- b"), "- [ ] a\n\n* b");
});

test("nothing is an empty document", () => { assert.equal(again(""), ""); assert.equal(fromMarkdown("", schema).childCount, 1); });
