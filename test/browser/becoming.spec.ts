// A project that becomes the run which its agent starts, while its page is open.
import type { Page } from "@playwright/test";
import { addItem, addQuestion, addRun, addThread, expect, overflow, test } from "./stand-in.ts";

type Choreo = { url: string; store: any; db: any };
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const toList = async (page: Page) => { if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click(); };
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const isUp = (page: Page, name: string) => expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
const box = (page: Page) => page.getByRole("textbox", { name: "Message to the agent" });
const notes = (page: Page) => page.getByRole("textbox", { name: "Notes" });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const TABS = [/^Chat/, "Tickets", "Timeline", "Artifacts", "Thread", "Notes"];

const planned = ({ store, db }: Choreo, title = "") => {
  addThread(db, "planner", { title: "Plans" });
  addRun(db, "planner", "turn", "running");
  addItem(db, "planner", 1, { type: "user_message", runId: "turn", text: "Margins, please", inputIntent: "turn_start" });
  return store.projects.add({ workspace: "notebook", title, leadThread: "planner" }).id as string;
};
const begin = ({ db }: Choreo, spec = 960, workflow = "implement-spec", input: object = { spec, branch: `spec-${spec}` }, notify: string | null = "planner") =>
  void db.prepare("insert into workflow_runs values (?, ?, 'x', 'waiting', null, ?, null, null, null, ?, null)").run(`run-${spec}`, workflow, JSON.stringify({ ...input, notify }), new Date().toISOString());

