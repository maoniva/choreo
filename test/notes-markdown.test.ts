// What the editor of the notes holds, as Markdown and back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { getSchema } from "@tiptap/core";
import { Node } from "@tiptap/pm/model";
import { EXTENSIONS, fromMarkdown, toMarkdown } from "../web/src/lib/notes-markdown.ts";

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
  for (const text of ["*a* _b_ **c** `d` ~~e~~ [f](g.test)", "# a", "- a", "+ a", "* a", "-", "1. a", "12) a", "> a", "---", "***", "===", "- - -", "```", "~~~", "<b>a</b>", "</b>",
    "&amp; &#42; & b", "a\\b", "[ ] a", "[x]: a.test", "![a](c.png)", "a_b_c", "2 * 3 * 4", "|a|b|", "Hi! [there]"]) {
    for (const made of [doc(paragraph(says(text))), doc(paragraph(says("x"), { type: "hardBreak" }, says(text))), doc(paragraph(says(`x\n${text}`))), doc({ type: "bulletList", content: [{ type: "listItem", content: [paragraph(says(text))] }] })])
      assert.deepEqual(fromMarkdown(toMarkdown(made), schema).toJSON(), made.toJSON(), toMarkdown(made));
  }
  const heading = doc({ type: "heading", attrs: { level: 2 }, content: [says("In C #")] });
  assert.deepEqual(fromMarkdown(toMarkdown(heading), schema).toJSON(), heading.toJSON());
});

test("bold beside other signs stays bold", () => {
  for (const content of [[says("Note:", "bold"), says(" text")], [says("Note:", "bold"), says("text")], [says("a"), says("(b)", "italic"), says("c")], [says("a "), says(" b ", "bold"), says("c")]]) {
    const back = fromMarkdown(toMarkdown(doc(paragraph(...content))), schema);
    const marked = (node: Node) => { let text = ""; node.descendants((each) => { if (each.marks.length > 0) text += each.text; }); return text.trim(); };
    assert.equal(marked(back), marked(doc(paragraph(...content))), toMarkdown(doc(paragraph(...content))));
    // Markdown has no way to end bold between a sign and a letter, so a space comes in there.
    assert.equal(back.textContent.replaceAll(" ", ""), doc(paragraph(...content)).textContent.replaceAll(" ", ""));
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
