// Following one ticket in the project's timeline: what is of others dims, and the rows between its own fold.
import type { Locator, Page } from "@playwright/test";
import { REST_MS } from "../../web/src/lib/fold.ts";
import { fillLongRun } from "./long-run.ts";
import { addThread, expect, test, type Choreo } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const timeline = (page: Page) => page.locator("[data-timeline]");
const rows = (page: Page) => timeline(page).locator("[data-row]");
const rowsOf = (page: Page, order: number) => rows(page).filter({ has: page.locator(`.ticket-number[data-order="${order}"]`) });
const boxOf = async (of: Locator) => (await of.boundingBox())!;
// As it opens, this ticket has its last row in view and its first one not. The other is further up.
const AT_FOOT = 20, ABOVE = 16;
const open = async (page: Page, choreo: Choreo, height = 600, midnight = false) => {
  if (!isPhone(page)) await page.setViewportSize({ width: page.viewportSize()!.width, height });
  fillLongRun(choreo);
  if (midnight) {
    // Wherever the clock is now, a day begins two minutes after ticket 22 does.
    const { at } = choreo.db.prepare("select started_at as at from workflow_steps where run_id = 'build-1214-1' and name = 'implement'").get() as { at: string };
    const back = `-${Math.round((Date.parse(at) + 2 * 60_000) % 86_400_000 / 1000)} seconds`;
    for (const table of ["runs", "steps"]) choreo.db.exec(`update workflow_${table} set started_at = strftime('%Y-%m-%dT%H:%M:%fZ', started_at, '${back}'), ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', ended_at, '${back}')`);
  }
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
// As a finger does, whatever lies over it there.
const tap = async (page: Page, of: Locator) => { const { x, y, width, height } = await boxOf(of); await page.touchscreen.tap(x + width / 2, y + height / 2); };
const numberOf = (row: Locator) => row.locator("[data-number]");
const orders = async (page: Page) => (await shownAs(page)).lit;
const dots = (page: Page) => timeline(page).getByRole("button", { name: /^Show \d+ rows? of others$/ }).locator("..");
const scrolled = (page: Page) => timeline(page).evaluateHandle((own) => own.closest<HTMLElement>("[data-scrolls]") ?? document.documentElement);
const placeOf = async (page: Page) => (await scrolled(page)).evaluate((all) => all.scrollTop);
const left = async (page: Page) => (await scrolled(page)).evaluate((all) => Math.round(all.scrollHeight - all.scrollTop - (all === document.documentElement ? innerHeight : all.clientHeight)));
const scrollTo = async (page: Page, row: Locator) => { await row.evaluate((own) => own.scrollIntoView({ block: "center", behavior: "instant" })); await expect(page.getByRole("button", { name: "To the newest" })).toBeVisible(); };
// Until nothing slides any more.
const settled = (page: Page) => expect.poll(() => page.evaluate(() => document.querySelectorAll("[data-slides]").length > 0 && [...document.querySelectorAll("[data-slides]")].every((each) => each.getAnimations().length === 0))).toBe(true);
// Holds all slides as they begin, as on a busy machine, until `goOn`.
const holdSlides = (page: Page) => page.evaluateHandle(() => {
  const all: Animation[] = [], own = Element.prototype.animate;
  Element.prototype.animate = function (...given) { const each = own.apply(this, given); each.pause(); all.push(each); return each; };
  return { all, goOn: () => { Element.prototype.animate = own; for (const each of all) if (each.playState === "paused") each.play(); } };
});
// Has the mouse do something right after the rows were told to fold or to go back, before the page can have drawn that by itself: as on a busy machine, where
// that takes a while. `at` is where it moves to, or null where it leaves the timeline. The browser's own
// mouse is elsewhere, and nothing more is heard of it.
const thenAtOnce = (page: Page, rested: number, at: { x: number; y: number } | null) => page.evaluate(({ rested, at }) => {
  const own = window.setTimeout;
  window.setTimeout = ((act: () => void, after?: number, ...given: unknown[]) => own(after !== rested ? act : () => {
    window.setTimeout = own;
    act();
    const event = at ? new PointerEvent("pointermove", { pointerType: "mouse", clientX: at.x, clientY: at.y, bubbles: true }) : new PointerEvent("pointerleave", { pointerType: "mouse" });
    document.querySelector("[data-timeline]")!.dispatchEvent(event);
    window.addEventListener("pointermove", (late) => late.stopImmediatePropagation(), { capture: true });
  }, after, ...given)) as typeof window.setTimeout;
}, { rested, at });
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
// The chat beside the timeline, where the key ` puts it over all of that.
const putChatBeside = async (page: Page) => {
  const tab = await boxOf(page.getByRole("tab", { name: "Chat" })), panel = await boxOf(timeline(page));
  await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2);
  await page.mouse.down();
  await page.mouse.move(panel.x + panel.width - 30, 400, { steps: 15 });
  await page.mouse.up();
  await expect(page.locator("[data-panel=chat]")).toBeVisible();
  await expect(rows(page).last()).toBeVisible();
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1); // Made narrower, the timeline goes back to its foot.
};
// Puts a row so far down the screen.
const putAt = async (page: Page, row: Locator, y: number) => { const at = (await boxOf(row)).y; await (await scrolled(page)).evaluate((all, by) => all.scrollBy({ top: by, behavior: "instant" }), at - y); await expect.poll(async () => Math.abs((await boxOf(row)).y - y)).toBeLessThanOrEqual(1); };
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
    const { y: top, height } = await boxOf(row), { x } = await boxOf(passing), y = top + height - 6; // Below the curve with which the row's own begins.
    await page.mouse.move(x, y);
    await page.mouse.move(x + 1, y);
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
    test.slow(); // It goes through a long run more than once, and with a trace WebKit takes about twice as long.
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
    const start = await placeOf(page), number = numberOf(rowsOf(page, ABOVE).first());
    await pointAt(page, number);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    await settled(page);
    await page.waitForTimeout(400);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    expect(await page.locator("[data-row]:hover, [data-slides]:hover [data-folded]").first().getAttribute("data-of")).toBe(await rowsOf(page, ABOVE).first().getAttribute("data-of"));
    for (const each of await rowsOf(page, ABOVE).all()) await expect(each).toBeInViewport({ ratio: 1 });
    await page.mouse.move(1, 1);
    await expect(number).toHaveAttribute("aria-pressed", "false");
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
    test.slow(); // It waits for what the page reads twice.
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

