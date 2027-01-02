// The project's timeline: where it opens and stays, what a row says and opens, and its lines.
import type { Locator, Page } from "@playwright/test";
import { fillLongRun, NOT_STARTED } from "./long-run.ts";
import { addOpenQuestion } from "../fixture.ts";
import { addThread, expect, overflow, test, type Choreo } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const boxOf = async (of: Locator) => (await of.boundingBox())!;
// All at the same moment, since a row can change meanwhile.
const boxesIn = (of: Locator, ...each: string[]) => of.evaluate((own, each) => each.map((one) => { const { x, y, width, height } = own.querySelector(one)!.getBoundingClientRect(); return { x, y, width, height }; }), each) as Promise<any[]>;
const timeline = (page: Page) => page.locator("[data-timeline]");
const rows = (page: Page) => timeline(page).getByRole("listitem");
const newest = (page: Page) => page.getByRole("button", { name: "To the newest" });
const open = async (page: Page, { url }: Choreo) => { await page.goto(`${url}/${SPEC}/timeline`); await expect(rows(page).first()).toBeVisible(); };

// What scrolls the timeline: the panel of the dock, or on a phone the page.
const scrolled = (page: Page) => timeline(page).evaluateHandle((own) => own.closest<HTMLElement>("[data-scrolls]") ?? document.documentElement);
const left = async (page: Page) => (await scrolled(page)).evaluate((all) => Math.round(all.scrollHeight - all.scrollTop - (all === document.documentElement ? innerHeight : all.clientHeight)));
const isAtNewest = async (page: Page, above = 500) => {
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  expect(await (await scrolled(page)).evaluate((all) => all.scrollTop)).toBeGreaterThan(above);
};
const scrollBy = async (page: Page, by: number) => (await scrolled(page)).evaluate((all, by) => all.scrollBy({ top: by, behavior: "instant" }), by);
// An agent of a ticket that has just begun.
const begin = ({ db }: Choreo, name: string, run = "build-1209-1") => {
  addThread(db, `new-${name}`, { title: name });
  db.prepare("insert into workflow_steps values (?, ?, 'agent', 'running', null, ?, ?, null, null)").run(run, name, `new-${name}`, ago(0));
};

test("the oldest is at the top and the newest at the bottom, where it opens", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  await isAtNewest(page);
  const times = await rows(page).locator("time").evaluateAll((all) => all.map((each) => Date.parse((each as HTMLTimeElement).dateTime)));
  expect(times.length).toBeGreaterThan(50);
  expect(times).toEqual(times.toSorted((a, b) => a - b));
  await expect(rows(page).last()).toBeInViewport();
  await expect(rows(page).last()).toContainText("Keyboard keys for the sidebar");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  // From another tab too, and after a reader scrolled up in it.
  await scrollBy(page, -1500);
  await page.getByRole("tab", { name: "Notes" }).click();
  await page.getByRole("tab", { name: "Timeline" }).click();
  await isAtNewest(page);
});

test("it stays at the newest while new rows come, and where the reader is once they scrolled up", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  await isAtNewest(page);
  await expect(newest(page)).toHaveCount(0);
  begin(choreo, "review-opus/1");
  await expect(rows(page).last()).toContainText("Review 1");
  await isAtNewest(page);
  await scrollBy(page, -1200);
  await expect(newest(page)).toBeVisible();
  // The oldest rows make way for the new ones, above what is read.
  const read = rows(page).filter({ hasText: "Empty the trash" }).first().locator("[data-row]");
  const before = (await boxOf(read)).y;
  begin(choreo, "review-opus/2");
  await expect(rows(page).last()).toContainText("Review 2");
  expect(Math.abs((await boxOf(read)).y - before)).toBeLessThanOrEqual(1);
  await newest(page).click();
  await isAtNewest(page);
  await expect(newest(page)).toHaveCount(0);
});

test("older rows are loaded at the top, and what is read stays where it is", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  await isAtNewest(page);
  const older = page.getByRole("button", { name: /^Show older/ });
  await (await scrolled(page)).evaluate((all) => all.scrollTo({ top: 0, behavior: "instant" }));
  await expect(older).toBeInViewport();
  expect((await boxOf(older)).y).toBeLessThan((await boxOf(rows(page).first())).y);
  const count = await rows(page).count();
  const first = await rows(page).first().locator("[data-row]").elementHandle();
  const before = (await first!.boundingBox())!.y;
  await older.click();
  await expect.poll(() => rows(page).count()).toBeGreaterThan(count);
  expect(Math.abs((await first!.boundingBox())!.y - before)).toBeLessThanOrEqual(1);
  while (await older.count()) { const now = await rows(page).count(); await older.click(); await expect.poll(() => rows(page).count()).toBeGreaterThan(now); }
  await expect(rows(page).first()).toContainText("Run started");
  expect(await rows(page).count()).toBeGreaterThan(100);
});

