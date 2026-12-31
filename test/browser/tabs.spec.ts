import type { Page } from "@playwright/test";
import { addItem, expect, test } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const box = (page: Page) => page.getByRole("textbox", { name: "Message to the agent" });
const notes = (page: Page) => page.getByRole("textbox", { name: "Notes" });
const isUp = (page: Page, name: string) => expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
const LINES = Array.from({ length: 60 }, (_, at) => `Line ${at + 1}`).join("\n\n");
const topOf = async (page: Page, text: string) => (await notes(page).getByText(text, { exact: true }).boundingBox())!.y;
const footOfToolbar = async (page: Page) => { const at = (await page.getByRole("toolbar").boundingBox())!; return at.y + at.height; };
// Up from the foot with the keyboard, which is when a line can end up behind what sticks at the top.
const goesUpInView = async (page: Page) => {
  await notes(page).getByText("Line 60", { exact: true }).click();
  for (let line = 59; line > 20; line -= 1) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await expect(notes(page).getByText("Line 21!")).toBeInViewport({ ratio: 0.9 }); // WebKit counts in whole pixels.
  expect(await topOf(page, "Line 21!")).toBeGreaterThanOrEqual(await footOfToolbar(page));
};
// Puts a tab at the right edge of the group that it is in.
const dragToRight = async (page: Page, name: string) => {
  const from = (await tab(page, name).boundingBox())!;
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(width / 2, height / 2, { steps: 5 });
  await page.mouse.move(width - 20, height / 2 + 50, { steps: 5 });
  await page.mouse.up();
};

test("a spec has its lead thread and its notes as tabs, each with an address", async ({ page, choreo }) => {
  addItem(choreo.db, "first", 1, { type: "assistant_message", text: "I started the **run**" });
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByRole("tab")).toHaveText([/^Chat/, "Tickets", "Timeline", "Artifacts", "Thread", "Notes"]);
  await tab(page, "Thread").click();
  await expect(page).toHaveURL(/#\/notebook-940\/thread$/);
  await expect(page.getByText("I started the run")).toBeVisible();
  await box(page).fill("Hold the closing checks");
  await page.getByRole("tabpanel", { name: "Thread" }).getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(choreo.sent).toContain("thread\nsend\n--json\nfirst\n-\nHold the closing checks\n");
  await tab(page, "Notes").click();
  await expect(page).toHaveURL(/#\/notebook-940\/notes$/);
  await notes(page).click();
  await page.keyboard.type("Ask about the menus");
  await expect.poll(() => choreo.store.projects.notes("notebook-940")?.text).toBe("Ask about the menus");
  await page.reload();
  await isUp(page, "Notes");
  await expect(notes(page)).toHaveText("Ask about the menus");
});

test("a link to the lead thread opens its tab, and going back leaves it", async ({ page, choreo }) => {
  addItem(choreo.db, "first", 1, { type: "assistant_message", text: "I started the run" });
  addItem(choreo.db, "agent-1", 1, { type: "assistant_message", text: "Only to be read" });
  await page.goto(`${choreo.url}/${SPEC}/tickets`);
  await expect(page.getByLabel("Orchestrator's thread")).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#/notebook-940/tickets?thread=first"; });
  await expect(page).toHaveURL(/#\/notebook-940\/thread$/);
  await isUp(page, "Thread");
  await expect(page.getByText("I started the run")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/#\/notebook-940\/tickets$/);
  await isUp(page, "Tickets");
  await page.goto(`${choreo.url}/${SPEC}?thread=agent-1`);
  await expect(page.getByRole("dialog").getByText("Only to be read")).toBeVisible();
});

test("a question without choices leads to the lead thread's tab", async ({ page, choreo }) => {
  choreo.db.prepare("update workflow_waits set request_json = ?, opened_at = ?").run(JSON.stringify({ title: "For the owner: which?", choices: [] }), new Date(Date.now() - 20 * 60_000).toISOString()); // Longer than its orchestrator has to put it to the owner.
  await page.goto(`${choreo.url}/${SPEC}`);
  await page.getByText("Orchestrator", { exact: true }).click();
  await isUp(page, "Thread");
});

test("a spec without a lead thread says so and has no place to write, but has notes", async ({ page, choreo }) => {
  choreo.db.prepare("insert into workflow_runs values ('c', 'choreo-implement-spec', 'x', 'waiting', null, ?, null, null, null, '2026-12-30T10:00:00Z', null)").run('{"spec":12,"branch":"spec-other"}');
  await page.goto(`${choreo.url}/#/choreo-12/thread`);
  await expect(page.getByText("No lead thread")).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByText("Your first message starts an agent.")).toHaveCount(0);
  await tab(page, "Notes").click();
  await expect(notes(page)).toBeVisible();
});

test("on a phone the row of tabs scrolls sideways, with the open one in view", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "a wide screen has the dock");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`${choreo.url}/${SPEC}/notes`);
  await expect(tab(page, "Notes")).toBeInViewport({ ratio: 1 });
  await expect(tab(page, "Chat")).not.toBeInViewport();
  await tab(page, "Artifacts").click();
  await page.evaluate(() => { location.hash = "#/notebook-940/chat"; });
  await expect(tab(page, "Chat")).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => { location.hash = "#/notebook-940/thread"; });
  await expect(tab(page, "Thread")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // A finger that pulls the row to the right moves the row and not the page.
  await expect(page.getByRole("tablist")).toHaveAttribute("data-sideways");
});

