import type { Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { addQuestion, addRun, checkPost, expect, group, PIXEL, test } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const panel = (page: Page, name: string) => page.locator(`[data-scrolls][data-panel=${name.toLowerCase()}]`);
const notes = (page: Page) => page.getByRole("textbox", { name: "Notes" });
const isUp = (page: Page, name: string) => expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
// Where the reader is after a shortcut: the tab shows and has the focus.
const isIn = async (page: Page, name: string) => {
  await isUp(page, name);
  await expect(panel(page, name)).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest<HTMLElement>("[data-panel]")?.dataset.panel)).toBe(name.toLowerCase());
};
const TWO = { version: 1, root: { type: "split", id: "s", orientation: "horizontal", children: [group("left", "chat", "thread", "notes"), group("right", "tickets", "timeline", "artifacts")] } };
const open = async (page: Page, url: string) => {
  await page.addInitScript((kept) => { if (!localStorage.getItem("layout")) localStorage.setItem("layout", kept); }, JSON.stringify(TWO));
  await page.goto(url);
  await expect(page.getByRole("tablist")).toHaveCount(2);
  await tab(page, "Chat").click();
  await isIn(page, "Chat");
};
// A key as a keyboard has it on which it writes something else. Says whether the page took it from the browser.
type Key = { key: string; code: string; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean };
const pressed = (page: Page, init: Key) => page.evaluate((each) => !document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...each })), init);

test.beforeEach(({ page }) => { test.skip(page.viewportSize()!.width < 768, "a phone has no dock"); });

test("Cmd or Ctrl with ] and [ goes through the tabs of all panels, and around at the end", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  for (const name of ["Thread", "Notes", "Tickets", "Timeline", "Artifacts", "Chat"]) { await page.keyboard.press("Control+BracketRight"); await isIn(page, name); }
  for (const name of ["Artifacts", "Timeline", "Tickets", "Notes", "Thread", "Chat"]) { await page.keyboard.press("Meta+BracketLeft"); await isIn(page, name); }
  await expect(page.getByRole("textbox", { name: /message/i }).first()).toBeFocused();
});

test("with Shift they stay in one panel", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  for (const name of ["Thread", "Notes", "Chat"]) { await page.keyboard.press("Control+Shift+BracketRight"); await isIn(page, name); }
  await page.keyboard.press("Meta+Shift+BracketLeft");
  await isIn(page, "Notes");
  await isUp(page, "Tickets");
});

test("keys pressed faster than the address follows lead to the last tab, and it stays", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  await page.evaluate(() => { for (let press = 0; press < 3; press += 1) document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "]", code: "BracketRight", ctrlKey: true, shiftKey: true })); });
  await page.waitForTimeout(300); // The address is told of later.
  await isIn(page, "Chat");
  await expect(page).toHaveURL(/#\/notebook-940$/);
});

test("the browser does not go back with Cmd [, not even while a dialog is open, in which nothing happens", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  expect(await pressed(page, { key: "[", code: "BracketLeft", metaKey: true })).toBe(true);
  await isIn(page, "Artifacts");
  await page.evaluate(() => { location.hash = "#/notebook-940/artifacts?thread=agent-1"; });
  await expect(page.getByRole("dialog")).toBeVisible();
  for (const key of [{ key: "[", code: "BracketLeft", metaKey: true }, { key: "]", code: "BracketRight", metaKey: true }]) expect(await pressed(page, key)).toBe(true);
  await page.keyboard.press("Backquote");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator("[role=tab][aria-selected=true]")).toHaveText([/^Chat/, "Artifacts"]);
  await expect(panel(page, "Chat")).toBeVisible();
});

test("nothing happens while a picture is open", async ({ page, choreo }) => {
  const file = join(choreo.root, "menu.png");
  writeFileSync(file, PIXEL);
  choreo.store.post(checkPost({ key: "pic", workspace: "notebook", spec: "940", kind: "message", title: "The new menu", artifacts: [{ path: file }] }));
  await open(page, `${choreo.url}/${SPEC}`);
  await page.locator("a[data-picture]").first().click();
  await expect(page.locator(".pswp")).toBeVisible();
  await page.keyboard.press("Control+BracketRight");
  await page.keyboard.press("Backquote");
  await isUp(page, "Chat");
  await expect(panel(page, "Tickets")).toBeVisible();
});

test("they work while the details of the usage are open, by hover and after a press", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  const ring = page.getByRole("button", { name: /^Claude usage/ });
  const details = page.getByRole("dialog", { name: "What is left of Claude's week" });
  await tab(page, "Tickets").click();
  await isIn(page, "Tickets");
  await ring.hover();
  await expect(details).toBeVisible();
  await page.keyboard.press("Backquote");
  await expect(panel(page, "Chat")).toBeHidden();
  await page.keyboard.press("Backquote");
  await expect(panel(page, "Chat")).toBeVisible();
  await page.keyboard.press("Control+BracketRight");
  await isIn(page, "Timeline");
  await expect(details).toBeVisible();
  await ring.click();
  await page.mouse.move(900, 400);
  await page.waitForTimeout(300); // They stay, unlike by hover.
  await expect(details).toBeVisible();
  await page.keyboard.press("Control+BracketRight");
  await isIn(page, "Artifacts");
});

