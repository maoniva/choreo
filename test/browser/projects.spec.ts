import type { Page } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { addOpenQuestion, clock, setTurn, WAIT } from "../fixture.ts";
import { addThread, checkPost, expect, overflow, test } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const toList = async (page: Page) => { if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click(); };
const newProject = (page: Page) => page.getByRole("button", { name: "New project" });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const inList = (page: Page, name: RegExp) => page.getByRole("link", { name });
type Store = { projects: { all: () => { id: string; spec: string | null; title: string }[] } };
const made = (store: Store) => store.projects.all().filter((each) => each.spec === null);
// Lets the next request reach the server, and has the page hear nothing of its answer or the same. One that is `refused` does not get there. In each case the browser sees one that
// went well, since it writes an error in the console for any other, which no test may have.
const instead = async (page: Page, what: string, heard: "lost" | "same" | { refused: string }) => {
  await page.route(`**/api/project/${what}`, async (route) => {
    if (typeof heard === "object") return route.fulfill({ status: 200, headers: { "x-status": "409" }, body: JSON.stringify({ error: heard.refused }) });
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
  await expect(page.getByRole("textbox", { name: "Notes" })).toHaveText("");
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Notes" })).toHaveText("");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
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

test("a double tap on a workspace whose project is refused stays on the page and shows why", async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/`);
  await toList(page);
  await instead(page, "add", { refused: "It cannot be made now." });
  await newProject(page).click();
  const { x, y, width, height } = (await page.getByRole("menuitem", { name: "Notebook" }).boundingBox())!;
  const before = page.url();
  for (const wait of [120, 0]) { await page.mouse.click(x + width / 2, y + height / 2); await page.waitForTimeout(wait); }
  await expect(page.getByRole("alert")).toHaveText("It cannot be made now.");
  await page.waitForTimeout(600); // Until what keeps the second press from the page is gone.
  await expect(page.getByRole("alert")).toBeVisible();
  expect(page.url()).toBe(before);
  expect(made(choreo.store)).toHaveLength(0);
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

test("a new title whose answer was lost is what the field opens on next", async ({ page, choreo }) => {
  await page.clock.install(); // So the page does not read the state again by itself.
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "An idea" });
  await page.goto(`${choreo.url}/#/${id}`);
  const box = page.getByRole("textbox", { name: "Title" });
  const change = page.getByRole("button", { name: "Change the title" });
  await change.click();
  await page.clock.pauseAt(Date.now() + 60_000);
  await instead(page, "rename", "lost");
  await box.fill("Arrived");
  await box.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Choreo is out of reach, so this may not have been sent.");
  await expect(page).toHaveTitle("Arrived");
  await box.press("Escape");
  await change.click();
  await expect(box).toHaveValue("Arrived");
});

for (const ends of ["arrives", "is refused"]) test(`a title that is given while an earlier one is on its way is sent after it, and is what stays, also where the earlier one ${ends}`, async ({ page, choreo }) => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "An idea" });
  await page.goto(`${choreo.url}/#/${id}`);
  const box = page.getByRole("textbox", { name: "Title" });
  const change = page.getByRole("button", { name: "Change the title" });
  if (ends === "is refused") await instead(page, "rename", { refused: "Not this one." });
  const sent: string[] = [];
  let go = () => {}, goOn = () => {};
  const held = [new Promise<void>((done) => { go = done; }), new Promise<void>((done) => { goOn = done; })];
  await page.route("**/api/project/rename", async (route) => { await held[sent.push(route.request().postDataJSON().title) - 1]; await route.fallback(); });
  await change.click();
  await box.fill("First");
  await box.press("Enter");
  await expect.poll(() => sent).toEqual(["First"]);
  await box.press("Escape");
  await change.click();
  await box.fill("Second");
  await box.press("Enter");
  await page.waitForTimeout(300);
  expect(sent).toEqual(["First"]); // Or they could arrive the other way round.
  go();
  await expect.poll(() => sent).toEqual(["First", "Second"]);
  await box.press("Enter");
  await page.waitForTimeout(300);
  await expect(page.getByRole("alert")).toHaveCount(0);
  goOn();
  await expect(heading(page)).toHaveText("Second");
  expect([sent, choreo.store.projects.byId(id)!.title]).toEqual([["First", "Second"], "Second"]);
});

test("a title that is never answered holds back the next one only for a while", async ({ page, choreo }) => {
  // As the page's own limit, only shorter.
  await page.addInitScript(() => { const real = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = (ms) => real(Math.min(ms, 3000)); });
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "An idea" });
  await page.goto(`${choreo.url}/#/${id}`);
  const box = page.getByRole("textbox", { name: "Title" });
  const change = page.getByRole("button", { name: "Change the title" });
  await page.route("**/api/project/rename", () => {}, { times: 1 });
  await change.click();
  await box.fill("First");
  await box.press("Enter");
  await box.press("Escape");
  await change.click();
  await box.fill("Second");
  await box.press("Enter");
  await expect(heading(page)).toHaveText("Second");
  expect(choreo.store.projects.byId(id)!.title).toBe("Second");
});

