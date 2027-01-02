// The details of a ticket: a small header, and what is in each of its tabs.
import type { Locator, Page } from "@playwright/test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AGAIN, PULL_SAID, addItem, addThread, checkPost, expect, overflow, test, type Choreo } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const TICKET = `${SPEC}/tickets/1200`;
const PULL = "https://github.com/maoniva/notebook/pull/77";
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const details = (page: Page) => page.getByRole("dialog");
const heading = (page: Page) => details(page).getByRole("heading", { level: 2 });
const tab = (page: Page, name: string) => details(page).getByRole("tab", { name, exact: true });
const scrolls = (page: Page) => details(page).locator("[data-slot=details-scroll]");
const scrollTo = (page: Page, top: number) => scrolls(page).evaluate((box, top) => box.scrollTo({ top, behavior: "instant" }), top);
const boxOf = async (of: Locator) => (await of.boundingBox())!;
const open = (page: Page, choreo: Choreo, at = TICKET) => page.goto(`${choreo.url}/${at}`);
const step = ({ db }: Choreo, name: string, kind: string, status: string, { thread = null as string | null, at = ago(5), result = null as string | null } = {}) =>
  void db.prepare("insert into workflow_steps values ('ticket', ?, ?, ?, null, ?, ?, ?, ?)").run(name, kind, status, thread, at, status === "running" ? null : at, result);
const addPull = (choreo: Choreo) => step(choreo, "open-pr", "step", "completed", { at: ago(6), result: JSON.stringify(PULL) });
// Two reviews at the same time, each in a thread of its own.
const review = (choreo: Choreo) => {
  for (const model of ["opus", "fable"]) {
    addThread(choreo.db, `review-${model}`, { title: `Review by ${model}`, updatedAt: ago(1) });
    addItem(choreo.db, `review-${model}`, 1, { type: "assistant_message", text: `I read it as ${model}` });
    step(choreo, `review-${model}/1`, "agent", "running", { thread: `review-${model}` });
  }
};
const titled = ({ db }: Choreo, title: string) =>
  void db.prepare("update workflow_steps set result_json = ? where name = 'graph/start'").run(JSON.stringify({ landed: [], tickets: [{ number: 1200, title, blockedBy: [] }, { number: 1201, title: "Closing checks", blockedBy: [1200] }] }));
const LINES = Array.from({ length: 120 }, (_, at) => `Line ${at}`).join("\n\n");
// What the ticket says of itself is long.
const withWords = (page: Page) => page.route("**/api/details?*", async (route) => {
  const response = await route.fetch(AGAIN);
  await route.fulfill({ response, json: { ...(await response.json()), body: LINES } });
});

// The page reads on until it closes, and a read that is changed on its way may be cut off by that.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

