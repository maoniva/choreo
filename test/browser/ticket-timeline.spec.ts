// The timeline of one ticket, in its details: where it opens and stays, its rounds, and what came in between.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { png } from "../media.ts";
import { fillLongRun } from "./long-run.ts";
import { addItem, addThread, checkPost, expect, overflow, test, type Choreo } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const boxOf = async (of: Locator) => (await of.boundingBox())!;
const details = (page: Page) => page.getByRole("dialog").filter({ has: page.locator("[data-slot=details-head]") });
const head = (page: Page) => details(page).locator("[data-slot=details-head]");
const scrolls = (page: Page) => details(page).locator("[data-slot=details-scroll]");
const rows = (page: Page) => details(page).locator("[data-ticket-timeline]").getByRole("listitem");
// By the text of the row itself, since the first one of a day also has the day above it.
const row = (page: Page, text: string | RegExp) => rows(page).filter({ has: page.locator("[data-row]").filter({ hasText: text }) });
const left = (page: Page) => scrolls(page).evaluate((box) => Math.round(box.scrollHeight - box.scrollTop - box.clientHeight));
const scrollBy = (page: Page, by: number) => scrolls(page).evaluate((box, by) => box.scrollBy({ top: by, behavior: "instant" }), by);
const newest = (page: Page) => details(page).getByRole("button", { name: "To the newest" });
const open = (page: Page, { url }: Choreo, ticket = 1200) => page.goto(`${url}/${SPEC}/tickets/${ticket}`);
const agent = ({ db }: Choreo, name: string, from: number, to: number | null, result: object | null = null, run = "ticket") => {
  const thread = `${run}-${name.replace("/", "-")}`;
  addThread(db, thread, { title: name, payload: { modelSelection: { model: "claude-opus-5-6" } } });
  addItem(db, thread, 1, { type: "assistant_message", text: `I do ${name}` });
  db.prepare("insert into workflow_steps values (?, ?, 'agent', ?, null, ?, ?, ?, ?)").run(run, name, to === null ? "running" : "completed", thread, ago(from), to === null ? null : ago(to), result && JSON.stringify(result));
};
const LONG = `It loses the place. ${"Some words that go on. ".repeat(30)}`;
const FOUND = { findings: [{ summary: "Two of these can be one", blocking: false }, { summary: LONG, blocking: true }] };
const ANSWERS = { answers: [{ accepted: true, reason: "Mended" }, { accepted: false, reason: "They differ" }] };
// So many rounds that they do not fit, the last of which still goes on.
const manyRounds = (choreo: Choreo) => {
  for (let round = 1; round <= 8; round += 1) { agent(choreo, `review-opus/${round}`, 100 - round * 10, 96 - round * 10, FOUND); agent(choreo, `fix/${round}`, 95 - round * 10, 91 - round * 10, ANSWERS); }
  agent(choreo, "review-opus/9", 4, null);
};

