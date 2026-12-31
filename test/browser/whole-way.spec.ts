// The whole way of a project, from an idea to a run, with nothing but the keyboard.
import type { Locator, Page } from "@playwright/test";
import { addItem, addQuestion, addRun, expect, overflow, test } from "./stand-in.ts";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const notes = (page: Page) => page.getByRole("textbox", { name: "Notes" });
const box = (page: Page) => page.getByRole("textbox", { name: "Message to the agent" });
const MAX_TABS = 60;
// Goes there with Tab, as far as the browser does: Safari's leaves out all but fields, unless its owner says otherwise.
const reach = async (page: Page, to: Locator) => {
  await expect(to).toBeVisible();
  if (page.context().browser()!.browserType().name() === "webkit") return to.focus();
  const isThere = () => to.evaluate((element) => element === document.activeElement);
  for (let at = 0; at < MAX_TABS && !(await isThere()); at += 1) await page.keyboard.press("Tab");
  await expect(to).toBeFocused();
};
const press = async (page: Page, to: Locator, key = "Enter") => { await reach(page, to); await page.keyboard.press(key); };
const toTab = async (page: Page, from: string, key: "ArrowLeft" | "ArrowRight", to: string) => {
  await press(page, tab(page, from), key);
  if ((await tab(page, to).getAttribute("aria-selected")) !== "true") await page.keyboard.press("Enter");
  await expect(tab(page, to)).toHaveAttribute("aria-selected", "true");
};

test("from an idea to a run with the keyboard: notes, the first message, a question, a stop, done, and the run", async ({ page, choreo }) => {
  test.slow();
  const { store, db } = choreo;
  await page.goto(`${choreo.url}/#/notebook-940`);
  await expect(tab(page, "Tickets")).toBeVisible();
  if (isPhone(page)) await press(page, button(page, "All projects"));
  await press(page, button(page, "New project"));
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("N");
  await expect(page.getByRole("menuitem", { name: "Notebook" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText("New project");
  const { id } = store.projects.all().find((each) => each.spec === null)!;

  await toTab(page, "Thread", "ArrowRight", "Notes");
  await reach(page, notes(page));
  await page.keyboard.type("## Margins");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Beside the text");
  await expect.poll(() => store.projects.notes(id)?.text).toBe("## Margins\n\nBeside the text");

  await toTab(page, "Notes", "ArrowLeft", "Thread");
  await reach(page, box(page));
  await page.keyboard.type("/grill-with-docs Margins for notes");
  await page.keyboard.press("Control+Enter");
  await expect(heading(page)).toHaveText("/grill-with-docs Margins for notes");
  await expect.poll(() => store.projects.byId(id)!.leadThread).not.toBeNull();
  expect(choreo.sent()).toContain("-\n/grill-with-docs Margins for notes\n"); // The command comes first, or it is none.
  const thread = store.projects.byId(id)!.leadThread!;

  addRun(db, thread, "turn", "running");
  addQuestion(db, thread, "q", 2, [{ id: "side", header: "Margin", question: "Which side is it on?", options: [{ label: "Left", description: "As in books" }, { label: "Right", description: "By the thumb" }] }], { run: "turn" });
  const card = page.getByRole("form", { name: "The agent's question" });
  await press(page, card.getByRole("radio", { name: "Left" }), "Space");
  await press(page, card.getByRole("button", { name: "Send answer" }));
  await expect(card).toHaveCount(0);
  expect(choreo.asked.map((each) => each.type)).toEqual(["runtime-request.respond"]);

  addItem(db, thread, 3, { type: "assistant_message", runId: "turn", text: "On the left, then" });
  await expect(page.getByText("On the left, then")).toBeVisible();
  await press(page, button(page, "Stop the agent"));
  await expect(button(page, "Stop the agent")).toHaveCount(0);

  await press(page, button(page, "Change the title"));
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Margins");
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText("Margins");
  await press(page, button(page, "Mark as done"));
  await expect(page.getByText("Notebook · Done")).toBeVisible();

  db.prepare("insert into workflow_runs values ('run-960', 'implement-spec', 'x', 'waiting', null, ?, null, null, null, ?, null)").run(JSON.stringify({ spec: 960, branch: "margins", notify: thread }), new Date().toISOString());
  await expect(page).toHaveURL(/#\/notebook-960$/);
  await expect(page.getByRole("tab")).toHaveText([/^Chat/, "Tickets", "Timeline", "Artifacts", "Thread", "Notes"]);
  await expect(tab(page, "Chat")).toHaveAttribute("aria-selected", "true");
  await expect(heading(page)).toHaveText("Margins");
  await toTab(page, "Chat", "ArrowLeft", "Notes");
  await expect(notes(page).getByRole("heading", { name: "Margins" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("a long title, a very long thread and very long notes stay within the screen, and the thread opens at its end", async ({ page, choreo }) => {
  const { store, db } = choreo;
  const title = `${"Margins beside the text of every note ".repeat(3)}${"x".repeat(80)}`.slice(0, 200);
  const { id } = store.projects.add({ workspace: "notebook", title, leadThread: "first" });
  db.exec("begin"); // One by one they take seconds.
  for (let at = 1; at <= 600; at += 1) addItem(db, "first", at, { type: at % 2 ? "user_message" : "assistant_message", text: `Message ${at}. ${"It goes on. ".repeat(at % 9)}${at % 50 ? "" : "y".repeat(300)}`, inputIntent: "turn_start" });
  db.exec("commit");
  store.projects.saveNotes(id, Array.from({ length: 800 }, (_, at) => (at % 40 ? `Line ${at} ${"z".repeat(at % 7 ? 5 : 200)}` : `## Part ${at / 40}`)).join("\n\n"), 0);
  await page.goto(`${choreo.url}/#/${id}`);
  await expect(page.getByText("Message 600.")).toBeInViewport();
  await expect(box(page)).toBeInViewport();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await tab(page, "Notes").click();
  await expect(notes(page).getByText("Line 799")).toBeAttached();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  if (isPhone(page)) await button(page, "All projects").click();
  await expect(page.locator("[data-slot=sidebar-content]").getByRole("link", { name: /^Margins beside/ })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