for (const at of ["a spec's page", "the page of a project without a run"]) test(`notes on ${at} keep the toolbar in view, and the line being written below it`, async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByRole("tab").first()).toBeVisible();
  const id = at === "a spec's page" ? "notebook-940" : choreo.store.projects.add({ workspace: "choreo", title: "An idea" }).id;
  choreo.store.projects.saveNotes(id, LINES, 0);
  await page.goto(`${choreo.url}/#/${id}/notes`);
  await goesUpInView(page);
  await expect(page.getByRole("toolbar")).toBeInViewport({ ratio: 1 });
  const row = (await tab(page, "Notes").boundingBox())!;
  expect((await page.getByRole("toolbar").boundingBox())!.y).toBeGreaterThanOrEqual(row.y + row.height - 1);
});

test("with room for the board, where the summary stays, the toolbar and the line being written are below it", async ({ page, choreo }) => {
  test.skip(isPhone(page), "only the iPad's app has both");
  await page.addInitScript(() => { window.choreoApp = { platform: "ios", build: 1, keyboard: true }; });
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByRole("tab").first()).toBeVisible();
  choreo.store.projects.saveNotes("notebook-940", LINES, 0);
  await page.goto(`${choreo.url}/${SPEC}/notes`);
  await goesUpInView(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
  const row = (await tab(page, "Notes").boundingBox())!;
  expect((await page.getByRole("toolbar").boundingBox())!.y).toBeGreaterThanOrEqual(row.y + row.height - 1);
});

for (const at of ["a spec's page", "the page of a project without a run"]) test(`on a wide screen, Thread and Notes of ${at} go beside each other, and stay so`, async ({ page, choreo }) => {
  test.skip(isPhone(page), "a phone has one row");
  const id = at === "a spec's page" ? "notebook-940" : choreo.store.projects.add({ workspace: "choreo", title: "An idea" }).id;
  await page.goto(`${choreo.url}/#/${id}/thread`);
  await expect(box(page)).toBeVisible();
  await dragToRight(page, "Notes");
  await tab(page, "Thread").click();
  const both = async () => {
    await expect(box(page)).toBeVisible();
    await expect(notes(page)).toBeVisible();
    expect((await notes(page).boundingBox())!.x).toBeGreaterThan((await box(page).boundingBox())!.x);
  };
  await both();
  await box(page).fill("Half a thought");
  await notes(page).click();
  await page.keyboard.type("While I read");
  await expect.poll(() => choreo.store.projects.notes(id)?.text).toBe("While I read");
  await expect(box(page)).toHaveValue("Half a thought");
  await page.reload();
  await both();
  await expect(box(page)).toHaveValue("Half a thought");
});

test("an arrangement from before keeps its panels and gains the two", async ({ page, choreo }) => {
  test.skip(isPhone(page), "a phone has one row");
  const group = (id: string, ...tabs: string[]) => ({ type: "tabset", id, tabs: tabs.map((each) => ({ id: each, title: each, data: null, disableClose: true })) });
  const before = { version: 1, root: { type: "split", id: "s", orientation: "horizontal", children: [group("left", "chat", "timeline"), group("right", "tickets", "artifacts")] } };
  await page.addInitScript((kept) => { if (!localStorage.getItem("layout")) localStorage.setItem("layout", kept); }, JSON.stringify(before));
  await page.goto(`${choreo.url}/${SPEC}`);
  const lists = page.getByRole("tablist");
  await expect(lists).toHaveCount(2);
  await expect(lists.first().getByRole("tab")).toHaveText([/^Chat/, "Timeline", "Thread", "Notes"]);
  await expect(lists.last().getByRole("tab")).toHaveText(["Tickets", "Artifacts"]);
});

test("notes in the dock are where they were, and so is the cursor, once their tab shows again", async ({ page, choreo }) => {
  test.skip(isPhone(page), "a phone has one row");
  const { id } = choreo.store.projects.add({ workspace: "choreo", title: "An idea" });
  choreo.store.projects.saveNotes(id, LINES, 0);
  await page.goto(`${choreo.url}/#/${id}/notes`);
  await goesUpInView(page);
  const before = await topOf(page, "Line 25");
  await tab(page, "Thread").click();
  await expect(box(page)).toBeVisible();
  await tab(page, "Notes").click();
  await expect.poll(async () => Math.abs((await topOf(page, "Line 25")) - before)).toBeLessThan(2);
  await page.keyboard.type("?");
  await expect(notes(page).getByText("Line 21!?")).toBeVisible();
  expect(Math.abs((await topOf(page, "Line 25")) - before)).toBeLessThan(2);
});
