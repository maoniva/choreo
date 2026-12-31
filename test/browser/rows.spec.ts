import type { Locator, Page } from "@playwright/test";
import { addItem, addThread, expect, test, type Choreo } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const LONG = "A title that is long enough to need more than one line wherever a row of it can show, on a phone as on a wide screen, and in a column of the board all the more";
const FINGER = 44;
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

// #1200 is built in the cloud and has a pull request, #1202 landed from the cloud and #1203 without it. The spec's own agents are a coordinator, which
// found something, and a cloud session.
const fill = ({ db }: Choreo) => {
  const step = db.prepare("insert into workflow_steps values (?, ?, ?, ?, null, ?, ?, ?, ?)");
  db.prepare("update workflow_steps set result_json = ? where name = 'graph/start'").run(JSON.stringify({ landed: [1202, 1203], tickets: [
    { number: 1200, title: "The iPhone's menus once more", blockedBy: [] }, { number: 1201, title: LONG, blockedBy: [1200] },
    { number: 1202, title: `Landed: ${LONG}`, blockedBy: [] }, { number: 1203, title: "Short", blockedBy: [] }] }));
  step.run("ticket", "cloud-session", "step", "completed", null, ago(12), ago(12), '"cse_abc"');
  step.run("ticket", "open-pr", "step", "completed", null, ago(11), ago(11), '"https://github.com/maoniva/notebook/pull/77"');
  const run = db.prepare("insert into workflow_runs values (?, ?, ?, 'completed', null, ?, null, 'spec', null, ?, ?)");
  for (const id of [1202, 1203]) {
    run.run(`build-${id}`, "implement-ticket", `#${id}`, JSON.stringify({ ticket: id, base: "spec-native", cloud: id === 1202 }), ago(90), ago(40));
    run.run(`merge-${id}`, "merge-ticket", `#${id}`, JSON.stringify({ ticket: id, base: "spec-native" }), ago(40), ago(30));
  }
  addThread(db, "looks-on", { title: "Coordinator" });
  addItem(db, "looks-on", 1, { type: "assistant_message", text: "I looked at all tickets" });
  step.run("spec", "coordinate/1", "agent", "completed", "looks-on", ago(10), ago(9), JSON.stringify({ healthy: false, concern: "Two tickets change the same file" }));
  step.run("spec", "cloud-session", "step", "completed", null, ago(8), ago(8), '"cse_final"');
  step.run("spec", "final-fix/cloud/wait/1", "step", "completed", null, ago(8), ago(7), null);
};
const boxOf = async (of: Locator) => (await of.boundingBox())!;
const rowOf = (page: Page, title: string | RegExp) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name: title }) });
const itemOf = (row: Locator) => row.locator("[data-slot=item]");
// The page as wide as this, or as it is on a phone.
const open = async (page: Page, choreo: Choreo, width: number, tab = "tickets") => {
  if (!isPhone(page)) await page.setViewportSize({ width, height: 900 });
  await page.goto(`${choreo.url}/${SPEC}/${tab}`);
};
const unfold = async (page: Page) => {
  await expect(page.getByRole("link", { name: "The iPhone's menus once more" })).toBeVisible();
  const landed = page.getByRole("button", { name: /^Landed/ });
  if (await landed.count()) { await landed.click(); await expect(page.getByRole("link", { name: "Short" })).toBeVisible(); await page.waitForTimeout(300); } // It opens gradually.
};

for (const [at, width] of [["the board", 1440], ["the list", 1000], ["a narrow panel", 800]] as const) test(`rows of tickets in ${at} have the cloud at the top right and the time at the bottom right, and no threads`, async ({ page, choreo }) => {
  test.skip(isPhone(page) && width !== 800, "A phone has one width");
  fill(choreo);
  await open(page, choreo, width);
  await unfold(page);
  for (const [title, time] of [["The iPhone's menus once more", "time"], [/Landed: /, "[title='From its start to its landing']"], ["Short", "[title='From its start to its landing']"]] as const) {
    const item = itemOf(rowOf(page, title));
    const row = await boxOf(item);
    const last = await boxOf(item.locator(time));
    const right = row.x + row.width;
    expect(row.height, `${title}`).toBeGreaterThanOrEqual(FINGER);
    expect(right - last.x - last.width).toBeLessThanOrEqual(14);
    expect(row.y + row.height - last.y - last.height).toBeLessThanOrEqual(14);
    const cloud = item.getByRole("img", { name: "Built in the cloud" });
    await expect(cloud).toHaveCount(title === "Short" ? 0 : 1);
    if (title !== "Short") {
      const mark = await boxOf(cloud);
      expect(right - mark.x - mark.width).toBeLessThanOrEqual(14);
      expect(mark.y - row.y).toBeLessThanOrEqual(14);
      expect(mark.y + mark.height).toBeLessThanOrEqual(last.y);
    }
    await expect(item.locator("a[href*='thread='], a[href*='claude.ai']")).toHaveCount(0);
  }
  // Long titles wrap, and what is beside them stays in the row.
  expect((await boxOf(page.getByRole("link", { name: LONG }).last())).height).toBeGreaterThan(30);
  await page.getByRole("link", { name: "The iPhone's menus once more" }).click();
  await expect(page.getByRole("dialog").getByRole("link", { name: /Build/ })).toHaveCount(2);
});