test("it opens at the newest, at the bottom, under the whole header with its running agents", async ({ page, choreo }) => {
  manyRounds(choreo);
  await open(page, choreo);
  await expect(rows(page).last()).toContainText("Review 9");
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  expect(await scrolls(page).evaluate((box) => box.scrollTop)).toBeGreaterThan(100);
  await expect(rows(page).last()).toBeInViewport();
  const times = await rows(page).locator("time").evaluateAll((all) => all.map((each) => Date.parse((each as HTMLTimeElement).dateTime)));
  expect(times).toEqual(times.toSorted((a, b) => a - b));
  await page.waitForTimeout(400);
  const badge = head(page).getByRole("link", { name: /^Review/ });
  await expect(badge).toBeInViewport();
  await expect(head(page)).not.toHaveAttribute("data-small");
  // From another tab too.
  await details(page).getByRole("tab", { name: "Ticket" }).click();
  await details(page).getByRole("tab", { name: "Timeline" }).click();
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  await page.waitForTimeout(400);
  await expect(head(page)).not.toHaveAttribute("data-small");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("it stays at the newest as more comes, and where the reader is once they scrolled up, whatever the header does", async ({ page, choreo }) => {
  manyRounds(choreo);
  await open(page, choreo);
  await expect(rows(page).last()).toContainText("Review 9");
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  agent(choreo, "checks-fix/1", 3, null);
  await expect(rows(page).last()).toContainText("Fix failed checks");
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  await expect(head(page)).not.toHaveAttribute("data-small");
  await expect(newest(page)).toHaveCount(0);
  await scrollBy(page, -300);
  await expect(newest(page)).toBeVisible();
  // Down again by a little: the header makes room, and what is read stays.
  const read = row(page, "Review 6").locator("[data-row]");
  const before = (await boxOf(read)).y;
  await scrollBy(page, 60);
  await expect(head(page)).toHaveAttribute("data-small");
  await page.waitForTimeout(300);
  expect((await boxOf(read)).y).toBeCloseTo(before - 60, 0);
  // Two more agents, so that the whole header is another one when it comes back.
  for (const name of ["checks-fix/2", "checks-fix/3"]) agent(choreo, name, 2, null);
  await expect(rows(page)).toHaveCount(14);
  expect((await boxOf(read)).y).toBeCloseTo(before - 60, 0);
  await scrollBy(page, -20);
  await expect(head(page)).not.toHaveAttribute("data-small");
  await page.waitForTimeout(400);
  expect((await boxOf(read)).y).toBeCloseTo(before - 40, 0);
  await newest(page).click();
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  await expect(newest(page)).toHaveCount(0);
  await expect(head(page)).not.toHaveAttribute("data-small");
});

test("it stays at the newest also as the alert above it comes", async ({ page, choreo }) => {
  manyRounds(choreo);
  await open(page, choreo);
  await expect(rows(page).last()).toContainText("Review 9");
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  choreo.db.prepare("update workflow_runs set status = 'paused', detail = 'The disk is full' where run_id = 'ticket'").run();
  await expect(details(page).getByRole("alert")).toContainText("The disk is full");
  await expect(rows(page).last()).toContainText("Paused");
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
});

test("a review and its fixes are one step, with a link to the thread of each of its agents", async ({ page, choreo }) => {
  agent(choreo, "review-opus/1", 10, 8, FOUND);
  agent(choreo, "review-fable/1", 10, 7);
  agent(choreo, "fix/1", 7, null);
  await open(page, choreo);
  const round = row(page, "Review 1 and its fixes");
  await expect(round).toHaveCount(1);
  await expect(round).toContainText("being fixed");
  await expect(round.locator(".shimmer").first()).toBeVisible();
  const links = round.locator("a[href]");
  await expect(links).toHaveText([/^Review 1 · Opus 5\.6$/, /^Review 1 · Opus 5\.6$/, /^Fix 1 · Opus 5\.6/]);
  await links.last().click();
  await expect(page.getByText("I do fix/1")).toBeVisible();
  await page.goBack();
  await expect(round).toBeVisible();
});

test("findings that are not settled show two lines each, what blocks first, and a settled round is one row", async ({ page, choreo }) => {
  agent(choreo, "review-opus/1", 10, 8, FOUND);
  agent(choreo, "fix/1", 8, 6, ANSWERS);
  agent(choreo, "review-opus/2", 6, 4, FOUND);
  await open(page, choreo);
  const settled = row(page, "Review 1 and its fixes"), still = row(page, "Review 2");
  await expect(settled.locator("[data-finding]")).toHaveText(["2 findings"]);
  await expect(settled).toContainText("1 fixed, 1 not changed");
  const findings = still.locator("[data-finding]");
  await expect(findings).toHaveText([/^It loses the place/, /^Two of these/]);
  await expect(still.getByRole("img", { name: "Blocking" })).toHaveCount(1);
  expect((await boxOf(findings.first())).height).toBeCloseTo(40, 0);
  // All of it is a press away, and Back closes only that.
  await settled.getByRole("button", { name: "2 findings" }).click();
  await expect(page.getByText("They differ")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("They differ")).toHaveCount(0);
  await expect(settled).toBeVisible();
});

test("failed checks, a stop and another attempt show, and a press says why", async ({ page, choreo }) => {
  fillLongRun(choreo);
  await open(page, choreo, 1206);
  await expect(row(page, "Build again")).toHaveCount(1);
  await expect(row(page, /^Stopped/)).toContainText("Three findings that need another way of drawing tables");
  await row(page, /^Stopped/).getByRole("button", { name: "Stopped" }).click();
  await expect(page.getByRole("dialog").last().getByRole("heading", { name: "Stopped" })).toBeVisible();
  await open(page, choreo, 1204);
  await expect(row(page, "Fix failed checks")).toHaveCount(1);
  await expect(row(page, /^Merge/)).toContainText("checks failed once (browser), then passed · landed");
  // Of this ticket only.
  await expect(row(page, "Build")).toHaveCount(1);
});

test("why a ticket is paused stays in sight above a timeline that opens at its foot, and leaves room for that however long it is", async ({ page, choreo }) => {
  fillLongRun(choreo);
  const pause = (why: string) => choreo.db.prepare("update workflow_runs set status = 'paused', detail = ? where run_id = 'build-1207-1'").run(why);
  pause("The disk is full");
  await open(page, choreo, 1207);
  const why = details(page).getByRole("alert");
  await expect(why).toContainText("The disk is full");
  await expect(rows(page).last()).toBeInViewport();
  // So low that there is more than fits.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 });
  await expect.poll(() => scrolls(page).evaluate((box) => box.scrollTop)).toBeGreaterThan(20);
  await expect.poll(() => left(page)).toBeLessThanOrEqual(1);
  // Nothing lies over it once the details are open, and it stays as the header gets smaller.
  const isInSight = () => why.evaluate((own) => { const { x, y, width, height } = own.getBoundingClientRect(); return [y + 2, y + height - 2].every((at) => own.contains(document.elementFromPoint(x + width / 2, at))); });
  await expect.poll(isInSight).toBe(true);
  await scrolls(page).evaluate((box) => box.scrollTo({ top: 0, behavior: "instant" }));
  // At the top the first row begins below all of the header.
  await expect.poll(async () => (await boxOf(rows(page).first())).y - (await boxOf(head(page))).y - (await boxOf(head(page))).height).toBeGreaterThanOrEqual(-1);
  await scrollBy(page, 2000);
  await expect.poll(isInSight).toBe(true);
  pause("The disk is full. ".repeat(200));
  await expect.poll(async () => (await boxOf(why)).height).toBeGreaterThan(500);
  expect((await boxOf(head(page))).height).toBeLessThan(page.viewportSize()!.height * 0.6);
  await expect(rows(page).last()).toBeInViewport();
});

test("the artifacts of a ticket stand where they came in, and open in the viewer", async ({ page, choreo }) => {
  agent(choreo, "review-opus/1", 9, 7);
  agent(choreo, "review-opus/2", 3, null);
  const file = (name: string) => { writeFileSync(join(choreo.root, name), png(300, 200)); return { path: join(choreo.root, name), caption: "The menu" }; };
  const post = (key: string, minutes: number, more: object) => choreo.store.post(checkPost({ key, workspace: "notebook", spec: "940", ticket: "1200", kind: "message", title: key, text: "With care", ...more }), new Date(ago(minutes)));
  post("Two pictures", 5, { artifacts: [file("a.png"), file("b.png")] });
  post("Only words", 4, {});
  post("Of another", 4, { ticket: "1201", artifacts: [file("c.png")] });
  await open(page, choreo);
  await expect(rows(page).last()).toContainText("Review 2");
  await expect(rows(page).nth(-2)).toContainText("Two pictures");
  await expect(rows(page).nth(-3)).toContainText("Review 1");
  await expect(row(page, /Only words|Of another/)).toHaveCount(0);
  await expect(details(page).getByText("With care")).toHaveCount(0);
  await expect.poll(() => rows(page).nth(-2).locator("img").evaluateAll((all) => all.map((each) => (each as HTMLImageElement).naturalWidth))).toEqual([300, 300]);
  await rows(page).nth(-2).getByRole("link").first().click();
  await expect(page.locator(".pswp")).toBeFocused(); // Once it is open.
  await page.keyboard.press("Escape");
  await expect(page.locator(".pswp")).toHaveCount(0);
  await expect(rows(page).last()).toBeVisible();
});

test("a ticket that has not started says so and what it waits for", async ({ page, choreo }) => {
  await open(page, choreo, 1201);
  await expect(details(page).getByText("Not started yet")).toBeVisible();
  await expect(details(page).getByText(/^It waits for/)).toContainText("#1200");
  await expect(rows(page)).toHaveCount(0);
});

test("the icons are on the line, which goes from the first to the last", async ({ page, choreo }) => {
  manyRounds(choreo);
  await open(page, choreo);
  await expect(rows(page).last()).toContainText("Review 9");
  const [icons, lines] = await details(page).locator("[data-ticket-timeline]").evaluate((own) => {
    const box = (each: Element) => { const { x, y, width, height } = each.getBoundingClientRect(); return { middle: x + width / 2, top: y, center: y + height / 2, bottom: y + height }; };
    return [[...own.querySelectorAll("[data-icon]")].map(box), [...own.querySelectorAll("line")].map(box)];
  });
  for (const each of [...icons!, ...lines!]) expect(each.middle).toBeCloseTo(icons![0]!.middle, 0);
  const ends = lines!.toSorted((a, b) => a.top - b.top);
  expect(Math.abs(ends[0]!.top - icons![0]!.center)).toBeLessThanOrEqual(2);
  expect(Math.abs(Math.max(...ends.map(({ bottom }) => bottom)) - icons!.at(-1)!.center)).toBeLessThanOrEqual(2);
  for (let index = 1; index < ends.length; index += 1) expect(ends[index]!.top - ends[index - 1]!.bottom).toBeLessThanOrEqual(1);
});
