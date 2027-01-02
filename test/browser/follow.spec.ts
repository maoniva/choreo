// Following one ticket in the project's timeline: what is of others dims, and the rows between its own fold.
import type { Locator, Page } from "@playwright/test";
import { fillLongRun } from "./long-run.ts";
import { addThread, expect, test, type Choreo } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const timeline = (page: Page) => page.locator("[data-timeline]");
const rows = (page: Page) => timeline(page).locator("[data-row]");
const rowsOf = (page: Page, order: number) => rows(page).filter({ has: page.locator(`.ticket-number[data-order="${order}"]`) });
const boxOf = async (of: Locator) => (await of.boundingBox())!;
// As it opens, this ticket has its last row in view and its first one not. The other is further up.
const AT_FOOT = 20, ABOVE = 16;
const open = async (page: Page, choreo: Choreo, height = 600) => {
  if (!isPhone(page)) await page.setViewportSize({ width: page.viewportSize()!.width, height });
  fillLongRun(choreo);
  await page.goto(`${choreo.url}/#/notebook-940/timeline`);
  await expect(rows(page).last()).toBeInViewport();
};
const pointAt = async (page: Page, of: Locator) => { const { x, y, width, height } = await boxOf(of); await page.mouse.move(x + width / 2 - 1, y + height / 2); await page.mouse.move(x + width / 2, y + height / 2); };
// The tickets whose words and icons can be seen as ever, and those of which they are dim. The rows of the run itself are of no ticket: 0.
const shownAs = (page: Page) => rows(page).evaluateAll((all) => {
  const opacity = (of: Element | null) => { let all = 1; for (let each = of; each; each = each.parentElement) all *= Number(getComputedStyle(each).opacity); return all; };
  const lit = new Set<number>(), dim = new Set<number>();
  for (const row of all) for (const part of [row.querySelector("time"), row.querySelector("[data-icon] svg")]) (opacity(part) > 0.9 ? lit : dim).add(Number(row.querySelector(".ticket-number")?.getAttribute("data-order") ?? 0));
  const order = (of: Set<number>) => [...of].sort((a, b) => a - b);
  return { lit: order(lit), dim: order(dim) };
});
const orders = async (page: Page) => (await shownAs(page)).lit;
const dots = (page: Page) => timeline(page).getByRole("button", { name: /^Show \d+ rows? of others$/ }).locator("..");
const scrolled = (page: Page) => timeline(page).evaluateHandle((own) => own.closest<HTMLElement>("[data-scrolls]") ?? document.documentElement);
const placeOf = async (page: Page) => (await scrolled(page)).evaluate((all) => all.scrollTop);
const left = async (page: Page) => (await scrolled(page)).evaluate((all) => Math.round(all.scrollHeight - all.scrollTop - (all === document.documentElement ? innerHeight : all.clientHeight)));
const scrollTo = async (page: Page, row: Locator) => { await row.evaluate((own) => own.scrollIntoView({ block: "center", behavior: "instant" })); await expect(page.getByRole("button", { name: "To the newest" })).toBeVisible(); };
// Until nothing slides any more.
const settled = (page: Page) => expect.poll(() => page.evaluate(() => document.querySelectorAll("[data-slides]").length > 0 && [...document.querySelectorAll("[data-slides]")].every((each) => each.getAnimations().length === 0))).toBe(true);
// How far the middle of something was from where it is now, at most, in any frame until this is asked.
const watch = async (page: Page, of: Locator) => {
  const seen = await of.evaluateHandle((own) => {
    const middle = () => { const { top, height } = own.getBoundingClientRect(); return top + height / 2; };
    const seen = { start: middle(), most: 0, goes: true };
    const look = () => { seen.most = Math.max(seen.most, own.isConnected ? Math.abs(middle() - seen.start) : Infinity); if (seen.goes) requestAnimationFrame(look); };
    look();
    return seen;
  });
  return () => seen.evaluate((seen) => { seen.goes = false; return seen.most; });
};
// An agent of a ticket that has just begun.
const begin = ({ db }: Choreo, name: string, run = "build-1209-1") => {
  addThread(db, `new-${run}-${name}`, { title: name });
  db.prepare("insert into workflow_steps values (?, ?, 'agent', 'running', null, ?, ?, null, null)").run(run, name, `new-${run}-${name}`, new Date().toISOString());
};

