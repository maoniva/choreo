// What the owner does with a lead thread's agent besides writing to it: answering its question, and stopping it.
import type { Page } from "@playwright/test";
import { AGAIN, addItem, addQuestion, addRun, addWaiting, expect, overflow, test } from "./stand-in.ts";

const box = (page: Page) => page.getByRole("textbox", { name: "Message to the agent" });
const card = (page: Page) => page.getByRole("form", { name: "The agent's question" });
const own = (page: Page) => card(page).getByRole("textbox", { name: "Your own words" });
const answer = (page: Page) => card(page).getByRole("button", { name: "Send answer" });
const stop = (page: Page) => page.getByRole("button", { name: "Stop the agent" });
const log = (page: Page) => page.getByRole("log");
const SIDE = { id: "side", header: "Margin", question: "Which side is the margin on?", options: [{ label: "Left", description: "As in books" }, { label: "Right", description: "By the thumb" }] };
const SHOWN = { id: "shown", header: "Shown", question: "Where does it show?", multiSelect: true, options: [{ label: "Phone", description: "On the go" }, { label: "Mac", description: "At the desk" }] };
const NAME = { id: "name", header: "Name", question: "What is it called?", options: [] };

const open = async (page: Page, { url, store, db }: { url: string; store: any; db: any }) => {
  const { id } = store.projects.add({ workspace: "notebook", title: "A margin", leadThread: "first" });
  addRun(db, "first", "run-1", "running");
  addItem(db, "first", 1, { type: "user_message", runId: "run-1", text: "A margin for notes", inputIntent: "turn_start" });
  await page.goto(`${url}/#/${id}`);
  await expect(log(page).getByText("A margin for notes")).toBeVisible();
  return id as string;
};
const LOST = "Choreo is out of reach, so this may not have been sent.";
const KEYBOARD = 336; // How high an iPhone's is.

test("an option answers the question, which takes the place of the composer until then", async ({ page, choreo }) => {
  await open(page, choreo);
  await box(page).fill("Typed before it asked");
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await expect(card(page).getByText("Which side is the margin on?")).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByText("It can only be given in T3 Code.")).toHaveCount(0);
  await expect(answer(page)).toBeDisabled();
  await card(page).getByText("By the thumb").click();
  await answer(page).click();
  await expect(box(page)).toHaveValue("Typed before it asked");
  expect(choreo.asked.map(({ commandId, ...each }) => each)).toEqual([{ type: "runtime-request.respond", threadId: "first", requestId: "q", answers: { side: "Right" } }]);
  await expect(page.getByText("was not sent")).toHaveCount(0);
  expect(choreo.sent()).not.toContain("thread\nsend\n");
});

test("own words answer it with the keyboard open, and are kept when the page is loaded again", async ({ page, choreo, isMobile }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [{ ...SIDE, options: Array.from({ length: 9 }, (_, at) => ({ label: `Way ${at}`, description: "With a line that says a little more about it" })) }], { run: "run-1" });
  await own(page).fill("Both, one for each hand");
  await page.reload();
  await expect(own(page)).toHaveValue("Both, one for each hand");
  await own(page).focus();
  // Safari's keyboard covers the page, which keeps its size, and is moved so that the field shows. All of the card has to fit above it.
  if (isMobile) expect((await card(page).boundingBox())!.height).toBeLessThanOrEqual(page.viewportSize()!.height - KEYBOARD);
  for (const each of [card(page).getByText("Which side is the margin on?"), own(page), answer(page)]) await expect(each).toBeInViewport({ ratio: 1 });
  await card(page).getByText("Way 8").scrollIntoViewIfNeeded();
  await expect(card(page).getByText("Way 8")).toBeInViewport();
  await expect(own(page)).toBeInViewport({ ratio: 1 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await answer(page).click();
  await expect(box(page)).toBeVisible();
  expect(choreo.asked[0].answers).toEqual({ side: "Both, one for each hand" });
});

test.describe("in the app", () => {
test("in the iPhone app the question moves up with the keyboard", async ({ page, choreo, isMobile }) => {
  test.skip(!isMobile);
  await page.addInitScript(() => { (window as any).choreoApp = { keyboard: true }; });
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await own(page).focus();
  await page.evaluate((height) => dispatchEvent(new CustomEvent("keyboard", { detail: { height, ms: 0 } })), KEYBOARD);
  const edge = page.viewportSize()!.height - KEYBOARD;
  await expect.poll(async () => { const { y, height } = (await card(page).boundingBox())!; return y >= 0 && y + height <= edge; }).toBe(true);
  await own(page).fill("Both");
  await answer(page).click();
  await expect(box(page)).toBeVisible();
  expect(choreo.asked[0].answers).toEqual({ side: "Both" });
});
});

test("a question with several parts is answered whole", async ({ page, choreo }) => {
  test.slow(); // It has many steps, and WebKit took up to 20 s for them on a busy machine.
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE, SHOWN, NAME], { run: "run-1" });
  await expect(card(page).getByText("1 of 3")).toBeVisible();
  await card(page).getByText("As in books").click();
  await card(page).getByRole("button", { name: "Next", exact: true }).click();
  await expect(card(page).getByText("Where does it show?")).toBeVisible();
  for (const each of ["Phone", "Mac"]) await card(page).getByRole("checkbox", { name: each }).check();
  await card(page).getByRole("button", { name: "Next", exact: true }).click();
  await card(page).getByRole("button", { name: "The part before" }).click();
  await expect(card(page).getByRole("checkbox", { name: "Mac" })).toBeChecked();
  await card(page).getByRole("button", { name: "The next part" }).click();
  await expect(card(page).getByText("What is it called?")).toBeVisible();
  await expect(answer(page)).toBeDisabled();
  await own(page).fill("Aside");
  await answer(page).click();
  await expect(box(page)).toBeVisible();
  expect(choreo.asked.map((each) => each.answers)).toEqual([{ side: "Left", shown: ["Phone", "Mac"], name: "Aside" }]);
});

