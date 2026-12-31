// The artifacts panel: what agents posted, as a wall.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { PLAYS, PLAYS_WIDE, png, pngChunk, svg, tiff } from "../media.ts";
import { checkPost, expect, group, overflow, test, type Choreo } from "./stand-in.ts";

const WALL = "#/notebook-940/artifacts";
const GAP = 14;
const FILES: Record<string, Buffer | string> = {
  "wide.png": png(900, 300), "flat.png": png(300, 200), "tall.png": png(200, 900), "square.png": png(200, 200), "banner.png": png(1000, 100), "drawn.svg": svg('viewBox="0 0 40 60"'),
  "turned.mp4": PLAYS, "wide.mp4": PLAYS_WIDE, "cut.png": png(300, 200).subarray(0, 12), "other.png": png(300, 200, pngChunk("eXIf", tiff(6, "MM"))),
  "unsaid.svg": svg('width="20ex" height="80ex"'), // Which depends on the font, so the server cannot say it.
  "notes.txt": "First line", "report.pdf": "%PDF-1.4\n", "page.html": "<!doctype html><p>A page", "plan.excalidraw": "{}", "data.zip": Buffer.from("504b0304", "hex"),
};
type File = string | { name: string; caption: string };
const post = ({ root, store }: Choreo, key: string, at: Date, files: File[], more: object = {}) => {
  const artifacts = files.map((file) => (typeof file === "string" ? { name: file, caption: "" } : file)).map(({ name, caption }) => { writeFileSync(join(root, name), FILES[name]!); return { path: join(root, name), caption }; });
  store.post(checkPost({ key, workspace: "notebook", spec: "940", ticket: "1200", kind: "message", title: `Title of ${key}`, artifacts, ...more }), at);
};
// Noon, so that a few minutes are never another day.
const noon = (daysAgo: number, minute = 0) => { const day = new Date(); day.setHours(12, minute, 0, 0); day.setDate(day.getDate() - daysAgo); return day; };
const wall = (page: Page) => page.locator("[data-panel=artifacts]");
const tiles = (page: Page) => wall(page).locator("[data-tile]");
const boxOf = async (of: Locator) => (await of.boundingBox())!;
type Box = { x: number; y: number; width: number; height: number };
const round = (value: number) => Math.round(value * 10) / 10;
// Of each tile its own box and that of what is seen in it, from the top of the wall.
const boxes = (page: Page) => wall(page).evaluate((panel) => {
  const top = panel.querySelector("section")!.getBoundingClientRect().top;
  const box = (of: Element) => { const { x, y, width, height } = of.getBoundingClientRect(); return { x, y: y - top, width, height }; };
  return [...panel.querySelectorAll("[data-tile]")].map((tile) => ({ tile: box(tile), frame: box(tile.querySelector("[data-frame]")!) }));
});
const rowsOf = (all: { tile: Box; frame: Box }[]) => [...Map.groupBy(all, ({ tile }) => Math.round(tile.y)).values()];
const open = async (page: Page, choreo: Choreo, count: number) => { await page.goto(`${choreo.url}/${WALL}`); await expect(tiles(page)).toHaveCount(count); };