for (const slow of ["the answer", "the read after it"]) test(`the old title can be given back while ${slow} to a new one is on its way`, async ({ page, choreo }) => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "Old" });
  await page.goto(`${choreo.url}/#/${id}`);
  const box = page.getByRole("textbox", { name: "Title" });
  const change = page.getByRole("button", { name: "Change the title" });
  let go = () => {};
  const held = new Promise<void>((done) => { go = done; });
  const sent: string[] = [];
  await page.route("**/api/project/rename", async (route) => {
    sent.push(route.request().postDataJSON().title);
    if (sent.length === 1 && slow === "the read after it") await page.route("**/api/state", async (read) => { await held; await read.fallback().catch(() => {}); });
    if (sent.length === 1 && slow === "the answer") await held;
    await route.fallback();
  });
  await change.click();
  await box.fill("First");
  await box.press("Enter");
  if (slow === "the read after it") await expect.poll(() => choreo.store.projects.byId(id)!.title).toBe("First");
  await box.press("Escape");
  await change.click();
  await expect(box).toHaveValue("Old");
  await box.press("Enter");
  go();
  await expect.poll(() => sent).toEqual(["First", "Old"]);
  await expect(heading(page)).toHaveText("Old");
  expect(choreo.store.projects.byId(id)!.title).toBe("Old");
});

test("leaving an untouched title field does not undo the new title that is on its way", async ({ page, choreo }) => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title: "Old" });
  await page.goto(`${choreo.url}/#/${id}`);
  const box = page.getByRole("textbox", { name: "Title" });
  let go = () => {};
  const held = new Promise<void>((done) => { go = done; });
  const sent: string[] = [];
  await page.route("**/api/project/rename", async (route) => { sent.push(route.request().postDataJSON().title); await held; await route.fallback(); });
  await page.getByRole("button", { name: "Change the title" }).click();
  await box.fill("First");
  await box.press("Enter");
  await box.press("Escape");
  await page.getByRole("button", { name: "Change the title" }).click();
  await expect(box).toHaveValue("Old");
  await page.getByRole("tab", { name: "Notes" }).click();
  await expect(box).toHaveCount(0);
  go();
  await expect(heading(page)).toHaveText("First");
  await page.waitForResponse("**/api/state");
  expect([sent, choreo.store.projects.byId(id)!.title]).toEqual([["First"], "First"]);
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
  await page.waitForResponse("**/api/state"); // The page hears of the thread, and still says why.
  await page.waitForResponse("**/api/state");
  await expect(ask.getByRole("alert")).toHaveText("This project has a thread or a spec, so it cannot be deleted.");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Delete the project" })).toHaveCount(0);
  expect(choreo.store.projects.byId(id)?.title).toBe("Begun");
});

// --- What the agent of each does

type Choreo = { store: any; db: DatabaseSync };
// Each is made a second after the one before, since two of the same moment are in no order.
let lastMade = Date.now() - 3_600_000;
const withThread = ({ store, db }: Choreo, title: string): string => { addThread(db, title); return store.projects.add({ workspace: "notebook", title, leadThread: title }, new Date(lastMade += 1000)).id; };
// On the spec, whose run waits for the answer.
const postQuestion = ({ store }: { store: { post: (post: ReturnType<typeof checkPost>) => unknown } }) => store.post(checkPost({ key: "q", workspace: "notebook", spec: "940", kind: "question", title: "Above or below?", options: [{ label: "Above" }, { label: "Below" }], recommendation: "Above", why: "Fingers", waits: { run: "ticket", wait: WAIT } }));
const entry = (page: Page, title: string) => page.getByRole("link", { name: new RegExp(title) });
const titles = async (page: Page) => (await page.locator("[data-slot=sidebar-content]").getByRole("link").allInnerTexts()).map((each) => each.split("\n")[0]);

