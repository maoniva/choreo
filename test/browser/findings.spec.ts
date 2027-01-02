// The findings of a review in full, in a drawer over the details of a ticket: what each says, going through them, and what closes.
import type { Locator, Page } from "@playwright/test";
import { addThread, expect, overflow, test, type Choreo } from "./stand-in.ts";

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const details = (page: Page) => page.getByRole("dialog", { includeHidden: true }).filter({ has: page.locator("[data-slot=details-head]") });
const round = (page: Page, title: string) => details(page).locator("[data-ticket-timeline]").getByRole("listitem", { includeHidden: true }).filter({ hasText: title });
const drawer = (page: Page) => page.getByRole("dialog").filter({ has: page.locator("[data-findings]") });
const box = (page: Page) => drawer(page).locator("[data-findings]");
const finding = (page: Page, text: string | RegExp) => box(page).locator("[data-row]").filter({ hasText: text });
const next = (page: Page) => drawer(page).getByRole("button", { name: "Next finding" });
const before = (page: Page) => drawer(page).getByRole("button", { name: "Finding before" });
const topOf = (of: Locator) => of.evaluate((each) => each.getBoundingClientRect().top);
// How far below the top of what scrolls it is.
const fromTop = async (page: Page, of: Locator) => Math.abs(await topOf(of) - await topOf(box(page)));
const agent = ({ db }: Choreo, name: string, from: number, to: number | null, result: object | null = null) => {
  const thread = `ticket-${name.replace("/", "-")}`;
  addThread(db, thread, { title: name, payload: { modelSelection: { model: "claude-opus-5-6" } } });
  db.prepare("insert into workflow_steps values ('ticket', ?, 'agent', ?, null, ?, ?, ?, ?)").run(name, to === null ? "running" : "completed", thread, ago(from), to === null ? null : ago(to), result && JSON.stringify(result));
};
const LONG = `It loses **the place**.\n\n- Open a note\n- Go back\n\n${"Some words that go on. ".repeat(120)}\n\nThe very end of it.`;
const FOUND = { findings: [
  { summary: "Two of these can be `one`", place: "web/src/menu.tsx:12", blocking: false }, { summary: LONG, place: "src/place.ts:40", blocking: true }, { summary: "A short name", blocking: false },
] };
const ANSWERS = { answers: [{ finding: LONG, accepted: true, reason: "It is **kept** now" }, { finding: "Two of these can be `one`", accepted: false, reason: "They differ" }, { finding: "A short name", accepted: true, reason: "Renamed" }] };
const open = async (page: Page, { url }: Choreo, title = "Review 1", press: string | RegExp = "3 findings") => {
  await page.goto(`${url}/#/notebook-940/tickets/1200`);
  await round(page, title).getByRole("button", { name: press }).click();
  await expect(drawer(page)).toBeVisible();
};
const settled = (choreo: Choreo) => { agent(choreo, "review-opus/1", 10, 8, FOUND); agent(choreo, "fix/1", 8, 6, ANSWERS); };