test("what came in one post stands together under its title, the newest first, and each day has its name above it", async ({ page, choreo }) => {
  post(choreo, "old", noon(2), ["flat.png"]);
  post(choreo, "before", noon(1), ["square.png"], { ticket: null });
  post(choreo, "after", noon(1, 5), [{ name: "flat.png", caption: "The menu" }, "notes.txt"], { links: [{ label: "Its plan", url: "https://www.plan.test/a" }, { label: "The work", url: "https://github.com/maoniva/choreo/pull/1" }] });
  post(choreo, "only-a-pull", noon(0), [], { links: [{ label: "The work", url: "https://github.com/maoniva/choreo/pull/1" }] });
  await open(page, choreo, 5);
  await expect(wall(page).getByRole("heading")).toHaveText(["Title of after", "Title of before", "Title of old"]);
  const posts = wall(page).locator("section");
  await expect(posts.nth(0).getByRole("link")).toHaveText([/Its plan/, /The menu/, /notes\.txt/]);
  await expect(posts.nth(0).getByText("#1200")).toHaveCount(1);
  await expect(posts.nth(1).getByText("#1200")).toHaveCount(0);
  await expect(posts.nth(0).locator("time")).toHaveCount(1);
  await expect(posts.nth(0).locator("time")).toHaveAttribute("datetime", noon(1, 5).toISOString());
  await expect(wall(page).locator("[data-slot=marker]")).toHaveCount(2);
  await expect(posts.nth(0).locator("[data-slot=marker]")).toHaveText("Yesterday");
  await expect(posts.nth(1).locator("[data-slot=marker]")).toHaveCount(0);
  await expect(posts.nth(2).locator("[data-slot=marker]")).toHaveCount(1);
  await expect(wall(page).getByText("The work")).toHaveCount(0);
});

test("rows fill the width, each artifact in its own shape, and the last row is not stretched", async ({ page, choreo }) => {
  const names = ["flat.png", "square.png", "wide.png", "tall.png", "flat.png", "turned.mp4", "square.png", "flat.png", "drawn.svg", "wide.mp4", "square.png", "flat.png"];
  post(choreo, "many", noon(0), names);
  post(choreo, "one", noon(1), ["square.png"]);
  await open(page, choreo, names.length + 1);
  const height = page.viewportSize()!.width < 768 ? 150 : 190;
  const all = await boxes(page);
  const { x, width } = await boxOf(wall(page).locator("section").first());
  const rows = rowsOf(all.slice(0, names.length));
  expect(rows.length).toBeGreaterThan(1);
  for (const row of rows.slice(0, -1)) {
    expect(row[0]!.tile.x).toBeCloseTo(x, 0);
    expect(Math.abs(row.at(-1)!.tile.x + row.at(-1)!.tile.width - x - width)).toBeLessThan(1);
    expect(row[0]!.frame.height).toBeGreaterThan(height / 2);
    expect(row[0]!.frame.height).toBeLessThan(height * 1.9);
    row.slice(1).forEach(({ tile }, index) => expect(tile.x - row[index]!.tile.x - row[index]!.tile.width).toBeCloseTo(GAP, 0));
  }
  for (const { frame } of rows.at(-1)!) expect(frame.height).toBeLessThanOrEqual(height + 0.1);
  expect([round(all.at(-1)!.frame.width), round(all.at(-1)!.frame.height)]).toEqual([height, height]);
  const ratios: Record<string, number> = { "flat.png": 1.5, "square.png": 1, "wide.png": 3, "turned.mp4": 36 / 64, "wide.mp4": 64 / 36, "drawn.svg": 2 / 3 };
  names.forEach((name, index) => { if (ratios[name]) expect(all[index]!.frame.width / all[index]!.frame.height, name).toBeCloseTo(ratios[name]!, 1); });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a very tall one is cut at its foot, and a very wide one is whole but lower", async ({ page, choreo }) => {
  post(choreo, "far", noon(0), ["tall.png", "banner.png"]);
  await open(page, choreo, 2);
  const [tall, banner] = (await boxes(page)).map(({ frame }) => frame);
  expect(tall!.width / tall!.height).toBeCloseTo(0.56, 1);
  await expect(tiles(page).first().locator("img")).toHaveCSS("object-fit", "cover");
  await expect(tiles(page).first().locator("img")).toHaveCSS("object-position", "50% 0%");
  expect(banner!.width / banner!.height).toBeCloseTo(10, 0);
  // Both stand on one line.
  if (Math.abs(tall!.y - banner!.y) < tall!.height) expect(banner!.y + banner!.height).toBeCloseTo(tall!.y + tall!.height, 0);
});