test("the list says what each agent does, and has what waits for the owner first", async ({ page, choreo }) => {
  for (const title of ["Asks", "Works", "Ended"]) withThread(choreo, title);
  choreo.store.projects.add({ workspace: "notebook", title: "Only an idea" });
  addOpenQuestion(choreo.db, "Asks", 1);
  setTurn(choreo.db, "Works", 1, "running");
  setTurn(choreo.db, "Ended", 1, "completed", clock(2));
  postQuestion(choreo);
  await page.goto(`${choreo.url}/#/notebook-940`);
  await toList(page);
  await expect(entry(page, "Asks")).toHaveAccessibleName(/Waits for you.*Notebook.*new/);
  await expect(entry(page, "Works")).toHaveAccessibleName("Works Working · Notebook");
  await expect(entry(page, "Ended")).toHaveAccessibleName(/Finished.*Notebook.*new/);
  await expect(entry(page, "Only an idea")).toHaveAccessibleName("Only an idea Notebook");
  const [first, second, ...rest] = await titles(page);
  expect([first, second]).toEqual(["Asks", "spec-native"]); // Whose run waits for an answer.
  expect(rest).toEqual(["Only an idea", "Ended", "Works"]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a run whose state is not known says that it needs the owner where that puts it first", async ({ page, choreo }) => {
  choreo.store.projects.add({ workspace: "notebook", title: "Only an idea" });
  postQuestion(choreo);
  const state = await (await page.request.get(`${choreo.url}/api/state`)).json();
  // As the server gives one that it has only a row of.
  Object.assign(state.specs[0], { status: "unknown", phase: "", questions: [], paused: null, agents: [], tickets: [] });
  await page.route("**/api/state", (route) => route.fulfill({ json: state }));
  await page.goto(`${choreo.url}/#/notebook-940`);
  await toList(page);
  await expect(page.locator("[data-slot=sidebar-content]").getByRole("link", { name: /spec-native/ })).toHaveAccessibleName(/State not known.*1 needs you/);
  expect(await titles(page)).toEqual(["spec-native", "Only an idea"]);
});

test("the dot comes when the agent finishes, and goes on another device too once the project is opened", async ({ page, choreo, browser }) => {
  withThread(choreo, "Margins");
  setTurn(choreo.db, "Margins", 1, "running");
  const device = await browser.newContext({ viewport: page.viewportSize() }); // It keeps nothing of what the other does.
  const other = await device.newPage();
  for (const each of [page, other]) { await each.goto(`${choreo.url}/#/notebook-940`); await toList(each); await expect(entry(each, "Margins")).toHaveAccessibleName(/Working/); }
  const dots = (on: Page) => entry(on, "Margins").locator("[data-news]");
  await expect(dots(page)).toHaveCount(0);
  setTurn(choreo.db, "Margins", 1, "completed", clock(2));
  for (const each of [page, other]) await expect(dots(each)).toHaveCount(1);
  await entry(page, "Margins").click();
  await expect(heading(page)).toHaveText("Margins");
  await expect(dots(other)).toHaveCount(0);
  await device.close();
});

test("the dot comes when the agent asks while its project is not on the screen, and goes once it is", async ({ page, choreo }) => {
  const id = withThread(choreo, "Margins");
  setTurn(choreo.db, "Margins", 1, "running");
  await page.goto(`${choreo.url}/#/${id}`);
  await expect(heading(page)).toHaveText("Margins");
  // On a phone the list then lies over the project, which nobody sees there.
  if (isPhone(page)) await toList(page); else await page.goto(`${choreo.url}/#/notebook-940`);
  addOpenQuestion(choreo.db, "Margins", 3);
  await expect(entry(page, "Margins").locator("[data-news]")).toHaveCount(1);
  await entry(page, "Margins").click();
  await toList(page);
  await expect(entry(page, "Margins")).toHaveAccessibleName("Margins Waits for you · Notebook");
});

test("a project that is marked done goes to Done, and a message brings it back", async ({ page, choreo }) => {
  const id = withThread(choreo, "Margins");
  setTurn(choreo.db, "Margins", 1, "completed", clock(2));
  await page.goto(`${choreo.url}/#/${id}`);
  await page.getByRole("button", { name: "Mark as done" }).click();
  await expect(page.getByText("Notebook · Done")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as done" })).toHaveCount(0);
  expect(choreo.store.projects.byId(id)!.doneAt).not.toBeNull();
  await toList(page);
  const inWork = page.locator("[data-slot=sidebar-content]").getByRole("link", { name: /Margins/ });
  await expect(page.getByRole("button", { name: "Done (1)" })).toBeVisible();
  await expect(inWork).toHaveCount(0);
  await page.goto(`${choreo.url}/#/notebook-940`);
  await page.reload();
  await toList(page);
  await page.getByRole("button", { name: "Done (1)" }).click();
  await entry(page, "Margins").click();
  await expect(heading(page)).toHaveText("Margins");
  await page.getByRole("textbox", { name: "Message to the agent" }).fill("One more thing");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mark as done" })).toBeVisible();
  await toList(page);
  await expect(inWork).toBeVisible();
  await expect(page.getByRole("button", { name: /^Done/ })).toHaveCount(0);
});

test("when a project cannot be marked done, its page says why", async ({ page, choreo }) => {
  const id = withThread(choreo, "Margins");
  await page.goto(`${choreo.url}/#/${id}`);
  await instead(page, "done", { refused: "Not now." });
  await page.getByRole("button", { name: "Mark as done" }).click();
  await expect(page.getByRole("alert")).toHaveText("Not now.");
  await expect(page.getByRole("button", { name: "Mark as done" })).toBeEnabled();
});
