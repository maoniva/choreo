// The slim bar at the foot of the sidebar: the usage meter, the plus for a new project, and the link to a newer app.
import type { Locator, Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appsFolder } from "../../src/apps.ts";
import { limitsWindow, madeUpLimits, setLimits } from "../fixture.ts";
import { expect, overflow, test, type Choreo } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const list = (page: Page) => page.locator("[data-slot=sidebar-content]");
const foot = (page: Page) => page.locator("[data-slot=sidebar-footer]");
const top = (page: Page) => page.locator("[data-slot=sidebar-header]");
const meter = (page: Page) => foot(page).getByRole("button", { name: /^Claude usage/ });
const plus = (page: Page) => foot(page).getByRole("button", { name: "New project", exact: true });
const open = async (page: Page, choreo: Choreo) => {
  await page.goto(`${choreo.url}/#/notebook-940`);
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(list(page)).toBeInViewport();
  await expect(plus(page)).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => (await boxOf(foot(page))).left).toBe(0); // On a phone it slides in.
};
const boxOf = async (what: Locator) => { const { x, y, width, height } = (await what.boundingBox())!; return { left: x, right: x + width, top: y, bottom: y + height, middle: y + height / 2, width, height }; };
const newerApp = ({ store }: Choreo) => {
  mkdirSync(appsFolder(store.folder), { recursive: true });
  for (const platform of ["mac", "ios"]) writeFileSync(join(appsFolder(store.folder), `${platform}.json`), JSON.stringify({ build: 2, version: "1.0.2", signature: "made up" }));
};
const inApp = (page: Page, platform: "macos" | "ios") => page.addInitScript((is) => { window.choreoApp = { platform: is, build: 1 }; }, platform);

test("the meter is at the left and the plus at the right of one line, below the projects", async ({ page, choreo }) => {
  for (let at = 1; at <= 25; at += 1) choreo.store.projects.add({ workspace: "notebook", title: `Idea ${at}` });
  await open(page, choreo);
  await expect(meter(page)).toBeVisible();
  const [ring, add, bar, projects] = [await boxOf(meter(page)), await boxOf(plus(page)), await boxOf(foot(page)), await boxOf(list(page))];
  expect(ring.middle).toBeCloseTo(add.middle, 0);
  expect(ring.left - bar.left).toBeLessThanOrEqual(12);
  expect(bar.right - add.right).toBeLessThanOrEqual(12);
  expect(bar.height).toBeLessThanOrEqual(52);
  expect(projects.bottom).toBeLessThanOrEqual(bar.top);
  await expect(plus(page)).toHaveText(""); // Only its sign shows.
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("the plus has a background only while it is pointed at", async ({ page, choreo }) => {
  await open(page, choreo);
  const look = () => plus(page).evaluate((each) => { const { backgroundColor, borderTopColor, boxShadow } = getComputedStyle(each); return [backgroundColor, borderTopColor, boxShadow]; });
  const NONE = "rgba(0, 0, 0, 0)";
  await expect.poll(look).toEqual([NONE, NONE, "none"]);
  if (isPhone(page)) return;
  await plus(page).hover();
  await expect.poll(async () => (await look())[0]).not.toBe(NONE);
});

test("without a meter the plus stays at the right", async ({ page, choreo }) => {
  setLimits(choreo.root, null);
  const asked = page.waitForResponse("**/api/usage");
  await open(page, choreo);
  await (await asked).finished();
  await expect(meter(page)).toHaveCount(0);
  expect((await boxOf(foot(page))).right - (await boxOf(plus(page))).right).toBeLessThanOrEqual(12);
});

test("by touch the plus takes a press on 44 pixels, none of which are a project's", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "by touch only");
  for (let at = 1; at <= 25; at += 1) choreo.store.projects.add({ workspace: "notebook", title: `Idea ${at}` });
  await open(page, choreo);
  // The list slides in first.
  const reached = () => plus(page).evaluate((each) => {
    const { left, top, width, height } = each.getBoundingClientRect();
    const isIts = (x: number, y: number) => each.contains(document.elementFromPoint(left + width / 2 + x, top + height / 2 + y));
    return [[0, -21], [0, 21], [-21, 0], [21, 0]].map(([x, y]) => isIts(x!, y!));
  });
  await expect.poll(reached).toEqual([true, true, true, true]);
  expect((await boxOf(plus(page))).middle - 22).toBeGreaterThanOrEqual((await boxOf(list(page))).bottom);
});

