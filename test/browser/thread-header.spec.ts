// The header of a thread: what its agent does, and the way to its ticket and back.
import type { Locator, Page } from "@playwright/test";
import { addItem, addThread, expect, overflow, test, type Choreo } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const MENUS = "The iPhone's menus once more";
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const boxOf = async (of: Locator) => (await of.boundingBox())!;
const details = (page: Page) => page.getByRole("dialog").filter({ has: page.locator("[data-slot=details-head]") });
const thread = (page: Page) => page.getByRole("dialog").filter({ has: page.getByLabel("Open in T3 Code") });
const title = (page: Page) => thread(page).getByRole("heading", { level: 2 });
const link = (page: Page) => thread(page).locator("header a[href^='#']");
const agent = ({ db }: Choreo, name: string, from: number, to: number | null, result: object | null = null, { run = "ticket", id = name.replaceAll("/", "-") } = {}) => {
  if (!db.prepare("select 1 from orchestration_v2_projection_threads where thread_id = ?").get(id)) {
    addThread(db, id, { title: `Thread of ${name}`, payload: { modelSelection: { model: "claude-opus-5-6" } } });
    addItem(db, id, 1, { type: "assistant_message", text: `I do ${name}` });
  }
  db.prepare("insert into workflow_steps values (?, ?, 'agent', ?, null, ?, ?, ?, ?)").run(run, name, to === null ? "running" : "completed", id, ago(from), to === null ? null : ago(to), result && JSON.stringify(result));
};
const FOUND = { findings: [{ summary: "It loses the place", blocking: true }, { summary: "Two can be one" }, { summary: "A short name" }] };
const ANSWERS = { answers: [{ accepted: true, reason: "Kept" }, { accepted: false, reason: "They differ" }, { accepted: true, reason: "Renamed" }] };
const round = (choreo: Choreo) => { agent(choreo, "review-opus/1", 10, 8, FOUND); agent(choreo, "fix/1", 8, 6, ANSWERS); };
const titled = ({ db }: Choreo, title: string) =>
  void db.prepare("update workflow_steps set result_json = ? where name = 'graph/start'").run(JSON.stringify({ landed: [], tickets: [{ number: 1200, title, blockedBy: [] }] }));

test("it says what the agent did, its model and its findings, and the ticket with its number", async ({ page, choreo }) => {
  round(choreo);
  await page.goto(`${choreo.url}/${SPEC}?thread=fix-1`);
  await expect(title(page)).toHaveText("Fix 1 · Opus 5.6 · 2 of 3 findings fixed");
  await expect(link(page)).toContainText(MENUS);
  await expect(link(page).locator(".ticket-number")).toHaveAttribute("data-order", "1");
  await page.goto(`${choreo.url}/${SPEC}?thread=review-opus-1`);
  await expect(title(page)).toHaveText("Review 1 · Opus 5.6 · 3 findings");
});

test("a thread that works again says what it does now, which shimmers", async ({ page, choreo }) => {
  agent(choreo, "implement/2", 20, 11, null, { id: "builder" });
  agent(choreo, "review-opus/1", 10, 8, FOUND);
  agent(choreo, "fix/1", 8, null, null, { id: "builder" });
  await page.goto(`${choreo.url}/${SPEC}?thread=builder`);
  await expect(title(page)).toHaveText("Fix 1 (running) · Opus 5.6 · 3 findings");
  await expect(title(page).locator(".shimmer")).toHaveText("Fix 1");
});

// Where the thread is opened from, and whether the ticket was open there.
for (const [where, at, isOpen] of [["the ticket itself", "/tickets/1200", true], ["another page", "/timeline", false]] as const) {
  test(`opened from ${where}, it leads to the ticket, and both ways back lead to the thread`, async ({ page, choreo }) => {
    round(choreo);
    await page.goto(`${choreo.url}/${SPEC}${at}`);
    if (isOpen) await details(page).locator("a[href*='thread=fix-1']").click();
    else await page.evaluate(() => { history.pushState({ threads: 1 }, "", `${location.hash}?thread=fix-1`); dispatchEvent(new Event("hashchange")); });
    for (const back of [() => page.goBack(), () => page.keyboard.press("Escape")]) {
      await expect(page.getByText("I do fix/1")).toBeVisible();
      await link(page).click();
      await expect(details(page).getByRole("heading", { level: 2 })).toContainText(MENUS);
      await expect(thread(page)).toHaveCount(0);
      await back();
      await expect(title(page)).toContainText("Fix 1");
      await expect(details(page)).toHaveCount(0);
    }
    // And from there to where it was opened.
    await page.goBack();
    await expect(thread(page)).toHaveCount(0);
    await expect(details(page)).toHaveCount(isOpen ? 1 : 0);
  });
}

