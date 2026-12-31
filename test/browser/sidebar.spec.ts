// The projects under the headings of their workspaces: their order, what is folded, and what stays in view.
import type { Page } from "@playwright/test";
import { clock, setTurn } from "../fixture.ts";
import { addThread, checkPost, expect, overflow, test, type Choreo } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const open = async (page: Page, choreo: Choreo, at = "#/notebook-940") => {
  await page.goto(`${choreo.url}/${at}`);
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(list(page)).toBeInViewport();
};
const list = (page: Page) => page.locator("[data-slot=sidebar-content]");
const workspace = (page: Page, name: string) => list(page).getByRole("button", { name: new RegExp(`^${name} \\d`) });
const done = (page: Page) => list(page).getByRole("button", { name: /^Done/ });
const entry = (page: Page, name: string) => list(page).getByRole("link", { name: new RegExp(`^${name}`) });
const titles = async (page: Page) => (await list(page).getByRole("link").allInnerTexts()).map((each) => each.split("\n")[0]);
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const idea = ({ store }: Choreo, title: string, minutes: number, of = "notebook") => store.projects.add({ workspace: of, title }, minutesAgo(minutes)).id;
const ideas = (choreo: Choreo, count: number, of = "notebook") => { for (let at = 1; at <= count; at += 1) idea(choreo, `Idea ${at} of ${of}`, at, of); };
// How far below the top of the list something begins.
const below = async (page: Page, name: string) => (await workspace(page, name).boundingBox())!.y - (await list(page).boundingBox())!.y;
const scrollTo = (page: Page, top: number) => list(page).evaluate((each, to) => { each.scrollTop = to; }, top);

