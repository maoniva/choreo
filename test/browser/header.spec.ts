// What the header says of the open project, and which workspace the sidebar says a project is of.
import type { Page } from "@playwright/test";
import { expect, overflow, test } from "./stand-in.ts";

const PAGE = "#/notebook-940";
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const header = (page: Page) => page.locator("header");
const head = (page: Page) => page.locator("[data-slot=page-head]");
const openList = async (page: Page) => { if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click(); };
const inList = (page: Page, name: RegExp) => page.getByRole("link", { name });
// The state as the server gives it, with something changed.
const withState = (page: Page, change: (state: any) => void) => page.route("**/api/state", async (route) => {
  const state = await (await route.fetch()).json();
  change(state);
  await route.fulfill({ json: state });
});
const LINES = Array.from({ length: 80 }, (_, at) => `Line ${at}`).join("\n\n");

test("the header is a path with the state after it, and the top part repeats neither the number nor, on a wide screen, the time", async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/${PAGE}`);
  await expect(header(page).getByText(/^Notebook \/ #940 · /)).toBeVisible();
  await expect(head(page).getByRole("heading", { level: 1 })).toBeVisible();
  await expect(head(page)).not.toContainText("#940");
  await expect(header(page).locator("time")).toBeVisible({ visible: !isPhone(page) });
  await expect(head(page).locator("time")).toBeVisible({ visible: isPhone(page) });
  await head(page).getByRole("heading", { level: 1 }).getByRole("link").click();
  await expect(page).toHaveURL(/#\/notebook-940\/.*spec$/);
});

test("the header of a project without a run says its workspace and state, and its title once that is scrolled away", async ({ page, choreo }) => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "An idea", leadThread: "first" });
  choreo.store.projects.saveNotes(id, LINES, 0);
  await page.goto(`${choreo.url}/#/${id}/notes`);
  await expect(header(page).getByText(/^Notebook · \S/)).toBeVisible();
  await expect(head(page)).not.toContainText("Notebook");
  await expect(header(page).locator("time")).toBeVisible({ visible: !isPhone(page) });
  await expect(head(page).locator("time")).toBeVisible({ visible: isPhone(page) });
  if (!isPhone(page)) return; // In the dock the top part stays.
  await expect(page.getByText("Line 79")).toBeAttached();
  await page.evaluate(() => scrollTo({ top: 1500, behavior: "instant" }));
  await expect(header(page).getByText("An idea")).toBeVisible();
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(header(page).getByText(/^Notebook · /)).toBeVisible();
});

