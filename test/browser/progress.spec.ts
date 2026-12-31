// The progress bar and its counts, in the header, below the title and in the sidebar.
import type { Page } from "@playwright/test";
import { expect, overflow, test } from "./stand-in.ts";

type Db = Parameters<Parameters<typeof test>[2]>[0]["choreo"]["db"];
const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const PAGE = "#/notebook-940";
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
// Tickets of the spec's graph, of which those in `landed` are in its branch.
const setGraph = (db: Db, tickets: number[], landed: number[]) =>
  void db.prepare("update workflow_steps set result_json = ? where run_id = 'spec' and name = 'graph/start'").run(JSON.stringify({ tickets: tickets.map((number) => ({ number, title: `Ticket ${number}`, blockedBy: [] })), landed }));
const addStep = (db: Db, name: string, status: string, thread: string) =>
  void db.prepare("insert into workflow_steps values ('spec', ?, 'agent', ?, null, ?, ?, null, null)").run(name, status, thread, at(3));
const allLanded = (db: Db) => {
  db.exec("delete from workflow_waits; delete from workflow_steps where run_id = 'ticket'; delete from workflow_runs where run_id = 'ticket'");
  setGraph(db, [1200, 1201, 1202], [1200, 1201, 1202]);
};
const bars = (page: Page, label: string) => page.getByRole("img", { name: label, exact: true });
const widths = (page: Page, label: string) => bars(page, label).first().locator("span").evaluateAll((parts) => parts.map((part) => part.getBoundingClientRect().width));
const head = (page: Page) => page.locator("[data-slot=page-head]");
const header = (page: Page) => page.locator("header").first();
const progress = (page: Page) => header(page).getByRole("button", { name: /^\d+\/\d+/ });
const openList = async (page: Page) => { if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click(); };

test("the bar and its counts go from landed to waiting, and it is thin in the sidebar", async ({ page, choreo }) => {
  setGraph(choreo.db, [1199, 1200, 1201, 1202], [1199]);
  await page.goto(`${choreo.url}/${PAGE}`);
  const label = "1 landed, 1 building, 2 waiting";
  await expect(bars(page, label).first()).toBeVisible();
  await expect(head(page).getByText(/1 landed\s*1 building\s*2 waiting/)).toBeVisible();
  const [landed, building, waiting] = await widths(page, label);
  expect(Math.abs(landed! - building!)).toBeLessThan(1);
  expect(Math.abs(waiting! - 2 * landed!)).toBeLessThan(1);
  await openList(page);
  const inList = page.getByRole("link", { name: /940/ }).getByRole("img", { name: label, exact: true });
  await expect(inList).toBeVisible();
  expect((await inList.boundingBox())!.height).toBe(5);
});

test("the final review is the last quarter, and moves unless the system asks for less motion", async ({ page, choreo }) => {
  allLanded(choreo.db);
  addStep(choreo.db, "final-review/spec", "running", "agent-1");
  await page.goto(`${choreo.url}/${PAGE}`);
  const label = "3 landed, final review";
  await expect(bars(page, label).first()).toBeVisible();
  await expect(head(page).getByText(/3 landed\s*final review/)).toBeVisible();
  const [landed, end] = await widths(page, label);
  expect(Math.abs(end! / (landed! + end!) - 0.25)).toBeLessThan(0.01);
  const last = bars(page, label).first().locator("span").last();
  await expect(last).not.toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(last).toHaveCSS("animation-name", "none");
  await openList(page);
  await expect(page.getByRole("link", { name: /940/ }).getByRole("img", { name: label, exact: true })).toBeVisible();
});

test("a run that stopped at its end shows that part in the colour of errors, still", async ({ page, choreo }) => {
  allLanded(choreo.db);
  addStep(choreo.db, "final-fix", "failed", "agent-1");
  choreo.db.prepare("update workflow_runs set status = 'stopped', detail = 'the fixes did not finish', ended_at = ? where run_id = 'spec'").run(at(1));
  await page.goto(`${choreo.url}/${PAGE}`);
  const last = bars(page, "3 landed, final fixes").first().locator("span").last();
  await expect(last).toHaveCSS("animation-name", "none");
  const colours = await last.evaluate((part) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.background = "var(--destructive)";
    return [getComputedStyle(part).backgroundColor, getComputedStyle(probe).backgroundColor];
  });
  expect(colours[0]).toBe(colours[1]);
});