test("a reader at the very top is not moved by new rows, and comes back to the newest", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  await isAtNewest(page);
  await (await scrolled(page)).evaluate((all) => all.scrollTo({ top: 0, behavior: "instant" }));
  await expect(newest(page)).toBeVisible();
  const first = (await rows(page).first().locator("[data-row]").elementHandle())!;
  const before = (await first.boundingBox())!.y;
  for (const name of ["review-opus/1", "review-opus/2"]) {
    const count = await rows(page).count();
    begin(choreo, name);
    await expect.poll(() => rows(page).count()).toBe(count + 1);
    expect(await first.evaluate((own) => own.isConnected)).toBe(true);
    expect(Math.abs((await first.boundingBox())!.y - before)).toBeLessThanOrEqual(1);
  }
  await newest(page).click();
  await isAtNewest(page);
  await expect(rows(page).last()).toContainText("Review 2");
});

test("what an agent reported opens where it is, also at the foot", async ({ page, choreo }) => {
  fillLongRun(choreo);
  addThread(choreo.db, "looks-on", { title: "Coordinator" });
  const findings = Array.from({ length: 12 }, (_, index) => ({ summary: `Finding ${index}. ${"Some words that go on. ".repeat(12)}`, blocking: false }));
  choreo.db.prepare("insert into workflow_steps values ('spec', 'coordinate/3', 'agent', 'completed', null, 'looks-on', ?, ?, ?)").run(ago(2), ago(1), JSON.stringify({ findings }));
  await open(page, choreo);
  await isAtNewest(page);
  const reported = rows(page).filter({ hasText: "Coordinator, turn 3" }).getByRole("button", { name: "What it reported" });
  const before = (await boxOf(reported)).y;
  await reported.click();
  await expect(page.getByText("Finding 11.")).toBeVisible();
  await page.waitForTimeout(300);
  expect(Math.abs((await boxOf(reported)).y - before)).toBeLessThanOrEqual(1);
  await reported.click();
  await isAtNewest(page);
  begin(choreo, "review-opus/1"); // It goes on to follow what comes.
  await expect(rows(page).last()).toContainText("Review 1");
  await isAtNewest(page);
});

for (const presses of [1, 2]) test(`a run that is shorter than the screen is followed after ${presses === 1 ? "opening" : "opening and folding"} what an agent reported`, async ({ page, choreo }) => {
  addThread(choreo.db, "looks-on", { title: "Coordinator" });
  const step = choreo.db.prepare("insert into workflow_steps values ('spec', ?, 'agent', 'completed', null, 'looks-on', ?, ?, ?)");
  step.run("coordinate/1", ago(5), ago(4), JSON.stringify({ findings: [{ summary: "One thing", blocking: false }] }));
  await open(page, choreo);
  const reported = rows(page).getByRole("button", { name: "What it reported" });
  for (let press = 0; press < presses; press += 1) await reported.click();
  await expect(page.getByText("One thing")).toHaveCount(presses === 1 ? 1 : 0);
  for (let turn = 2; turn <= 26; turn += 1) step.run(`coordinate/${turn}`, ago(3), ago(2), null);
  await expect(rows(page).filter({ hasText: "Coordinator, turn 26" })).toHaveCount(1);
  await isAtNewest(page, 50);
});

test("that an agent waits for an answer goes on a line of its own before it runs over the time", async ({ page, choreo }) => {
  fillLongRun(choreo);
  begin(choreo, "checks-fix/1");
  addOpenQuestion(choreo.db, "new-checks-fix/1", 1);
  if (!isPhone(page)) await page.setViewportSize({ width: 768, height: 900 });
  await open(page, choreo);
  const row = rows(page).filter({ hasText: "waits for an answer" });
  for (const width of isPhone(page) ? [393, 375, 320] : [768]) {
    await page.setViewportSize({ width, height: 659 });
    const room = () => row.evaluate((own) => own.querySelector("time")!.getBoundingClientRect().left - own.querySelector("[data-asks]")!.getBoundingClientRect().right);
    await expect.poll(room, `${width}`).toBeGreaterThanOrEqual(0);
  }
});

test("a row says which ticket it is, what was done and for how long, and whether it started again", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  const row = (name: RegExp) => rows(page).filter({ has: page.getByRole("link", { name }) }).last();
  const built = row(/^ticket \d+, A page can have an icon: Build/);
  await expect(built.locator(".ticket-number")).toHaveAttribute("data-order", /^\d+$/);
  await expect(built).toContainText("A page can have an icon");
  await expect(built).toContainText("Build · 1h 14m");
  await expect(row(/^ticket \d+, Tell why a sync failed: Build again/)).toContainText("Build again · 1h 2m");
  await expect(row(/^ticket \d+, Empty the trash: Merge/)).toContainText(/Merge · \d+m · PR #\d+ · checks passed · landed/);
});