test("each finding is whole, with whether it blocks, its place and its answer", async ({ page, choreo }) => {
  settled(choreo);
  await open(page, choreo);
  await expect(drawer(page).getByRole("heading", { name: "Review 1 and its fixes" })).toBeVisible();
  await expect(drawer(page)).toContainText("1 blocking, 2 suggestions · 2 fixed, 1 not changed");
  const first = finding(page, "It loses the place");
  await expect(first.getByRole("heading", { level: 3 })).toHaveText("BlockingFixed");
  await expect(first).toContainText("src/place.ts:40");
  await expect(first).toContainText("The very end of it.");
  await expect(first.locator("strong")).toHaveText(["the place", "kept"]);
  await expect(first.locator("li")).toHaveCount(2);
  await expect(first).toContainText("What was done");
  const second = finding(page, "Two of these");
  await expect(second.getByRole("heading", { level: 3 })).toHaveText("SuggestionNot changed");
  await expect(second).toContainText("Why it was not changed");
  await expect(second).toContainText("They differ");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("what a finding is stays at the top while its text scrolls", async ({ page, choreo }) => {
  settled(choreo);
  await open(page, choreo);
  const heading = finding(page, "It loses the place").getByRole("heading", { level: 3 });
  await box(page).evaluate((all) => all.scrollBy({ top: 400, behavior: "instant" }));
  await expect.poll(() => box(page).evaluate((all) => all.scrollTop)).toBeGreaterThan(390);
  await expect.poll(() => fromTop(page, heading)).toBeLessThanOrEqual(1);
  await expect(drawer(page)).toContainText("1 of 3");
});

test("the arrows, the arrow keys and the edges go on by one at once, on each press", async ({ page, choreo }) => {
  settled(choreo);
  await open(page, choreo);
  const all = [finding(page, "It loses the place"), finding(page, "Two of these"), finding(page, "A short name")];
  const isAt = async (index: number) => {
    await expect(drawer(page)).toContainText(`${index + 1} of 3`);
    await expect.poll(() => fromTop(page, all[index]!)).toBeLessThanOrEqual(1);
  };
  await isAt(0);
  await expect(before(page)).toBeDisabled();
  // Two presses right after each other, and no glide to wait for.
  const tops = await drawer(page).evaluate(async (own) => {
    const scrolled = own.querySelector("[data-findings]")!;
    const press = own.querySelector<HTMLElement>("button[aria-label='Next finding']")!;
    const tops: number[] = [];
    for (let nth = 0; nth < 2; nth += 1) { press.click(); tops.push(scrolled.scrollTop); await new Promise((done) => setTimeout(done)); }
    return tops;
  });
  expect(tops[1]!).toBeGreaterThan(tops[0]!);
  expect(tops[0]!).toBeGreaterThan(400);
  await isAt(2);
  await expect(next(page)).toBeDisabled();
  await before(page).click();
  await isAt(1);
  for (const [key, index] of [["ArrowRight", 2], ["ArrowLeft", 1], ["ArrowUp", 0], ["ArrowDown", 1]] as const) { await page.keyboard.press(key); await isAt(index); }
  const { x, y, width, height } = (await box(page).boundingBox())!;
  await page.mouse.click(x + width - 20, y + height / 2);
  await isAt(2);
  await page.mouse.click(x + 8, y + height / 2);
  await isAt(1);
  await page.mouse.click(x + 8, y + height / 2);
  await isAt(0);
});

test("after a press on the edge the keys still scroll a long last finding", async ({ page, choreo }) => {
  agent(choreo, "review-opus/1", 10, 8, { findings: [{ summary: "A short name", blocking: true }, { summary: LONG, blocking: false }] });
  await open(page, choreo, "Review 1", /A short name/);
  await drawer(page).locator("[data-edge=right]").click(); // Once the drawer stands still.
  await expect(drawer(page)).toContainText("2 of 2");
  const top = () => box(page).evaluate((all) => all.scrollTop);
  const was = await top();
  await page.keyboard.press("ArrowDown");
  await expect.poll(top).toBeGreaterThan(was + 10);
});

test("one that is pressed opens at itself, and Back and Escape close only the drawer", async ({ page, choreo }) => {
  for (let nth = 1; nth <= 6; nth += 1) { agent(choreo, `review-opus/${nth}`, 90 - nth * 10, 86 - nth * 10, FOUND); agent(choreo, `fix/${nth}`, 85 - nth * 10, 81 - nth * 10, ANSWERS); }
  agent(choreo, "review-opus/7", 10, 8, FOUND);
  await page.goto(`${choreo.url}/#/notebook-940/tickets/1200`);
  await expect(round(page, "Review 7")).toBeVisible();
  const scrolls = details(page).locator("[data-slot=details-scroll]");
  const left = () => scrolls.evaluate((all) => Math.round(all.scrollHeight - all.scrollTop - all.clientHeight));
  await expect.poll(left).toBeLessThanOrEqual(1);
  await scrolls.evaluate((all) => all.scrollBy({ top: -150, behavior: "instant" }));
  await expect(details(page).getByRole("button", { name: "To the newest" })).toBeVisible(); // It knows that it is no longer at its foot.
  await page.waitForTimeout(400); // The header is whole again.
  const was = await topOf(round(page, "Review 7"));
  for (const close of [() => page.goBack(), () => page.keyboard.press("Escape")]) {
    await round(page, "Review 7").getByRole("button", { name: /Two of these/ }).dispatchEvent("click"); // Not `click`, which would scroll to it.
    await expect(drawer(page)).toContainText("2 of 3");
    await expect.poll(() => fromTop(page, finding(page, "Two of these"))).toBeLessThanOrEqual(1);
    await close();
    await expect(box(page)).toHaveCount(0);
    await expect(details(page)).toBeVisible();
    await expect.poll(async () => Math.abs(await topOf(round(page, "Review 7")) - was)).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press("Escape");
  await expect(details(page)).toHaveCount(0);
});

test("a round that is being fixed says so as a whole, and its answers come while it is read, which stays in its place", async ({ page, choreo }) => {
  agent(choreo, "review-opus/1", 10, 8, FOUND);
  agent(choreo, "fix/1", 8, null);
  await open(page, choreo, "Review 1", /A short name/);
  await expect(drawer(page)).toContainText("1 blocking, 2 suggestions · being fixed");
  await expect(finding(page, "A short name").getByRole("heading", { level: 3 })).toHaveText("Suggestion");
  choreo.db.prepare("update workflow_steps set status = 'completed', ended_at = ?, result_json = ? where name = 'fix/1'").run(ago(1), JSON.stringify(ANSWERS));
  await expect(drawer(page)).toContainText("2 fixed, 1 not changed");
  await expect(drawer(page)).not.toContainText("being fixed");
  await expect(finding(page, "A short name")).toContainText("Renamed");
  await expect(drawer(page)).toContainText("3 of 3");
  await expect.poll(() => fromTop(page, finding(page, "A short name"))).toBeLessThanOrEqual(1);
});

test("answers that are of no finding for sure stand below them all, and one with parts missing can be read", async ({ page, choreo }) => {
  agent(choreo, "review-opus/1", 10, 8, { findings: [{ place: "src/old.ts" }, { summary: "Without a place" }] });
  agent(choreo, "fix/1", 8, 6, { answers: [{ accepted: false, reason: "It is right as it is" }], left: "The part for the Mac" });
  await open(page, choreo, "Review 1", "2 findings");
  await expect(finding(page, "src/old.ts")).toContainText("The review gave no text.");
  const below = drawer(page).getByRole("region", { name: "Of the round as a whole" });
  await expect(below).toContainText("It is right as it is");
  await expect(below).toContainText("Not changed");
  await expect(below).toContainText("The part for the Mac");
  await expect(finding(page, "It is right as it is")).toHaveCount(0);
  expect(await topOf(below)).toBeGreaterThan(await topOf(finding(page, "Without a place")));
});
