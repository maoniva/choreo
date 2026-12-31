import type { Page } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { expect, test } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const toList = async (page: Page) => { if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click(); };
const newProject = (page: Page) => page.getByRole("button", { name: "New project" });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const inList = (page: Page, name: RegExp) => page.getByRole("link", { name });
type Store = { projects: { all: () => { id: string; spec: string | null; title: string }[] } };
const made = (store: Store) => store.projects.all().filter((each) => each.spec === null);
// Lets the next request reach the server, and has the page hear nothing of its answer or the same. Either way the browser sees one that
// went well, since it writes an error in the console for any other, which no test may have.
const instead = async (page: Page, what: string, heard: "lost" | "same") => {
  await page.route(`**/api/project/${what}`, async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ status: 200, headers: { "x-status": heard === "lost" ? "lost" : String(answer.status()) }, body: await answer.text() });
  }, { times: 1 });
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (...asked) => {
      const answer = await real(...asked);
      const status = answer.headers.get("x-status");
      if (status === "lost") throw new TypeError("lost");
      return status ? new Response(await answer.text(), { status: Number(status) }) : answer;
    };
  });
};

test("one tap on a workspace makes a project and opens it, with an empty thread and notes, also on another open page", async ({ page, choreo, context }) => {
  const other = await context.newPage();
  await other.goto(`${choreo.url}/`);
  await toList(other);
  await page.goto(`${choreo.url}/`);
  await toList(page);
  await newProject(page).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Choreo", "Ecos", "Notebook"]); // Also those without a run.
  await page.getByRole("menuitem", { name: "Ecos" }).click();
  await expect(heading(page)).toHaveText("New project");
  const [project] = made(choreo.store);
  await expect(page).toHaveURL(`${choreo.url}/#/${project!.id}`);
  await expect(page.getByRole("tab")).toHaveText(["Thread", "Notes"]);
  await expect(page.getByRole("tabpanel").getByText("No thread yet")).toBeVisible();
  await page.getByRole("tab", { name: "Notes" }).click();
  await expect(page.getByRole("tabpanel").getByText("No notes yet")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("tabpanel").getByText("No notes yet")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await expect(inList(other, /New project.*Ecos/)).toBeVisible();
  await toList(page);
  await inList(page, /New project.*Ecos/).click();
  await expect(page.getByRole("tab", { name: "Thread" })).toHaveAttribute("aria-selected", "true");
});

test("a workspace pressed twice makes one project, and so does pressing it again after the answer was lost", async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/`);
  await toList(page);
  await newProject(page).click();
  await page.getByRole("menuitem", { name: "Notebook" }).dblclick();
  await expect(heading(page)).toHaveText("New project");
  expect(made(choreo.store)).toHaveLength(1);

  await toList(page);
  // Until the page hears of it from the state either, which it reads every few seconds.
  const before = await (await page.request.get(`${choreo.url}/api/state`)).text();
  await page.route("**/api/state", (route) => route.fulfill({ body: before, contentType: "application/json" }));
  await instead(page, "add", "lost");
  await newProject(page).click();
  await page.getByRole("menuitem", { name: "Choreo" }).click();
  await expect(page.getByRole("alert")).toHaveText("Choreo is out of reach, so this may not have been sent.");
  expect(made(choreo.store)).toHaveLength(2);
  await newProject(page).click();
  await page.getByRole("menuitem", { name: "Choreo" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.unroute("**/api/state");
  await expect(page.locator("header").getByText("Choreo")).toBeVisible();
  expect(made(choreo.store)).toHaveLength(2);
});

test("once a project whose answer was lost shows in the list, the next one is another", async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/`);
  await toList(page);
  await instead(page, "add", "lost");
  await newProject(page).click();
  await page.getByRole("menuitem", { name: "Choreo" }).click();
  await expect(inList(page, /New project.*Choreo/)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0); // It did go through.
  choreo.store.projects.rename(made(choreo.store)[0]!.id, "First idea");
  await newProject(page).click();
  await page.getByRole("menuitem", { name: "Choreo" }).click();
  await expect(heading(page)).toHaveText("New project");
  expect(made(choreo.store).map((each) => each.title).sort()).toEqual(["", "First idea"]);
});

test("a project made in another workspace than the list keeps to still shows in it", async ({ page, choreo }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem("begun")) { sessionStorage.setItem("begun", "1"); localStorage.setItem("project", "Notebook"); } });
  await page.goto(`${choreo.url}/`);
  await toList(page);
  await newProject(page).click();
  await page.getByRole("menuitem", { name: "Choreo" }).click();
  await expect(heading(page)).toHaveText("New project");
  await toList(page);
  await expect(page.getByRole("button", { name: "Workspace: Choreo" })).toBeVisible();
  await expect(inList(page, /New project.*Choreo/)).toBeVisible();
});