test("` fills the page with the panel in focus and brings the others back", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  await tab(page, "Tickets").click();
  await isIn(page, "Tickets");
  await page.keyboard.press("Backquote");
  await expect(panel(page, "Chat")).toBeHidden();
  expect((await panel(page, "Tickets").boundingBox())!.width).toBeGreaterThan(900);
  await isIn(page, "Tickets");
  await page.keyboard.press("Backquote");
  await expect(panel(page, "Chat")).toBeVisible();
  await isIn(page, "Tickets");
  await page.keyboard.press("Shift+Backquote"); // A ~.
  await expect(panel(page, "Chat")).toBeVisible();
});

test("with a panel that fills the page, going on shows the next one in its place", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  await tab(page, "Artifacts").click();
  await page.keyboard.press("Backquote");
  await expect(panel(page, "Chat")).toBeHidden();
  await page.keyboard.press("Control+BracketRight");
  await isIn(page, "Chat");
  await expect(panel(page, "Artifacts")).toBeHidden();
  await expect(page).toHaveURL(/#\/notebook-940(\/chat)?$/);
  await page.keyboard.press("Control+BracketLeft");
  await isIn(page, "Artifacts");
  await expect(panel(page, "Chat")).toBeHidden();
});

test("` is typed in a message and in the notes", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  const box = panel(page, "Chat").getByRole("textbox");
  await box.last().click();
  await page.keyboard.type("a`b");
  await expect(box.last()).toHaveValue("a`b");
  await tab(page, "Notes").click();
  await notes(page).click();
  await page.keyboard.type("c`d");
  await expect(notes(page)).toHaveText("c`d");
  await expect(panel(page, "Tickets")).toBeVisible();
});

test("` fills the page from an option of a question that takes several answers", async ({ page, choreo }) => {
  addRun(choreo.db, "first", "run-1", "running");
  addQuestion(choreo.db, "first", "q", 2, [{ id: "shown", header: "Shown", question: "Where does it show?", multiSelect: true, options: [{ label: "Phone", description: "On the go" }, { label: "Mac", description: "At the desk" }] }], { run: "run-1" });
  await open(page, `${choreo.url}/${SPEC}`);
  await tab(page, "Thread").click();
  const option = panel(page, "Thread").getByRole("checkbox", { name: /Phone/ });
  await option.focus();
  await page.keyboard.press("Space");
  await expect(option).toBeChecked();
  await page.keyboard.press("Backquote");
  await expect(panel(page, "Tickets")).toBeHidden();
  await expect(option).toBeFocused();
  await page.keyboard.press("Backquote");
  await expect(panel(page, "Tickets")).toBeVisible();
});

test("Cmd ` is left to the system, and Ctrl Tab to the browser", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  await tab(page, "Tickets").click();
  for (const key of [{ key: "`", code: "Backquote", metaKey: true }, { key: "`", code: "Backquote", ctrlKey: true }, { key: "~", code: "Backquote", metaKey: true, shiftKey: true }, { key: "Tab", code: "Tab", ctrlKey: true }]) expect(await pressed(page, key)).toBe(false);
  await isIn(page, "Tickets");
  await expect(panel(page, "Chat")).toBeVisible();
});

test("in the Mac app Ctrl Tab and Ctrl Shift Tab go through the tabs of one panel", async ({ page, choreo }) => {
  await page.addInitScript(() => { window.choreoApp = { platform: "macos", build: 1 }; });
  await open(page, `${choreo.url}/${SPEC}`);
  for (const name of ["Thread", "Notes", "Chat"]) { expect(await pressed(page, { key: "Tab", code: "Tab", ctrlKey: true })).toBe(true); await isIn(page, name); }
  expect(await pressed(page, { key: "Tab", code: "Tab", ctrlKey: true, shiftKey: true })).toBe(true);
  await isIn(page, "Notes");
  await isUp(page, "Tickets");
});

test("on a keyboard that has other signs there, the keys work by their place and by their sign", async ({ page, choreo }) => {
  await open(page, `${choreo.url}/${SPEC}`);
  expect(await pressed(page, { key: "+", code: "BracketRight", metaKey: true })).toBe(true);
  await isIn(page, "Thread");
  expect(await pressed(page, { key: "ü", code: "BracketLeft", metaKey: true })).toBe(true);
  await isIn(page, "Chat");
  await tab(page, "Tickets").click();
  await tab(page, "Chat").click();
  for (const [key, name] of [[{ key: "]", code: "Equal", metaKey: true }, "Thread"], [{ key: "}", code: "Equal", metaKey: true, shiftKey: true }, "Notes"], [{ key: "[", code: "Minus", metaKey: true }, "Thread"], [{ key: "{", code: "Minus", metaKey: true, shiftKey: true }, "Chat"]] as const) {
    expect(await pressed(page, key)).toBe(true);
    await isIn(page, name);
  }
  await tab(page, "Tickets").click();
  for (const [key, isBeside] of [[{ key: "Dead", code: "Backquote" }, false], [{ key: "`", code: "IntlBackslash" }, true]] as const) {
    expect(await pressed(page, key)).toBe(true);
    await expect(panel(page, "Chat")).toBeVisible({ visible: isBeside });
  }
});