test.describe("with a mouse that goes on", () => {
  test.use({ timezoneId: "UTC" });
  test("from one ticket's number to another's in one step, the other is brought out", async ({ page, choreo }) => {
    await open(page, choreo);
    const start = await placeOf(page);
    await pointAt(page, numberOf(rowsOf(page, 23).last()));
    await expect.poll(() => orders(page)).toEqual([0, 23]);
    await page.waitForTimeout(400);
    const { x, y, width, height } = await boxOf(numberOf(rowsOf(page, AT_FOOT).last()));
    await page.mouse.move(x + width / 2, y + height / 2);
    await expect(dots(page).first()).toBeVisible();
    await expect.poll(() => orders(page)).toEqual([0, AT_FOOT]);
    for (const each of await rowsOf(page, AT_FOOT).all()) await expect(each).toBeInViewport({ ratio: 1 });
    await page.mouse.move(1, 1);
    await expect(dots(page)).toHaveCount(0);
    expect(Math.abs((await placeOf(page)) - start)).toBeLessThanOrEqual(1);
  });

  test("the number is the row's link for every press of the mouse", async ({ page, choreo }) => {
    await open(page, choreo);
    const number = numberOf(rows(page).last());
    const { x, y, width, height } = await boxOf(number);
    const at = [x + width / 2, y + height / 2] as const;
    // The middle and the right button, which the browser knows what to do with on a link.
    const seen = await page.evaluateHandle(() => {
      const seen: string[] = [];
      for (const each of ["auxclick", "contextmenu"]) document.addEventListener(each, (event) => { seen.push(`${each} ${(event.target as Element).closest("a")?.getAttribute("href")}`); event.preventDefault(); });
      return seen;
    });
    await page.mouse.click(...at, { button: "middle" });
    await page.mouse.click(...at, { button: "right" });
    const href = "#/notebook-940/timeline/1209";
    await expect.poll(async () => [...new Set(await seen.jsonValue())].sort()).toEqual(expect.arrayContaining([`auxclick ${href}`, `contextmenu ${href}`]));
    // One that drifts along the row before it is let go.
    await page.mouse.move(...at);
    await page.mouse.down();
    await page.mouse.move(at[0] + 150, at[1], { steps: 5 });
    await page.mouse.up();
    await expect(page).toHaveURL(/timeline\/1209$/);
  });

  test("where all rows of a ticket fit once the page moves a little, none fold", async ({ page, choreo }) => {
    await open(page, choreo, 900);
    // Its first row is cut off a little at the top.
    const row = rowsOf(page, ABOVE).first();
    await scrollTo(page, row);
    await row.evaluate((own) => {
      const scrolls = own.closest<HTMLElement>("[data-scrolls]");
      const top = scrolls ? scrolls.getBoundingClientRect().top : document.querySelector("[role=tablist]")!.getBoundingClientRect().bottom;
      (scrolls ?? document.documentElement).scrollBy({ top: own.getBoundingClientRect().top - top + 5, behavior: "instant" });
    });
    const room = await row.evaluate((own, last) => { const scrolls = own.closest<HTMLElement>("[data-scrolls]"); return (scrolls ? scrolls.getBoundingClientRect().bottom : innerHeight) - last!.getBoundingClientRect().bottom; }, await rowsOf(page, ABOVE).last().elementHandle());
    test.skip(room < 20, "its rows need more than this screen");
    const count = await rows(page).count();
    await pointAt(page, numberOf(row));
    await expect(numberOf(row)).toHaveAttribute("aria-pressed", "true");
    await settled(page);
    await expect(row).toBeInViewport({ ratio: 1 });
    await expect(dots(page)).toHaveCount(0);
    expect(await rows(page).count()).toBe(count);
  });

  for (const how of ["another tab", "a panel over it"]) test(`once the timeline was hidden by ${how}, nothing stays dim or folded`, async ({ page, choreo }) => {
    test.skip(isPhone(page), "a phone has no dock");
    if (how === "a panel over it") await page.addInitScript(() => localStorage.clear());
    await open(page, choreo);
    const all = await orders(page), count = await rows(page).count();
    if (how === "a panel over it") {
      await putChatBeside(page);
    }
    await pointAt(page, numberOf(rowsOf(page, AT_FOOT).last()));
    await expect(dots(page).first()).toBeVisible();
    if (how === "another tab") await page.keyboard.press("Control+BracketRight");
    else { await page.locator("[data-panel=chat]").focus(); await page.keyboard.press("`"); }
    await expect(rows(page).last()).toBeHidden();
    await page.mouse.move(1, 1);
    await page.keyboard.press(how === "another tab" ? "Control+BracketLeft" : "`");
    await expect(rows(page).last()).toBeVisible();
    await expect(dots(page)).toHaveCount(0);
    expect(await rows(page).count()).toBe(count);
    await expect.poll(() => orders(page)).toEqual(all);
    await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  });

  test("a timeline that was scrolled while rows were folded, and then hidden, comes back with the ticket where it was", async ({ page, choreo }) => {
    test.skip(isPhone(page), "a phone has no dock");
    await open(page, choreo, 700);
    await putChatBeside(page);
    const row = rowsOf(page, ABOVE).last();
    await scrollTo(page, row);
    await pointAt(page, numberOf(row));
    await expect(dots(page).first()).toBeVisible();
    await settled(page);
    const folded = await placeOf(page);
    await page.mouse.wheel(0, -60);
    await expect.poll(() => placeOf(page)).toBeLessThan(folded - 50);
    const { y } = await boxOf(row);
    await page.locator("[data-panel=chat]").focus();
    await page.keyboard.press("`");
    await expect(row).toBeHidden();
    await page.mouse.move(1, 1);
    await page.keyboard.press("`");
    await expect(row).toBeVisible();
    await expect(dots(page)).toHaveCount(0);
    await expect.poll(async () => Math.abs((await boxOf(row)).y - y)).toBeLessThanOrEqual(1);
  });

  for (const [under, order, y] of [["the heading of a day", 22, 582], ["the line of another ticket", AT_FOOT, 617]] as const) test(`where the page moves, ${under} does not come under the mouse and undo it`, async ({ page, choreo }) => {
    test.skip(isPhone(page), "as measured on a wide screen");
    await open(page, choreo, 700, order === 22);
    const row = rowsOf(page, order).first();
    await putAt(page, row, y);
    const number = numberOf(row);
    const box = await boxOf(number), mouse = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await pointAt(page, number);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    await settled(page);
    expect(Math.abs((await boxOf(row)).y - y)).toBeGreaterThan(5); // Or there is nothing to see here.
    await page.mouse.move(mouse.x + 1, mouse.y);
    await page.waitForTimeout(500);
    await expect(number).toHaveAttribute("aria-pressed", "true");
  });

  test("a mouse that moves while the rows still slide changes nothing, however long they take", async ({ page, choreo }) => {
    test.skip(isPhone(page), "as measured on a wide screen");
    test.slow(); // It looks at each moment of the slides, which takes WebKit a while.
    await open(page, choreo, 700);
    const row = rowsOf(page, AT_FOOT).first(), number = numberOf(row);
    await putAt(page, row, 617);
    const box = await boxOf(number), mouse = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const slides = await holdSlides(page);
    await pointAt(page, number);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    // On their way they leave the mouse on nothing of the ticket, such as the room between two rows.
    const isOff = await slides.evaluate(({ all }, { x, y, ticket }) => {
      const end = Math.max(...all.map((each) => Number(each.effect!.getComputedTiming().endTime)));
      for (let at = 0; at < end; at += 1) {
        for (const each of all) each.currentTime = at;
        const under = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-row], [data-folded]");
        if (under?.dataset.of !== ticket) return true;
      }
      return false;
    }, { ...mouse, ticket: (await row.getAttribute("data-of"))! });
    expect(isOff).toBe(true);
    await page.mouse.move(mouse.x + 1, mouse.y);
    await page.waitForTimeout(600);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    await slides.evaluate(({ goOn }) => goOn());
    await settled(page);
    await page.waitForTimeout(500);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    // Once they are there, the mouse is heard again.
    await page.mouse.move(1, 1);
    await expect(number).toHaveAttribute("aria-pressed", "false");
  });

  test("a mouse that moves right after the rows were told to fold does not have them slide anew", async ({ page, choreo }) => {
    test.skip(isPhone(page), "as measured on a wide screen");
    await open(page, choreo, 700);
    const row = rowsOf(page, AT_FOOT).first(), number = numberOf(row);
    await putAt(page, row, 617);
    const box = await boxOf(number);
    const slides = await holdSlides(page);
    await thenAtOnce(page, REST_MS.fold, { x: box.x + box.width / 2 + 1, y: box.y + box.height / 2 });
    await pointAt(page, number);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(500);
    const states = await slides.evaluate(({ all }) => all.map(({ playState }) => playState));
    expect(states.length).toBeGreaterThan(0);
    expect(new Set(states)).toEqual(new Set(["paused"]));
    await slides.evaluate(({ goOn }) => goOn());
    await settled(page);
    await expect(number).toHaveAttribute("aria-pressed", "true");
  });

  test("a ticket is put back where the mouse leaves right after the rows were told to fold", async ({ page, choreo }) => {
    test.skip(isPhone(page), "as measured on a wide screen");
    await open(page, choreo, 700);
    const row = rowsOf(page, AT_FOOT).first(), number = numberOf(row);
    await putAt(page, row, 617);
    const { y } = await boxOf(row), count = await rows(page).count();
    const slides = await holdSlides(page);
    await thenAtOnce(page, REST_MS.fold, null);
    await pointAt(page, number);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    await slides.evaluate(({ goOn }) => goOn());
    await expect(number).toHaveAttribute("aria-pressed", "false");
    await expect(dots(page)).toHaveCount(0);
    await settled(page);
    expect(await rows(page).count()).toBe(count);
    expect(Math.abs((await boxOf(row)).y - y)).toBeLessThanOrEqual(1);
  });

  test("a mouse that comes back to the number right after the rows were told to go back brings the ticket out again", async ({ page, choreo }) => {
    test.skip(isPhone(page), "as measured on a wide screen");
    await open(page, choreo, 700);
    const row = rowsOf(page, AT_FOOT).first(), number = numberOf(row);
    await putAt(page, row, 617);
    const box = await boxOf(number);
    await pointAt(page, number);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    await settled(page);
    const slides = await holdSlides(page);
    await thenAtOnce(page, REST_MS.back, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await page.mouse.move(1, 1);
    await expect(number).toHaveAttribute("aria-pressed", "false");
    await slides.evaluate(({ goOn }) => goOn());
    await expect(number).toHaveAttribute("aria-pressed", "true");
  });

  test("a ticket that the mouse left while its rows slide is put back, also when a new row of it comes before they rest", async ({ page, choreo }) => {
    test.skip(isPhone(page), "as measured on a wide screen");
    await open(page, choreo, 700);
    const row = rowsOf(page, AT_FOOT).first(), number = numberOf(row);
    await putAt(page, row, 617);
    const { y } = await boxOf(row), count = await rows(page).count(), own = await rowsOf(page, AT_FOOT).count();
    const slides = await holdSlides(page);
    await pointAt(page, number);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    const first = await slides.evaluate(({ all }) => all.length);
    expect(first).toBeGreaterThan(0);
    await page.mouse.move(1, 1);
    begin(choreo, "review-fable/2", "build-1207-1");
    await expect.poll(() => rowsOf(page, AT_FOOT).count()).toBe(own + 1);
    // Others took the place of the first slides, and are held too.
    await expect.poll(() => slides.evaluate(({ all }, first) => all.slice(0, first).every((each) => each.playState === "idle") && all.slice(first).some((each) => each.playState === "paused"), first)).toBe(true);
    await slides.evaluate(({ goOn }) => goOn());
    await expect(number).toHaveAttribute("aria-pressed", "false");
    await expect(dots(page)).toHaveCount(0);
    await settled(page);
    expect(await rows(page).count()).toBe(count + 1);
    expect(Math.abs((await boxOf(row)).y - y)).toBeLessThanOrEqual(1);
  });

  for (const [which, isStill] of [["that is still under it once the rows rest is brought out", true], ["that slides away from under it folds nothing, nor does what comes there", false]] as const) test(`with two new rows in a row, a number that the mouse went to between them and ${which}`, async ({ page, choreo }) => {
    test.skip(isPhone(page), "as measured on a wide screen");
    test.slow(); // It waits for what the page reads twice.
    await open(page, choreo, 700);
    const row = rowsOf(page, AT_FOOT).first(), number = numberOf(row);
    await putAt(page, row, 617);
    await pointAt(page, number);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    await settled(page);
    const own = await rowsOf(page, AT_FOOT).count();
    const slides = await holdSlides(page);
    begin(choreo, "review-fable/2", "build-1207-1");
    await expect.poll(() => rowsOf(page, AT_FOOT).count()).toBe(own + 1);
    await expect.poll(() => slides.evaluate(({ all }) => all.length)).toBeGreaterThan(0);
    // Held where the rows all but are where they go, or else where they begin.
    await slides.evaluate(({ all }, isStill) => { for (const each of all) each.currentTime = isStill ? Number(each.effect!.getComputedTiming().endTime) - 1 : 0; }, isStill);
    const other = numberOf(timeline(page).locator(`[data-row^="agent build-${isStill ? "1224-1 review-opus/2" : "1223-1 review-opus/1"} "]`));
    const { x, y, width, height } = await boxOf(other), mouse = { x: x + width / 2, y: y + height / 2 };
    await page.mouse.move(mouse.x, mouse.y);
    begin(choreo, "fix/3", "build-1207-1");
    await expect.poll(() => rowsOf(page, AT_FOOT).count()).toBe(own + 2);
    await slides.evaluate(({ goOn }) => goOn());
    await expect(number).toHaveAttribute("aria-pressed", "false");
    if (isStill) return expect(other).toHaveAttribute("aria-pressed", "true");
    await settled(page);
    await page.waitForTimeout(500);
    await expect(timeline(page).locator("[data-number][aria-pressed=true]")).toHaveCount(0);
  });

  for (const [how, goesOn, restsFirst] of [["goes on while rows slide", true, false], ["stays there while rows slide", false, false], ["stays there until they rest", false, true]] as const) test(`a ticket is put back where the row that the mouse went to is gone before it brings out another, and the mouse ${how}`, async ({ page, choreo }) => {
    test.skip(isPhone(page), "as measured on a wide screen");
    test.slow(); // It waits for what the page reads twice.
    await open(page, choreo, 700);
    const row = rowsOf(page, AT_FOOT).first(), number = numberOf(row);
    await putAt(page, row, 617);
    await pointAt(page, number);
    await expect(number).toHaveAttribute("aria-pressed", "true");
    await settled(page);
    // How long the mouse has to rest before rows fold is held too.
    const rest = await page.evaluateHandle((fold) => {
      const own = window.setTimeout, held: (() => void)[] = [];
      window.setTimeout = ((act: () => void, after?: number, ...given: unknown[]) => after === fold ? (held.push(act), -held.length) : own(act, after, ...given)) as typeof window.setTimeout;
      return { held, end: () => { window.setTimeout = own; for (const each of held) each(); } };
    }, REST_MS.fold);
    const other = timeline(page).locator('[data-row^="agent build-1224-1 review-opus/2 "]');
    await pointAt(page, numberOf(other));
    await expect.poll(() => rest.evaluate(({ held }) => held.length)).toBe(1);
    // Meanwhile a new row of the first one starts slides, and the row that the mouse went to goes.
    const own = await rowsOf(page, AT_FOOT).count();
    const slides = await holdSlides(page);
    begin(choreo, "review-fable/2", "build-1207-1");
    await expect.poll(() => rowsOf(page, AT_FOOT).count()).toBe(own + 1);
    await expect.poll(() => slides.evaluate(({ all }) => all.length)).toBeGreaterThan(0);
    if (goesOn) await page.mouse.move(1, 1);
    // The server reads the steps of a run that ended again only once it ended at another time.
    choreo.db.exec("delete from workflow_steps where run_id = 'build-1224-1' and name = 'review-opus/2'; update workflow_runs set ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', ended_at, '+1 second') where run_id = 'build-1224-1'");
    await expect(other).toHaveCount(0);
    if (restsFirst) { await slides.evaluate(({ goOn }) => goOn()); await settled(page); }
    await rest.evaluate(({ end }) => end());
    if (!restsFirst) await slides.evaluate(({ goOn }) => goOn());
    await expect(number).toHaveAttribute("aria-pressed", "false");
    // What comes under a mouse that stays was not pointed at, so it folds nothing.
    await settled(page);
    await page.waitForTimeout(500);
    await expect(timeline(page).locator("[data-number][aria-pressed=true]")).toHaveCount(0);
  });

  test("the curve with which a line comes back to the run's is of its ticket", async ({ page, choreo }) => {
    await open(page, choreo);
    // One that ends in a row of its own ticket, so that the others are dim only if the curve is pointed at, or the row is.
    const curve = timeline(page).locator("path[data-of]").last();
    const whose = (await curve.getAttribute("data-of"))!;
    const at = await curve.evaluate((own) => { own.scrollIntoView({ block: "center" }); const path = own as unknown as SVGPathElement; const { x, y } = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!); return { x, y }; });
    await page.mouse.move(at.x - 1, at.y);
    await page.mouse.move(at.x, at.y);
    await expect.poll(() => timeline(page).locator("line[data-line]").evaluateAll((all) => [...new Set(all.filter((each) => getComputedStyle(each).opacity === "1").map((each) => each.getAttribute("data-line")))])).toEqual([whose]);
  });
});