test("an open project becomes the run by itself: Chat opens, the other tabs are there, and a half-written message is kept", async ({ page, choreo }) => {
  const id = planned(choreo, "My margins");
  await page.goto(`${choreo.url}/#/${id}`);
  await expect(page.getByRole("tab")).toHaveText(["Thread", "Notes"]);
  await box(page).fill("And one more th");
  begin(choreo);
  await expect(page).toHaveURL(/#\/notebook-960$/);
  await expect(page.getByRole("tab")).toHaveText(TABS);
  await isUp(page, "Chat");
  await expect(heading(page)).toHaveText("My margins");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await tab(page, "Thread").click();
  await expect(page.getByText("Margins, please")).toBeVisible();
  await expect(box(page)).toHaveValue("And one more th");
  await toList(page);
  await expect(page.getByRole("link", { name: /My margins.+/ })).toHaveCount(1); // The heading is a link too, with nothing after the title.
});

test("a half-written title is kept as the run begins, and can then be saved and changed again", async ({ page, choreo }) => {
  const id = planned(choreo, "Old title");
  const field = page.getByRole("textbox", { name: "Title" });
  const change = page.getByRole("button", { name: "Change the title" });
  await page.goto(`${choreo.url}/#/${id}`);
  await change.click();
  await field.fill("My better ti");
  begin(choreo);
  await expect(page).toHaveURL(/#\/notebook-960$/);
  await expect(tab(page, "Tickets")).toBeVisible();
  await expect(field).toHaveValue("My better ti");
  await expect(field).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type("tle");
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText("My better title");
  expect(choreo.store.projects.byId(id)?.title).toBe("My better title");
  await change.click();
  await field.fill("The best title");
  await tab(page, "Notes").click();
  await expect(heading(page)).toHaveText("The best title");
  await page.goto(`${choreo.url}/#/notebook-940`); // Choreo made this one for its spec.
  await expect(tab(page, "Tickets")).toBeVisible();
  await expect(change).toHaveCount(0);
});

for (const starts of ["a chain", "a run while another's begins too"]) test(`the project that shows without an address stays there as its thread starts ${starts}`, async ({ page, choreo }) => {
  choreo.db.exec("delete from workflow_runs");
  planned(choreo, "My margins");
  await page.goto(`${choreo.url}/#/`);
  await expect(heading(page)).toHaveText("My margins");
  await box(page).fill("Half a thou");
  if (starts === "a chain") begin(choreo, 1, "implement-specs", { specs: [{ spec: 960, branch: "a" }, { spec: 961, branch: "b" }] });
  else {
    begin(choreo);
    await page.waitForTimeout(5); // The newer one is the first in the list.
    begin(choreo, 950, "implement-spec", { spec: 950, branch: "other" }, null);
  }
  await expect(page.getByRole("tab")).toHaveText(TABS);
  await expect(heading(page)).toHaveText("My margins");
  await tab(page, "Thread").click();
  await expect(box(page)).toHaveValue("Half a thou");
  if (starts !== "a chain") return;
  await page.goto("about:blank");
  await page.goto(`${choreo.url}/#/`);
  await expect(heading(page)).toHaveText("My margins");
});

test("a page without an address that went on to a run stays there when the project before it goes on again", async ({ page, choreo }) => {
  choreo.db.exec("delete from workflow_runs");
  const id = planned(choreo, "My margins");
  const reads = async (count: number) => { for (let read = 0; read < count; read += 1) await page.waitForResponse("**/api/state"); };
  await page.goto(`${choreo.url}/#/`);
  await expect(heading(page)).toHaveText("My margins");
  begin(choreo, 950, "implement-spec", { spec: 950, branch: "other" }, "first");
  choreo.store.projects.markDone(id);
  await expect(heading(page)).toHaveText("other");
  const chat = page.getByRole("textbox", { name: "Message to the orchestrator" });
  await chat.fill("Half a thou");
  choreo.db.exec("delete from orchestration_v2_projection_runs where thread_id = 'planner'");
  await fetch(`${choreo.url}/api/project/message`, { method: "POST", headers: { origin: choreo.url, "content-type": "application/json" }, body: JSON.stringify({ id: "a".repeat(32), project: id, text: "Go on" }) });
  await expect.poll(() => choreo.store.projects.byId(id)?.doneAt).toBe(null);
  await reads(2);
  await expect(heading(page)).toHaveText("other");
  await expect(chat).toHaveValue("Half a thou");
});

test("a page without an address stays on the run that it shows as a newer one begins", async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/#/`);
  await expect(heading(page)).toHaveText("spec-native");
  const chat = page.getByRole("textbox", { name: "Message to the orchestrator" });
  await chat.fill("Half a thou");
  begin(choreo, 950, "implement-spec", { spec: 950, branch: "other" }, "first");
  await page.waitForResponse(async (answer) => answer.url().endsWith("/api/state") && (await answer.text()).includes("notebook-950"));
  await page.waitForTimeout(300); // For the page to show it.
  await expect(heading(page)).toHaveText("spec-native");
  await expect(chat).toHaveValue("Half a thou");
});

// The page then gets the state as the server gives it while its file cannot be read.
const cannotReadProjects = (page: Page) => page.route("**/api/state", async (route) => {
  const response = await route.fetch();
  await route.fulfill({ response, json: { ...await response.json(), projects: [], projectsProblem: "The projects could not be read: it is locked" } });
});
const reads = async (page: Page, count = 2) => { for (let read = 0; read < count; read += 1) await page.waitForResponse("**/api/state"); };

test("a page without an address stays on its run as a newer one begins, also while the projects cannot be read", async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/#/`);
  await expect(heading(page)).toHaveText("spec-native");
  const chat = page.getByRole("textbox", { name: "Message to the orchestrator" });
  await chat.fill("Half a thou");
  await cannotReadProjects(page);
  begin(choreo, 950, "implement-spec", { spec: 950, branch: "other" }, "first");
  await page.waitForResponse(async (answer) => answer.url().endsWith("/api/state") && (await answer.text()).includes("notebook-950"));
  await page.waitForTimeout(300); // For the page to show it.
  await expect(page).toHaveTitle(/spec-native/);
  await page.unroute("**/api/state");
  await page.waitForResponse("**/api/state");
  await expect(heading(page)).toHaveText("spec-native");
  await expect(chat).toHaveValue("Half a thou");
});