test("a thread opened by its address leads to the ticket too, also after a reload there", async ({ page, choreo }) => {
  round(choreo);
  await page.goto(`${choreo.url}/${SPEC}/tickets/1200?thread=fix-1`);
  await link(page).click();
  await expect(details(page)).toBeVisible();
  await page.reload();
  await expect(details(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(title(page)).toContainText("Fix 1");
});

test("an agent of the spec leads to the spec, and any other thread has its title", async ({ page, choreo }) => {
  agent(choreo, "coordinate/1", 9, 8, null, { run: "spec" });
  addThread(choreo.db, "helper", { title: "Looks for the menus", payload: { modelSelection: { model: "claude-opus-5-6" } } });
  choreo.db.prepare("update orchestration_v2_projection_threads set payload_json = ? where thread_id = 'helper'").run(JSON.stringify({ modelSelection: { model: "claude-opus-5-6" }, lineage: { parentThreadId: "agent-1" } }));
  await page.goto(`${choreo.url}/${SPEC}?thread=coordinate-1`);
  await expect(title(page)).toHaveText("Coordinator, turn 1 · Opus 5.6");
  await expect(link(page)).toContainText("#940");
  await link(page).click();
  await expect(page.getByRole("dialog").getByRole("tab", { name: "Spec" })).toBeVisible();
  await page.goBack();
  await expect(title(page)).toContainText("Coordinator");
  await page.goto(`${choreo.url}/${SPEC}?thread=helper`);
  await expect(title(page)).toHaveText("Looks for the menus");
  await expect(link(page)).toHaveCount(0);
});

test("what was opened below the thread makes way for the spec that it leads to", async ({ page, choreo }) => {
  agent(choreo, "coordinate/1", 9, 8, null, { run: "spec" });
  await page.goto(`${choreo.url}/${SPEC}/timeline`);
  await page.getByRole("button", { name: "Run started" }).click();
  await page.getByRole("dialog").locator("a[href*='thread=coordinate-1']").click();
  await link(page).click();
  await expect(thread(page)).toHaveCount(0);
  await expect(page.getByRole("dialog").getByRole("tab", { name: "Spec" })).toHaveCount(1);
  await expect(page).toHaveURL(/timeline\/spec$/);
  await page.goBack();
  await expect(title(page)).toContainText("Coordinator");
  // And back to what the thread was opened from, which one more step closes.
  await page.goBack();
  await expect(thread(page)).toHaveCount(0);
  await expect(page.getByRole("dialog").locator("a[href*='thread=coordinate-1']")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the review of the final fixes says that it is one", async ({ page, choreo }) => {
  agent(choreo, "final-fix", 9, 8, null, { run: "spec" });
  agent(choreo, "final-fix/review/1", 7, 6, null, { run: "spec" });
  await page.goto(`${choreo.url}/${SPEC}?thread=final-fix-review-1`);
  await expect(title(page)).toHaveText("Review of the final fixes 1 · Opus 5.6");
});

test("a long title is cut off on its line, and all buttons stay", async ({ page, choreo }) => {
  round(choreo);
  titled(choreo, `${"A very long title of a ticket ".repeat(12)}${"andonewordthatneverends".repeat(12)}`);
  await page.goto(`${choreo.url}/${SPEC}?thread=fix-1`);
  await expect(title(page)).toContainText("findings fixed");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const width = page.viewportSize()!.width;
  const head = await boxOf(thread(page).locator("header"));
  for (const name of ["Open in T3 Code", ...(width < 768 ? ["Back"] : ["Close"])]) {
    const { x, width: wide } = await boxOf(thread(page).getByLabel(name, { exact: true }));
    expect(x).toBeGreaterThanOrEqual(head.x);
    expect(x + wide).toBeLessThanOrEqual(width);
  }
  const own = await boxOf(link(page));
  expect(own.height).toBeLessThanOrEqual(head.height);
  expect(own.height).toBeGreaterThanOrEqual(40);
});
