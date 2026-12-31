import type { Page } from "@playwright/test";
import { expect, test } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const box = (page: Page) => page.getByRole("textbox", { name: "Notes" });
const status = (page: Page) => page.getByRole("status").filter({ hasText: /[Ss]av/ });
type Projects = { add: (project: { workspace: string; title: string }) => { id: string }; notes: (id: string) => { text: string; version: number } | null; saveNotes: (id: string, text: string, from: number) => unknown };
type Choreo = { url: string; store: { projects: Projects } };
const kept = ({ store }: Choreo, id: string) => store.projects.notes(id)!.text;
const open = async (page: Page, choreo: Choreo, text = "") => {
  const { id } = choreo.store.projects.add({ workspace: "choreo", title: "An idea" });
  if (text) choreo.store.projects.saveNotes(id, text, 0);
  await page.goto(`${choreo.url}/#/${id}/notes`);
  await expect(box(page)).toBeVisible();
  return id;
};
const savedAs = (choreo: Choreo, id: string, text: string) => expect.poll(() => kept(choreo, id)).toBe(text);
const paste = (page: Page, given: Record<string, string>) => box(page).evaluate((element, given) => {
  const data = new DataTransfer();
  for (const [type, text] of Object.entries(given)) data.setData(type, text);
  element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}, given);
const copied = (page: Page) => box(page).evaluate((element) => {
  const data = new DataTransfer();
  element.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
  return data.getData("text/plain");
});
// Without a console error, which a request that really fails would leave and no test may have.
const cut = (page: Page) => page.evaluate(() => {
  const real = window.fetch;
  window.fetch = async (...asked) => { if (String(asked[0]).includes("/api/notes")) throw new TypeError("cut"); return real(...asked); };
  Object.assign(window, { mend: () => { window.fetch = real; dispatchEvent(new Event("online")); } });
});
const mend = (page: Page) => page.evaluate(() => (window as unknown as { mend: () => void }).mend());

const ALL = `# Plan

Some **bold**, *italic*, ~~struck~~ and \`code\` with [a link](https://example.com/a)

- One
- Two
  - Inside

1. First
2. Second

- [ ] To do
- [x] Done

> Said

\`\`\`ts
const a = 1;
\`\`\`

---

End`;

