import type { Page } from "@playwright/test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { limitsWindow, madeUpLimits, setLimits } from "../fixture.ts";
import { expect, test } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const list = (page: Page) => page.locator("[data-slot=sidebar-content]");
const room = (page: Page) => page.locator("[data-slot=pull-to-refresh]");
const ring = (page: Page) => page.getByRole("button", { name: /^Claude usage/ });
const refreshing = (page: Page) => page.getByRole("status", { name: "Refreshing" });
const open = async (page: Page, url: string) => {
  await page.goto(`${url}/`);
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(ring(page)).toHaveText("62%");
};
// A finger that goes down over the list by so many pixels. Says whether the browser was kept from scrolling by itself.
const drag = (page: Page, by: number, lets = true) => list(page).evaluate((own, { by, lets }) => {
  const touch = (type: string, y: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : [{ identifier: 1, clientX: 100, clientY: 200 + y }] });
    own.dispatchEvent(event);
    return event.defaultPrevented;
  };
  touch("touchstart", 0);
  const kept = [0.25, 0.5, 1].map((part) => touch("touchmove", by * part));
  if (lets) touch("touchend", 0);
  return kept.every(Boolean);
}, { by, lets });
const long = (page: Page) => list(page).evaluate((own) => { const more = document.createElement("div"); more.style.cssText = "height: 3000px; flex-shrink: 0"; own.append(more); });

test("the list pulled down by a finger reads the usage again at once, and shows that it does", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "by touch only");
  await open(page, choreo.url);
  setLimits(choreo.root, madeUpLimits([limitsWindow("seven_day", 45, 3)]));
  writeFileSync(join(choreo.root, "hold-limits"), "");
  const state = page.waitForRequest("**/api/state");
  expect(await drag(page, 160)).toBe(true);
  await state;
  await expect(refreshing(page)).toBeVisible();
  await expect(room(page)).toHaveCSS("height", "48px");
  await expect(ring(page)).toHaveText("62%");
  rmSync(join(choreo.root, "hold-limits"));
  await expect(ring(page)).toHaveText("55%");
  await expect(refreshing(page)).toHaveCount(0);
  await expect(room(page)).toHaveCSS("height", "0px");
});

test("a short pull, one upwards and one from further down the list do nothing", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "by touch only");
  await open(page, choreo.url);
  const asked: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("?now")) asked.push(request.url()); });
  await drag(page, 60, false);
  await expect(room(page)).toHaveCSS("height", "30px");
  await drag(page, 60);
  await expect(room(page)).toHaveCSS("height", "0px");
  expect(await drag(page, -160)).toBe(false);
  await long(page);
  await list(page).evaluate((own) => { own.scrollTop = 50; });
  expect(await drag(page, 160)).toBe(false);
  await expect(room(page)).toHaveCSS("height", "0px");
  expect(asked).toEqual([]);
});

test("scrolling on from the top refreshes too, but not one step of a wheel or a scroll that only ends there", async ({ page, choreo }) => {
  test.skip(isPhone(page), "with a mouse only");
  await open(page, choreo.url);
  setLimits(choreo.root, madeUpLimits([limitsWindow("seven_day", 45, 3)]));
  const asked: string[] = [];
  page.on("request", (request) => { if (request.url().endsWith("?now")) asked.push(request.url()); });
  // Sent by the page itself, so that the time between two is that of one scroll.
  // `from`: how far down the list is as it begins. After the first step it is at the top.
  const wheel = (steps: number, by: number, from = 0) => list(page).evaluate(async (own, { steps, by, from }) => {
    own.scrollTop = from;
    for (let step = 0; step < steps; step += 1) { own.dispatchEvent(new WheelEvent("wheel", { deltaY: by, bubbles: true, cancelable: true })); own.scrollTop = 0; await new Promise((next) => setTimeout(next, 10)); }
  }, { steps, by, from });
  await wheel(1, -100);
  await expect(room(page)).toHaveCSS("height", "0px");
  await long(page);
  await page.waitForTimeout(300); // Another scroll begins.
  await wheel(8, -100, 50);
  expect(asked).toEqual([]);
  await page.waitForTimeout(300);
  await wheel(8, -100);
  await expect(refreshing(page)).toBeVisible();
  await expect(ring(page)).toHaveText("55%");
  await expect(refreshing(page)).toHaveCount(0);
  expect(asked).toHaveLength(1);
});

test("the heading of the first workspace goes down with the list, and stays at the top again once the list is read", async ({ page, choreo }) => {
  for (let at = 1; at <= 25; at += 1) choreo.store.projects.add({ workspace: "notebook", title: `Idea ${at}` });
  await open(page, choreo.url);
  await expect(list(page).getByText("Idea 1", { exact: true })).toBeAttached(); // The server can have read its state just before they were added.
  const heading = list(page).locator("h2").first();
  const below = () => heading.evaluate((own) => Math.round(own.getBoundingClientRect().top - own.closest("[data-slot=sidebar-content]")!.getBoundingClientRect().top));
  expect(await below()).toBe(0);
  setLimits(choreo.root, madeUpLimits([limitsWindow("seven_day", 45, 3)]));
  writeFileSync(join(choreo.root, "hold-limits"), "");
  if (isPhone(page)) await drag(page, 160);
  else await list(page).evaluate((own) => { for (let step = 0; step < 2; step += 1) own.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true })); });
  await expect(refreshing(page)).toBeInViewport({ ratio: 1 });
  await expect.poll(below).toBe(48);
  rmSync(join(choreo.root, "hold-limits"));
  await expect(refreshing(page)).toHaveCount(0);
  await expect.poll(below).toBe(0);
  await list(page).evaluate((own) => { own.scrollTop = 60; });
  await expect.poll(() => list(page).evaluate((own) => own.scrollTop)).toBe(60);
  expect(await below()).toBe(0);
});

test("on a phone the list says too when a read takes long", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "a wide page has the header beside it");
  await open(page, choreo.url);
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.route("**/api/state", () => {}); // It never answers.
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible();
});