test("what an agent reported stays open while its row is folded", async ({ page, choreo }) => {
  await open(page, choreo);
  addThread(choreo.db, "looks-on", { title: "Coordinator" });
  // Between two rows of the ticket, and so old that it is further up.
  const between = choreo.db.prepare("select started_at as at from workflow_steps where run_id = 'build-1221-1' and name = 'implement'").get() as { at: string };
  choreo.db.prepare("insert into workflow_steps values ('spec', 'coordinate/3', 'agent', 'completed', null, 'looks-on', ?, ?, ?)").run(new Date(Date.parse(between.at) + 15 * 60_000).toISOString(), between.at, JSON.stringify({ findings: [{ summary: "One thing", blocking: false }] }));
  const reported = rows(page).filter({ hasText: "Coordinator, turn 3" });
  await expect(reported).toHaveCount(1);
  await reported.evaluate((own) => own.scrollIntoView({ block: "center", behavior: "instant" }));
  const opens = reported.getByRole("button", { name: "What it reported" });
  await opens.click();
  await expect(opens).toHaveAttribute("aria-expanded", "true");
  // A short page, in which all between has to fold.
  const last = numberOf(rowsOf(page, ABOVE).last());
  await page.setViewportSize({ width: page.viewportSize()!.width, height: isPhone(page) ? 560 : 420 });
  await last.evaluate((own) => own.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.mouse.move(1, 1);
  const top = () => last.evaluate((own) => own.getBoundingClientRect().top);
  await expect.poll(async () => { const was = await top(); await page.waitForTimeout(150); return (await top()) - was; }).toBe(0); // The window was just made smaller.
  const before = (await boxOf(last)).y;
  await last.focus();
  await page.keyboard.press("Enter");
  await expect(reported).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(opens).toHaveAttribute("aria-expanded", "true");
  await settled(page);
  expect(Math.abs((await boxOf(last)).y - before)).toBeLessThanOrEqual(1);
});

test("the way to the newest shows as the reader scrolls while rows are folded", async ({ page, choreo }) => {
  await open(page, choreo);
  const newest = page.getByRole("button", { name: "To the newest" });
  await numberOf(rowsOf(page, AT_FOOT).last()).focus();
  await page.keyboard.press("Enter");
  await expect(dots(page).first()).toBeVisible();
  await settled(page);
  const scrollBy = async (by: number) => (await scrolled(page)).evaluate((all, by) => all.scrollBy({ top: by, behavior: "instant" }), by);
  await scrollBy(-700);
  await expect(newest).toBeVisible();
  await expect(dots(page).first()).toBeAttached();
  await scrollBy(5000);
  await expect(newest).toHaveCount(0);
  await scrollBy(-700);
  await newest.click();
  await expect(dots(page)).toHaveCount(0);
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
});

test.describe("by touch", () => {
  test.beforeEach(({ page }) => test.skip(!isPhone(page), "a phone is touched"));
  for (const again of ["the number", "the dots"]) test(`a tap on the number dims and folds, and one on ${again} puts all back`, async ({ page, choreo }) => {
    await open(page, choreo);
    const all = await orders(page), start = await placeOf(page);
    const number = rowsOf(page, AT_FOOT).last().locator("[data-number]");
    await tap(page, number);
    await expect(dots(page).first()).toBeVisible();
    await expect.poll(() => orders(page)).toEqual([0, AT_FOOT]);
    await settled(page);
    await expect(number).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(400);
    await expect(dots(page).first()).toBeVisible();
    await tap(page, again === "the dots" ? dots(page).first() : number);
    await expect(dots(page)).toHaveCount(0);
    await expect.poll(() => orders(page)).toEqual(all);
    expect(Math.abs((await placeOf(page)) - start)).toBeLessThanOrEqual(1);
    await expect(page).toHaveURL(/timeline$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a tap on another ticket's number goes on to that one, and opens nothing", async ({ page, choreo }) => {
    await open(page, choreo);
    await tap(page, numberOf(rowsOf(page, 23).last()));
    await expect.poll(() => orders(page)).toEqual([0, 23]);
    await settled(page);
    await tap(page, numberOf(rowsOf(page, AT_FOOT).last()));
    await expect.poll(() => orders(page)).toEqual([0, AT_FOOT]);
    await expect(dots(page).first()).toBeVisible();
    await expect(page).toHaveURL(/timeline$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // It stays so as the page scrolls.
    await settled(page);
    await (await scrolled(page)).evaluate((all) => all.scrollBy({ top: -500, behavior: "instant" }));
    await page.waitForTimeout(600);
    expect(await orders(page)).toEqual([0, AT_FOOT]);
    await expect(dots(page).first()).toBeAttached();
    // Elsewhere on a row a tap opens the details, as ever.
    await (await scrolled(page)).evaluate((all) => all.scrollBy({ top: 5000, behavior: "instant" }));
    await tap(page, rowsOf(page, AT_FOOT).last().locator("time"));
    await expect(page).toHaveURL(/timeline\/1207$/);
  });

  test("the newest is a press away while rows are folded", async ({ page, choreo }) => {
    await open(page, choreo);
    await scrollTo(page, rowsOf(page, ABOVE).first());
    await tap(page, numberOf(rowsOf(page, ABOVE).first()));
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
