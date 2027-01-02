import { join } from "node:path";
import { rmSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { addItem, checkPost, expect, overflow, PIXEL, test } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const ask = { key: "q1", workspace: "notebook", spec: "940", ticket: "1200", run: "ticket", kind: "question", title: "Above or below?",
  options: [{ label: "Above" }, { label: "Below" }], recommendation: "Above", why: "A finger covers what is below" };

test("the sidebar leads to a run, and each of its tabs shows something", async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/`);
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await page.getByRole("link", { name: /940/ }).first().click();
  await expect(page).toHaveURL(/#\/notebook-940/);
  await expect(page.locator("header").getByText(/^Notebook \/ #940/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message to the orchestrator" })).toBeVisible();
  await tab(page, "Tickets").click();
  await expect(page.getByText("The iPhone's menus once more").first()).toBeVisible();
  await tab(page, "Timeline").click();
  await expect(page.getByText("Run started").first()).toBeVisible();
  await tab(page, "Artifacts").click();
  await expect(tab(page, "Artifacts")).toHaveAttribute("aria-selected", "true");
});

test("while T3 Code is away, the sidebar has the projects from their own rows", async ({ page, choreo }) => {
  rmSync(join(choreo.root, "t3/statev2.sqlite"));
  await page.request.get(`${choreo.url}/api/state`); // The server has done its first read of the runs, which have none of these.
  const row = { workspace: "notebook", leadThread: "first", startedAt: "2026-12-29T01:00:00.000Z", isTitleSure: true, isDoneSure: true };
  choreo.store.projects.learn([{ ...row, spec: "938", title: "Went on before", doneAt: null, ended: null }, { ...row, spec: "937", title: "Was over before", doneAt: "2026-12-29T03:00:00.000Z", ended: "done" }]);
  choreo.store.projects.add({ workspace: "notebook", title: "Without a spec" });
  await page.goto(`${choreo.url}/`);
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(page.getByRole("link", { name: /Went on before.*#938 · State not known/ })).toBeVisible();
  await page.getByRole("button", { name: /^Done/ }).click();
  await expect(page.getByRole("link", { name: /Was over before.*#937 · Done/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Without a spec/ })).toBeVisible();
  await page.getByRole("link", { name: /Went on before/ }).click();
  await expect(page).toHaveURL(/#\/notebook-938/);
  await expect(page.locator("header").getByText(/^Notebook \/ #938 · State not known/)).toBeVisible();
});

test("a reload that cuts off what the page reads is no error", async ({ page, choreo }) => {
  await page.goto(choreo.url);
  for (let again = 0; again < 8; again += 1) await page.reload();
});

test("nothing is wider than the screen", async ({ page, choreo }) => {
  choreo.store.post(checkPost({ key: "long", workspace: "notebook", spec: "940", kind: "message", title: "A".repeat(300), text: `\`${"b".repeat(400)}\`` }));
  for (const each of ["", "/tickets", "/timeline", "/artifacts"]) {
    await page.goto(`${choreo.url}/${SPEC}${each}`);
    await expect(page.getByRole("tab").first()).toBeVisible();
    expect(await overflow(page), each).toBeLessThanOrEqual(0);
  }
});