test.describe("with a mouse", () => {
  for (const width of [0, 700]) test(`on a row, its icon or its line, what is of other tickets dims${width ? ", also in a narrow window" : ""}`, async ({ page, choreo }) => {
    test.skip(width > 0 && isPhone(page), "a phone is narrow already");
    if (width) await page.setViewportSize({ width, height: 900 });
    await open(page, choreo);
    const all = await orders(page);
    const row = rows(page).last(), order = Number(await row.locator(".ticket-number").getAttribute("data-order"));
    const others = all.filter((each) => each !== order && each !== 0);
    for (const part of ["time", "[data-icon]"]) {
      await pointAt(page, row.locator(part));
      await expect.poll(() => shownAs(page)).toEqual({ lit: [0, order], dim: others });
      await page.mouse.move(1, 1);
      await expect.poll(() => orders(page)).toEqual(all);
    }
    // On a line that only goes by: that of another ticket than the row's.
    const passing = row.locator("line[data-line]").first();
    const whose = (await passing.getAttribute("data-line"))!;
    expect(whose).not.toBe(await row.getAttribute("data-of"));
    const { y } = await boxOf(row), { x } = await boxOf(passing);
    await page.mouse.move(x, y + 3);
    await page.mouse.move(x + 1, y + 3);
    await expect.poll(async () => (await shownAs(page)).dim).toContain(order);
    expect((await orders(page)).length).toBe(2);
    await expect.poll(() => timeline(page).locator("line[data-line]").evaluateAll((all) => [...new Set(all.filter((each) => getComputedStyle(each).opacity === "1").map((each) => each.getAttribute("data-line")))])).toEqual([whose]);
  });

  test("the number swells with the mouse on its row, and more with the mouse on itself", async ({ page, choreo }) => {
    test.skip(isPhone(page), "nothing hovers on a phone");
    await open(page, choreo);
    const row = rows(page).last(), number = row.locator("[data-number]");
    const width = async () => (await boxOf(number)).width;
    const before = await width();
    await pointAt(page, row.locator("time"));
    await expect.poll(width).toBeGreaterThan(before * 1.05);
    const little = await width();
    await pointAt(page, number);
    await expect.poll(width).toBeGreaterThan(little * 1.1);
  });

  test("on the number the rows of others between fold, what is under the mouse stays, and the page is where it was once the mouse leaves", async ({ page, choreo }) => {
    await open(page, choreo);
    for (const [order, which, up] of [[AT_FOOT, "last", false], [ABOVE, "first", true]] as const) {
      if (up) { await scrollTo(page, rowsOf(page, order).first()); await (await scrolled(page)).evaluate((all) => all.scrollBy({ top: 120, behavior: "instant" })); }
      const row = rowsOf(page, order)[which](), number = row.locator("[data-number]");
      const start = await placeOf(page);
      const count = await rows(page).count();
      const { y } = await boxOf(number);
      const moves = await watch(page, number);
      await pointAt(page, number);
      await expect(dots(page).first()).toBeVisible();
      await settled(page);
      // Nothing comes or goes while the mouse rests there.
      const changes = await timeline(page).evaluate((own) => new Promise<number>((done) => { let count = 0; const seen = new MutationObserver((all) => { count += all.filter(({ target }) => (target as Element).matches("[role=list]")).length; }); seen.observe(own, { childList: true, subtree: true }); setTimeout(() => { seen.disconnect(); done(count); }, 600); }));
      expect(changes).toBe(0);
      // It swells around its middle, which is what stays.
      expect(await moves()).toBeLessThanOrEqual(1.5);
      for (const each of await rowsOf(page, order).all()) await expect(each).toBeInViewport({ ratio: 1 });
      // The dots say how many there are of them.
      const counts = (await dots(page).allTextContents()).map(Number);
      expect(counts.reduce((sum, each) => sum + each, 0)).toBe(count - (await rows(page).count()));
      // Anywhere on the ticket it stays so, as on the dots.
      await pointAt(page, row.locator("time"));
      await page.waitForTimeout(400);
      await expect(dots(page).first()).toBeVisible();
      await pointAt(page, dots(page).first());
      await page.waitForTimeout(400);
      await expect(dots(page).first()).toBeVisible();
      await page.mouse.move(1, 1);
      await expect(dots(page)).toHaveCount(0);
      await settled(page);
      expect(await rows(page).count()).toBe(count);
      expect(Math.abs((await placeOf(page)) - start)).toBeLessThanOrEqual(1);
      expect(Math.abs((await boxOf(number)).y - y)).toBeLessThanOrEqual(1);
    }
  });

  test("where a ticket's rows fit only elsewhere, they go there and the mouse is still on one of them", async ({ page, choreo }) => {
    await open(page, choreo);
    // Its first row is the last one in view.
    await scrollTo(page, rowsOf(page, ABOVE).first());
    await (await scrolled(page)).evaluate((all, by) => all.scrollBy({ top: -by, behavior: "instant" }), isPhone(page) ? 200 : 150);
    const start = await placeOf(page);
    await pointAt(page, rowsOf(page, ABOVE).first().locator("[data-number]"));
    await expect(dots(page).first()).toBeVisible();
    await settled(page);
    await page.waitForTimeout(400);
    await expect(dots(page).first()).toBeVisible();
    for (const each of await rowsOf(page, ABOVE).all()) await expect(each).toBeInViewport({ ratio: 1 });
    await page.mouse.move(1, 1);
    await expect(dots(page)).toHaveCount(0);
    expect(Math.abs((await placeOf(page)) - start)).toBeLessThanOrEqual(1);
  });

  test("a mouse that only passes a number folds nothing", async ({ page, choreo }) => {
    await open(page, choreo);
    const row = rows(page).last();
    await pointAt(page, row.locator("[data-number]"));
    await pointAt(page, row.locator("time"));
    await page.waitForTimeout(400);
    await expect(dots(page)).toHaveCount(0);
  });

  test("new rows that come while rows are folded move nothing, and the newest shows once the mouse leaves", async ({ page, choreo }) => {
    await open(page, choreo);
    const order = AT_FOOT, number = rowsOf(page, order).last().locator("[data-number]");
    await pointAt(page, number);
    await expect(dots(page).first()).toBeVisible();
    await settled(page);
    const own = await rowsOf(page, order).count();
    const moves = await watch(page, number);
    begin(choreo, "review-opus/1");
    await expect(rows(page).last()).toContainText("Review 1");
    begin(choreo, "review-fable/2", "build-1207-1");
    await expect.poll(() => rowsOf(page, order).count()).toBe(own + 1);
    await settled(page);
    expect(await moves()).toBeLessThanOrEqual(1.5);
    for (const each of await rowsOf(page, order).all()) await expect(each).toBeInViewport({ ratio: 1 });
    await page.mouse.move(1, 1);
    await expect(dots(page)).toHaveCount(0);
    await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
    await expect(page.getByRole("button", { name: "To the newest" })).toHaveCount(0);
  });
});