test("a tickets panel under 40rem goes from edge to edge, and a wider one does not", async ({ page, choreo }) => {
  fill(choreo);
  const edges = async () => {
    const panel = await boxOf(page.locator("[data-panel=tickets]:visible").last());
    const of = async (each: Locator) => { const { x, width } = await boxOf(each); return [x - panel.x, panel.x + panel.width - x - width]; };
    return { panel: panel.width, band: await of(page.getByRole("button", { name: /^Building|^Waiting/ }).first()), row: await of(itemOf(rowOf(page, "The iPhone's menus once more"))),
      title: (await boxOf(page.getByRole("link", { name: "The iPhone's menus once more" }))).x - panel.x };
  };
  await open(page, choreo, 800);
  await unfold(page);
  const narrow = await edges();
  expect(narrow.panel).toBeLessThan(640);
  expect(narrow).toMatchObject({ band: [0, 0], row: [0, 0] });
  expect(narrow.title).toBeLessThan(16);
  if (isPhone(page)) return;
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect.poll(async () => (await edges()).band[0]).toBeGreaterThan(0);
  const wide = await edges();
  expect(wide.panel).toBeGreaterThanOrEqual(640);
  expect(wide.title).toBeLessThan(24);
});

const shape = (item: Locator, of: "::before" | "::after") => item.evaluate((element, of) => {
  const { backgroundColor, clipPath, borderTopLeftRadius, left, right, top } = getComputedStyle(element, of);
  return { shows: !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(backgroundColor), round: clipPath !== "none" || parseFloat(borderTopLeftRadius) > 0, inset: Math.min(...[left, right, top].map(parseFloat)) > 0 };
}, of);
for (const tab of ["tickets", "timeline"]) test(`a row of the ${tab} that is hovered, pressed or has the focus shows it in a shape with round corners, away from its edges`, async ({ page, choreo }) => {
  fill(choreo);
  await open(page, choreo, 1000, tab);
  const rows = tab === "tickets" ? [page.getByRole("link", { name: "The iPhone's menus once more" })] : [page.getByRole("link", { name: "Coordinator, turn 1" }), page.getByRole("button", { name: /^#1200 Build/ }).first(), page.getByRole("button", { name: /Run started/ })];
  // Before the mouse is used, after which the browser would not show the focus that a script gives.
  for (const whole of rows) {
    const item = page.locator("[data-slot=item]").filter({ has: whole });
    await whole.focus();
    expect(await shape(item, "::before")).toEqual({ shows: true, round: true, inset: true });
    await whole.blur();
    expect(await shape(item, "::before")).toMatchObject({ shows: false });
  }
  for (const whole of rows) {
    const item = page.locator("[data-slot=item]").filter({ has: whole });
    await expect(item).toBeVisible();
    expect(await shape(item, "::after")).toMatchObject({ shows: false });
    const { x, y, width } = await boxOf(item);
    await page.mouse.move(x + width / 2, y + 6);
    if (!isPhone(page)) expect(await shape(item, "::after")).toEqual({ shows: true, round: true, inset: true });
    await page.mouse.down();
    expect(await shape(item, "::after")).toEqual({ shows: true, round: true, inset: true });
    await expect(item).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await page.mouse.move(1, 1); // Let go elsewhere, it opens nothing.
    await page.mouse.up();
  }
});

// How much of what is behind it a shape hides, from 0 to 1.
const cover = (item: Locator, of: "::before" | "::after") => item.evaluate((element, of) => {
  const colour = getComputedStyle(element, of).backgroundColor;
  if (colour === "transparent") return 0;
  return Number(/(?:\/|^rgba\(.*,)\s*([\d.]+)\)$/.exec(colour)?.[1] ?? 1);
}, of);
test("a row with the focus keeps the ring behind its background while it is pressed", async ({ page, choreo }) => {
  fill(choreo);
  await open(page, choreo, 1000, "timeline");
  const build = page.getByRole("button", { name: /^#1200 Build/ }).first();
  const row = page.locator("[data-slot=item]").filter({ has: build });
  await build.focus();
  const before = await row.evaluate((element) => getComputedStyle(element, "::after").backgroundColor);
  await page.keyboard.down("Space");
  await expect.poll(() => row.evaluate((element) => element.querySelector("[data-whole]")!.matches(":active"))).toBe(true);
  expect(await cover(row, "::before")).toBe(1);
  expect(await cover(row, "::after")).toBe(1);
  expect(await row.evaluate((element) => getComputedStyle(element, "::after").backgroundColor)).not.toBe(before);
  await page.keyboard.up("Space");
});

for (const width of [1440, 1000]) test(`at ${width} pixels the time of a row says more on hover, and a press on it opens the ticket`, async ({ page, choreo }) => {
  test.skip(isPhone(page), "Nothing hovers on a phone");
  fill(choreo);
  await open(page, choreo, width);
  await unfold(page);
  const titleAt = async (of: Locator) => {
    const { x, y, width, height } = await boxOf(of);
    return page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("[title]")?.getAttribute("title") ?? null, [x + width / 2, y + height / 2]);
  };
  const took = itemOf(rowOf(page, "Short")).locator("[title]");
  expect(await titleAt(took)).toBe("From its start to its landing");
  if (width === 1440) expect(await titleAt(itemOf(rowOf(page, "The iPhone's menus once more")).locator("time"))).toMatch(/\d{4}/);
  const { x, y } = await boxOf(took);
  await page.mouse.click(x + 3, y + 3);
  await expect(page).toHaveURL(/tickets\/1203/);
});

test("in the timeline an agent without a ticket opens its thread or cloud session at once, and one with a ticket its details", async ({ page, choreo }) => {
  fill(choreo);
  await open(page, choreo, 1000, "timeline");
  await expect(page.getByRole("link", { name: "Final fixes", exact: true })).toHaveAttribute("href", "https://claude.ai/code/session_final");
  await expect(page.getByRole("link", { name: "Final fixes", exact: true })).toHaveAttribute("target", "_blank");
  await page.getByRole("link", { name: "Coordinator, turn 1" }).click();
  await expect(page).toHaveURL(/thread=looks-on/);
  await expect(page.getByText("I looked at all tickets")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("I looked at all tickets")).toBeHidden();
  await page.getByRole("button", { name: /^#1200 Build/ }).first().click();
  await expect(page.getByRole("dialog").getByText("Started", { exact: true })).toBeVisible();
});

test("what an agent without a ticket reported folds out in its row", async ({ page, choreo }) => {
  fill(choreo);
  await open(page, choreo, 1000, "timeline");
  const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Coordinator, turn 1" }) });
  const concern = row.getByText("Two tickets change the same file"); // What went wrong has a row of its own too.
  const reported = page.getByRole("button", { name: "What it reported" });
  await expect(reported).toHaveCount(1);
  await expect(concern).toBeHidden();
  await reported.click();
  await expect(concern).toBeVisible();
  await expect(page).not.toHaveURL(/thread=/);
  await reported.click();
  await expect(concern).toBeHidden();
});

// How high and wide the part of the page is that presses it.
const room = (of: Locator) => of.evaluate((element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  const reach = (dx: number, dy: number) => { let far = 0; while (far < 100 && element.contains(document.elementFromPoint(x + width / 2 + dx * far, y + height / 2 + dy * far))) far += 1; return far; };
  return Math.min(reach(-1, 0) + reach(1, 0), reach(0, -1) + reach(0, 1));
});
test("what shows older rows has room for a finger", async ({ page, choreo }) => {
  const step = choreo.db.prepare("insert into workflow_steps values ('spec', ?, 'agent', 'completed', null, ?, ?, ?, null)");
  for (let turn = 1; turn <= 70; turn += 1) step.run(`coordinate/${turn}`, `looks-on-${turn}`, ago(11), ago(10));
  await open(page, choreo, 1000, "timeline");
  const older = page.getByRole("button", { name: /^Show older/ });
  await older.scrollIntoViewIfNeeded();
  expect(await room(older)).toBeGreaterThanOrEqual(FINGER);
});
test("what can be pressed in a row has room for a finger", async ({ page, choreo }) => {
  fill(choreo);
  await open(page, choreo, 1000);
  const pull = page.getByRole("button", { name: /#77/ });
  await expect(pull).toBeVisible();
  expect(await room(pull)).toBeGreaterThanOrEqual(FINGER);
  await open(page, choreo, 1000, "timeline");
  const reported = page.getByRole("button", { name: "What it reported" });
  await expect(reported).toBeVisible();
  expect(await room(reported)).toBeGreaterThanOrEqual(FINGER);
  await page.getByRole("button", { name: /^#1200 Build/ }).first().click();
  const thread = page.getByRole("button", { name: "Open thread" });
  await expect(thread).toBeVisible();
  await expect.poll(() => room(thread)).toBeGreaterThanOrEqual(FINGER); // Once it has slid in.
  await page.goBack();
  const heights = await page.locator("[data-panel=timeline] [data-slot=item]").evaluateAll((all) => all.map((each) => each.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThan(3);
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(FINGER);
});