test("the title shimmers while it runs, but not with reduced motion", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  const title = rows(page).last().locator("[data-title] .shimmer");
  await expect(title).toHaveText("Keyboard keys for the sidebar");
  const moves = () => title.evaluate((own) => getComputedStyle(own).animationName !== "none");
  await expect.poll(moves).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(moves).toBe(false);
  await expect(rows(page).filter({ hasText: "landed" }).last().locator(".shimmer")).toHaveCount(0);
});

const retitle = ({ db }: Choreo, title: string) => void db.prepare("update workflow_steps set result_json = json_set(result_json, '$.tickets[0].title', ?) where name = 'graph/start'").run(title);
test("the time is at the right of the title, and all times go to the bottom right once one title needs the room", async ({ page, choreo }) => {
  choreo.db.prepare("insert into workflow_steps values ('spec', 'coordinate/1', 'agent', 'completed', null, 'looks-on', ?, ?, null)").run(ago(11), ago(10));
  addThread(choreo.db, "looks-on", { title: "Coordinator" });
  retitle(choreo, "Short");
  if (!isPhone(page)) await page.setViewportSize({ width: 800, height: 900 });
  await open(page, choreo);
  const build = rows(page).filter({ hasText: "Build" }).first();
  const at = async () => {
    const [row, title, did, time] = await boxesIn(build, "[data-row]", "[data-title]", "[data-did]", "time");
    return { right: row.x + row.width - time.x - time.width, byTitle: time.y < title.y + title.height - 4, byWhat: time.y + time.height > did.y + 4, oneLine: Math.abs(title.y - did.y) < 8, size: time.height };
  };
  const beside = await at();
  expect(beside.right).toBeLessThanOrEqual(20);
  expect(beside.byTitle).toBe(true);
  await expect(build.locator("time")).toHaveText(/^\d\d:\d\d[ap]m$/);
  const sizes = await build.locator("time").evaluate((own) => [own, own.querySelector("span")!].map((each) => parseFloat(getComputedStyle(each).fontSize)));
  expect(sizes[1]).toBeLessThan(sizes[0]!);
  retitle(choreo, "A title that is long enough to need all of the room that there is in a row, on a phone as on a wide screen, and then some more of it");
  await expect(build.locator("[data-title]")).toContainText("A title that is long");
  await expect.poll(async () => { const { byTitle, byWhat } = await at(); return { byTitle, byWhat }; }).toEqual({ byTitle: false, byWhat: true });
  const below = await at();
  expect(below).toMatchObject({ oneLine: false });
  expect(below.size).toBeLessThan(beside.size);
  const all = await rows(page).locator("time").evaluateAll((all) => all.map((each) => getComputedStyle(each).fontSize));
  expect(all.length).toBeGreaterThan(2);
  expect(new Set(all).size).toBe(1);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a row is on one line where there is room, and otherwise on two", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  const row = rows(page).last();
  const isOnOne = async () => { const [title, did] = await boxesIn(row, "[data-title]", "[data-did]"); return Math.abs(title.y + title.height / 2 - did.y - did.height / 2) < 4; };
  await expect.poll(isOnOne).toBe(!isPhone(page));
  if (isPhone(page)) return;
  await page.setViewportSize({ width: 800, height: 900 });
  await expect.poll(isOnOne).toBe(false);
});

test("a press anywhere on a row opens the ticket's details, and Back closes them", async ({ page, choreo }) => {
  test.slow(); // It goes through a long run more than once, and with a trace WebKit takes about twice as long.
  fillLongRun(choreo);
  await open(page, choreo);
  await isAtNewest(page);
  const row = rows(page).last().locator("[data-row]");
  const { width, height } = await boxOf(row);
  // On the icon, the number, the time, and what was done.
  const time = await boxOf(row.locator("time")), icon = await boxOf(row.locator("[data-icon]")), number = await boxOf(row.locator(".ticket-number")), { x, y } = await boxOf(row);
  for (const at of [icon, number, time, { x: x + width / 2, y: y + height - 6, width: 0, height: 0 }]) {
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    await expect(page).toHaveURL(/timeline\/1209$/);
    await expect(page.getByRole("dialog", { name: /Keyboard keys for the sidebar/ })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await isAtNewest(page);
  }
});

test("a press on a row that drifts before it is let go still opens it", async ({ page, choreo }) => {
  await open(page, choreo);
  const { x, y, width, height } = await boxOf(rows(page).filter({ hasText: "Build" }).first().locator("[data-row]"));
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 40, y + height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page).toHaveURL(/timeline\/1200$/);
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("on one line, that an agent waits for an answer is not cut off", async ({ page, choreo }) => {
  test.skip(isPhone(page), "a phone has two lines");
  retitle(choreo, "A title that takes most of the room of one line here");
  addOpenQuestion(choreo.db, "agent-1", 1);
  choreo.db.exec("update workflow_steps set status = 'running', ended_at = null where name = 'implement'");
  await open(page, choreo);
  const row = rows(page).filter({ hasText: "waits for an answer" }).first();
  for (let width = 1000; width >= 768; width -= 20) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => row.locator("[data-asks]").evaluate((own) => { const { right, height } = own.getBoundingClientRect(); return height > 0 && right <= own.closest("p")!.getBoundingClientRect().right + 1; }), `${width}`).toBe(true);
  }
});