test("every project is under the heading of its workspace, by name, and one without projects has none", async ({ page, choreo }) => {
  idea(choreo, "Of Choreo", 1, "choreo");
  idea(choreo, "Of Notebook", 2);
  await open(page, choreo);
  await expect(list(page).getByRole("heading", { level: 2 })).toHaveText([/^Choreo/, /^Notebook/]);
  await expect(list(page).getByRole("region", { name: "Choreo" }).getByRole("link")).toHaveAccessibleName("Of Choreo");
  await expect(list(page).getByRole("region", { name: "Notebook" }).getByRole("link")).toHaveCount(2);
  await expect(list(page).getByRole("link", { name: /Notebook \// })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Workspace/ })).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("what is alike is in the order of its last activity, and what the owner writes in comes up", async ({ page, choreo }) => {
  choreo.db.exec("delete from workflow_runs");
  const oldest = idea(choreo, "Oldest", 30);
  idea(choreo, "Middle", 20);
  idea(choreo, "Newest", 10);
  await open(page, choreo, "");
  await expect.poll(() => titles(page)).toEqual(["Newest", "Middle", "Oldest"]);
  choreo.store.projects.saveNotes(oldest, "A thought", 0);
  await expect.poll(() => titles(page)).toEqual(["Oldest", "Newest", "Middle"]);
});

test("a heading says in words how many are not done, need the owner and are new, also while it is folded", async ({ page, choreo }) => {
  idea(choreo, "An idea", 3);
  addThread(choreo.db, "ended");
  choreo.store.projects.add({ workspace: "notebook", title: "Ended", leadThread: "ended" });
  setTurn(choreo.db, "ended", 1, "completed", clock(2));
  choreo.store.projects.markDone(idea(choreo, "Over", 5));
  // Nobody hears the run, so that what it asks is the owner's.
  choreo.db.exec(`update workflow_runs set input_json = '{"spec":940,"branch":"spec-native"}' where run_id = 'spec'`);
  await open(page, choreo);
  await expect(workspace(page, "Notebook")).toHaveAccessibleName("Notebook 3 not done, 1 needs you, 1 new");
  await workspace(page, "Notebook").click();
  await expect(list(page).getByRole("link")).toHaveCount(0);
  await expect(workspace(page, "Notebook")).toHaveAccessibleName("Notebook 3 not done, 1 needs you, 1 new");
});

test("what is folded and unfolded stays so after a reload, and Done is folded at first", async ({ page, choreo }) => {
  const before = idea(choreo, "Over before", 9), last = idea(choreo, "Over last", 8);
  choreo.store.projects.markDone(before, minutesAgo(5));
  choreo.store.projects.markDone(last, minutesAgo(4));
  idea(choreo, "Of Choreo", 1, "choreo");
  await open(page, choreo);
  await expect(done(page)).toHaveAttribute("aria-expanded", "false");
  await expect(entry(page, "Over")).toHaveCount(0);
  await done(page).click();
  await expect.poll(() => titles(page)).toEqual(["Of Choreo", "spec-native", "Over last", "Over before"]); // At the foot, the newest first.
  await workspace(page, "Choreo").click();
  await expect(entry(page, "Of Choreo")).toHaveCount(0);
  await page.reload();
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(entry(page, "Over last")).toBeVisible();
  await expect(workspace(page, "Choreo")).toHaveAttribute("aria-expanded", "false");
  await expect(entry(page, "Of Choreo")).toHaveCount(0);
  await workspace(page, "Choreo").click();
  await done(page).click();
  await page.reload();
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(entry(page, "Of Choreo")).toBeVisible();
  await expect(entry(page, "Over")).toHaveCount(0);
});

test("a heading stays at the top while its projects scroll by, and in view once it is folded there", async ({ page, choreo }) => {
  ideas(choreo, 25, "choreo");
  ideas(choreo, 25);
  await open(page, choreo);
  await expect(entry(page, "Idea 25 of notebook")).toBeAttached();
  await scrollTo(page, 600);
  await expect.poll(() => below(page, "Choreo")).toBeCloseTo(0, 0);
  // Over the projects, which go on below it.
  expect(await workspace(page, "Choreo").evaluate((each) => { const { x, y, width, height } = each.getBoundingClientRect(); return each.contains(document.elementFromPoint(x + width / 2, y + height / 2)); })).toBe(true);
  await scrollTo(page, 100_000);
  await expect.poll(() => below(page, "Notebook")).toBeCloseTo(0, 0);
  await workspace(page, "Notebook").click();
  await expect(entry(page, "Idea 25 of notebook")).toHaveCount(0);
  await expect(workspace(page, "Notebook")).toBeInViewport({ ratio: 1 });
  await scrollTo(page, 600);
  await workspace(page, "Choreo").click();
  await expect(workspace(page, "Choreo")).toBeInViewport({ ratio: 1 });
  await expect(workspace(page, "Notebook")).toBeInViewport({ ratio: 1 });
});

test("a line over the whole width is between projects, and each row and heading is high enough for a finger", async ({ page, choreo }) => {
  ideas(choreo, 3);
  choreo.store.projects.markDone(idea(choreo, "Over", 5));
  await open(page, choreo);
  await done(page).click();
  await expect(entry(page, "Over")).toBeVisible();
  const width = (await list(page).boundingBox())!.width;
  const rows = await list(page).getByRole("listitem").evaluateAll((all) => all.map((each) => {
    const style = getComputedStyle(each);
    return { width: each.getBoundingClientRect().width, line: parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth), isLast: each === each.parentElement!.lastElementChild };
  }));
  expect(rows).toHaveLength(5);
  for (const row of rows) { expect(row.width).toBeCloseTo(width, 0); expect(row.line > 0).toBe(!row.isLast); }
  if (!isPhone(page)) return;
  for (const each of [...await list(page).getByRole("link").all(), workspace(page, "Notebook"), done(page)]) expect((await each.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("the keyboard folds, unfolds and opens, and what it comes to is not under the heading", async ({ page, choreo, browserName }) => {
  ideas(choreo, 25);
  await open(page, choreo);
  await workspace(page, "Notebook").focus();
  await page.keyboard.press("Enter");
  await expect(list(page).getByRole("link")).toHaveCount(0);
  await expect(workspace(page, "Notebook")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(entry(page, "Idea 25 of notebook")).toBeAttached();
  // Safari goes to links only with Alt.
  const back = browserName === "webkit" ? "Alt+Shift+Tab" : "Shift+Tab";
  await entry(page, "Idea 25 of notebook").focus();
  for (let at = 24; at >= 5; at -= 1) await page.keyboard.press(back);
  await expect(entry(page, "Idea 5 of notebook")).toBeFocused();
  const [heading, row] = [(await workspace(page, "Notebook").boundingBox())!, (await entry(page, "Idea 5 of notebook").boundingBox())!];
  expect(row.y).toBeGreaterThanOrEqual(heading.y + heading.height - 1);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Idea 5 of notebook");
});

test("a project that something was posted on comes before one where nothing happened since", async ({ page, choreo }) => {
  const add = choreo.db.prepare("insert into workflow_runs values (?, 'implement-spec', 'x', 'waiting', null, ?, null, null, null, ?, null)");
  choreo.db.exec("delete from workflow_runs; delete from workflow_steps; delete from workflow_waits");
  for (const [spec, minutes] of [[951, 20], [952, 10]]) add.run(`run-${spec}`, JSON.stringify({ spec, branch: `spec-${spec}` }), minutesAgo(minutes!).toISOString());
  await open(page, choreo, "");
  await expect.poll(() => titles(page)).toEqual(["spec-952", "spec-951"]);
  choreo.store.post(checkPost({ key: "m", workspace: "notebook", spec: "951", kind: "message", title: "The first has landed" }));
  await expect.poll(() => titles(page)).toEqual(["spec-951", "spec-952"]);
});

test("a project that was just made is in view in the list, also far down in it", async ({ page, choreo }) => {
  ideas(choreo, 25, "choreo");
  await open(page, choreo);
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByRole("menuitem", { name: "Notebook" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New project");
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(entry(page, "New project")).toBeInViewport({ ratio: 1 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