test("a page without an address and without runs stays on its project when the projects could not be read for a moment", async ({ page, choreo }) => {
  test.slow(); // It waits for several reads.
  choreo.db.exec("delete from workflow_runs");
  choreo.store.projects.add({ workspace: "notebook", title: "Mine" });
  await page.goto(`${choreo.url}/#/`);
  await expect(heading(page)).toHaveText("Mine");
  choreo.store.projects.add({ workspace: "notebook", title: "Newer" }, new Date(Date.now() + 1000));
  await reads(page);
  await expect(heading(page)).toHaveText("Mine");
  await cannotReadProjects(page);
  await expect(page.getByText("Nothing goes on")).toBeVisible();
  await page.unroute("**/api/state");
  await expect(heading(page)).toHaveText("Mine");
});

test("a page without an address that opened while the projects could not be read stays on its run once they can be, until that is done", async ({ page, choreo }) => {
  test.slow(); // It waits for several reads.
  await cannotReadProjects(page);
  await page.goto(`${choreo.url}/#/`);
  await expect(page).toHaveTitle(/spec-native/);
  begin(choreo, 950, "implement-spec", { spec: 950, branch: "other" }, "first");
  await reads(page);
  await expect(page).toHaveTitle(/spec-native/);
  await page.unroute("**/api/state");
  await expect(heading(page)).toHaveText("spec-native");
  await reads(page);
  await expect(heading(page)).toHaveText("spec-native");
  choreo.db.exec("update workflow_runs set status = 'completed', ended_at = '2026-12-30T12:00:00.000Z' where run_id in ('spec', 'ticket')");
  await expect(heading(page)).toHaveText("other");
});