test("each project in the sidebar names its workspace, unless the sidebar keeps to one", async ({ page, choreo }) => {
  choreo.store.projects.add({ workspace: "notebook", title: "An idea" });
  await page.goto(`${choreo.url}/${PAGE}`);
  await openList(page);
  await expect(inList(page, /Notebook \/ #940 · /)).toBeVisible();
  await expect(inList(page, /An idea.*Notebook/)).toBeVisible();
  await page.getByRole("button", { name: "Workspace: All workspaces" }).click();
  await page.getByRole("menuitem", { name: "Notebook" }).click();
  await expect(inList(page, /#940 · /)).toBeVisible();
  await expect(inList(page, /An idea/)).toBeVisible();
  await expect(inList(page, /Notebook/)).toHaveCount(0);
});

test("the sidebar opens and closes in 120 ms, and at once with reduced motion", async ({ page, choreo }) => {
  test.skip(isPhone(page), "There it is a page of its own.");
  await page.goto(`${choreo.url}/${PAGE}`);
  const parts = [page.locator("[data-slot=sidebar-gap]"), page.locator("[data-slot=sidebar-container]")];
  for (const part of parts) await expect(part).toHaveCSS("transition-duration", "0.12s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const part of parts) await expect(part).toHaveCSS("transition-property", "none");
  await header(page).getByRole("button", { name: "Toggle Sidebar" }).click();
  expect(await parts[0]!.evaluate((gap) => gap.getBoundingClientRect().width)).toBe(0);
});

test("a long title and a long workspace leave the number and the state in sight, also in a narrow window", async ({ page, choreo }) => {
  await withState(page, (state) => {
    for (const each of state.workspaces) if (each.id === "notebook") each.name = "Notebook of everything that was ever written ".repeat(4).trim();
    for (const each of state.specs) each.title = "Unbreakable".repeat(30);
  });
  if (!isPhone(page)) await page.setViewportSize({ width: 800, height: 700 });
  await page.goto(`${choreo.url}/${PAGE}`);
  for (const width of [page.viewportSize()!.width, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await page.reload();
    const [number, state] = [header(page).getByText("/ #940", { exact: true }), header(page).getByText(/^ · /)];
    await expect(number).toBeVisible();
    const right = (await header(page).boundingBox())!;
    for (const part of [number, state]) {
      const box = (await part.boundingBox())!;
      expect(box.width).toBeGreaterThan(20);
      expect(box.x + box.width).toBeLessThanOrEqual(right.x + right.width);
    }
    expect(await number.evaluate((each) => each.scrollWidth - each.clientWidth)).toBeLessThanOrEqual(0);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    if (width < 768) await page.getByRole("button", { name: "All projects" }).click();
    const entry = inList(page, /#940/);
    await expect(entry.getByText("/ #940", { exact: true })).toBeVisible();
    // The end of the state is the landed count, which is not cut either.
    const stands = entry.getByText(/^ · .* · 0\/2$/);
    await expect(stands).toBeVisible();
    expect(await stands.evaluate((each) => each.scrollWidth - each.clientWidth)).toBeLessThanOrEqual(0);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  }
});

test("a workspace is cut only where the line is full, and a project that is done says so in the sidebar", async ({ page, choreo }) => {
  await withState(page, (state) => {
    for (const each of state.workspaces) if (each.id === "notebook") each.name = "Customer dashboard";
    for (const each of state.specs) Object.assign(each, { title: "Was over before", label: "#12", status: "past", ended: "done", tickets: [] });
  });
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "An idea", leadThread: "first" });
  await page.goto(`${choreo.url}/#/${id}`);
  await page.getByRole("button", { name: "Mark as done" }).click();
  await expect(header(page).getByText("Customer dashboard · Done")).toBeVisible();
  await openList(page);
  const done = page.getByRole("button", { name: /^Done/ });
  if (await done.getAttribute("aria-expanded") !== "true") await done.click();
  await expect(inList(page, /^An idea Done · Customer dashboard/)).toBeVisible();
  const name = inList(page, /Was over before/).getByText("Customer dashboard", { exact: true });
  await expect(name).toBeVisible();
  expect(await name.evaluate((each) => each.scrollWidth - each.clientWidth)).toBeLessThanOrEqual(0);
});

test("a project with a spec takes the owner's title everywhere, its details keep the issue's, and an empty title brings that back", async ({ page, choreo, context }) => {
  const other = await context.newPage();
  await other.goto(`${choreo.url}/${PAGE}`);
  await page.goto(`${choreo.url}/${PAGE}`);
  const heading = (of: Page) => head(of).getByRole("heading", { level: 1 });
  const field = page.getByRole("textbox", { name: "Title" });
  const change = page.getByRole("button", { name: "Change the title" });
  await expect(heading(page)).toHaveText("spec-native");
  await change.click();
  await expect(field).toHaveValue("spec-native");
  await field.fill("By my own words");
  await field.press("Enter");
  for (const each of [page, other]) {
    await expect(heading(each)).toHaveText("By my own words");
    await expect(each).toHaveTitle("#940 By my own words");
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  if (isPhone(page)) { // Only there the top part scrolls away, and the header has the title then.
    choreo.store.projects.saveNotes("notebook-940", LINES, 0);
    await page.getByRole("tab", { name: "Notes" }).click();
    await expect(page.getByText("Line 79")).toBeAttached();
    await page.evaluate(() => scrollTo({ top: 1500, behavior: "instant" }));
    await expect(header(page).getByText("By my own words")).toBeVisible();
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  }
  await openList(page);
  await expect(inList(page, /By my own words.*#940/)).toBeVisible();
  await inList(page, /By my own words.*#940/).click();
  await heading(page).getByRole("link").click();
  const details = page.getByRole("dialog");
  await expect(details.getByRole("heading", { name: "#940 spec-native" })).toBeVisible();
  await expect(details).not.toContainText("By my own words");
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);

  await change.click();
  await field.fill("");
  await expect(field).toHaveAttribute("placeholder", "spec-native");
  await field.press("Enter");
  for (const each of [page, other]) {
    await expect(heading(each)).toHaveText("spec-native");
    await expect(each).toHaveTitle("#940 spec-native");
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
});
