import type { Locator, Page } from "@playwright/test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EMAIL, limitsAsked, limitsWindow, madeUpLimits, setLimits } from "../fixture.ts";
import { expect, overflow, test } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const ring = (page: Page) => page.getByRole("button", { name: /^Claude usage/ });
const details = (page: Page) => page.getByRole("dialog", { name: "What is left of Claude's week" });
const open = async (page: Page, url: string) => {
  await page.goto(`${url}/`);
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
};
const press = (page: Page, what: Locator) => (isPhone(page) ? what.tap() : what.click());
// Where something ends, in percent of the bar that it is in.
const endOf = async (bar: Locator, slot: string) => {
  const [all, part] = [(await bar.boundingBox())!, (await bar.locator(`[data-slot=${slot}]`).boundingBox())!];
  return ((slot === "usage-time" ? part.x + part.width / 2 : part.x + part.width) - all.x) / all.width * 100;
};
const week = (used: number, days = 3) => limitsWindow("seven_day", used, days);
const fable = (used: number, days = 3) => limitsWindow("seven_day_fable", used, days);

test("a ring says what is left of the week, and opens to a bar for the week and one for Fable, with a line where the time stands", async ({ page, choreo }) => {
  await open(page, choreo.url);
  await expect(ring(page)).toHaveAccessibleName("Claude usage: 62% of the week left, ahead of the week");
  await expect(ring(page)).toHaveText("62%");
  await press(page, ring(page));
  await expect(details(page).getByRole("group")).toHaveCount(2);
  for (const [name, left, words] of [["All models", 62, "Ahead of the week"], ["Fable", 29, "Behind the week"]] as const) {
    const group = details(page).getByRole("group", { name });
    await expect(group).toContainText(`${left}% left`);
    await expect(group).toContainText(words);
    await expect(group).toContainText(/Resets .*\d/);
    const bar = group.getByRole("img", { name: `${left}% left, with 43% of the time left` });
    await expect.poll(() => endOf(bar, "usage-left")).toBeCloseTo(left, 0);
    expect(Math.abs(await endOf(bar, "usage-time") - 300 / 7)).toBeLessThan(1);
  }
  await expect(details(page)).not.toContainText("Read");
  await expect(page.locator("body")).not.toContainText(EMAIL);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const box = (await details(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("by touch a press opens the details, and one beside them or on the ring closes them", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "by touch only");
  await open(page, choreo.url);
  await ring(page).tap();
  await expect(details(page)).toBeVisible();
  await page.touchscreen.tap(page.viewportSize()!.width - 20, 300);
  await expect(details(page)).toBeHidden();
  await ring(page).tap();
  await expect(details(page)).toBeVisible();
  await ring(page).tap();
  await expect(details(page)).toBeHidden();
});

test("a press in the details leaves them open, and one beside them then closes them", async ({ page, choreo }) => {
  await open(page, choreo.url);
  await press(page, ring(page));
  await press(page, details(page).getByText("Fable", { exact: true }));
  await page.waitForTimeout(500); // Nothing shows that they stay, so they get the time to close.
  await expect(details(page)).toBeVisible();
  if (isPhone(page)) await page.touchscreen.tap(page.viewportSize()!.width - 20, 300); else await page.mouse.click(900, 300);
  await expect(details(page)).toBeHidden();
});

test("a press on the ring keeps open what hover opened, and the next one closes it", async ({ page, choreo }) => {
  test.skip(isPhone(page), "with a mouse only");
  await open(page, choreo.url);
  await ring(page).hover();
  await expect(details(page)).toBeVisible();
  await page.waitForTimeout(1000); // By then a press no longer counts as part of the hover.
  await ring(page).click();
  await page.mouse.move(900, 300);
  await page.waitForTimeout(500);
  await expect(details(page)).toBeVisible();
  await ring(page).click();
  await expect(details(page)).toBeHidden();
});

test("the details close once Tab goes on from them, also when they were hovered and then pressed", async ({ page, choreo }) => {
  test.skip(isPhone(page), "with a mouse and a keyboard only");
  await open(page, choreo.url);
  await ring(page).hover();
  await expect(details(page)).toBeVisible();
  await page.waitForTimeout(1000); // By then a press no longer counts as part of the hover.
  await ring(page).click();
  await page.mouse.move(900, 300);
  await details(page).getByText("Fable", { exact: true }).click();
  await expect(details(page)).toBeVisible();
  for (let presses = 0; presses < 2; presses += 1) await page.keyboard.press("Tab");
  await expect(details(page)).toBeHidden();
});

test("the details open on hover and on focus, and close once either is elsewhere or with Escape", async ({ page, choreo }) => {
  test.skip(isPhone(page), "with a mouse and a keyboard only");
  await open(page, choreo.url);
  await ring(page).hover();
  await expect(details(page)).toBeVisible();
  await page.mouse.move(900, 300);
  await expect(details(page)).toBeHidden();
  await page.locator("[data-slot=sidebar-content]").getByRole("button").first().focus();
  // WebKit goes with Tab only through what is typed in, unless Option is held, as Safari does.
  for (let presses = 0; presses < 20 && !(await ring(page).evaluate((each) => each === document.activeElement)); presses += 1) await page.keyboard.press(test.info().project.name.includes("webkit") ? "Alt+Tab" : "Tab");
  await expect(ring(page)).toBeFocused();
  await expect(details(page)).toBeVisible();
  await expect(ring(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(details(page)).toBeHidden();
  await expect(ring(page)).toBeFocused();
  await ring(page).blur();
  await ring(page).focus();
  await expect(details(page)).toBeVisible();
  await ring(page).blur();
  await expect(details(page)).toBeHidden();
});

test("ahead, behind and nearly empty differ in colour and in words", async ({ page, choreo }) => {
  // The server reads them only every five minutes, so the page is given what it would then say.
  let used = 20;
  await page.route("**/api/usage", (route) => route.fulfill({ json: { checkedAt: new Date().toISOString(), week: { used, resetsAt: week(used).resetsAt, minutes: 10_080 }, fable: null } }));
  await open(page, choreo.url);
  const colours = new Set<string>();
  for (const [now, words] of [[20, "ahead of the week"], [80, "behind the week"], [93, "nearly empty"]] as const) {
    used = now;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // It reads again, as when the page is seen again.
    await expect(ring(page)).toHaveAccessibleName(`Claude usage: ${100 - used}% of the week left, ${words}`);
    colours.add(await ring(page).locator("circle").last().evaluate((each) => getComputedStyle(each).stroke));
  }
  expect(colours.size).toBe(3);
});

test("numbers older than 30 minutes say how old they are, and a window that is missing is left out", async ({ page, choreo }) => {
  setLimits(choreo.root, madeUpLimits([week(38)], new Date(Date.now() - 45 * 60_000).toISOString()));
  await open(page, choreo.url);
  await expect(ring(page)).toHaveAccessibleName(/, read 45m ago$/);
  await press(page, ring(page));
  await expect(details(page)).toContainText("Read 45m ago");
  await expect(details(page).getByRole("group")).toHaveCount(1);
});

test("after its reset the week is not shown with its old number, and Fable's still is", async ({ page, choreo }) => {
  setLimits(choreo.root, madeUpLimits([week(38, -0.01), fable(71)]));
  await open(page, choreo.url);
  await expect(ring(page)).toHaveAccessibleName("Claude usage: the week is not known");
  await expect(ring(page)).toHaveText("–");
  await press(page, ring(page));
  await expect(details(page).getByRole("group")).toHaveCount(1);
  await expect(details(page).getByRole("group", { name: "Fable" })).toContainText("29% left");
});

test("without a T3 Code that has the command there is no ring, and the page has no error", async ({ page, choreo }) => {
  setLimits(choreo.root, null);
  const asked = page.waitForResponse("**/api/usage");
  await open(page, choreo.url);
  expect((await asked).status()).toBe(200);
  expect(limitsAsked(choreo.root)).toBe(1);
  await expect(page.getByRole("link", { name: /940/ }).first()).toBeVisible();
  await expect(ring(page)).toHaveCount(0);
});

test("the page shows while T3 Code still thinks about it", async ({ page, choreo }) => {
  writeFileSync(join(choreo.root, "hold-limits"), "");
  await open(page, choreo.url);
  await expect(page.getByRole("link", { name: /940/ }).first()).toBeVisible();
  await expect(ring(page)).toHaveCount(0);
  expect(existsSync(join(choreo.root, "hold-limits"))).toBe(true);
});

test("a read of it that fails or takes long after a good one is not in the header's mark, and the ring stays", async ({ page, choreo }) => {
  await page.clock.install();
  await page.goto(`${choreo.url}/`);
  await expect(page.getByRole("button", { name: /^Claude usage/, includeHidden: true })).toHaveCount(1);
  // An answer that is no JSON fails without an error in the console.
  await page.route("**/api/usage", (route) => route.fulfill({ body: "not JSON" }));
  const quiet = async () => {
    await page.waitForTimeout(300); // Nothing shows that no mark comes, so it gets the time to.
    await expect(page.getByRole("button", { name: "Not up to date" })).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveCount(0);
  };
  for (let time = 0; time < 2; time += 1) {
    const failed = page.waitForResponse("**/api/usage");
    await page.clock.runFor(60_000);
    await (await failed).finished();
    await quiet();
  }
  await page.unroute("**/api/usage");
  await page.route("**/api/usage", () => {}); // It never answers.
  const asked = page.waitForRequest("**/api/usage");
  await page.clock.runFor(60_000);
  await asked;
  await page.clock.runFor(2000);
  await quiet();
  await expect(page.getByRole("button", { name: /^Claude usage/, includeHidden: true })).toHaveCount(1);
});