test.describe("refused", () => {
test.use({ tolerates: /status of 409/ });
test("a question that was answered in T3 Code meanwhile says so, sends nothing and keeps the words", async ({ page, choreo }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await own(page).fill("Neither");
  const elsewhere = () => choreo.db.exec("update orchestration_v2_projection_runtime_requests set status = 'resolved'");
  // The page does not see it before the answer is sent.
  const stale = await (await page.request.get(`${choreo.url}/api/thread?thread=first`)).text();
  await page.route("**/api/thread?*", (route) => route.fulfill({ body: stale, contentType: "application/json" }));
  elsewhere();
  await answer(page).click();
  const why = page.getByText("This question was already answered, so this was not sent.");
  await expect(why).toBeVisible();
  await page.unroute("**/api/thread?*");
  await expect(box(page)).toHaveValue("Neither");
  await expect(why).toBeVisible();
  // And where the page saw it first.
  addQuestion(choreo.db, "first", "q2", 3, [SIDE], { run: "run-1" });
  await own(page).fill("Nor this");
  elsewhere();
  await expect(page.getByText("The question is no longer open, so your answer was not sent.")).toBeVisible();
  await expect(box(page)).toHaveValue("Neither\n\nNor this");
  expect(choreo.asked).toEqual([]);
});
});

test("the agent can be stopped while it works, the thread shows it, and the next message goes to it", async ({ page, choreo }) => {
  await open(page, choreo);
  await box(page).fill("Rather this");
  await stop(page).click();
  await expect(log(page).getByText("Stopped by user")).toBeVisible();
  await expect(stop(page)).toHaveCount(0);
  expect(choreo.asked.map(({ commandId, ...each }) => each)).toEqual([{ type: "run.interrupt", threadId: "first", runId: "run-1", holdQueue: true }]);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(choreo.sent).toContain("thread\nsend\n--json\nfirst\n-\nRather this\n");
});

test("a message that was refused since the agent asks something can be removed", async ({ page, choreo }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [], { kind: "command", run: "run-1" });
  await box(page).fill("Never mind");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page).getByText("Not delivered")).toBeVisible();
  await expect(log(page).getByText("It waits for an answer")).toBeVisible(); // It comes above the message and moves what is pressed.
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(log(page).getByText("Never mind")).toHaveCount(0);
  await page.reload();
  await expect(box(page)).toHaveValue("");
  await expect(log(page).getByText("Never mind")).toHaveCount(0);
  expect(choreo.sent()).not.toContain("Never mind");
});

test("a message that was still waiting when the agent was stopped shows as held back, and goes with the next one", async ({ page, choreo }) => {
  await open(page, choreo);
  addWaiting(choreo.db, "first", "run-2", "Also the footer", 2);
  await stop(page).click();
  await expect(log(page).getByText("Also the footer")).toBeVisible();
  const held = log(page).getByText("Held back. It goes with the next message.");
  await expect(held).toBeVisible();
  await box(page).fill("Go on");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(choreo.sent).toContain("-\nGo on\n");
  await expect(held).toHaveCount(0);
  await expect(log(page).getByText("Also the footer")).toBeVisible();
  expect(choreo.asked.map((each) => each.type)).toEqual(["run.interrupt", "queue.resume"]);
});