test("Markdown's own signs format as they are typed, and all of it comes back after a reload", async ({ page, choreo }) => {
  const id = await open(page, choreo);
  await box(page).click();
  const type = async (...lines: string[]) => { for (const line of lines) { await page.keyboard.type(line); await page.keyboard.press("Enter"); } };
  await type("# Plan", "Some **bold**, *italic*, ~~struck~~ and `code` with [a link](https://example.com/a)", "- One", "Two");
  await page.keyboard.press("Tab");
  await type("Inside", "", "", "1. First", "Second", "", "- [ ] To do");
  await type("[x] Done", "", "> Said", "", "```ts");
  await page.keyboard.type("const a = 1;");
  await page.keyboard.press("ArrowDown"); // Out of the block.
  await page.keyboard.type("---");
  await page.keyboard.type("End");
  await savedAs(choreo, id, ALL);
  await expect(status(page)).toHaveText("Saved");
  const html = () => box(page).evaluate((element) => element.innerHTML.replace(/<p><br[^>]*><\/p>/g, ""));
  const before = (await box(page).innerText()).trimEnd(); // The empty lines at the end are not kept.
  await page.reload();
  await expect(box(page).getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
  expect((await box(page).innerText()).trimEnd()).toBe(before);
  const made = await html();
  for (const part of ["<strong>bold</strong>", "<em>italic</em>", "<s>struck</s>", "<code>code</code>", "<blockquote>", "<hr", "<pre>", "<ol"]) expect(made).toContain(part);
  await expect(box(page).getByRole("link", { name: "a link" })).toHaveAttribute("href", "https://example.com/a");
  await expect(box(page).getByRole("checkbox")).toHaveCount(2);
  await expect(box(page).getByRole("checkbox").nth(1)).toBeChecked();
  expect(kept(choreo, id)).toBe(ALL);
});

test("each button formats, a box is ticked, and a link is made and taken away", async ({ page, choreo }) => {
  const id = await open(page, choreo, "Words");
  const press = (name: string) => page.getByRole("toolbar").getByRole("button", { name, exact: true }).click();
  await box(page).getByText("Words").dblclick();
  for (const [name, tag] of [["Heading", "h2"], ["Bold", "strong"], ["Italic", "em"], ["List", "ul"], ["Numbered list", "ol"], ["Quote", "blockquote"], ["Code", "code"]] as const) {
    const button = page.getByRole("toolbar").getByRole("button", { name, exact: true });
    const made = box(page).locator(tag).filter({ hasText: "Words" });
    await button.click();
    await expect(made).toBeVisible();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await button.click();
    await expect(made).toHaveCount(0);
    await expect(button).toHaveAttribute("aria-pressed", "false");
  }
  await press("Link");
  await page.getByRole("textbox", { name: "Address of the link" }).fill("example.com");
  await page.keyboard.press("Enter");
  await savedAs(choreo, id, "[Words](https://example.com)");
  await press("Link");
  await page.getByRole("textbox", { name: "Address of the link" }).fill("");
  await page.keyboard.press("Enter");
  await savedAs(choreo, id, "Words");
  await press("Checklist");
  await savedAs(choreo, id, "- [ ] Words");
  await box(page).getByRole("checkbox").check();
  await savedAs(choreo, id, "- [x] Words");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("copying gives Markdown as plain text, and pasted Markdown is formatted", async ({ page, choreo }) => {
  const id = await open(page, choreo);
  await box(page).click();
  await paste(page, { "text/plain": ALL });
  await expect(box(page).getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
  await savedAs(choreo, id, ALL);
  await box(page).evaluate((element) => getSelection()!.selectAllChildren(element));
  expect(await copied(page)).toBe(ALL);
  await box(page).getByText("bold", { exact: true }).dblclick();
  expect((await copied(page)).trim()).toBe("**bold**");
  await box(page).getByText("const a = 1;").click({ clickCount: 3 });
  expect((await copied(page)).trim()).toBe("const a = 1;");
});

test("Markdown copied in a code editor is formatted, though its colours come along as html", async ({ page, choreo }) => {
  const text = "# Plan\n\n- One\n- **Two**";
  const lines = text.split("\n").map((line) => (line ? `<div><span style="color: #569cd6;font-weight: bold;">${line}</span></div>` : "<br>")).join("");
  const html = `<meta charset='utf-8'><div style="color: #d4d4d4;background-color: #1e1e1e;font-family: Menlo;white-space: pre;">${lines}</div>`;
  const id = await open(page, choreo);
  await box(page).click();
  await paste(page, { "text/plain": text, "text/html": html });
  await savedAs(choreo, id, text);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await paste(page, { "text/plain": "# x = 1", "text/html": html.replace(lines, "<div><span># x = 1</span></div>"), "vscode-editor-data": '{"mode":"python"}' });
  await savedAs(choreo, id, `${text}\n\n\`\`\`python\n# x = 1\n\`\`\``); // Code is no heading.
  await page.keyboard.press("ArrowDown");
  await paste(page, { "text/plain": "## More", "text/html": html.replace(lines, "<div><span>## More</span></div>"), "vscode-editor-data": '{"mode":"markdown"}' });
  await savedAs(choreo, id, `${text}\n\n\`\`\`python\n# x = 1\n\`\`\`\n\n## More`);
});

test("a word is copied without the sign of its block", async ({ page, choreo }) => {
  await open(page, choreo, "## milk\n\n- [ ] milk\n\n> milk");
  for (const tag of ["h2", "li p", "blockquote"]) {
    await box(page).locator(tag).getByText("milk").dblclick();
    await expect.poll(() => copied(page)).toBe("milk");
  }
});

test("an address typed at the end is the same after a reload", async ({ page, choreo }) => {
  const id = await open(page, choreo);
  await box(page).click();
  await page.keyboard.type("https://example.com/~me/_a_");
  await savedAs(choreo, id, "<https://example.com/~me/_a_>");
  await page.reload();
  await expect(box(page).getByRole("link", { name: "https://example.com/~me/_a_" })).toHaveAttribute("href", "https://example.com/~me/_a_");
});

test("what is typed while a slow save is on its way is saved as the page is left", async ({ page, choreo }) => {
  const id = await open(page, choreo);
  let saves = 0;
  await page.route("**/api/notes/save", async (route) => { saves += 1; if (saves === 1) await new Promise((done) => setTimeout(done, 600)); await route.continue().catch(() => {}); });
  await box(page).click();
  await page.keyboard.type("One");
  await expect.poll(() => saves).toBe(1);
  await page.keyboard.type(" two");
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")));
  await expect.poll(() => saves, { timeout: 500 }).toBe(2);
  await savedAs(choreo, id, "One two");
  await expect(status(page)).toHaveText("Saved");
});

test("pasted html brings in no script, style or remote picture", async ({ page, choreo }) => {
  const asked: string[] = [];
  page.on("request", (request) => { if (!request.url().startsWith(choreo.url)) asked.push(request.url()); });
  const id = await open(page, choreo);
  await box(page).click();
  await paste(page, { "text/plain": "x", "text/html": `<style>p{color:red}</style><p style="color:red" class="x" onclick="window.ran=1">Words <b>bold</b> <a href="https://example.com" onclick="window.ran=1">good</a> <a href="javascript:window.ran=1">bad</a></p>
    <script>window.ran=1</script><img src="https://remote.test/a.png" onerror="window.ran=1"><svg onload="window.ran=1"></svg><iframe src="https://remote.test/"></iframe><video src="https://remote.test/v.mp4"></video><ul><li>One</li></ul>` });
  await expect(box(page).getByText("bold")).toBeVisible();
  await savedAs(choreo, id, "Words **bold** [good](https://example.com) bad\n\n- One");
  await expect(box(page).locator("script, style, [style]:not([style='']), [onclick], iframe, svg, video, img:not(.ProseMirror-separator)")).toHaveCount(0);
  expect(await page.evaluate(() => "ran" in window)).toBe(false);
  expect(asked).toEqual([]);
});

test("bold and italic of a page that has them as styles, such as Google Docs, are kept", async ({ page, choreo }) => {
  const id = await open(page, choreo);
  await box(page).click();
  await paste(page, { "text/html": `<meta charset="utf-8"><b style="font-weight:normal;" id="docs"><p style="margin:0"><span style="font-weight:400">Plain </span><span style="font-weight:700">bold</span><span style="font-style:italic"> italic</span></p></b>` });
  await savedAs(choreo, id, "Plain **bold** *italic*");
});

test("bold that is only in the styles of spans is kept, and line breaks at the end leave no sign", async ({ page, choreo }) => {
  const id = await open(page, choreo);
  await box(page).click();
  await paste(page, { "text/plain": "Bold rest", "text/html": `<span style="font-weight: 700">Bold</span><span> rest</span>` });
  await savedAs(choreo, id, "**Bold** rest");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("x");
  await savedAs(choreo, id, "**Bold** rest\\\n\\\nx");
  await page.keyboard.press("Backspace");
  await savedAs(choreo, id, "**Bold** rest");
});

test("notes are saved as the page or the tab is left", async ({ page, choreo }) => {
  const id = await open(page, choreo);
  await box(page).click();
  await page.keyboard.type("Quick");
  await page.goto("about:blank");
  await savedAs(choreo, id, "Quick");
  await page.goto(`${choreo.url}/#/${id}/notes`);
  await box(page).getByText("Quick").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" too");
  await page.getByRole("tab", { name: "Thread" }).click();
  await savedAs(choreo, id, "Quick too");
  await page.getByRole("tab", { name: "Notes" }).click();
  await expect(box(page)).toHaveText("Quick too");
});

test("without a connection the text stays, the page says so, and it is saved once there is one", async ({ page, choreo }) => {
  const id = await open(page, choreo);
  await cut(page);
  await box(page).click();
  await page.keyboard.type("Offline");
  await expect(status(page)).toHaveText("Not saved yet");
  await expect(page.getByRole("alert")).toHaveText("Choreo is out of reach. What you write is kept on this device and saved once it can be.");
  await mend(page);
  await savedAs(choreo, id, "Offline");
  await expect(status(page)).toHaveText("Saved");
  await expect(page.getByRole("alert")).toHaveCount(0);

  await cut(page);
  await page.keyboard.type(" again");
  await expect(status(page)).toHaveText("Not saved yet");
  expect(kept(choreo, id)).toBe("Offline");
  await page.goto("about:blank");
  await page.goto(`${choreo.url}/`); // Also while its notes are not open.
  await savedAs(choreo, id, "Offline again");
});

test("another device's notes show here, and when both wrote, both are there", async ({ page, choreo }) => {
  const id = await open(page, choreo, "First\n\nLast");
  await box(page).getByText("Last").click();
  await page.keyboard.press("End");
  choreo.store.projects.saveNotes(id, "First from the phone\n\nLast", 1);
  await expect(box(page).getByText("First from the phone")).toBeVisible();
  await page.keyboard.type("!"); // The cursor is where it was.
  await savedAs(choreo, id, "First from the phone\n\nLast!");
  await expect(status(page)).toHaveText("Saved");

  await cut(page);
  await page.keyboard.type(" Mine");
  await expect(status(page)).toHaveText("Not saved yet");
  choreo.store.projects.saveNotes(id, "Theirs", 3);
  await mend(page);
  const both = "Theirs\n\nFirst from the phone\n\nLast! Mine";
  await savedAs(choreo, id, both);
  await expect(status(page)).toHaveText("Saved");
  await expect(box(page)).toContainText("Theirs");
  await expect(box(page)).toContainText("Last! Mine");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("with little room left by a keyboard, what is typed at the end stays in view", async ({ page, choreo }) => {
  await open(page, choreo, Array.from({ length: 60 }, (_, at) => `Line ${at + 1}`).join("\n\n"));
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width, height: Math.round(height * 0.55) });
  await box(page).getByText("Line 60").click();
  await page.keyboard.press("End");
  for (let line = 0; line < 8; line += 1) { await page.keyboard.press("Enter"); await page.keyboard.type(`More ${line}`); }
  await expect(box(page).getByText("More 7")).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("toolbar")).toBeInViewport();
  if (isPhone(page)) {
    for (const button of await page.getByRole("toolbar").getByRole("button").all()) { await button.scrollIntoViewIfNeeded(); await expect(button).toBeInViewport({ ratio: 0.9 }); }
  }
});

test("in the iPhone app, what is being written stays above its keyboard", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "only a phone has one");
  await page.addInitScript(() => { window.choreoApp = { platform: "ios", build: 1, keyboard: true }; });
  await open(page, choreo, Array.from({ length: 60 }, (_, at) => `Line ${at + 1}`).join("\n\n"));
  await box(page).getByText("Line 60").click();
  await page.keyboard.press("End");
  const keyboard = Math.round(page.viewportSize()!.height * 0.4);
  await page.evaluate((height) => dispatchEvent(new CustomEvent("keyboard", { detail: { height, ms: 0 } })), keyboard);
  const isAbove = (text: string) => expect.poll(async () => { const at = (await box(page).getByText(text).boundingBox())!; return at.y > 0 && at.y + at.height <= page.viewportSize()!.height - keyboard; }).toBe(true);
  await isAbove("Line 60");
  await page.keyboard.press("Enter");
  await page.keyboard.type("One more");
  await isAbove("One more");
});