test.describe("by touch", () => {
  test.beforeEach(({ page }) => test.skip(!isPhone(page), "a phone is touched"));
  for (const again of ["the number", "the dots"]) test(`a tap on the number dims and folds, and one on ${again} puts all back`, async ({ page, choreo }) => {
    await open(page, choreo);
    const all = await orders(page), start = await placeOf(page);
    const number = rowsOf(page, AT_FOOT).last().locator("[data-number]");
    await number.tap();
    await expect(dots(page).first()).toBeVisible();
    await expect.poll(() => orders(page)).toEqual([0, AT_FOOT]);
    await settled(page);
    await expect(number).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(400);
    await expect(dots(page).first()).toBeVisible();
    await (again === "the dots" ? dots(page).first() : number).tap();
    await expect(dots(page)).toHaveCount(0);
    await expect.poll(() => orders(page)).toEqual(all);
    expect(Math.abs((await placeOf(page)) - start)).toBeLessThanOrEqual(1);
    await expect(page).toHaveURL(/timeline$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the newest is a press away while rows are folded", async ({ page, choreo }) => {
    await open(page, choreo);
    await scrollTo(page, rowsOf(page, ABOVE).first());
    await rowsOf(page, ABOVE).first().locator("[data-number]").tap();
    await expect(dots(page).first()).toBeVisible();
    await page.getByRole("button", { name: "To the newest" }).tap();
    await expect(dots(page)).toHaveCount(0);
    await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  });
});

test("the keyboard does the same, and with reduced motion nothing slides", async ({ page, choreo }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, choreo);
  const all = await orders(page), start = await placeOf(page);
  const number = rowsOf(page, AT_FOOT).last().locator("[data-number]");
  for (const back of ["Enter", "Escape", "the dots"]) {
    await number.focus();
    const slides = await page.evaluateHandle(() => { const seen: string[] = []; const own = Element.prototype.animate; Element.prototype.animate = function (...given) { seen.push("moved"); return own.apply(this, given); }; return seen; });
    await page.keyboard.press("Enter");
    await expect(dots(page).first()).toBeVisible();
    await expect(number).toHaveAttribute("aria-pressed", "true");
    await expect(number).toBeFocused();
    await expect.poll(() => orders(page)).toEqual([0, AT_FOOT]);
    if (back === "the dots") await dots(page).first().focus();
    await page.keyboard.press(back === "the dots" ? "Enter" : back);
    await expect(dots(page)).toHaveCount(0);
    await expect(number).toBeFocused();
    await expect.poll(() => orders(page)).toEqual(all);
    expect(Math.abs((await placeOf(page)) - start)).toBeLessThanOrEqual(1);
    expect(await slides.jsonValue()).toEqual([]);
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a tooltip has the title, only where that is cut off, in the timeline and the list of tickets", async ({ page, choreo }) => {
  const long = "A title that is long enough to need all of the room that there is in a row, on a phone as on a wide screen, and then some more of it ".repeat(3).trim();
  await open(page, choreo);
  const row = rowsOf(page, 9).last();
  const tipOf = (of: Locator) => of.evaluate((own) => own.closest("[title]")?.getAttribute("title") ?? null);
  const retitle = (title: string) => void choreo.db.prepare("update workflow_steps set result_json = json_set(result_json, '$.tickets[7].title', ?) where name = 'graph/start'").run(title);
  retitle("Short");
  await expect(row).toContainText("Short");
  await row.scrollIntoViewIfNeeded();
  await pointAt(page, row.locator("[data-number]"));
  await expect.poll(() => tipOf(row.locator(".ticket-number"))).toBe(null);
  await page.mouse.move(1, 1);
  retitle(long);
  await expect(row).toContainText("A title that is long");
  await row.scrollIntoViewIfNeeded();
  await pointAt(page, row.locator("time"));
  await expect.poll(() => tipOf(row.locator("[data-whole]"))).toBe(long);
  await expect.poll(() => tipOf(row.locator(".ticket-number"))).toBe(long);
  await page.goto(`${choreo.url}/#/notebook-940/tickets`);
  const landed = page.locator("[data-stage=landed]").getByRole("button", { name: /^Landed/ });
  if (await landed.count()) await landed.click();
  const item = (order: number) => page.locator("[data-slot=item]").filter({ has: page.locator(`.ticket-number[data-order="${order}"]`) });
  for (const [order, tip] of [[9, long], [11, null]] as const) {
    await item(order).scrollIntoViewIfNeeded();
    await item(order).hover({ position: { x: 20, y: 14 } });
    await expect.poll(() => tipOf(item(order).locator(".ticket-number"))).toBe(tip);
  }
});
