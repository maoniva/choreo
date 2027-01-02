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
  const build = page.getByRole("link", { name: `ticket 1, ${MENUS}: Build` }).first();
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
  expect(await circles(thread)).toEqual([["1", "ticket 1"], MENUS_IS, ["2", "ticket 2, Rounder"]]); // The first is beside the title of the ticket, in the header.
});

test("a link of a post has the number too, unless it leads to another repository's issue of that number", async ({ page, choreo }) => {
  fill(choreo);
  const links = [{ label: "#1200", url: "https://github.com/other/repo/issues/1200" }, { label: "Plan for #1200", url: "https://www.plan.test/" }];
  choreo.store.post(checkPost({ key: "links", workspace: "notebook", spec: "940", kind: "message", title: "Links", links }));
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByRole("log").getByRole("link", { name: "#1200", exact: true })).toBeVisible();
  await expect(page.getByRole("log").getByRole("link", { name: `Plan for ticket 1, ${MENUS}` })).toBeVisible();
  await page.goto(`${choreo.url}/${SPEC}/artifacts`);
  const wall = page.locator("[data-wall]");
  await expect(wall.getByRole("link", { name: `Plan for ticket 1, ${MENUS}` })).toBeVisible();
  await expect(wall.getByTitle("#1200", { exact: true })).toBeVisible();
  await expect(wall.getByTitle("#1200", { exact: true }).locator(".ticket-number")).toHaveCount(0);
});

test("what an agent thinks, does and shows in a thread has the number, and its commands stay as they are", async ({ page, choreo }) => {
  const { db } = choreo;
  db.prepare("insert into orchestration_v2_projection_runs values ('turn', 'agent-1', 'running', 1, ?, null, '{}')").run(ago(9));
  const add = (ordinal: number, item: object) => addItem(db, "agent-1", ordinal, { runId: "turn", startedAt: ago(9), ...item });
  add(1, { type: "user_message", inputIntent: "turn_start", createdBy: "user", text: "Go" });
  add(2, { type: "dynamic_tool", toolName: "mcp__t3-code__html_render", input: { title: "Plan of #1202" } });
  add(3, { type: "todo_list", steps: [{ status: "running", text: "Look at #1203" }] });
  add(3.5, { type: "notification", source: { kind: "command" }, summary: "Background command \"Check #1202\" completed" });
  add(4, { type: "assistant_message", text: "So" });
  add(5, { type: "reasoning", text: "I will fix #1200 first, after [#1202](https://github.com/other/repo/issues/1202) and [its #1203](https://x.test/plan). Then the rest." });
  add(6, { type: "command_execution", input: "echo #1200", status: "running" });
  await open(page, choreo, "?thread=agent-1");
  const thread = page.getByRole("dialog");
  const thought = thread.locator("p", { hasText: "I will fix" });
  await expect(thought).toHaveText("I will fix #1200 first, after #1202 and its #1203.");
  expect((await circles(thought)).map(([order]) => order)).toEqual(["1", "3"]);
  await expect(thread.getByText("Background command").locator(".ticket-number")).toHaveAttribute("data-order", "2");
  await thread.getByRole("button", { name: "Running echo" }).click();
  await expect(thread.locator("[data-slot=trace-title]", { hasText: /^I will fix/ }).locator(".ticket-number")).toHaveCount(2);
  await expect(thread.locator("[data-slot=trace-title]", { hasText: "echo #1200" }).locator(".ticket-number")).toHaveCount(0);
  await expect(thread.locator("[data-slot=trace-title]", { hasText: "Look at" }).locator(".ticket-number")).toHaveCount(1);
});

test("a number that begins an item of a list, in a link or other marks, stands in the middle of its circle, as any other does", async ({ page, choreo }) => {
  fill(choreo);
  const link = (id: number) => `[#${id}](https://github.com/maoniva/notebook/issues/${id})`;
  choreo.store.post(checkPost({ key: "list", workspace: "notebook", spec: "940", kind: "message", title: "List",
    text: `Then ${link(1202)} landed\n\n- ${link(1202)} landed\n- #1200 is built\n\n1. ${link(1203)}\n\n2. **${link(1202)}** landed\n\n   And more\n\n- [**#1202**](https://github.com/maoniva/notebook/issues/1202) landed\n- **#1202** landed\n- *#1203* landed\n- [#1200](/plans/menus.md) landed` }));
  await page.goto(`${choreo.url}/${SPEC}`);
  const numbers = page.locator('[data-said="message list"]').last().locator(".ticket-number");
  await expect(numbers).toHaveCount(9);
  // WebKit had the mark of the item in the circle, which pushed the number down. The tracker's is on the same line, without a size.
  const downs = await numbers.evaluateAll((all) => all.map((each) => each.firstElementChild!.getBoundingClientRect().bottom - each.getBoundingClientRect().top));
  for (const down of downs) expect(Math.abs(down - downs[0]!), downs.join(" ")).toBeLessThan(0.5);
});
