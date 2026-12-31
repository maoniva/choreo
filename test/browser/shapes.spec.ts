// What is kept free for pictures and videos while they load.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { DENSE, DENSE_NARROW, PLAYS, PLAYS_UNSAID, PLAYS_WIDE, png, pngChunk, svg, tiff } from "../media.ts";
import { checkPost, expect, test, type Choreo } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const start = Date.now() - 10 * 60_000;
const FILES: Record<string, Buffer | string> = { "wide.png": png(900, 300), "flat.png": png(300, 200), "tall.png": png(200, 900), "thin.png": png(20, 400), "drawn.svg": svg('viewBox="0 0 40 60"'), "part.svg": svg('width="16.6" height="24"'), "icon.svg": svg('width="1em" height="1em" viewBox="0 0 24 24" class="icon"'), "dense.jpg": DENSE, "narrow.jpg": DENSE_NARROW, "said.svg": svg('width="300" height="200" viewBox=""'), "turned.mp4": PLAYS, "wide.mp4": PLAYS_WIDE, "unsaid.mp4": PLAYS_UNSAID };
const post = ({ root, store }: Choreo, key: string, minute: number, names: string[], caption = "") => {
  for (const name of names) writeFileSync(join(root, name), FILES[name]!);
  store.post(checkPost({ key, workspace: "notebook", spec: "940", ticket: "1200", kind: "message", title: `Title of ${key}`, artifacts: names.map((name) => ({ path: join(root, name), caption })) }), new Date(start + minute * 60_000));
};
// Holds back every picture and video until it is let go.
const hold = async (page: Page) => {
  let go = () => {};
  const free = new Promise<void>((done) => { go = done; });
  await page.route("**/media/*", async (route) => { await free; await route.continue(); });
  return go;
};
const boxes = (page: Page) => page.evaluate(() => [...document.querySelectorAll("[role=log] :is([data-said], figure, a[data-picture], video)")].map((each) => {
  const { x, y, width, height } = each.getBoundingClientRect();
  return [each.getAttribute("data-said") ?? each.tagName, ...[x, y, width, height].map((side) => Math.round(side * 10) / 10)];
}));

test("nothing in the chat moves as its pictures and videos load, and each has its own shape before", async ({ page, choreo }) => {
  post(choreo, "row", 0, ["wide.png", "flat.png", "tall.png", "thin.png", "drawn.svg", "part.svg", "icon.svg", "said.svg", "dense.jpg", "narrow.jpg"]);
  post(choreo, "said", 1, ["thin.png"], "What the menu looks like now");
  post(choreo, "video", 2, ["turned.mp4", "wide.mp4", "unsaid.mp4"], "How it opens");
  post(choreo, "last", 3, []);
  const go = await hold(page);
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.locator("[role=log] a[data-picture]")).toHaveCount(11);
  let before = await boxes(page);
  await expect.poll(async () => { const was = JSON.stringify(before); before = await boxes(page); return JSON.stringify(before) === was; }).toBe(true);
  const sizes = before.filter(([name]) => name === "A").map(([, , , width, height]) => [width, height]);
  // 208 pixels high, and never wider than 288.
  expect(sizes).toEqual([[288, 208], [288, 208], [46.2, 208], [10.4, 208], [138.7, 208], [147.3, 208], [208, 208], [288, 208], [150, 208], [68.6, 208], [10.4, 208]]);
  const videos = before.filter(([name]) => name === "VIDEO").map(([, , , width, height]) => [width as number, height as number]);
  expect(videos[0]![1]).toBe(384);
  for (const [width, height] of videos.slice(1)) expect(height! / width!).toBeCloseTo(36 / 64, 2);
  go();
  // Those that are out of sight load only once they are not.
  for (const each of await page.locator("[role=log] a[data-picture] img").all()) { await each.scrollIntoViewIfNeeded(); await expect(each).toHaveCSS("opacity", "1"); }
  await expect.poll(() => page.locator("[role=log] video").evaluateAll((all) => all.map((of) => [(of as HTMLVideoElement).videoWidth, (of as HTMLVideoElement).videoHeight]))).toEqual([[36, 64], [64, 36], [64, 36]]);
  // Seen from the first message, since the chat may have scrolled meanwhile, and its row of pictures too.
  const from = (all: typeof before) => all.map(([name, , y, width, height]) => [name, Math.round((y as number) - (all[0]![2] as number)), width, height]);
  expect(from(await boxes(page))).toEqual(from(before));
});

test("the viewer opens a picture in its own shape before it is loaded, and it stays so", async ({ page, choreo }) => {
  post(choreo, "row", 0, ["flat.png", "tall.png"]);
  const go = await hold(page);
  await page.goto(`${choreo.url}/${SPEC}`);
  await page.locator("a[data-picture]").first().click();
  const shown = page.locator(".pswp__item[aria-hidden=false] .pswp__img");
  const box = async () => { const { width, height } = (await shown.last().boundingBox())!; return [Math.round(width), Math.round(height)]; };
  await expect.poll(box).toEqual([300, 200]); // It grows to that as it opens.
  go();
  await expect.poll(() => page.locator(".pswp__item[aria-hidden=false] img.pswp__img").evaluateAll((all) => all.some((each) => (each as HTMLImageElement).naturalWidth === 300))).toBe(true);
  await expect(page.locator(".pswp__item[aria-hidden=false] .pswp__img--placeholder")).toHaveCount(0);
  expect(await box()).toEqual([300, 200]);
});

test("a picture that a browser shows in another shape than the server read is not cropped once it is loaded", async ({ page, choreo }) => {
  FILES["other.png"] = png(300, 200, pngChunk("eXIf", tiff(6, "MM"))); // Not every browser turns it.
  post(choreo, "other", 0, ["other.png"]);
  await page.goto(`${choreo.url}/${SPEC}`);
  const image = page.locator("a[data-picture] img");
  await expect(image).toHaveCSS("opacity", "1");
  const own = await image.evaluate((of: HTMLImageElement) => of.naturalWidth / of.naturalHeight);
  await expect.poll(async () => { const { width, height } = (await page.locator("a[data-picture]").boundingBox())!; return Math.abs(width - Math.min(288, height * own)); }).toBeLessThan(1);
});

test("a picture whose shape cannot be read still has its place, and says that it could not be loaded", async ({ page, choreo }) => {
  FILES["cut.png"] = png(300, 200).subarray(0, 12);
  post(choreo, "cut", 0, ["cut.png"]);
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByRole("img", { name: "Could not be loaded" })).toBeVisible();
  const { width, height } = (await page.locator("a[data-picture]").boundingBox())!;
  expect(width).toBeGreaterThanOrEqual(96);
  expect(height).toBe(208);
});