test("a message goes to the orchestrator and stays in the chat", async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/${SPEC}`);
  const box = page.getByRole("textbox", { name: "Message to the orchestrator" });
  await box.fill("How long still?");
  await box.locator("xpath=ancestor::form").getByRole("button").last().click();
  await expect(box).toHaveValue("");
  await expect(page.getByRole("log").getByText("How long still?")).toBeVisible();
  await expect.poll(choreo.sent).toContain("They say: How long still?");
});

test("what a restart left on its way may have arrived, and is sent again when asked", async ({ page, choreo }) => {
  choreo.store.reply({ to: null, workspace: "notebook", spec: "940", text: "Did you get this?" });
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByText("This may have arrived: Choreo stopped before T3 Code had answered.")).toBeVisible();
  expect(choreo.sent()).toBe("");
  await page.getByRole("button", { name: "Send again" }).click();
  await expect.poll(choreo.sent).toContain("They say: Did you get this?");
  await expect(page.getByText("This may have arrived")).toBeHidden();
});

test("in a set, an answer that may have arrived is told apart from one that did not and one on its way, and each goes again by itself", async ({ page, choreo }) => {
  const answered = { failed: "its thread is busy", unsure: "T3 Code did not answer in time" } as const;
  for (const key of ["failed", "unsure", "sent"] as const) {
    choreo.store.post(checkPost({ ...ask, key, from: "Grilling", title: `Which, ${key}?` }));
    choreo.store.answer({ workspace: "notebook", key }, () => ({ choice: "Below", reason: "", by: "page", delivery: key, at: new Date().toISOString(), thread: null, problem: key === "sent" ? "" : answered[key] }));
  }
  choreo.store.post(checkPost({ ...ask, key: "going", from: "Grilling", title: "Which, going?" }));
  const hold = join(choreo.root, "hold");
  writeFileSync(hold, "");
  expect((await page.request.post(`${choreo.url}/api/answer-posts`, { headers: { origin: choreo.url }, data: { answers: [{ post: "going", choice: "Below" }] } })).status()).toBe(200);
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByRole("status").filter({ hasText: "Sending…" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send again" })).toHaveCount(2);
  rmSync(hold);
  await expect(page.getByText("Sending…")).toBeHidden();
  const line = (text: string) => page.getByText(text).locator("..");
  await expect(line("This may have arrived: T3 Code did not answer in time.")).toBeVisible();
  await line("Not delivered: its thread is busy.").getByRole("button", { name: "Send again" }).click();
  await expect.poll(choreo.sent).toContain("Which, failed?");
  await expect(page.getByText("Not delivered")).toBeHidden();
  expect(choreo.sent()).not.toContain("Which, unsure?");
  await line("This may have arrived").getByRole("button", { name: "Send again" }).click();
  await expect.poll(choreo.sent).toContain("Which, unsure?");
});

test("a question is answered with one of its options", async ({ page, choreo }) => {
  choreo.store.post(checkPost(ask));
  await page.goto(`${choreo.url}/${SPEC}`);
  await page.getByRole("radio", { name: /Below/ }).click();
  await page.getByRole("button", { name: "Send answer" }).click();
  await expect.poll(choreo.sent).toContain("The owner chose: Below");
  expect(choreo.store.find({ workspace: "notebook", key: "q1" })!.answer!.choice).toBe("Below");
});

test("a browser that chose a workspace before shows all of them", async ({ page, choreo }) => {
  const add = choreo.db.prepare("insert into workflow_runs values (?, 'choreo-implement-spec', 'x', 'waiting', null, ?, null, null, null, '2026-12-30T10:00:00Z', null)");
  add.run("c", '{"spec":12,"branch":"spec-other","notify":"first"}');
  await page.addInitScript(() => localStorage.setItem("project", "Choreo"));
  await page.goto(`${choreo.url}/`);
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(page.getByRole("link", { name: /spec-other #12/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Workspace/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /940/ })).toBeVisible();
});

test("what was written for a question under its key alone is still there", async ({ page, choreo }) => {
  choreo.store.post(checkPost(ask));
  await page.addInitScript(() => localStorage.setItem("draft post q1", "Beside the word"));
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByText("Beside the word")).toBeVisible();
});

test("a ticket opens over the page with its description in a tab, and going back closes it", async ({ page, choreo }) => {
  await page.goto(`${choreo.url}/${SPEC}/tickets`);
  await page.getByRole("link", { name: /^ticket 1 The iPhone's menus once more/ }).click();
  await expect(page).toHaveURL(/tickets\/1200/);
  await page.getByRole("tab", { name: "Ticket", exact: true }).click();
  await expect(page.getByText("Do this first")).toBeVisible();
  await expect(page.getByLabel("Open in GitHub")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("Do this first")).toBeHidden();
});

test("an agent's thread is read in the page", async ({ page, choreo }) => {
  addItem(choreo.db, "agent-1", 1, { type: "assistant_message", text: "The menu now opens **above** the word" });
  addItem(choreo.db, "agent-1", 2, { type: "command_execution", input: "ls", output: "a long list", exitCode: 0 });
  await page.goto(`${choreo.url}/${SPEC}?thread=agent-1`);
  await expect(page.getByText("The menu now opens above the word")).toBeVisible();
  await expect(page.getByLabel("Open in T3 Code").first()).toBeVisible();
});

test("a posted picture is shown", async ({ page, choreo }) => {
  const file = join(choreo.root, "menu.png");
  writeFileSync(file, PIXEL);
  choreo.store.post(checkPost({ key: "pic", workspace: "notebook", spec: "940", kind: "message", title: "The new menu", artifacts: [{ path: file }] }));
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByText("The new menu")).toBeVisible();
  await expect.poll(() => page.locator("img[src^='/media/']").first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
});

test("it is dark where the system is", async ({ page, choreo }) => {
  const body = page.locator("body");
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByRole("tab").first()).toBeVisible();
  const background = () => body.evaluate((element) => getComputedStyle(element).backgroundColor);
  const light = await background();
  // An open page hears of the change a moment later, so these wait for it.
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(body).not.toHaveCSS("background-color", light);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(body).toHaveCSS("background-color", light);
  // One that opens in the dark is dark once its content shows, so this does not wait. A `goto` to the same address would
  // not load it again.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.getByRole("tab").first()).toBeVisible();
  expect(await background()).not.toBe(light);
});

test("when T3 Code can no longer be read, the run stays with its posts, and the mark in the header says why", async ({ page, choreo }) => {
  choreo.store.post(checkPost({ key: "m", workspace: "notebook", spec: "940", kind: "message", title: "Said before" }));
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByText("Said before")).toBeVisible();
  choreo.db.exec("alter table workflow_steps rename column kind to sort");
  await page.getByRole("button", { name: "Not up to date" }).click();
  await expect(page.getByText("T3 Code could not be read: no such column: kind. Runs may be old, missing or without their tickets.")).toBeVisible();
  await expect(page.getByText("Said before")).toHaveCount(1);
  choreo.db.exec("alter table workflow_steps rename column sort to kind");
  await expect(page.getByText("Up to date again")).toBeVisible({ timeout: 10_000 });
});

test("a past run whose steps cannot be read says so, though the list of runs can be", async ({ page, choreo }) => {
  choreo.db.exec("update workflow_runs set status = 'completed', ended_at = '2026-12-30T11:00:00.000Z'; alter table workflow_steps rename column kind to sort");
  await page.waitForTimeout(2100); // The server keeps what it read for two seconds.
  await page.goto(`${choreo.url}/${SPEC}`);
  await page.getByRole("button", { name: "Not up to date" }).click();
  await expect(page.getByText("T3 Code could not be read: no such column: kind. Runs may be old, missing or without their tickets.")).toBeVisible();
});

test("a project that is over counts what is new in the sidebar, and has its posts once it is open", async ({ page, choreo }) => {
  choreo.db.exec("update workflow_runs set status = 'completed', ended_at = '2026-12-30T11:00:00.000Z'");
  choreo.store.post(checkPost({ key: "m", workspace: "notebook", spec: "940", kind: "message", title: "It is done", links: [{ label: "The result", url: "https://result.test/" }] }));
  await page.addInitScript(() => localStorage.setItem("unread since", "2026-12-30T00:00:00.000Z"));
  await page.waitForTimeout(2100); // The server keeps what it read for two seconds.
  await page.goto(`${choreo.url}/`);
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(page.getByRole("button", { name: "Settings" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Done \(1\) 1 new$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Notebook 0 not done, 1 new$/ })).toBeVisible();
  await page.getByRole("button", { name: /^Done/ }).click();
  await page.getByRole("link", { name: /#940/ }).click();
  await expect(page.getByRole("log").getByText("It is done")).toBeVisible();
  // What is written there shows at once, and not only when the page next asks by itself.
  await page.getByRole("textbox", { name: "Message to the orchestrator" }).fill("Thanks");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("log").getByText("Thanks")).toBeVisible();
  await tab(page, "Artifacts").click();
  // Only there: the chat, which has the link too, can still be on the page for a moment.
  await expect(page.locator("[data-panel=artifacts]").getByRole("link", { name: /The result/ })).toBeVisible();
  if (isPhone(page)) await page.getByRole("button", { name: "All projects" }).click();
  await expect(page.getByRole("button", { name: /^Notebook 0 not done$/ })).toBeVisible();
  await expect(page.getByLabel("1 unread")).toHaveCount(0);
});

test("when what an open project that is over says can no longer be read, its posts stay and the mark in the header says so", async ({ page, choreo }) => {
  choreo.db.exec("update workflow_runs set status = 'completed', ended_at = '2026-12-30T11:00:00.000Z'");
  choreo.store.post(checkPost({ key: "m", workspace: "notebook", spec: "940", kind: "message", title: "It is done" }));
  await page.waitForTimeout(2100); // The server keeps what it read for two seconds.
  await page.clock.install();
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(page.getByText("It is done")).toBeVisible();
  // Before any read fails, since this can itself run one, which gets the time to end.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await page.waitForTimeout(300);
  // The state of all is still read. An answer that is no JSON fails without an error in the page's console, as an error's status would give.
  await page.route("**/api/state?spec=*", (route) => route.fulfill({ body: "not JSON" }));
  // A failure shows once it has lasted ten seconds, and the page reads every four. Its clock now stands still but for one read at a time, so
  // those that fail are 0, 4, 8 and 12 seconds after the first.
  const mark = page.getByRole("button", { name: "Not up to date" });
  const readOnce = async () => {
    const failed = page.waitForResponse(/api\/state\?spec=/);
    await page.clock.runFor(4000);
    await (await failed).finished();
  };
  for (const age of [0, 4, 8]) {
    await readOnce();
    await expect(page.getByRole("status")).toBeVisible(); // So far only the spinner says that a read failed.
    await page.waitForTimeout(300); // Nothing shows that a later one has, so the mark gets the time to come.
    await expect(mark, `after ${age} seconds`).toHaveCount(0);
  }
  await readOnce();
  await expect(mark).toBeVisible();
  await expect(page.getByText("It is done")).toBeVisible();
});