test("what went wrong shows above the bar, whose plus stays where it was", async ({ page, choreo }) => {
  await open(page, choreo);
  const before = await boxOf(plus(page));
  await page.evaluate(() => { const real = window.fetch; window.fetch = async (...asked) => { if (String(asked[0]).includes("project/add")) throw new TypeError("lost"); return real(...asked); }; });
  await plus(page).click();
  await page.getByRole("menuitem", { name: "Ecos" }).click(); // It has no projects.
  const wrong = foot(page).getByRole("alert");
  await expect(wrong).toBeInViewport({ ratio: 1 });
  expect((await boxOf(wrong)).bottom).toBeLessThanOrEqual((await boxOf(meter(page))).top);
  expect((await boxOf(list(page))).bottom).toBeLessThanOrEqual((await boxOf(wrong)).top);
  expect((await boxOf(plus(page))).top).toBeCloseTo(before.top, 0);
});

test("the link to a newer app shows with both, also where the sidebar is narrow", async ({ page, choreo }) => {
  await inApp(page, "macos");
  newerApp(choreo);
  await page.addInitScript(() => localStorage.setItem("sidebar width", "200"));
  await open(page, choreo);
  const link = foot(page).locator("a", { hasText: "Update the app" });
  await expect(link).toBeInViewport({ ratio: 1 });
  await expect(link).toHaveAttribute("href", "choreo:update");
  const [ring, add, to, bar] = [await boxOf(meter(page)), await boxOf(plus(page)), await boxOf(link), await boxOf(foot(page))];
  expect(ring.middle).toBeCloseTo(add.middle, 0);
  expect(add.right).toBeLessThanOrEqual(bar.right);
  expect(to.right <= add.left || to.bottom <= add.top).toBe(true);
  expect(to.left >= ring.right || to.bottom <= ring.top).toBe(true);
});

test("without a meter the link to a newer app stays at the right, beside the plus", async ({ page, choreo }) => {
  setLimits(choreo.root, null);
  await inApp(page, "macos");
  newerApp(choreo);
  await open(page, choreo);
  const link = foot(page).locator("a", { hasText: "Update the app" });
  await expect(link).toBeInViewport({ ratio: 1 });
  const gap = (await boxOf(plus(page))).left - (await boxOf(link)).right;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(12);
});

test("on the narrowest phone the spinner has room between the meter and the plus, also with the link to a newer app", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "a wide page has the spinner in its header");
  await page.setViewportSize({ width: 320, height: 568 });
  await inApp(page, "ios");
  newerApp(choreo);
  await open(page, choreo);
  const link = foot(page).locator("a");
  await expect(link).toBeInViewport({ ratio: 1 });
  const before = [await boxOf(meter(page)), await boxOf(plus(page))];
  await page.route("**/api/state", () => {}); // It never answers.
  const spinner = foot(page).getByRole("status", { name: "Loading" });
  await expect(spinner).toBeInViewport();
  const [ring, add, to] = [await boxOf(meter(page)), await boxOf(plus(page)), await boxOf(link)];
  expect([ring, add]).toEqual(before);
  // It turns, so its box does too: only its middle stays.
  const middle = await spinner.evaluate((each) => { const { x, y, width, height } = each.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; });
  expect(middle.y).toBeCloseTo(ring.middle, 0);
  expect(middle.x - 8).toBeGreaterThanOrEqual(ring.right);
  expect(middle.x + 8).toBeLessThanOrEqual(add.left);
  expect(to.left >= middle.x + 8 || to.bottom <= ring.top).toBe(true);
  expect(to.right <= add.left || to.bottom <= add.top).toBe(true);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("nothing is left at the top of the sidebar in a browser", async ({ page, choreo }) => {
  await open(page, choreo);
  await expect(top(page)).toHaveText("");
  expect((await boxOf(list(page))).top).toBe(0);
});

test("in the Mac app the top keeps only the room for the window's buttons, by which the window is dragged", async ({ page, choreo }) => {
  await inApp(page, "macos");
  await open(page, choreo);
  const [room, projects] = [await boxOf(top(page)), await boxOf(list(page))];
  expect([room.top, room.height, projects.top]).toEqual([0, 52, 52]);
  await expect(top(page)).toHaveAttribute("data-tauri-drag-region", "deep");
  expect(await top(page).evaluate((each) => { const { width, height } = each.getBoundingClientRect(); return document.elementFromPoint(width / 2, height / 2) === each; })).toBe(true);
  await page.evaluate(() => { document.documentElement.dataset.fullScreen = ""; });
  await expect.poll(async () => (await boxOf(list(page))).top).toBe(0);
});

test("on an iPhone the bar keeps clear of the home bar, and the projects of the status bar", async ({ page, choreo, browserName }) => {
  test.skip(!isPhone(page) || browserName !== "chromium", "only Chromium can be given an iPhone's edges");
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34 } });
  await open(page, choreo);
  expect((await boxOf(list(page))).top).toBe(59);
  const height = page.viewportSize()!.height;
  for (const each of [plus(page), meter(page)]) expect((await boxOf(each)).bottom).toBeLessThanOrEqual(height - 34);
  expect((await boxOf(foot(page))).bottom).toBeCloseTo(height, 0);
});
