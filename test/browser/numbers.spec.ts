import { join } from "node:path";
import { writeFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { addItem, checkPost, expect, overflow, PIXEL, test, type Choreo } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const MENUS = "The iPhone's menus once more";

// #1200 started first, which Choreo may have read before the others are there. Then #1203 and #1202 did together, and landed. #1201 waits.
const fill = ({ db, store, root }: Choreo) => {
  db.prepare("update workflow_steps set result_json = ? where name = 'graph/start'").run(JSON.stringify({ landed: [1202, 1203], tickets: [
    { number: 1200, title: MENUS, blockedBy: [] }, { number: 1201, title: "Closing checks", blockedBy: [1200] }, { number: 1202, title: "Rounder", blockedBy: [] }, { number: 1203, title: "Short", blockedBy: [] }] }));
  const run = db.prepare("insert into workflow_runs values (?, 'implement-ticket', ?, 'completed', null, ?, null, 'spec', null, ?, ?)");
  const began = ago(10);
  for (const id of [1203, 1202]) run.run(`build-${id}`, `#${id}`, JSON.stringify({ ticket: id, base: "spec-native" }), began, ago(5));
  const path = join(root, "a.png");
  writeFileSync(path, PIXEL);
  store.post(checkPost({ key: "m", workspace: "notebook", spec: "940", ticket: "1200", kind: "message", title: "#1200 is built", artifacts: [{ path, caption: "Before #1202" }],
    text: "Merged **#1202** before #1200, and #1201 waits, as do #1300 and PR #77.\n\n- [#1203](https://github.com/maoniva/notebook/issues/1203), not `#1203`" }));
};
// The circles in it, as what each shows and what a screen reader says.
const circles = (of: Locator) => of.locator(".ticket-number").evaluateAll((all) => all.map((each) => [getComputedStyle(each, "::before").content.replaceAll('"', ""), each.getAttribute("aria-label")]));
const MENUS_IS = ["1", `ticket 1, ${MENUS}`];
const open = async (page: Page, choreo: Choreo, at = "") => { fill(choreo); await page.goto(`${choreo.url}/${SPEC}${at}`); };
const message = (page: Page) => page.locator('[data-said="message m"]').last();

test("a message and its title have the numbers of the order, and what is no started ticket of the spec stays as it is", async ({ page, choreo }) => {
  await open(page, choreo);
  await expect(message(page).locator(".ticket-number")).toHaveCount(6);
  expect(await circles(message(page))).toEqual([MENUS_IS, MENUS_IS, ["2", "ticket 2, Rounder"], MENUS_IS, ["3", "ticket 3, Short"], ["2", "ticket 2, Rounder"]]);
  await expect(message(page).getByText("#1201 waits, as do #1300 and PR #77.")).toBeVisible();
  await expect(message(page).locator("code")).toHaveText("#1203");
  await expect(message(page).getByRole("link", { name: "ticket 3, Short" })).toHaveAttribute("href", /issues\/1203$/);
  await expect(message(page).getByRole("link", { name: `ticket 1, ${MENUS}` })).toHaveAttribute("href", /\/1200$/);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("what is copied out of a message has the tracker's numbers, as text and with its look", async ({ page, choreo }) => {
  // By touch the words of a message in the chat cannot be selected, but those in a thread can.
  addItem(choreo.db, "agent-1", 1, { type: "assistant_message", text: "Merged **#1202** before #1200, and #1201 waits" });
  const isPhone = page.viewportSize()!.width < 768;
  await open(page, choreo, isPhone ? "?thread=agent-1" : "");
  const words = (isPhone ? page.getByRole("dialog") : message(page)).locator(".prose");
  await expect(words.locator(".ticket-number").first()).toBeVisible();
  const copied = await words.evaluate((prose) => {
    getSelection()!.selectAllChildren(prose);
    const event = new ClipboardEvent("copy", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    prose.dispatchEvent(event);
    return { text: event.clipboardData!.getData("text/plain"), html: event.clipboardData!.getData("text/html") };
  });
  expect(copied.text).toContain("Merged #1202 before #1200, and #1201 waits");
  expect(copied.html).toContain("<strong>#1202</strong> before #1200, and #1201 waits");
  expect(copied.html).not.toContain("ticket-number");
});

test("the list, the timeline and the details have the number, and the details the tracker's too", async ({ page, choreo }) => {
  await open(page, choreo, "/tickets");
  const built = page.getByRole("link", { name: `ticket 1 ${MENUS}` });
  await expect(built).toBeVisible();
  const waiting = page.getByRole("link", { name: "#1201 Closing checks" });
  await expect(waiting).toBeVisible();
  const row = page.getByRole("listitem").filter({ has: waiting });
  expect(await circles(row)).toEqual([MENUS_IS]); // What it waits for.
  await built.click();
  const details = page.getByRole("dialog", { name: `ticket 1 ${MENUS}` });
  await expect(details.getByText(/^#1200 · /)).toBeVisible();
  await expect(page).toHaveURL(/tickets\/1200$/);
  await page.goto(`${choreo.url}/${SPEC}/tickets/1201`);
  await expect(page.getByRole("dialog", { name: "#1201 Closing checks" })).toBeVisible();
  await expect(page.getByRole("dialog").getByText(/#1201 · /)).toHaveCount(0);
  await page.goto(`${choreo.url}/${SPEC}/timeline`);
  const build = page.getByRole("button", { name: `ticket 1, ${MENUS}: Build` }).first();
  await expect(build).toBeVisible();
  await expect(page.getByRole("listitem").filter({ has: build }).first().locator(".ticket-number")).toHaveAttribute("data-order", "1");
});

test("the board has the number", async ({ page, choreo }) => {
  test.skip(page.viewportSize()!.width < 768, "A phone has no board");
  await open(page, choreo, "/tickets");
  await expect(page.getByRole("region", { name: "Building" }).getByRole("link", { name: `ticket 1 ${MENUS}` })).toBeVisible();
  await expect(page.getByRole("region", { name: "Waiting" }).getByRole("link", { name: "#1201 Closing checks" })).toBeVisible();
});

test("the artifacts and a thread have the number", async ({ page, choreo }) => {
  addItem(choreo.db, "agent-1", 1, { type: "assistant_message", text: "I build #1200 after #1202" });
  await open(page, choreo, "/artifacts");
  const wall = page.locator("[data-wall]");
  await expect(wall.locator(".ticket-number")).toHaveCount(3);
  await expect(wall.getByText("Before #1202")).toBeVisible();
  await wall.getByRole("link", { name: "Before ticket 2, Rounder" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Before" }).locator(".ticket-number")).toHaveAttribute("data-order", "2");
  await page.goto(`${choreo.url}/${SPEC}?thread=agent-1`);
  await page.reload();
  const thread = page.getByRole("dialog");
  await expect(thread.getByText("I build")).toBeVisible();
  expect(await circles(thread)).toEqual([MENUS_IS, MENUS_IS, ["2", "ticket 2, Rounder"]]);
});