test("nothing moves as pictures and videos load, also one without a shape or with another than the server read", async ({ page, choreo }) => {
  post(choreo, "all", noon(0), ["flat.png", "unsaid.svg", "other.png", "tall.png", "turned.mp4", "cut.png", "wide.mp4", "square.png"]);
  let go = () => {};
  const free = new Promise<void>((done) => { go = done; });
  await page.route("**/media/*", async (route) => { await free; await route.continue(); });
  await open(page, choreo, 8);
  const before = await boxes(page);
  go();
  for (const each of await tiles(page).all()) await each.scrollIntoViewIfNeeded();
  await expect(tiles(page).nth(5).getByRole("img", { name: "Could not be loaded" })).toBeVisible();
  for (const index of [0, 1, 2, 3, 7]) await expect(tiles(page).nth(index).locator("img")).toHaveCSS("opacity", "1");
  for (const index of [4, 6]) await expect(tiles(page).nth(index)).toContainText("0:00");
  expect(await boxes(page)).toEqual(before);
  // Whole in its room, where its shape was not known.
  await expect(tiles(page).nth(1).locator("img")).toHaveCSS("object-fit", "contain");
  await expect(tiles(page).nth(0).locator("img")).toHaveCSS("object-fit", "cover");
  const other = tiles(page).nth(2).locator("img");
  const isTurned = await other.evaluate((of: HTMLImageElement) => of.naturalWidth < of.naturalHeight); // As the server has it, but not every browser.
  await expect(other).toHaveCSS("object-fit", isTurned ? "cover" : "contain");
});

test("pictures and videos far out of view are not loaded", async ({ page, choreo }) => {
  for (let index = 0; index < 60; index += 1) post(choreo, `m${index}`, noon(0, index), ["wide.png"]);
  post(choreo, "last", noon(1), ["wide.mp4", "flat.png"]);
  const asked = new Set<string>();
  page.on("request", (request) => { if (request.url().includes("/media/")) asked.add(new URL(request.url()).pathname); });
  await open(page, choreo, 62);
  await expect(tiles(page).first().locator("img")).toHaveCSS("opacity", "1");
  const [video, picture] = await Promise.all([60, 61].map((index) => tiles(page).nth(index).getAttribute("href")));
  await page.waitForTimeout(500);
  expect(asked.has(video!)).toBe(false);
  expect(asked.has(picture!)).toBe(false);
  await tiles(page).last().scrollIntoViewIfNeeded();
  await expect.poll(() => asked.has(video!) && asked.has(picture!)).toBe(true);
});

test("each kind shows what it is, and a press does what it did", async ({ page, choreo }) => {
  await page.context().route("https://www.plan.test/**", (route) => route.fulfill({ body: "The plan" }));
  post(choreo, "kinds", noon(0), ["flat.png", "wide.mp4", "notes.txt", "report.pdf", "page.html", "data.zip", "plan.excalidraw"], { links: [{ label: "Its plan", url: "https://www.plan.test/a" }, { label: "The app", url: "itms-services://?action=download-manifest&url=https://app.test/a.plist" }] });
  await open(page, choreo, 9);
  const [plan, app, picture, video, text, pdf, html, zip, drawing] = await tiles(page).all() as [Locator, Locator, Locator, Locator, Locator, Locator, Locator, Locator, Locator];
  await expect(plan).toContainText("plan.test");
  await expect(app).toContainText("Install on iPhone");
  await expect(app).not.toHaveAttribute("target");
  await expect(video).toContainText("0:00");
  for (const [tile, ending] of [[text, "txt"], [pdf, "pdf"], [html, "html"], [zip, "zip"], [drawing, "excalidraw"]] as const) await expect(tile.locator("[data-frame]")).toHaveText(ending);
  expect(await drawing.locator("[data-frame] .truncate").evaluate((of) => of.scrollWidth - of.clientWidth)).toBeLessThanOrEqual(0); // Nothing of it is cut.
  for (const tile of [video, text, pdf, html]) await expect(tile).toHaveAttribute("target", "_blank");
  await expect(zip).toHaveAttribute("download", "data.zip");
  await picture.click();
  await expect(page.locator(".pswp")).toBeVisible();
  // It takes no key until it has opened.
  await expect(async () => { await page.keyboard.press("Escape"); await expect(page.locator(".pswp")).toHaveCount(0, { timeout: 1000 }); }).toPass();
  const opened = page.waitForEvent("popup");
  await plan.click();
  await expect((await opened).getByText("The plan")).toBeVisible();
});

