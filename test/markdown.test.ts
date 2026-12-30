import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-ignore: a page script without types
import { markdown } from "../public/markdown.js";

test("headings, lists, bold, code and links", () => {
  assert.equal(markdown("## What's new\nA **bold** `x<y>` word\n\n- one\n  - inner\n- two\n\n1. first"),
    "<h4>What&#39;s new</h4><p>A <strong>bold</strong> <code>x&#60;y&#62;</code> word</p><ul><li>one<ul><li>inner</li></ul></li><li>two</li></ul><ol><li>first</li></ol>");
  assert.equal(markdown("[a **b**](https://x.test/a_(b)?c=1&d=2)"), '<p><a class="link" href="https://x.test/a_(b)?c=1&#38;d=2" target="_blank" rel="noopener">a <strong>b</strong></a></p>');
  assert.equal(markdown("See https://x.test/a."), '<p>See <a class="link" href="https://x.test/a" target="_blank" rel="noopener">https://x.test/a</a>.</p>');
  assert.equal(markdown("```js\n<b>*x*\n```"), "<pre><code>&#60;b&#62;*x*</code></pre>");
});

test("no html or script of the writer's gets through", () => {
  for (const text of ['<img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '[x](data:text/html,1)', '[x](https://a.test/"onclick="alert(1))', '**<script>**', '```\n</code><script>\n```', '[<b>](https://a.test)', 'https://a.test/"><script>'])
    assert.doesNotMatch(markdown(text), /<(img|script|b)\b|href="(?!https:\/\/a\.test)|"\s*onclick/i, text);
});

test("a replaced build's links show as words", () => {
  assert.equal(markdown("[Install](https://x.test) or https://y.test", { links: false }), "<p>Install or https://y.test</p>");
});

test("plain and odd text neither hangs nor gets lost", () => {
  assert.equal(markdown("2 * 3 * 4 and snake_case_name"), "<p>2 * 3 * 4 and snake_case_name</p>");
  const start = performance.now();
  for (const text of ["*".repeat(20000), "[".repeat(20000), "- ".repeat(9000), "**a".repeat(6000), "`".repeat(20000), "  - x\n- y\n    - z\n".repeat(900)]) markdown(text);
  assert.ok(performance.now() - start < 3000);
});