test("an answer that was on its way when the page was closed gives its words back once the question is gone", async ({ page, choreo }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await page.route("**/api/project/answer", () => {}); // Never answered.
  await own(page).fill("Neither");
  await answer(page).click();
  await expect(own(page)).not.toBeEditable();
  choreo.db.exec("update orchestration_v2_projection_runtime_requests set status = 'resolved'");
  const next = await page.context().newPage();
  const address = page.url();
  await page.close(); // As iOS does, without a word to the page.
  await next.goto(address);
  await expect(next.getByText("The question is no longer open, and your answer may not have arrived.")).toBeVisible();
  await expect(box(next)).toHaveValue("Neither");
});

// Holds back what the page hears of its first answer until the given function is called.
const hearsLate = async (page: Page) => {
  let hear = () => {};
  const slow = new Promise<void>((done) => { hear = done; });
  await page.route("**/api/project/answer", async (route) => { const response = await route.fetch(); await slow; await route.fulfill({ response }); }, { times: 1 });
  return hear;
};
const threadRead = (page: Page) => page.waitForResponse("**/api/thread?*");

test("the next question is answered while the answer to the one before has not been heard of", async ({ page, choreo }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  const hear = await hearsLate(page);
  await own(page).fill("Neither");
  await answer(page).click();
  await expect(box(page)).toBeVisible();
  addQuestion(choreo.db, "first", "q2", 3, [NAME], { run: "run-1" });
  await own(page).fill("Aside");
  await answer(page).click();
  await expect.poll(() => choreo.asked.map((each) => each.answers)).toEqual([{ side: "Neither" }, { name: "Aside" }]);
  hear();
  await expect(box(page)).toHaveValue("");
  await expect(page.getByText("no longer open")).toHaveCount(0);
});

// Holds back what the page hears of its thread, from its next read on, until the given function is called. `begun`: that read has its answer.
// `first`: what happens just before it. `times`: how many reads are held back, or all.
const holdsReads = async (page: Page, { first = () => {}, times }: { first?: () => void; times?: number } = {}) => {
  let release = () => {};
  let begin = () => {};
  const held = new Promise<void>((done) => { release = done; });
  const begun = new Promise<void>((done) => { begin = done; });
  await page.route("**/api/thread?*", async (route) => { first(); first = () => {}; const response = await route.fetch(AGAIN); begin(); await held; await route.fulfill({ response }).catch(() => {}); }, { times });
  return { begun, release };
};
const hide = (page: Page) => page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
const closeQuestion = (db: any) => db.exec("update orchestration_v2_projection_runtime_requests set status = 'resolved'");
const secondTab = async (page: Page) => {
  const next = await page.context().newPage();
  await next.goto(page.url());
  await expect(log(next).getByText("A margin for notes")).toBeVisible();
  return next;
};
const notSent = (page: Page) => page.getByText("The question is no longer open, so your answer was not sent.");

for (const behind of ["is in the background", "still waits for what it read before"]) test(`a question is answered while a second tab ${behind} and does not know of it`, async ({ page, choreo }) => {
  test.slow();
  await open(page, choreo);
  const second = await secondTab(page);
  let release = () => {};
  if (behind === "is in the background") await hide(second);
  else { const reads = await holdsReads(second); await reads.begun; release = reads.release; }
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await own(page).pressSequentially("Neither");
  release();
  await threadRead(page);
  await threadRead(page);
  await expect(own(page)).toHaveValue("Neither");
  await page.reload();
  await expect(own(page)).toHaveValue("Neither");
  await own(page).fill("");
  await card(page).getByText("By the thumb").click();
  if (behind === "is in the background") await expect(box(second)).toHaveValue("");
  await expect(second.getByText("no longer open")).toHaveCount(0);
  await answer(page).click();
  await expect(box(page)).toHaveValue("");
  expect(choreo.asked.map((each) => each.answers)).toEqual([{ side: "Right" }]);
});

for (const used of [true, false]) test(`the tab with the answer gives its words back once when another sees first that the question closed, its message box ${used ? "used" : "not used"} before`, async ({ page, choreo }) => {
  test.slow();
  await open(page, choreo);
  if (used) { await box(page).fill("Something"); await box(page).fill(""); }
  const second = await secondTab(page);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await own(page).fill("Neither");
  await expect(card(second)).toBeVisible();
  const reads = await holdsReads(page);
  await reads.begun;
  closeQuestion(choreo.db);
  await expect(box(second)).toBeVisible();
  await threadRead(second);
  await page.unroute("**/api/thread?*");
  reads.release();
  await expect(notSent(page)).toBeVisible();
  await expect(box(page)).toHaveValue("Neither");
});