test("a ticket has the tabs Timeline and Ticket, and PR once there is a pull request", async ({ page, choreo }) => {
  await open(page, choreo);
  await expect(details(page).getByRole("tab")).toHaveText(["Timeline", "Ticket"]);
  await expect(tab(page, "Timeline")).toHaveAttribute("aria-selected", "true");
  await expect(details(page).getByRole("link", { name: /^Build/ })).toBeVisible();
  await expect(details(page).getByText("Do this first")).toHaveCount(0);
  await tab(page, "Ticket").click();
  await expect(details(page).getByText("Do this first")).toBeVisible();
  await expect(details(page).getByRole("link", { name: /^Build/ })).toHaveCount(0);
  await expect(details(page).getByRole("button", { name: /^Open in / })).toHaveAttribute("href", /issues\/1200$/);
  addPull(choreo);
  await expect(details(page).getByRole("tab")).toHaveText(["Timeline", "Ticket", "PR"]);
  await expect(tab(page, "Ticket")).toHaveAttribute("aria-selected", "true");
  await tab(page, "PR").click();
  await expect(details(page).getByRole("link", { name: /^Open PR #77 in / })).toHaveAttribute("href", PULL);
});

test("the address of a ticket and that of its pull request open it, and Back closes it", async ({ page, choreo }) => {
  addPull(choreo);
  await open(page, choreo, `${TICKET}/pull`);
  await expect(tab(page, "PR")).toHaveAttribute("aria-selected", "true");
  await open(page, choreo, `${SPEC}/tickets`);
  await expect(details(page)).toHaveCount(0);
  await page.getByRole("link", { name: /^ticket 1 / }).click();
  await expect(page).toHaveURL(/tickets\/1200$/);
  await expect(tab(page, "Timeline")).toHaveAttribute("aria-selected", "true");
  await tab(page, "Ticket").click();
  await page.goBack();
  await expect(details(page)).toHaveCount(0);
  await expect(page).toHaveURL(/tickets$/);
});

test("an address opens its own tab again, whatever tab was chosen before", async ({ page, choreo }) => {
  addPull(choreo);
  await open(page, choreo, `${SPEC}/tickets`);
  await expect(page.getByRole("link", { name: /^ticket 1 / })).toBeVisible();
  const go = (to: string) => page.evaluate((to) => { location.hash = to; }, to);
  for (const [address, own, other] of [[`${TICKET}/pull`, "PR", "Timeline"], [TICKET, "Timeline", "Ticket"]] as const) {
    await go(address);
    await expect(tab(page, own)).toHaveAttribute("aria-selected", "true");
    await tab(page, other).click();
    await expect(tab(page, other)).toHaveAttribute("aria-selected", "true");
    await page.goBack();
    await expect(details(page)).toHaveCount(0);
    await go(address);
    await expect(tab(page, own)).toHaveAttribute("aria-selected", "true");
    await page.goBack();
    await expect(details(page)).toHaveCount(0);
  }
});

test("going from one address straight to another opens the tab of each", async ({ page, choreo }) => {
  addPull(choreo);
  await open(page, choreo);
  await tab(page, "Ticket").click();
  await expect(tab(page, "Ticket")).toHaveAttribute("aria-selected", "true");
  for (const [address, own] of [[`${TICKET}/pull`, "PR"], [TICKET, "Timeline"]] as const) {
    await page.evaluate((to) => { location.hash = to; }, address);
    await expect(tab(page, own)).toHaveAttribute("aria-selected", "true");
  }
});

test("each running agent has a badge with its stage that opens its thread, and the tab is still open after it", async ({ page, choreo }) => {
  review(choreo);
  await open(page, choreo);
  const badges = details(page).locator("[data-slot=details-head]").getByRole("link", { name: /^Review/ });
  await expect(badges).toHaveCount(2);
  await expect(badges.first()).toHaveText(/^Review/);
  await expect(badges.first().locator(".shimmer")).toBeVisible();
  await tab(page, "Ticket").click();
  await details(page).getByRole("link", { name: /^Review.*opus/i }).click();
  await expect(page).toHaveURL(/thread=review-opus/);
  await expect(page.getByText("I read it as opus")).toBeVisible();
  await page.goBack();
  await expect(tab(page, "Ticket")).toHaveAttribute("aria-selected", "true");
});

test("the badge of a cloud session leads to it", async ({ page, choreo }) => {
  step(choreo, "cloud-session", "step", "completed", { at: ago(4), result: '"cse_abc"' });
  step(choreo, "implement/cloud/wait/1", "step", "running", { at: ago(3) });
  await open(page, choreo);
  const badge = details(page).locator("[data-slot=details-head]").getByRole("link", { name: /^Building/ });
  await expect(badge).toHaveAttribute("href", "https://claude.ai/code/session_abc");
  await expect(badge).toHaveAttribute("target", "_blank");
});

test("without a running agent the stage is text, and how long the ticket is in it is at the right edge", async ({ page, choreo }) => {
  await open(page, choreo);
  const head = details(page).locator("[data-slot=details-head]");
  await expect(head.getByText("Building", { exact: true })).toBeVisible();
  await expect(head.getByRole("link")).toHaveCount(0);
  await expect(head.locator("time")).toHaveText("12m");
  const [whole, time] = [await boxOf(details(page)), await boxOf(head.locator("time"))];
  expect(whole.x + whole.width - time.x - time.width).toBeLessThanOrEqual(17);
});

test("the title gets smaller to stay on one line, and wraps only at 14 pixels", async ({ page, choreo }) => {
  await open(page, choreo);
  await expect(heading(page)).toHaveCSS("font-size", "16px");
  // As many letters as just do not fit at each size.
  const seen = new Map<string, number>();
  for (let letters = 30; letters <= 90; letters += 1) {
    const at = await heading(page).evaluate((title, letters) => {
      const words = title.querySelector("span")!.cloneNode(true) as HTMLElement;
      words.append("x".repeat(letters - 28));
      const probe = title.cloneNode(false) as HTMLElement;
      probe.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap;width:max-content";
      probe.append(words);
      title.parentElement!.append(probe);
      const room = title.getBoundingClientRect().width;
      const size = [16, 15, 14].find((size) => { probe.style.fontSize = `${size}px`; return probe.getBoundingClientRect().width <= room; }) ?? 0;
      probe.remove();
      return String(size);
    }, letters);
    seen.set(at, letters);
  }
  expect([...seen.keys()]).toEqual(["16", "15", "14", "0"]);
  let title = "";
  await page.route("**/api/state", async (route) => {
    const state = await (await route.fetch(AGAIN)).json();
    for (const spec of state.specs) for (const ticket of spec.tickets) if (ticket.id === "1200") ticket.title = title;
    await route.fulfill({ json: state });
  });
  for (const [size, letters] of seen) {
    title = `The iPhone's menus once more${"x".repeat(letters - 28)}`;
    await page.reload();
    await expect(heading(page)).toContainText(title);
    await expect(heading(page)).toHaveCSS("font-size", `${size === "0" ? 14 : size}px`);
    const { height } = await boxOf(heading(page));
    if (size === "0") expect(height).toBeGreaterThan(30); else expect(height).toBeLessThan(30);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("scrolling down leaves one line of the title and the tabs, scrolling up brings the rest back, and the text stays where it is", async ({ page, choreo }) => {
  review(choreo);
  titled(choreo, "A title that is long enough to need more than one line wherever it can show, on a phone as on a wide screen");
  await withWords(page);
  await open(page, choreo);
  await tab(page, "Ticket").click();
  await expect(details(page).getByText("Line 119")).toBeAttached();
  const head = details(page).locator("[data-slot=details-head]");
  const badge = head.getByRole("link", { name: /^Review/ }).first();
  const line = details(page).getByText("Line 20", { exact: true });
  const first = details(page).getByText("Line 0", { exact: true });
  // It starts below the whole header.
  await expect.poll(async () => (await boxOf(first)).y - (await boxOf(head)).y - (await boxOf(head)).height).toBeGreaterThanOrEqual(0);
  const whole = (await boxOf(head)).height;
  await scrollTo(page, 400);
  const at = (await boxOf(line)).y;
  await expect.poll(async () => (await boxOf(head)).height).toBeLessThan(whole - 30);
  await expect(badge).not.toBeInViewport();
  expect((await boxOf(heading(page))).height).toBeLessThan(30);
  await expect(tab(page, "Timeline")).toBeInViewport();
  expect((await boxOf(line)).y).toBeCloseTo(at, 0);
  await scrollTo(page, 360);
  await expect.poll(async () => (await boxOf(head)).height).toBeCloseTo(whole, 0);
  await expect(badge).toBeInViewport();
  expect((await boxOf(line)).y).toBeCloseTo(at + 40, 0);
  // Another tab starts at its top, under the whole header.
  await scrollTo(page, 800);
  await expect(badge).not.toBeInViewport();
  await tab(page, "Timeline").click();
  await expect(badge).toBeInViewport();
  expect(await scrolls(page).evaluate((box) => box.scrollTop)).toBe(0);
});

// Scrolled to 500, or to the end, while the header is small. Then back up, which shows the whole of it again.
// From the end that is by 14, just over the `TURN` of `useSmallHead`, so that the text is still near the end.
for (const [name, from, to] of [["taller", 1, 10], ["shorter", 10, 1]] as const) for (const [end, up] of [[false, 40], [true, 14]] as const) test(`the text stays where it is when the header got ${name} while it was small${end ? ", also near the end" : ""}`, async ({ page, choreo }) => {
  await withWords(page);
  let count: number = from;
  await page.route("**/api/state", async (route) => {
    const state = await (await route.fetch(AGAIN)).json();
    for (const spec of state.specs) for (const ticket of spec.tickets) if (ticket.id === "1200") {
      ticket.agents = Array.from({ length: count }, (_, at) => ({ ...ticket.agents[0], threadId: `agent-${at}`, running: true }));
    }
    await route.fulfill({ json: state });
  });
  await open(page, choreo);
  await tab(page, "Ticket").click();
  const head = details(page).locator("[data-slot=details-head]");
  const badges = head.locator("a[data-stage]");
  const line = details(page).getByText(end ? "Line 115" : "Line 20", { exact: true });
  await expect(line).toBeAttached();
  await expect(badges).toHaveCount(from);
  const room = () => scrolls(page).evaluate((box) => parseFloat(getComputedStyle(box).paddingTop));
  const becomesWhole = () => expect.poll(async () => (await boxOf(head)).height - (await room())).toBeCloseTo(0, 0);
  await becomesWhole();
  const before = await room();
  const start = end ? await scrolls(page).evaluate((box) => box.scrollHeight - box.clientHeight) : 500;
  await scrollTo(page, start);
  await expect(badges.first()).not.toBeInViewport();
  const at = (await boxOf(line)).y;
  count = to;
  await expect(badges).toHaveCount(to);
  expect((await boxOf(line)).y).toBeCloseTo(at, 0);
  await scrollTo(page, start - up);
  await expect.poll(async () => Math.abs((await room()) - before)).toBeGreaterThan(20);
  await becomesWhole();
  expect((await boxOf(line)).y).toBeCloseTo(at + up, 0);
  // It stays whole.
  await expect(badges.first()).toBeInViewport();
});

for (const [name, status, ended] of [["Stopped", "failed", ago(2)], ["Paused", "paused", null]] as const) test(`that a ticket is ${name.toLowerCase()}, and why, shows on every tab`, async ({ page, choreo }) => {
  addPull(choreo);
  choreo.db.prepare("update workflow_runs set status = ?, detail = 'The disk is full', ended_at = ? where run_id = 'ticket'").run(status, ended);
  await open(page, choreo);
  const why = details(page).getByRole("alert").filter({ hasText: "The disk is full" });
  for (const each of ["Timeline", "Ticket", "PR"]) {
    await tab(page, each).click();
    await expect(why).toBeVisible();
    await expect(why).toContainText(name);
    expect((await boxOf(why)).y).toBeLessThan((await boxOf(details(page).getByRole("tabpanel"))).y);
  }
});

const comment = (text: string, minutes: number, author: string | null = "ada") => ({ author, at: ago(minutes), text });
const saying = ({ root }: Choreo, ...comments: object[]) => writeFileSync(join(root, "comments"), comments.map((each) => `${JSON.stringify(each)}\n`).join(""));
const comments = (page: Page) => details(page).getByRole("region", { name: "Comments" }).getByRole("listitem");

test("the comments of a ticket are below its description, the oldest first, with who wrote them and when", async ({ page, choreo }) => {
  saying(choreo, comment("Keep **this** one <img src=x onerror=alert(1)> [no](javascript:alert(1))", 180), comment("It is in #1200", 5, null));
  await open(page, choreo);
  await tab(page, "Ticket").click();
  await expect(comments(page)).toHaveCount(2);
  await expect(comments(page).first()).toContainText(/^ada.*3h ago/);
  await expect(comments(page).first().locator("strong")).toHaveText("this");
  await expect(comments(page).locator("img")).toHaveCount(0);
  await expect(comments(page).locator("a[href^=javascript]")).toHaveCount(0);
  await expect(comments(page).last()).toContainText(/^Someone.*5m ago/);
  const description = await boxOf(details(page).getByText("Do this first"));
  expect((await boxOf(comments(page).first())).y).toBeGreaterThan(description.y + description.height);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("all of more than a hundred comments show", async ({ page, choreo }) => {
  saying(choreo, ...Array.from({ length: 130 }, (_, at) => comment(`Comment ${at}`, 200 - at)));
  await open(page, choreo);
  await tab(page, "Ticket").click();
  await expect(comments(page)).toHaveCount(130);
  await expect(comments(page).last()).toContainText("Comment 129");
});

test("comments are read only while the Ticket tab is open, and new ones come meanwhile", async ({ page, choreo }) => {
  let reads = 0;
  let said = [comment("The first", 5)];
  await page.route("**/api/comments?*", (route) => { reads += 1; return route.fulfill({ json: { comments: said } }); });
  await open(page, choreo);
  await expect(details(page).getByRole("link", { name: /^Build/ })).toBeVisible();
  expect(reads).toBe(0);
  await tab(page, "Ticket").click();
  await expect(comments(page)).toHaveCount(1);
  said = [...said, comment("The second", 1)];
  await expect(comments(page)).toHaveCount(2);
  await tab(page, "Timeline").click();
  await expect(comments(page)).toHaveCount(0);
  const before = reads;
  await page.waitForTimeout(5000); // Longer than from one read to the next.
  expect(reads).toBe(before);
});

test("without comments the tab says so, and where Choreo cannot read them it says nothing of them", async ({ page, choreo }) => {
  await open(page, choreo);
  await tab(page, "Ticket").click();
  await expect(details(page).getByText("No comments yet.")).toBeVisible();
  let answer = () => {};
  const asked = new Promise<void>((done) => { answer = done; });
  await page.route("**/api/comments?*", async (route) => { await asked; await route.fulfill({ json: { comments: null } }); });
  await page.reload();
  await tab(page, "Ticket").click();
  await expect(details(page).getByText("Do this first")).toBeVisible();
  await expect(details(page).getByLabel("Loading")).toBeVisible();
  await expect(details(page).getByText("Comments")).toHaveCount(0); // Not before it is known that they can be read.
  answer();
  await expect(details(page).getByLabel("Loading")).toHaveCount(0);
  await expect(details(page).getByRole("region", { name: "Comments" })).toHaveCount(0);
  await expect(details(page).getByRole("button", { name: /^Open in / })).toBeVisible();
});

test.describe("comments that cannot be read", () => {
  test.use({ tolerates: /502/ });
  test("leave the description, and say what went wrong", async ({ page, choreo }) => {
    test.setTimeout(40_000); // What fails shows only once it goes on for a while.
    rmSync(join(choreo.root, "comments"));
    await open(page, choreo);
    await tab(page, "Ticket").click();
    await expect(details(page).getByText("Do this first")).toBeVisible();
    await expect(details(page).getByRole("alert")).toContainText("GitHub could not be read", { timeout: 20_000 });
    await expect(details(page).getByText("Do this first")).toBeVisible();
    saying(choreo, comment("Back again", 5));
    await expect(comments(page)).toHaveCount(1);
    await expect(details(page).getByRole("alert")).toHaveCount(0);
  });
});

// --- The pull request

const row = (page: Page) => details(page).locator("[data-slot=pull-row]");
const badge = (page: Page) => row(page).getByRole("button", { name: /^Checks: / });
const checks = (page: Page) => row(page).getByRole("list", { name: "Checks" }).getByRole("listitem");
const pullSays = ({ root }: Choreo, more: object) => writeFileSync(join(root, "pull"), JSON.stringify({ ...PULL_SAID, ...more }));
const check = (name: string, conclusion: string, from: number, to: number | null = null, more = {}) =>
  ({ name, status: to === null ? "IN_PROGRESS" : "COMPLETED", conclusion, startedAt: ago(from), completedAt: to === null ? "0001-01-01T00:00:00Z" : ago(to), detailsUrl: `https://github.com/check/${name}`, ...more });
const openPull = async (page: Page, choreo: Choreo, more: object = {}) => {
  addPull(choreo);
  pullSays(choreo, more);
  await open(page, choreo, `${TICKET}/pull`);
  await expect(row(page)).toContainText("+120 −34");
};

test("the row of a pull request has its number, state, checks and size, and stays right below the tabs while the description scrolls", async ({ page, choreo }) => {
  await openPull(page, choreo, { body: LINES, statusCheckRollup: [check("types", "SUCCESS", 9, 8), check("tests", "SUCCESS", 9, 5)] });
  await expect(row(page).getByRole("link", { name: /^Open PR #77 in / })).toHaveAttribute("href", PULL);
  await expect(row(page).getByText("Open", { exact: true })).toBeVisible();
  await expect(badge(page)).toHaveText("2 passed");
  const colours = await row(page).evaluate((row) => [...row.querySelectorAll("span")].filter((each) => /^[+−]\d+$/.test(each.textContent!)).map((each) => getComputedStyle(each).color));
  expect(new Set(colours).size).toBe(2);
  await expect(details(page).getByText("Line 119")).toBeAttached(); // All of it, without a fold.
  const head = details(page).locator("[data-slot=details-head]");
  const whole = (await boxOf(head)).height;
  // Both at once, since they move as the header gets smaller.
  const gap = () => row(page).evaluate((row) => row.getBoundingClientRect().top - row.closest("[data-slot=details-head]")!.querySelector("[role=tablist]")!.getBoundingClientRect().bottom);
  const before = await gap();
  await scrollTo(page, 600);
  await expect.poll(async () => (await boxOf(head)).height).toBeLessThan(whole - 15);
  await expect(badge(page)).toBeInViewport();
  expect(await gap()).toBeCloseTo(before, 0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("the badge says what failed and what runs, and opens the checks, what failed first, with their times and links", async ({ page, choreo }) => {
  await openPull(page, choreo, { body: LINES, statusCheckRollup: [
    check("types", "SUCCESS", 9, 8.5), check("browser", "", 7), check("tests", "FAILURE", 9, 4.75),
    { context: "outside", state: "PENDING", startedAt: ago(3), targetUrl: "https://ci.example/1" }, { context: "bare", state: "SUCCESS", startedAt: ago(3), targetUrl: "" },
    check("approval", "", 3, null, { status: "WAITING" }),
  ] });
  await expect(badge(page)).toHaveText("1 failed, 2 running, 1 waiting");
  await expect(checks(page)).toHaveCount(0);
  await badge(page).click();
  await expect(checks(page)).toHaveText(["tests4m 15s", "browserfor 7m", "outsidefor 3m", "approval", "types30s", "bare"]);
  await expect(checks(page).getByRole("img")).toHaveCount(6);
  await expect(checks(page).first().getByRole("img", { name: "failed" })).toBeVisible();
  await expect(checks(page).first().getByRole("link")).toHaveAttribute("href", "https://github.com/check/tests");
  await expect(checks(page).nth(2).getByRole("link")).toHaveAttribute("href", "https://ci.example/1");
  await expect(checks(page).last().getByRole("link")).toHaveCount(0);
  // The description makes room for the list.
  const head = details(page).locator("[data-slot=details-head]");
  await expect.poll(async () => { const [top, text] = [await boxOf(head), await boxOf(details(page).getByText("The menus, natively"))]; return text.y - top.y - top.height; }).toBeGreaterThanOrEqual(0);
  await scrollTo(page, 600);
  await expect(checks(page).first()).toBeInViewport();
  await badge(page).click();
  await expect(checks(page)).toHaveCount(0);
});

const MANY = Array.from({ length: 14 }, (_, at) => check(`check-${at}`, "SUCCESS", 9, 8));
// From the header, with the list in it, to where the description starts.
const roomBelow = (page: Page) => scrolls(page).evaluate((box) => {
  const head = box.parentElement!.querySelector("[data-slot=details-head]")!.getBoundingClientRect();
  return box.querySelector("[role=tabpanel]")!.getBoundingClientRect().top - head.bottom;
});
const startsBelow = async (page: Page) => {
  await expect.poll(async () => Math.abs(await roomBelow(page))).toBeLessThanOrEqual(1);
  // It stays so once nothing moves any more.
  await page.waitForTimeout(300);
  expect(Math.abs(await roomBelow(page))).toBeLessThanOrEqual(1);
};

test("closing a long list of checks while the header is small leaves no gap", async ({ page, choreo }) => {
  test.setTimeout(40_000); // It waits often for the header to come to rest.
  await openPull(page, choreo, { body: LINES, statusCheckRollup: MANY });
  await startsBelow(page);
  await badge(page).click();
  await expect(checks(page)).toHaveCount(14);
  await startsBelow(page);
  await scrollTo(page, 60);
  await expect(details(page).locator("[data-slot=details-head]")).toHaveAttribute("data-small");
  await badge(page).click();
  await expect(checks(page)).toHaveCount(0);
  await startsBelow(page);
  // Further down the text stays where it is, whether the list opens or closes.
  await scrollTo(page, 1500);
  await expect(details(page).locator("[data-slot=details-head]")).toHaveAttribute("data-small");
  const line = details(page).getByText("Line 60", { exact: true });
  const at = (await boxOf(line)).y;
  for (const count of [14, 0]) {
    await badge(page).click();
    await expect(checks(page)).toHaveCount(count);
    await expect.poll(async () => Math.abs((await boxOf(line)).y - at)).toBeLessThanOrEqual(1);
  }
});

test("each time a long list of checks opens, the description makes room for it", async ({ page, choreo }) => {
  test.setTimeout(40_000); // It waits often for the header to come to rest.
  await openPull(page, choreo, { body: LINES, statusCheckRollup: MANY });
  // The badge's own arrow is still on its way all along, which says nothing of the header's height.
  await badge(page).locator("svg").last().evaluate((arrow) => { arrow.style.transitionDuration = "60s"; });
  for (let time = 0; time < 5; time += 1) {
    await badge(page).click();
    await expect(checks(page)).toHaveCount(14);
    await startsBelow(page);
    await badge(page).click();
    await expect(checks(page)).toHaveCount(0);
    await startsBelow(page);
  }
});

test("the time of a check that runs goes on, and the badge changes while the tab is open", async ({ page, choreo }) => {
  await page.clock.install();
  let conclusion = "pending";
  const began = new Date().toISOString();
  await page.route("**/api/details?*", async (route) => {
    const response = await route.fetch(AGAIN);
    const json = await response.json();
    json.pull.checks = [{ name: "tests", state: conclusion, url: null, from: began, to: conclusion === "pending" ? null : new Date(Date.parse(began) + 250_000).toISOString() }];
    await route.fulfill({ response, json });
  });
  await openPull(page, choreo);
  await expect(badge(page)).toHaveText("1 running");
  await badge(page).click();
  await expect(checks(page)).toHaveText(["testsfor under 1m"]);
  await page.clock.fastForward(4 * 60_000);
  await page.clock.runFor(60_000);
  await expect(checks(page)).toHaveText([/^testsfor [45]m$/]);
  conclusion = "failed";
  await page.clock.runFor(10_000);
  await expect(badge(page)).toHaveText("1 failed");
  await expect(checks(page)).toHaveText(["tests4m 10s"]);
});

for (const [name, more] of [["Draft", { isDraft: true }], ["Closed", { state: "CLOSED", isDraft: true }], ["Merged", { state: "MERGED" }]] as const) test(`a pull request that is ${name.toLowerCase()} says so, and without checks there is no badge`, async ({ page, choreo }) => {
  await openPull(page, choreo, more);
  await expect(row(page).getByText(name, { exact: true })).toBeVisible();
  await expect(row(page).getByText("Open", { exact: true })).toHaveCount(0);
  await expect(badge(page)).toHaveCount(0);
});

test.describe("a pull request that cannot be read", () => {
  test.use({ tolerates: /502/ });
  test("still has its link, and says what went wrong", async ({ page, choreo }) => {
    test.setTimeout(40_000); // What fails shows only once it goes on for a while.
    addPull(choreo);
    writeFileSync(join(choreo.root, "pull"), "nothing");
    await open(page, choreo, `${TICKET}/pull`);
    await expect(row(page).getByRole("link", { name: /^Open PR #77 in / })).toHaveAttribute("href", PULL);
    await expect(details(page).getByRole("alert")).toContainText("GitHub could not be read: gh gave something else than details", { timeout: 20_000 });
  });
});

test("messages and questions of a ticket are only in the chat", async ({ page, choreo }) => {
  choreo.store.post(checkPost({ key: "m", workspace: "notebook", spec: "940", ticket: "1200", kind: "message", title: "It is built", text: "With care" }));
  await open(page, choreo, SPEC);
  await expect(page.getByText("With care")).toBeVisible();
  await open(page, choreo);
  await expect(details(page).getByRole("link", { name: /^Build/ })).toBeVisible();
  await expect(details(page).getByText("With care")).toHaveCount(0);
  await expect(details(page).getByText("Messages")).toHaveCount(0);
  await expect(details(page).getByRole("radio")).toHaveCount(0);
});

test("the details of the spec itself have its description, its agents and its pull request", async ({ page, choreo }) => {
  const add = choreo.db.prepare("insert into workflow_steps values ('spec', ?, ?, 'completed', null, ?, ?, ?, ?)");
  add.run("coordinate/1", "agent", "first", ago(4), ago(3), null);
  add.run("ship", "step", null, ago(2), ago(2), JSON.stringify(PULL));
  await open(page, choreo, `${SPEC}/tickets/spec`);
  await expect(details(page).getByText("Do this first")).toBeVisible();
  await expect(details(page).getByRole("link", { name: /^Coordinator, turn 1/ })).toBeVisible();
  await expect(details(page).getByRole("tab")).toHaveText(["Spec", "PR #77"]);
  await open(page, choreo, `${SPEC}/tickets/spec/pull`);
  await expect(tab(page, "PR #77")).toHaveAttribute("aria-selected", "true");
  await expect(row(page)).toContainText("+120 −34");
});