test("the keyboard reaches everything in the order that is seen", async ({ page, choreo }) => {
  post(choreo, "first", noon(0), ["flat.png", "notes.txt", "square.png", "wide.png", "flat.png"], { links: [{ label: "Its plan", url: "https://www.plan.test/a" }] });
  post(choreo, "second", noon(1), ["wide.mp4", "report.pdf"]);
  await open(page, choreo, 8);
  const all = await boxes(page);
  // As it is read: by row, and from the left in each.
  const inOrder = all.toSorted((a, b) => (Math.abs(a.tile.y - b.tile.y) < 1 ? a.tile.x - b.tile.x : a.tile.y - b.tile.y));
  expect(inOrder).toEqual(all);
  await tiles(page).first().focus();
  for (let index = 1; index < 8; index += 1) { await page.keyboard.press("Tab"); await expect(tiles(page).nth(index)).toBeFocused(); }
  await tiles(page).nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".pswp")).toBeVisible();
});

test("in a narrow panel of the dock the rows are as on a phone", async ({ page, choreo }) => {
  test.skip(page.viewportSize()!.width < 768, "A phone has no dock.");
  await page.addInitScript((kept) => localStorage.setItem("layout", kept), JSON.stringify({ version: 1, root: { type: "split", id: "s", orientation: "horizontal", children: [group("left", "chat", "thread", "notes"), group("right", "tickets", "timeline", "artifacts")] } }));
  post(choreo, "one", noon(0), ["square.png"]);
  await open(page, choreo, 1);
  expect(round((await boxes(page))[0]!.frame.height)).toBe(150);
});

for (const [where, width] of [["the dock", 1300], ["a narrow window", 700]] as const) test(`a scrollbar that takes up room changes no row in ${where}`, async ({ playwright, choreo }, { project }) => {
  test.skip(project.name !== "wide-chromium", "Only this one can be told to show them.");
  for (let index = 0; index < 3; index += 1) post(choreo, `m${index}`, noon(0, index), Array(5).fill("flat.png"));
  const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    const page = await browser.newPage({ viewport: { width, height: 3000 } });
    await open(page, choreo, 15);
    const foot = (await boxOf(tiles(page).last())).y + (await boxOf(tiles(page).last())).height;
    const widths = new Set<number>();
    // Around where all of it just fits. With rows that follow the scrollbar, it would come and go there without end.
    for (let height = Math.ceil(foot) + 60; height > foot - 40; height -= 4) {
      await page.setViewportSize({ width, height });
      for (const each of await tiles(page).first().evaluate(async (tile) => {
        const seen: number[] = [];
        for (let frame = 0; frame < 6; frame += 1) { await new Promise(requestAnimationFrame); seen.push(tile.getBoundingClientRect().width); }
        return seen;
      })) widths.add(each);
    }
    // What scrolls is a panel of the dock, or else the page. Its scrollbar has to be there and take up room, or this would show nothing.
    const { scrolls, bar } = await wall(page).evaluate((panel) => {
      const own = panel.closest<HTMLElement>("[data-scrolls]"), root = document.documentElement;
      return own ? { scrolls: own.scrollHeight > own.clientHeight, bar: own.offsetWidth - own.clientWidth } : { scrolls: root.scrollHeight > root.clientHeight, bar: innerWidth - root.clientWidth };
    });
    expect(scrolls).toBe(true);
    expect(bar).toBeGreaterThan(0);
    expect([...widths]).toHaveLength(1);
  } finally { await browser.close(); }
});
