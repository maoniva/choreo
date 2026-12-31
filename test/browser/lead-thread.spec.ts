import type { Page } from "@playwright/test";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addItem, expect, test } from "./stand-in.ts";

const box = (page: Page) => page.getByRole("textbox", { name: "Message to the agent" });
const sendButton = (page: Page) => page.getByRole("button", { name: "Send", exact: true });
const log = (page: Page) => page.getByRole("log");
const starts = (sent: string) => sent.split("thread\nstart\n").length - 1;
const open = async (page: Page, choreo: { url: string; store: { projects: any } }, title = "") => {
  const { id } = choreo.store.projects.add({ workspace: "notebook", title });
  await page.goto(`${choreo.url}/#/${id}`);
  return { id: id as string, now: () => choreo.store.projects.byId(id) as { leadThread: string | null; title: string } };
};

test("the first message starts an agent, and the thread then shows live with the next messages going into it", async ({ page, choreo }) => {
  const { now } = await open(page, choreo);
  await expect(page.getByText("Your first message starts an agent.")).toBeVisible();
  await box(page).fill("A margin for notes\n\nBeside the text");
  writeFileSync(join(choreo.root, "hold"), "");
  await sendButton(page).dblclick();
  await expect(log(page).getByText("Beside the text")).toBeVisible();
  await expect(log(page).getByText("Sending…")).toBeVisible();
  await expect(box(page)).toHaveValue("");
  await expect(page.getByRole("button", { name: "Delete the project" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A margin for notes");
  await box(page).fill("Too early");
  await expect(sendButton(page)).toBeDisabled();
  rmSync(join(choreo.root, "hold"));
  await expect(log(page).getByText("This thread was started in Choreo")).toBeVisible();
  await expect(log(page).getByText("Sending…")).toHaveCount(0);
  expect(starts(choreo.sent())).toBe(1);
  const thread = now().leadThread!;
  await expect(page.getByLabel("Open in T3 Code")).toHaveAttribute("href", `t3code://threads/env/${thread}`);
  addItem(choreo.db, thread, 2, { type: "assistant_message", text: "Which **margin**?" });
  await expect(log(page).getByText("Which margin?")).toBeVisible();
  await box(page).fill("The left one");
  await sendButton(page).click();
  await expect(box(page)).toHaveValue("");
  await expect.poll(choreo.sent).toContain(`thread\nsend\n--json\n${thread}\n-\nThe left one\n`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("when T3 Code refuses, the page says why and keeps the text, and it can be sent again", async ({ page, choreo }) => {
  const { now } = await open(page, choreo, "An idea");
  writeFileSync(join(choreo.root, "refuse"), "");
  await box(page).fill("Do it");
  await sendButton(page).click();
  await expect(log(page).getByText("Not delivered: T3 Code takes no work now.")).toBeVisible();
  await page.reload();
  await expect(log(page).getByText("Do it")).toBeVisible();
  expect(now().leadThread).toBeNull();
  rmSync(join(choreo.root, "refuse"));
  await page.getByRole("button", { name: "Send again" }).click();
  await expect(log(page).getByText("This thread was started in Choreo")).toBeVisible();
  await expect(page.getByText("Not delivered")).toHaveCount(0);
  expect(now().title).toBe("An idea");
});

for (const reaches of [true, false]) test(`a message whose connection was lost ${reaches ? "after" : "before"} it arrived starts one thread, also when sent again after a reload`, async ({ page, choreo }) => {
  const { now } = await open(page, choreo);
  await page.evaluate((arrives) => {
    const real = window.fetch;
    window.fetch = async (...asked) => {
      if (!String(asked[0]).endsWith("/api/project/message")) return real(...asked);
      if (arrives) await real(...asked);
      throw new TypeError("lost");
    };
  }, reaches);
  await box(page).fill("Do it");
  await sendButton(page).click();
  if (reaches) await expect.poll(() => now().leadThread).not.toBeNull();
  else {
    await expect(page.getByRole("alert")).toHaveText("Choreo is out of reach, so this may not have been sent.");
    await expect(box(page)).toHaveValue("Do it");
  }
  await page.reload();
  await expect(box(page)).toBeVisible();
  if (await box(page).inputValue() === "Do it") await sendButton(page).click(); // Else the page saw that it had arrived.
  await expect(log(page).getByText("This thread was started in Choreo")).toBeVisible();
  await expect(box(page)).toHaveValue("");
  expect(starts(choreo.sent())).toBe(1);
  expect(choreo.sent()).not.toContain("thread\nsend\n");
});

test("what is typed and not sent is still there after the page is left and loaded again", async ({ page, choreo }) => {
  const { id } = await open(page, choreo);
  await box(page).fill("Half a thought");
  await page.getByRole("tab", { name: "Notes" }).click();
  await page.goto(`${choreo.url}/#/notebook-940`);
  await expect(page.getByRole("textbox", { name: "Message to the orchestrator" })).toHaveValue("");
  await page.goto(`${choreo.url}/#/${id}`);
  await expect(box(page)).toHaveValue("Half a thought");
  await page.reload();
  await expect(box(page)).toHaveValue("Half a thought");
  expect(existsSync(join(choreo.root, "calls"))).toBe(false);
});

test("what is typed while an earlier message is still on its way to Choreo stays", async ({ page, choreo }) => {
  const { id, now } = await open(page, choreo);
  let answer = () => {};
  const held = new Promise<void>((done) => { answer = done; });
  await page.route("**/api/project/message", async (route) => { const response = await route.fetch(); await held; await route.fulfill({ response }); });
  await box(page).fill("First");
  await sendButton(page).click();
  await expect.poll(() => now().leadThread).not.toBeNull();
  await page.goto(`${choreo.url}/#/notebook-940`);
  await expect(page.getByRole("textbox", { name: "Message to the orchestrator" })).toBeVisible();
  await page.goto(`${choreo.url}/#/${id}`);
  await box(page).fill("My next long thought");
  const heard = page.waitForResponse("**/api/project/message");
  answer();
  await (await heard).finished();
  await page.waitForTimeout(300); // Nothing shows that the page has dealt with it.
  await expect(box(page)).toHaveValue("My next long thought");
  await page.reload();
  await expect(box(page)).toHaveValue("My next long thought");
});

test("a message that turns out to have arrived is not left in the box where only a space was added to it", async ({ page, choreo }) => {
  await open(page, choreo);
  writeFileSync(join(choreo.root, "refuse"), ""); // So that it stays above the box.
  const before = await (await page.request.get(`${choreo.url}/api/state`)).text();
  await page.route("**/api/state", (route) => route.fulfill({ body: before, contentType: "application/json" }));
  await page.evaluate(() => { const real = window.fetch; window.fetch = async (...asked) => { const answer = await real(...asked); if (String(asked[0]).endsWith("/api/project/message")) throw new TypeError("lost"); return answer; }; });
  await box(page).fill("Do it");
  await sendButton(page).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await box(page).fill("Do it \n");
  await page.unroute("**/api/state");
  await expect(log(page).getByText("Do it")).toBeVisible();
  await expect(box(page)).toHaveValue("");
});

test("why a message did not reach Choreo still shows after the page is loaded again, until the text changes", async ({ page, choreo }) => {
  await open(page, choreo);
  await page.evaluate(() => { const real = window.fetch; window.fetch = async (...asked) => { if (String(asked[0]).endsWith("/api/project/message")) throw new TypeError("lost"); return real(...asked); }; });
  await box(page).fill("Do it");
  await sendButton(page).click();
  const why = page.getByRole("alert").filter({ hasText: "Choreo is out of reach, so this may not have been sent." });
  await expect(why).toBeVisible();
  await page.reload();
  await expect(why).toBeVisible();
  await box(page).fill("Do it now");
  await expect(why).toHaveCount(0);
});

test("a thread that is not a project's own stays without a place to write, and links to T3 Code", async ({ page, choreo }) => {
  addItem(choreo.db, "agent-1", 1, { type: "assistant_message", text: "Only to be read" });
  await page.goto(`${choreo.url}/#/notebook-940?thread=agent-1`);
  const pane = page.getByRole("dialog");
  await expect(pane.getByText("Only to be read")).toBeVisible();
  await expect(pane.getByRole("textbox")).toHaveCount(0);
  await expect(pane.getByLabel("Open in T3 Code")).toBeVisible();
});