test("a row has no background under the mouse, and shows the focus", async ({ page, choreo }) => {
  await open(page, choreo);
  const row = rows(page).filter({ hasText: "Build" }).first().locator("[data-row]");
  const painted = () => row.evaluate((own) => [own, ...own.querySelectorAll("*")].flatMap((each) => [getComputedStyle(each), getComputedStyle(each, "::before"), getComputedStyle(each, "::after")]).map(({ backgroundColor }) => backgroundColor).join());
  await page.mouse.move(1, 1);
  const before = await painted();
  await row.hover();
  expect(await painted()).toBe(before);
  const link = row.getByRole("link").first();
  const ring = () => link.evaluate((own) => getComputedStyle(own).boxShadow);
  const without = await ring();
  await page.keyboard.press("Tab");
  await link.focus();
  await expect.poll(ring).not.toBe(without);
});

test("the tickets that have not started are counted at the foot", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  const count = timeline(page).getByText(`${NOT_STARTED} more have not started`);
  await expect(count).toBeInViewport();
  expect((await boxOf(count)).y).toBeGreaterThan((await boxOf(rows(page).last())).y);
});

test("the icon stands on its line, in its stage's colour and without a circle", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  await expect(timeline(page).locator("circle:not(.lucide circle)")).toHaveCount(0);
  const row = rows(page).filter({ hasText: "landed" }).last();
  const icon = row.locator("[data-icon]");
  await expect(icon).toHaveAttribute("data-stage", "landed");
  const look = await icon.evaluate((own) => {
    const svg = own.querySelector("svg")!, { x, width } = own.getBoundingClientRect();
    const probe = own.appendChild(document.createElement("i"));
    probe.style.color = "var(--stage)";
    const stage = getComputedStyle(probe).color;
    probe.remove();
    const lines = [...own.parentElement!.querySelectorAll(":scope > svg line, :scope > svg path")].map((each) => each.getBoundingClientRect());
    return { isInColour: getComputedStyle(svg).color === stage, isOnLine: lines.some((each) => each.x <= x + width / 2 + 1 && each.x + each.width >= x + width / 2 - 1), border: getComputedStyle(own).borderWidth };
  });
  expect(look).toEqual({ isInColour: true, isOnLine: true, border: "0px" });
});

// For each picture that a test takes, Playwright gives WebKit a style, which the page refuses.
test.describe(() => {
test.use({ tolerates: /^Refused to apply a stylesheet/ });
test("the lines go on where the page is pulled beyond its end", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo);
  await isAtNewest(page);
  const at = (of: Locator) => of.locator("line").evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().x)).sort((a, b) => a - b));
  const behind = page.locator("[data-bounce] > *").last();
  const last = timeline(page).locator("[data-last-lines]");
  expect((await at(last)).length).toBeGreaterThan(4); // The run's own, and those of the tickets that are worked on.
  await expect.poll(() => at(behind)).toEqual(await at(last));
  // It fills what scrolls down to its end, and the page hides it until it is pulled away.
  const [all, foot] = await Promise.all([(await scrolled(page)).evaluate((all) => (all === document.documentElement ? innerHeight : all.getBoundingClientRect().bottom)), behind.evaluate((own) => own.getBoundingClientRect().bottom)]);
  expect(Math.abs(all - foot)).toBeLessThanOrEqual(1);
  const shows = async (pulled: boolean) => {
    await timeline(page).evaluate((own, by) => { own.style.top = by; }, pulled ? "-120px" : "");
    const { x } = await boxOf(last);
    return page.screenshot({ clip: { x, y: all - 60, width: 100, height: 40 }, caret: "initial" });
  };
  const rest = await shows(false), pulled = await shows(true);
  await behind.evaluate((own) => { own.style.visibility = "hidden"; });
  expect((await shows(true)).equals(pulled)).toBe(false);
  expect((await shows(false)).equals(rest)).toBe(true);
});
});
