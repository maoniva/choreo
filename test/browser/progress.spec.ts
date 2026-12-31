// The progress bar and its counts, in the summary, the thin bar and the sidebar.
import type { Page } from "@playwright/test";
import { expect, test } from "./stand-in.ts";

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
const openList = async (page: Page) => { if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click(); };

test("the bar and its counts go from landed to waiting, and it is thin in the sidebar", async ({ page, choreo }) => {
  setGraph(choreo.db, [1199, 1200, 1201, 1202], [1199]);
  await page.goto(`${choreo.url}/${PAGE}`);
  const label = "1 landed, 1 building, 2 waiting";
  await expect(bars(page, label).first()).toBeVisible();
  await expect(page.getByText(/1 landed\s*1 building\s*2 waiting/)).toBeVisible();
  const [landed, building, waiting] = await widths(page, label);
  expect(Math.abs(landed! - building!)).toBeLessThan(1);
  expect(Math.abs(waiting! - 2 * landed!)).toBeLessThan(1);
  await openList(page);
  const inList = page.getByRole("link", { name: /940/ }).getByRole("img", { name: label, exact: true });
  await expect(inList).toBeVisible();
  expect((await inList.boundingBox())!.height).toBeLessThanOrEqual(4);
});

test("the final review is the last quarter, and moves unless the system asks for less motion", async ({ page, choreo }) => {
  allLanded(choreo.db);
  addStep(choreo.db, "final-review/spec", "running", "agent-1");
  await page.goto(`${choreo.url}/${PAGE}`);
  const label = "3 landed, final review";
  await expect(bars(page, label).first()).toBeVisible();
  await expect(page.getByText(/3 landed\s*final review/)).toBeVisible();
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