test("a title that is on its way as the run begins is sent once, also when Enter is pressed again", async ({ page, choreo }) => {
  const id = planned(choreo, "Old title");
  let go = () => {};
  const held = new Promise<void>((done) => { go = done; });
  let sent = 0;
  await page.route("**/api/project/rename", async (route) => { sent += 1; await held; await route.continue(); });
  await page.goto(`${choreo.url}/#/${id}`);
  await page.getByRole("button", { name: "Change the title" }).click();
  const field = page.getByRole("textbox", { name: "Title" });
  await field.fill("My better title");
  await field.press("Enter");
  begin(choreo);
  await expect(page).toHaveURL(/#\/notebook-960$/);
  await expect(tab(page, "Tickets")).toBeVisible();
  await field.press("Enter");
  go();
  await expect(heading(page)).toHaveText("My better title");
  expect(sent).toBe(1);
});

test("notes that are not saved yet as the run begins are kept, and their tab stays open", async ({ page, choreo }) => {
  const id = planned(choreo);
  await page.goto(`${choreo.url}/#/${id}/notes`);
  let go = () => {};
  const held = new Promise<void>((done) => { go = done; });
  await page.route("**/api/notes/save", async (route) => { await held; await route.continue(); });
  await notes(page).click();
  await page.keyboard.type("Half a thought");
  begin(choreo);
  await expect(page).toHaveURL(/#\/notebook-960\/notes$/);
  await isUp(page, "Notes");
  await expect(notes(page)).toHaveText("Half a thought");
  expect(choreo.store.projects.notes(id)?.text).toBe("");
  go();
  await expect.poll(() => choreo.store.projects.notes(id)?.text).toBe("Half a thought");
  await page.reload();
  await expect(notes(page)).toHaveText("Half a thought");
});

test("a half-written answer is kept as the run begins", async ({ page, choreo }) => {
  const id = planned(choreo);
  addQuestion(choreo.db, "planner", "q", 2, [{ id: "side", header: "Margin", question: "Which side?", options: [{ label: "Left", description: "As in books" }] }], { run: "turn" });
  await page.goto(`${choreo.url}/#/${id}`);
  const own = page.getByRole("textbox", { name: "Your own words" });
  await own.fill("Both, one for ea");
  begin(choreo);
  await expect(page).toHaveURL(/#\/notebook-960$/);
  await tab(page, "Thread").click();
  await expect(own).toHaveValue("Both, one for ea");
});

test("what is sent from a page that does not know of the run yet still arrives", async ({ page, choreo }) => {
  const id = planned(choreo);
  await page.goto(`${choreo.url}/#/${id}`);
  await expect(box(page)).toBeVisible();
  let isHeld = true;
  await page.route("**/api/state", async (route) => { while (isHeld) await new Promise((next) => setTimeout(next, 50)); await route.continue().catch(() => {}); });
  begin(choreo);
  await expect.poll(async () => { await fetch(`${choreo.url}/api/state`); return choreo.store.projects.byId(id)?.spec; }).toBe("960");
  await box(page).fill("Go on");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(choreo.sent).toContain("thread\nsend\n--json\nplanner\n-\nGo on\n");
  isHeld = false;
  await expect(page).toHaveURL(/#\/notebook-960$/);
  await tab(page, "Thread").click();
  await expect(box(page)).toHaveValue("");
});

test("an address from before the run opens the same tab of it, and the thread that it names", async ({ page, choreo }) => {
  const id = planned(choreo);
  addItem(choreo.db, "agent-1", 1, { type: "assistant_message", text: "Only to be read" });
  begin(choreo);
  for (const [from, to, name] of [["", "", "Chat"], ["/notes", "/notes", "Notes"], ["?thread=planner", "/thread", "Thread"]] as const) {
    await page.goto("about:blank");
    await page.goto(`${choreo.url}/#/${id}${from}`);
    await expect(page).toHaveURL(`${choreo.url}/#/notebook-960${to}`);
    await isUp(page, name);
  }
  await page.goto("about:blank");
  await page.goto(`${choreo.url}/#/${id}?thread=agent-1`);
  await expect(page).toHaveURL(/#\/notebook-960\?thread=agent-1$/);
  await expect(page.getByRole("dialog").getByText("Only to be read")).toBeVisible();
});

test("while a chain has yet to start its first spec, the project opens from the list, and one marked done is back there", async ({ page, choreo }) => {
  const id = planned(choreo, "My margins");
  choreo.store.projects.saveNotes(id, "Think first", 0);
  choreo.store.projects.markDone(id);
  await page.goto(`${choreo.url}/`);
  await toList(page);
  await expect(page.getByRole("button", { name: "Done (1)" })).toBeVisible();
  begin(choreo, 1, "implement-specs", { specs: [{ spec: 960, branch: "a" }, { spec: 961, branch: "b" }] });
  await expect(page.getByRole("button", { name: /^Done/ })).toHaveCount(0);
  await page.getByRole("link", { name: /My margins/ }).click();
  await tab(page, "Notes").click();
  await expect(notes(page)).toHaveText("Think first");
});

test("a project whose run is gone is in the list again, with its thread and its notes", async ({ page, choreo }) => {
  const id = planned(choreo, "My margins");
  choreo.store.projects.saveNotes(id, "Think first", 0);
  begin(choreo);
  await page.goto(`${choreo.url}/#/${id}/notes`);
  await expect(page).toHaveURL(/#\/notebook-960\/notes$/);
  choreo.db.exec("delete from workflow_runs where run_id = 'run-960'");
  await toList(page);
  await page.locator(`a[href="#/${id}"]`).click();
  await expect(page.getByRole("tab")).toHaveText(["Thread", "Notes"]);
  await expect(page.getByText("Margins, please")).toBeVisible();
  await tab(page, "Notes").click();
  await expect(notes(page)).toHaveText("Think first");
});

test("while T3 Code lists no run at all, the lead thread of a spec is still read in the pane", async ({ page, choreo }) => {
  addItem(choreo.db, "first", 1, { type: "assistant_message", text: "I started the run" });
  const listed = async () => (await (await fetch(`${choreo.url}/api/state`)).json()).specs.length;
  expect(await listed()).toBe(1);
  choreo.db.exec("delete from workflow_runs");
  await expect.poll(listed).toBe(0);
  await page.goto(`${choreo.url}/#/notebook-940?thread=first`);
  await expect(page.getByRole("dialog").getByText("I started the run")).toBeVisible();
  await expect(page).toHaveURL(/\?thread=first$/);
});