test("words written in a tab that is gone come back in one that was open behind it", async ({ page, choreo }) => {
  await open(page, choreo);
  const second = await secondTab(page);
  await hide(second);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await own(page).fill("Neither");
  await page.close();
  closeQuestion(choreo.db);
  await second.evaluate(() => { Reflect.deleteProperty(document, "hidden"); document.dispatchEvent(new Event("visibilitychange")); });
  await expect(notSent(second)).toBeVisible();
  await expect(box(second)).toHaveValue("Neither");
});

test("words for a question that closed while no tab was open are given back when the project is opened again", async ({ page, choreo }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await own(page).fill("Neither");
  const context = page.context();
  const address = page.url();
  await page.close();
  closeQuestion(choreo.db);
  const next = await context.newPage();
  await next.goto(address);
  await expect(notSent(next)).toBeVisible();
  await expect(box(next)).toHaveValue("Neither");
});

test("what is typed just as the next question comes is given back, and not lost to that one", async ({ page, choreo }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await expect(card(page)).toBeVisible();
  const reads = await holdsReads(page, { first: () => {
    closeQuestion(choreo.db);
    addQuestion(choreo.db, "first", "q2", 3, [NAME], { run: "run-1" });
  } });
  await reads.begun;
  await own(page).fill("Neither");
  // No read after this one is heard of.
  await page.route("**/api/thread?*", () => {});
  reads.release();
  await expect(card(page).getByText("What is it called?")).toBeVisible();
  await expect(notSent(page)).toBeVisible();
});

// Loses the page's answer once the given function is called.
const losesAnswer = async (page: Page) => {
  await page.evaluate(() => {
    const real = window.fetch;
    const lost = new Promise<never>((_, fail) => { (window as any).loseAnswer = () => fail(new TypeError("lost")); });
    lost.catch(() => {}); // It can be lost before the page sends it.
    window.fetch = (...asked) => (String(asked[0]).endsWith("/api/project/answer") ? lost : real(...asked));
  });
  return () => page.evaluate(() => (window as any).loseAnswer());
};

for (const typed of ["before", "after"]) test(`an answer that fails once the next question shows gives its words back, that one being answered ${typed} it fails`, async ({ page, choreo }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await own(page).fill("Neither");
  const lose = await losesAnswer(page);
  await answer(page).click();
  await expect(own(page)).not.toBeEditable();
  closeQuestion(choreo.db);
  addQuestion(choreo.db, "first", "q2", 3, [NAME], { run: "run-1" });
  await expect(card(page).getByText("What is it called?")).toBeVisible();
  await page.route("**/api/thread?*", () => {}); // As slow as the connection that loses the answer.
  if (typed === "before") await own(page).fill("Ann");
  await lose();
  await expect(page.getByText(`${LOST} What you wrote is in the message box.`)).toBeVisible();
  if (typed === "after") await own(page).fill("Ann");
  await expect(own(page)).toHaveValue("Ann");
  await page.unroute("**/api/thread?*");
  await page.reload();
  await expect(own(page)).toHaveValue("Ann");
  closeQuestion(choreo.db);
  await expect(box(page)).toHaveValue("Neither\n\nAnn");
});

// Opens another project, and gives what comes back to this one.
const leaves = async (page: Page, { store }: { store: any }) => {
  const from = new URL(page.url()).hash;
  const { id } = store.projects.add({ workspace: "notebook", title: "Another" });
  const to = (hash: string) => page.evaluate((each) => { location.hash = each; }, hash);
  await to(`#/${id}`);
  await expect(page.getByText("Your first message starts an agent.")).toBeVisible();
  return () => to(from);
};

test("an answer sent again after leaving the project goes once, and does not come back", async ({ page, choreo }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  let arrive = () => {};
  const slow = new Promise<void>((done) => { arrive = done; });
  let sends = 0;
  await page.route("**/api/project/answer", async (route) => { sends += 1; await slow; await route.continue(); });
  await own(page).fill("Neither");
  await answer(page).click();
  const back = await leaves(page, choreo);
  await back();
  await answer(page).click();
  await expect(answer(page)).toBeDisabled();
  arrive();
  await expect(box(page)).toHaveValue("");
  await threadRead(page);
  await expect(page.getByText("so this was not sent")).toHaveCount(0);
  await expect(box(page)).toHaveValue("");
  expect(sends).toBe(1);
});