test("the bar takes the room that the header has, and there is no other one on the page", async ({ page, choreo }) => {
  setGraph(choreo.db, [1199, 1200, 1201, 1202], [1199]);
  await page.goto(`${choreo.url}/${PAGE}`);
  const bar = header(page).getByRole("img");
  await expect(progress(page)).toContainText("1/4");
  await expect(bar).toHaveAttribute("aria-label", "1 landed, 1 building, 2 waiting");
  const boxOf = async (of: typeof bar) => (await of.boundingBox())!;
  const [whole, own, path, count] = [await boxOf(header(page)), await boxOf(bar), await boxOf(header(page).getByText(/^Notebook \/ #940/)), await boxOf(progress(page).getByText("1/4"))];
  expect(own.height).toBe(isPhone(page) ? 6 : 8);
  if (isPhone(page)) {
    expect(own.width).toBeGreaterThan(whole.width - 80); // All but the way back and the edges.
    expect(own.y).toBeGreaterThanOrEqual(path.y + path.height);
    expect(own.y + own.height).toBeLessThan(whole.y + whole.height);
  } else {
    expect(own.x).toBeGreaterThan(path.x + path.width);
    expect(own.x + own.width).toBeLessThan(count.x);
    expect(own.width).toBeGreaterThan(whole.width - path.width - 180);
    expect(Math.abs(own.y + own.height / 2 - (path.y + path.height / 2))).toBeLessThan(2);
  }
  await expect(page.locator("[data-slot=sidebar-inset]").getByRole("img", { name: /landed/ })).toHaveCount(1);
});

test("a press on the bar opens the counts by stage, each of which leads to the tickets", async ({ page, choreo }) => {
  setGraph(choreo.db, [1199, 1200, 1201, 1202], [1199]);
  await page.goto(`${choreo.url}/${PAGE}`);
  for (const [at, name] of ["Landed 1", "Building 1", "Waiting 2"].entries()) {
    await page.evaluate((to) => { location.hash = to; }, `${PAGE}/timeline`);
    await expect(page.getByRole("tab", { name: "Timeline" })).toHaveAttribute("aria-selected", "true");
    await header(page).getByRole("img").click();
    await expect(page.getByRole("menuitem")).toHaveCount(3);
    await page.getByRole("menuitem").nth(at).and(page.getByRole("menuitem", { name })).click();
    await expect(page).toHaveURL(/#\/notebook-940\/tickets$/);
    await expect(page.getByRole("tab", { name: "Tickets" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }
});

test("on a phone the title takes the place of the workspace once it is scrolled away, and the bar stays", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "in the dock the top part stays");
  choreo.store.projects.saveNotes("notebook-940", Array.from({ length: 80 }, (_, line) => `Line ${line}`).join("\n\n"), 0);
  await page.goto(`${choreo.url}/${PAGE}/notes`);
  await expect(page.getByText("Line 79")).toBeAttached();
  await page.evaluate(() => scrollTo({ top: 1500, behavior: "instant" }));
  await expect(header(page).getByText("spec-native")).toBeVisible();
  await expect(header(page).getByText("Notebook")).toHaveCount(0);
  const foot = async () => { const { y, height } = (await head(page).boundingBox())!; return y + height; };
  expect(await foot()).toBeLessThanOrEqual((await header(page).boundingBox())!.height + 1); // Behind the header it still counts as in view.
  await expect(progress(page)).toBeInViewport({ ratio: 1 });
  const title = (await header(page).getByText("spec-native").boundingBox())!;
  const count = (await progress(page).getByText("0/2").boundingBox())!;
  await page.touchscreen.tap(count.x - 60, title.y + title.height / 2); // In the room beside a short title, which shows the top part again and opens nothing.
  await expect.poll(foot).toBeGreaterThan(100);
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("without tickets or without a run there is no bar, and the path has the whole header", async ({ page, choreo }) => {
  choreo.db.prepare("insert into workflow_runs values ('c', 'choreo-implement-spec', 'x', 'waiting', null, ?, null, null, null, '2026-12-30T10:00:00Z', null)").run('{"spec":12,"branch":"spec-other"}');
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "An idea", leadThread: "first" });
  for (const at of ["choreo-12", id]) {
    await page.goto(`${choreo.url}/#/${at}`);
    const path = header(page).getByText(/^(Choreo \/ #12|Notebook) · /);
    await expect(path).toBeVisible();
    await expect(header(page).getByRole("img")).toHaveCount(0);
    await expect(progress(page)).toHaveCount(0);
    await expect(head(page).locator("time")).toBeVisible();
    const [whole, own] = [(await header(page).boundingBox())!, (await path.boundingBox())!];
    expect(whole.x + whole.width - own.x - own.width).toBeLessThan(20); // Nor is there room for a sign that does not show.
    expect(Math.abs(own.y + own.height / 2 - (whole.y + whole.height / 2))).toBeLessThan(2);
  }
});

test("a hundred tickets fit in the header, also in a narrow window", async ({ page, choreo }) => {
  const landed = Array.from({ length: 99 }, (_, at) => 2000 + at);
  setGraph(choreo.db, [...landed, 1200], landed);
  await page.setViewportSize({ width: isPhone(page) ? 320 : 768, height: 700 });
  await page.goto(`${choreo.url}/${PAGE}`);
  const count = progress(page).getByText("99/100", { exact: true });
  await expect(count).toBeInViewport({ ratio: 1 });
  expect((await header(page).getByRole("img").boundingBox())!.width).toBeGreaterThan(100);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("in the dark the bar's colours lie between those of the text and the palest", async ({ page, choreo }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`${choreo.url}/${PAGE}`);
  await expect(header(page).getByRole("img")).toBeVisible();
  const lightness = await page.evaluate(() => ["queued", "building", "review", "fixing", "checks", "merging", "landed"].map((stage) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.dataset.stage = stage;
    probe.style.cssText = "color: var(--stage); background: var(--stage-bar)";
    const { color, backgroundColor } = getComputedStyle(probe);
    return [backgroundColor, color].map((each) => Number(/^oklch\(([\d.]+)/.exec(each)?.[1]));
  }));
  const palest = [0.36, 0.53, 0.53, 0.55, 0.54, 0.55, 0.52]; // Of the prototype.
  for (const [at, [bar, text]] of lightness.entries()) {
    expect(bar).toBeGreaterThan(palest[at]!);
    expect(bar).toBeLessThan(text!);
  }
});

for (const colorScheme of ["light", "dark"] as const) test(`text in the colour of a stage can be read, ${colorScheme}`, async ({ page, choreo }) => {
  await page.emulateMedia({ colorScheme });
  await page.goto(`${choreo.url}/${PAGE}/tickets`);
  await expect(page.getByRole("tab").first()).toBeVisible();
  // On the page itself, and on the band of a column of the board, which is tinted with it.
  const contrasts = await page.evaluate(() => {
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const drawn = (...colours: string[]) => {
      for (const colour of colours) { context.fillStyle = colour; context.fillRect(0, 0, 1, 1); }
      const [red, green, blue] = [...context.getImageData(0, 0, 1, 1).data].map((value) => { const part = value / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    };
    const page = getComputedStyle(document.body).backgroundColor;
    return ["blocked", "queued", "building", "review", "fixing", "checks", "merging", "landed"].flatMap((stage) => {
      const probe = document.body.appendChild(document.createElement("i"));
      probe.dataset.stage = stage;
      probe.style.color = "var(--stage)";
      probe.style.background = "color-mix(in oklab, var(--stage) 12%, transparent)";
      const { color, backgroundColor } = getComputedStyle(probe);
      return [[page], [page, backgroundColor]].map((ground) => {
        const [low, high] = [drawn(...ground), drawn(color)].sort((a, b) => a - b);
        return { stage, on: ground.length === 1 ? "page" : "band", contrast: (high! + 0.05) / (low! + 0.05) };
      });
    });
  });
  expect(contrasts.filter(({ contrast }) => !(contrast >= 4.5))).toEqual([]);
});