test("a title is changed in place, and an empty one is refused", async ({ page, choreo }) => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "An idea" });
  await page.goto(`${choreo.url}/#/${id}`);
  const box = page.getByRole("textbox", { name: "Title" });
  const title = () => choreo.store.projects.byId(id)!.title;
  await page.getByRole("button", { name: "Change the title" }).click();
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("An idea");
  await box.fill("  ");
  await box.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Give it a title.");
  await expect(box).toBeVisible();
  expect(title()).toBe("An idea");
  await box.fill("Notes in the margin");
  await box.press("Enter");
  await expect(heading(page)).toHaveText("Notes in the margin");
  expect(title()).toBe("Notes in the margin");
  await page.getByRole("button", { name: "Change the title" }).click();
  await box.fill("Never mind");
  await box.press("Escape");
  await expect(heading(page)).toHaveText("Notes in the margin");
  await page.getByRole("button", { name: "Change the title" }).click();
  await box.fill("Beside the text");
  await page.getByRole("tab", { name: "Notes" }).click(); // Leaving it keeps it too.
  await expect(heading(page)).toHaveText("Beside the text");
  expect(title()).toBe("Beside the text");
  await toList(page);
  await expect(inList(page, /Beside the text.*Notebook/)).toBeVisible();
});

test("leaving a title as it was keeps what it was changed to elsewhere", async ({ page, choreo }) => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "An idea" });
  await page.goto(`${choreo.url}/#/${id}`);
  await page.getByRole("button", { name: "Change the title" }).click();
  choreo.store.projects.rename(id, "Renamed elsewhere");
  await expect(page).toHaveTitle("Renamed elsewhere");
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("An idea");
  await page.getByRole("tab", { name: "Notes" }).click();
  await expect(heading(page)).toHaveText("Renamed elsewhere");
  expect(choreo.store.projects.byId(id)!.title).toBe("Renamed elsewhere");
});

test("after a new title whose answer was lost, the old one can be given back", async ({ page, choreo }) => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "An idea" });
  await page.goto(`${choreo.url}/#/${id}`);
  const box = page.getByRole("textbox", { name: "Title" });
  await page.getByRole("button", { name: "Change the title" }).click();
  await instead(page, "rename", "lost");
  await box.fill("Wrong");
  await box.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Choreo is out of reach, so this may not have been sent.");
  await expect(page).toHaveTitle("Wrong"); // It was saved.
  await box.fill("An idea");
  await box.press("Enter");
  await expect(heading(page)).toHaveText("An idea");
  expect(choreo.store.projects.byId(id)!.title).toBe("An idea");
});

test("deleting asks first, and then the project is gone on every page", async ({ page, choreo, context }) => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "A slip" });
  const other = await context.newPage();
  await other.goto(`${choreo.url}/#/${id}`);
  await expect(heading(other)).toHaveText("A slip");
  await page.goto(`${choreo.url}/#/${id}`);
  const ask = page.getByRole("alertdialog", { name: "Delete “A slip”?" });
  await page.getByRole("button", { name: "Delete the project" }).click();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeHidden();
  expect(made(choreo.store)).toHaveLength(1);
  await page.getByRole("button", { name: "Delete the project" }).click();
  await ask.getByRole("button", { name: "Delete" }).click();
  await expect(ask).toBeHidden();
  await expect(page).toHaveURL(`${choreo.url}/#/`);
  expect(made(choreo.store)).toHaveLength(0);
  await expect(inList(page, /A slip/)).toHaveCount(0);
  await expect(inList(page, /940/).first()).toBeVisible(); // On a phone the list is what shows now.
  await expect(other.getByText("There is no such project")).toBeVisible();
});

test("a project that got a thread meanwhile is not deleted, and the page says why", async ({ page, choreo }) => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "Begun" });
  await page.goto(`${choreo.url}/#/${id}`);
  await page.getByRole("button", { name: "Delete the project" }).click();
  const ask = page.getByRole("alertdialog");
  await expect(ask).toBeVisible();
  const db = new DatabaseSync(join(choreo.store.folder, "choreo.sqlite"), { timeout: 2000 });
  db.prepare("update projects set lead_thread = 'first' where id = ?").run(id);
  db.close();
  await instead(page, "delete", "same");
  await ask.getByRole("button", { name: "Delete" }).click();
  await expect(ask.getByRole("alert")).toHaveText("This project has a thread or a spec, so it cannot be deleted.");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Delete the project" })).toHaveCount(0);
  expect(choreo.store.projects.byId(id)?.title).toBe("Begun");
});