for (const { title, leftAgain, typedFirst } of [
  { title: "after the return, before the next one is answered", leftAgain: false, typedFirst: false },
  { title: "after the return, while the next one is answered", leftAgain: false, typedFirst: true },
  { title: "while the project is left again", leftAgain: true, typedFirst: true },
]) test(`an answer that fails ${title}, gives its words back`, async ({ page, choreo }) => {
  test.slow();
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await own(page).fill("Neither");
  const lose = await losesAnswer(page);
  await answer(page).click();
  const back = await leaves(page, choreo);
  closeQuestion(choreo.db);
  addQuestion(choreo.db, "first", "q2", 3, [NAME], { run: "run-1" });
  await back();
  await expect(card(page).getByText("What is it called?")).toBeVisible();
  if (typedFirst) await own(page).fill("Ann");
  if (leftAgain) {
    const again = await leaves(page, choreo);
    await lose();
    await again();
  } else {
    await page.route("**/api/thread?*", () => {}); // As slow as the connection that loses the answer.
    await lose();
  }
  await expect(page.getByText(`${LOST} What you wrote is in the message box.`)).toBeVisible();
  if (!typedFirst) await own(page).fill("Ann");
  await expect(own(page)).toHaveValue("Ann");
  await page.unroute("**/api/thread?*");
  await page.reload();
  await expect(own(page)).toHaveValue("Ann");
  closeQuestion(choreo.db);
  await expect(box(page)).toHaveValue("Neither\n\nAnn");
});

test("a late read of the page that was left does not clear the answer being typed", async ({ page, choreo }) => {
  test.slow();
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  const hear = await hearsLate(page);
  await own(page).fill("Neither");
  await answer(page).click();
  const back = await leaves(page, choreo);
  const reads = await holdsReads(page, { times: 1 });
  hear();
  await reads.begun;
  addQuestion(choreo.db, "first", "q2", 3, [NAME], { run: "run-1" });
  await back();
  await own(page).fill("Ann");
  reads.release();
  await threadRead(page);
  await threadRead(page);
  await expect(own(page)).toHaveValue("Ann");
  await expect(page.getByText("no longer open")).toHaveCount(0);
});

test("an edit in another tab does not hide why an answer did not arrive", async ({ page, choreo }) => {
  await open(page, choreo);
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-1" });
  await own(page).fill("Neither");
  const second = await secondTab(page);
  await expect(own(second)).toHaveValue("Neither");
  const lose = await losesAnswer(page);
  await answer(page).click();
  await own(second).fill("Something else");
  await lose();
  await expect(page.getByText(LOST)).toBeVisible();
  await expect(own(page)).toHaveValue("Neither");
});

test("a stop does not reach a run that began since, and can be pressed while the agent asks", async ({ page, choreo }) => {
  await open(page, choreo);
  const stale = await (await page.request.get(`${choreo.url}/api/thread?thread=first`)).text();
  await page.route("**/api/thread?*", (route) => route.fulfill({ body: stale, contentType: "application/json" }));
  choreo.db.exec("update orchestration_v2_projection_runs set status = 'completed'");
  addRun(choreo.db, "first", "run-2", "running", 2);
  const heard = page.waitForResponse("**/api/project/stop");
  await stop(page).click();
  expect((await heard).status()).toBe(200);
  expect(choreo.asked).toEqual([]);
  await page.unroute("**/api/thread?*");
  addQuestion(choreo.db, "first", "q", 2, [SIDE], { run: "run-2" });
  await expect(card(page)).toBeVisible();
  await stop(page).click();
  await expect(card(page)).toHaveCount(0);
  await expect(log(page).getByText("Stopped by user")).toBeVisible();
  expect(choreo.asked.map((each) => each.runId)).toEqual(["run-2"]);
});

test("why a stop did not get through shows, and what only T3 Code can answer still links there", async ({ page, choreo }) => {
  await open(page, choreo);
  await page.evaluate(() => { const real = window.fetch; window.fetch = async (...asked) => { if (String(asked[0]).endsWith("/api/project/stop")) throw new TypeError("lost"); return real(...asked); }; });
  await stop(page).click();
  await expect(page.getByText(LOST)).toBeVisible();
  await expect(stop(page)).toBeEnabled();
  addQuestion(choreo.db, "first", "approval", 2, [], { run: "run-1", kind: "command" });
  await expect(page.getByText("It can only be given in T3 Code.")).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
