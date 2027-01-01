// Where the chat and the threads open, what the top part does as they are scrolled, and what floats over them.
import type { Page } from "@playwright/test";
import { addItem, checkPost, expect, group, test, type Choreo } from "./stand-in.ts";

const SPEC = "#/notebook-940";
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const top = (page: Page) => page.locator("[data-slot=page-head]");
// In a browser it goes behind the header, and in the app out of what scrolls below that.
const isAway = (page: Page) => expect.poll(async () => { const [head, header] = [(await top(page).boundingBox())!, (await page.locator("header").first().boundingBox())!]; return head.y + head.height <= header.y + header.height + 1; }).toBe(true);
const composer = (page: Page) => page.getByRole("textbox", { name: /^Message to the/ });
const asApp = (page: Page) => page.addInitScript(() => { window.choreoApp = { platform: "ios", build: 1, keyboard: true }; });
const WORDS = "Some words that go on. ".repeat(12);

const say = ({ store }: Choreo, count = 30, more: (at: number) => object = () => ({})) => {
  for (let at = 1; at <= count; at += 1) store.post(checkPost({ key: `m${at}`, workspace: "notebook", spec: "940", ticket: "1200", kind: "message", title: `Title ${at}.`, text: WORDS, ...more(at) }), new Date(Date.now() - (count + 5 - at) * 60_000));
};
const talk = ({ db }: Choreo, thread: string, count = 40) => {
  db.exec("begin"); // One by one they take long.
  for (let at = 1; at <= count; at += 1) addItem(db, thread, at, { type: at % 2 ? "user_message" : "assistant_message", text: `${thread} ${at}. ${WORDS}`, inputIntent: "turn_start" });
  db.exec("commit");
};

// What scrolls the chat or a thread, `of` which is in it.
const scrolls = (page: Page, of = "[role=log]:visible") => page.locator(of).first().evaluateHandle((from) => {
  for (let each = from.parentElement; each; each = each.parentElement) if (/auto|scroll/.test(getComputedStyle(each).overflowY) && each !== document.body && each !== document.documentElement) return each;
  return document.documentElement;
});
const left = async (page: Page, of?: string) => (await scrolls(page, of)).evaluate((all) => Math.round(all.scrollHeight - all.scrollTop - (all === document.documentElement ? innerHeight : all.clientHeight)));
const isAtNewest = (page: Page, of?: string) => expect.poll(async () => { const all = await scrolls(page, of); return (await all.evaluate((each) => each.scrollHeight > each.clientHeight + 500)) ? await left(page, of) : Infinity; }).toBeLessThanOrEqual(1);
// Text can be a fraction of a pixel high, which differs with the fonts of the machine, so what is left can be one more or less.
const isFromNewest = (page: Page, by: number, of?: string) => expect.poll(async () => Math.abs((await left(page, of)) - by)).toBeLessThanOrEqual(1);
const scrollBy = async (page: Page, by: number) => { await (await scrolls(page)).evaluate((all, by) => all.scrollBy({ top: by, behavior: "instant" }), by); };

test("the chat and the lead thread open at their newest: from a link, a tab, another project and after a reload", async ({ page, choreo }) => {
  say(choreo);
  talk(choreo, "first");
  talk(choreo, "agent-1");
  const { id } = choreo.store.projects.add({ workspace: "choreo", title: "An idea", leadThread: "agent-1" });
  await page.goto(`${choreo.url}/${SPEC}`);
  await isAtNewest(page);
  await tab(page, "Thread").click();
  await expect(page.getByText("first 40.")).toBeInViewport();
  await isAtNewest(page);
  await scrollBy(page, -1500);
  if (isPhone(page)) await isAway(page); // The row of tabs is in its place again.
  await tab(page, "Chat").click();
  await expect(page.getByText("Title 30.")).toBeInViewport();
  await scrollBy(page, -1500);
  await tab(page, "Thread").click();
  await isAtNewest(page);
  await tab(page, "Chat").click();
  await expect(page.getByText("Title 30.")).toBeInViewport();
  await isAtNewest(page);
  await scrollBy(page, -1500);
  await page.evaluate((to) => { location.hash = to; }, `#/${id}`);
  await expect(page.getByText("agent-1 40.")).toBeInViewport();
  await isAtNewest(page);
  await scrollBy(page, -1500);
  await page.reload();
  await expect(page.getByText("agent-1 40.")).toBeInViewport();
  await isAtNewest(page);
});

for (const where of ["the chat", "a thread's pane"]) test(`${where} stays at the newest while pictures load, also when a scroll is told of before the page hears that it grew`, async ({ page, choreo }) => {
  say(choreo);
  talk(choreo, "agent-1");
  await page.goto(`${choreo.url}/${SPEC}${where === "the chat" ? "" : "?thread=agent-1"}`);
  const of = where === "the chat" ? "[role=log]" : "[data-page] [data-pictures]";
  await isAtNewest(page, of);
  for (let more = 0; more < 3; more += 1) {
    // As a picture does that has loaded.
    await (await scrolls(page, of)).evaluate((all, of) => {
      const picture = document.createElement("div");
      picture.style.cssText = "height: 400px; flex: none";
      document.querySelector(of)!.append(picture);
      (all === document.documentElement ? document : all).dispatchEvent(new Event("scroll"));
    }, of);
    await isAtNewest(page, of);
  }
});

test("in the dock a tab opens at the newest, and one that was only covered is where it was", async ({ page, choreo }) => {
  test.skip(isPhone(page), "a phone has one row");
  say(choreo);
  talk(choreo, "first");
  await page.addInitScript((kept) => localStorage.setItem("layout", kept), JSON.stringify({ version: 1, root: { type: "split", id: "s", orientation: "horizontal", children: [group("left", "chat", "thread"), group("right", "tickets", "timeline", "artifacts", "notes")] } }));
  await page.goto(`${choreo.url}/${SPEC}`);
  await isAtNewest(page);
  await scrollBy(page, -1500);
  await isFromNewest(page, 1500);
  await tab(page, "Tickets").click();
  await page.keyboard.press("Backquote");
  await expect(page.locator("[data-scrolls][data-panel=chat]")).toBeHidden();
  await page.keyboard.press("Backquote");
  await expect(page.locator("[data-scrolls][data-panel=chat]")).toBeVisible();
  await isFromNewest(page, 1500, "[data-panel=chat] [role=log]");
  await tab(page, "Thread").click();
  await isAtNewest(page, "[data-panel=thread] [role=log]");
  await tab(page, "Chat").click();
  await isAtNewest(page, "[data-panel=chat] [role=log]");
});

test("what leads to one message still opens at it", async ({ page, choreo }) => {
  say(choreo, 30, (at) => (at === 5 ? { kind: "question", text: undefined, run: "ticket", recommendation: "Yes", why: "It is the usual way", options: [{ label: "Yes" }, { label: "No" }] } : {}));
  await page.goto(`${choreo.url}/${SPEC}`);
  await isAtNewest(page);
  await scrollBy(page, -800);
  await page.getByRole("button", { name: /open question/ }).click();
  const asked = page.getByText("Title 5.");
  await expect(asked).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(500); // As long as it takes to get there.
  const row = (await tab(page, "Chat").boundingBox())!;
  const at = (await asked.boundingBox())!;
  expect(at.y).toBeGreaterThanOrEqual(row.y + row.height);
  expect(at.y).toBeLessThan(row.y + row.height + 200);
});

for (const app of [false, true]) for (const where of ["the chat", "a project's thread"]) test(`scrolling ${where}${app ? " in the app" : ""} makes the top part small and moves nothing else, and it comes back with a press on the header and at the start`, async ({ page, choreo }) => {
  test.skip(!isPhone(page) && !app, "in the dock it stays");
  if (app) await asApp(page);
  say(choreo);
  talk(choreo, "first");
  const { id } = choreo.store.projects.add({ workspace: "choreo", title: "An idea", leadThread: "first" });
  await page.goto(`${choreo.url}/${where === "the chat" ? SPEC : `#/${id}`}`);
  const newest = page.getByText(where === "the chat" ? "Title 28." : "first 39.");
  await isAtNewest(page);
  await expect(newest).toBeAttached();
  await expect(top(page)).toBeInViewport({ ratio: 1 });
  const y = async () => (await newest.boundingBox())!.y;
  const before = await y();
  await scrollBy(page, -100);
  await isAway(page);
  expect(await y()).toBeCloseTo(before + 100, 0);
  await expect(tab(page, where === "the chat" ? "Chat" : "Thread")).toBeInViewport({ ratio: 0.9 });

  await scrollBy(page, -300);
  // On a wide screen the bar is in the middle, and a press on that opens the counts.
  if (isPhone(page)) await page.locator("header").first().click({ position: { x: page.viewportSize()!.width / 2, y: 24 } });
  else await page.getByTitle("Show the top part").click();
  await expect(top(page)).toBeInViewport({ ratio: 1 });
  expect(await y()).toBeCloseTo(before + 400, 0);
  await scrollBy(page, 50);
  await isAway(page);
  expect(await y()).toBeCloseTo(before + 350, 0);

  await scrollBy(page, -100_000);
  await expect(top(page)).toBeInViewport({ ratio: 1 });
});

test("what comes in at the foot leaves the top part as it is", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "in the dock it stays");
  say(choreo);
  await page.goto(`${choreo.url}/${SPEC}`);
  await isAtNewest(page);
  choreo.store.post(checkPost({ key: "new", workspace: "notebook", spec: "940", ticket: "1200", kind: "message", title: "Just in.", text: WORDS }));
  await expect(page.getByText("Just in.")).toBeInViewport();
  await isAtNewest(page);
  await expect(top(page)).toBeInViewport({ ratio: 1 });
});

for (const app of [false, true]) test(`the message box${app ? " in the app" : ""} is outside of what scrolls, and leaves room for the last message and what is below it`, async ({ page, choreo }) => {
  if (app) await asApp(page);
  say(choreo);
  await page.goto(`${choreo.url}/${SPEC}`);
  await isAtNewest(page);
  // What is in the page or a panel that scrolls bounces with it.
  const floats = () => composer(page).evaluate((own) => {
    for (let each: HTMLElement | null = own as HTMLElement; each; each = each.parentElement) {
      const { position } = getComputedStyle(each);
      if (position === "fixed") return true;
      if (position === "sticky") return false;
      if (position !== "absolute" || each.dataset.slot !== "chat-foot" && each.dataset.slot !== "foot-place") continue;
      const around = each.offsetParent!;
      return !/auto|scroll/.test(getComputedStyle(around).overflowY) && around.closest("[data-scrolls], [data-inner] [data-slot=page-scroll]") === null;
    }
    return false;
  });
  expect(await floats()).toBe(true);
  const last = page.locator('[data-said="message m30"]');
  const isClear = async () => {
    await isAtNewest(page);
    await expect.poll(async () => {
      const [time, reply, form] = [(await last.locator("time").boundingBox())!, (await last.getByRole("button", { name: "Reply" }).boundingBox())!, (await page.locator("form").filter({ has: composer(page) }).boundingBox())!];
      return Math.max(time.y + time.height, reply.y + reply.height) <= form.y && form.y + form.height <= page.viewportSize()!.height;
    }).toBe(true);
    // Only now: where the box still covers it, Playwright would scroll for it.
    if (!isPhone(page)) await last.getByText("Title 30.").hover();
    await expect(last.locator("[data-slot=said-foot]")).toHaveCSS("opacity", "1");
  };
  await isClear();
  await composer(page).fill("One\nTwo\nThree\nFour");
  await isClear();
  await last.getByRole("button", { name: "Reply" }).click();
  await expect(page.getByRole("button", { name: "Do not reply to this message" })).toBeVisible();
  await isClear();
});

test("on a phone the message box goes aside with the page", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "a wide screen has the list beside the page");
  say(choreo);
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(composer(page)).toBeInViewport();
  await page.getByRole("button", { name: "All projects" }).click();
  await expect(composer(page)).toBeHidden();
  await page.locator("[data-slot=sidebar-content]").getByRole("link").first().click();
  await expect(composer(page)).toBeInViewport({ ratio: 1 });
});

test("on a wide screen the page itself neither scrolls nor bounces", async ({ page, choreo }) => {
  test.skip(isPhone(page), "on a phone it scrolls as a whole");
  say(choreo);
  const { id } = choreo.store.projects.add({ workspace: "choreo", title: "An idea" });
  for (const address of [SPEC, `#/${id}`, "#/none-1"]) {
    await page.goto(`${choreo.url}/${address}`);
    await expect(page.locator("header").first()).toBeVisible();
    await expect(page.locator("html")).toHaveCSS("overflow-y", "hidden");
    await expect(page.locator("html")).toHaveCSS("overscroll-behavior-y", "none");
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  }
});

test("in the app the top part and the bands of stages are in the layer of what scrolls, over which its scrollbar is", async ({ page, choreo }) => {
  await asApp(page);
  await page.goto(`${choreo.url}/${SPEC}/tickets`);
  await expect(page.locator("[data-slot=page-scroll]")).toHaveCSS("isolation", "isolate");
});

// A finger that goes right from the middle of something.
const pullFrom = (page: Page, of: string) => page.locator(of).evaluate((own) => {
  const { x, y, width, height } = own.getBoundingClientRect();
  const say = (type: string, by: number) => own.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x + width * 0.2 + by, clientY: y + height / 2, bubbles: true }));
  say("pointerdown", 0);
  for (let by = 20; by <= 240; by += 20) say("pointermove", by);
  say("pointerup", 240);
});

test("in the app the field of a question stays in sight above the keyboard, with the chat at its newest", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "a phone's keyboard");
  await asApp(page);
  say(choreo, 30, (at) => (at === 29 ? { kind: "question", text: undefined, run: "ticket", recommendation: "Yes", why: "It is the usual way", options: [{ label: "Yes" }, { label: "No" }] } : {}));
  await page.goto(`${choreo.url}/${SPEC}`);
  await isAtNewest(page);
  const field = page.locator('[data-said="question m29"]').getByRole("textbox");
  await field.focus();
  await page.waitForTimeout(300);
  const before = (await field.boundingBox())!.y;
  const keyboard = async (height: number) => { await page.evaluate((height) => dispatchEvent(new CustomEvent("keyboard", { detail: { height, ms: 0 } })), height); await page.waitForTimeout(400); };
  await keyboard(336);
  const at = (await field.boundingBox())!;
  const row = (await tab(page, "Chat").boundingBox())!;
  expect(at.y).toBeGreaterThan(row.y + row.height);
  expect(at.y + at.height).toBeLessThanOrEqual(page.viewportSize()!.height - 336);
  await keyboard(0);
  expect(Math.abs((await field.boundingBox())!.y - before)).toBeLessThanOrEqual(1);
});

test("on a phone a swipe that starts on the message box goes back to the list too", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "only a phone has the list below the page");
  say(choreo);
  await page.goto(`${choreo.url}/${SPEC}`);
  await expect(composer(page)).toBeVisible();
  await expect(page.locator("[data-slot=foot-place]")).toHaveCSS("touch-action", "pan-y");
  await pullFrom(page, "[data-slot=chat-foot] form");
  await expect(page.getByRole("navigation", { name: "Projects" })).toBeVisible();
});

test("a wheel over the message box scrolls the chat, and what is written in the box where that is long", async ({ page, choreo }) => {
  test.skip(isPhone(page), "with a mouse only");
  say(choreo);
  await page.goto(`${choreo.url}/${SPEC}`);
  await isAtNewest(page);
  await composer(page).hover();
  await page.mouse.wheel(0, -400);
  await isFromNewest(page, 400);
  await page.mouse.wheel(0, 400);
  await isAtNewest(page);
  await composer(page).fill("Line\n".repeat(30));
  await composer(page).evaluate((own) => { own.scrollTop = own.scrollHeight; });
  await page.waitForTimeout(300);
  await composer(page).hover();
  await page.mouse.wheel(0, -100);
  await expect.poll(() => composer(page).evaluate((own) => own.scrollHeight - own.clientHeight - own.scrollTop)).toBeGreaterThan(50);
  expect(await left(page)).toBeLessThanOrEqual(1);
});

test("going to the thread by its address leaves the top part as it is", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "in the dock it stays");
  say(choreo);
  talk(choreo, "first");
  await page.goto(`${choreo.url}/${SPEC}`);
  await isAtNewest(page);
  const goes = async (to: string, last: string) => { await page.evaluate((to) => { location.hash = to; }, to); await expect(page.getByText(last)).toBeInViewport(); await isAtNewest(page); };
  await goes(`${SPEC}/thread`, "first 40.");
  await page.waitForTimeout(300);
  await expect(top(page)).toBeInViewport({ ratio: 1 });
  expect((await top(page).boundingBox())!.y).toBeGreaterThanOrEqual(47);
  await scrollBy(page, -500);
  await isAway(page);
  await goes(SPEC, "Title 30.");
  await isAway(page);
});

test("\"To the newest\" gets there and follows also while the thread grows, and a wheel stops it", async ({ page, choreo }) => {
  say(choreo);
  talk(choreo, "agent-1");
  await page.goto(`${choreo.url}/${SPEC}?thread=agent-1`);
  const of = "[data-page] [data-pictures]";
  await isAtNewest(page, of);
  const pane = await scrolls(page, of);
  const newest = page.getByRole("button", { name: "To the newest" });
  const up = async () => { await pane.evaluate((all) => all.scrollBy({ top: -1500, behavior: "instant" })); await expect(newest).toBeVisible(); };
  const grow = () => page.locator(of).evaluate((own) => { const more = document.createElement("div"); more.style.cssText = "height: 300px"; own.append(more); });
  await up();
  await newest.click();
  await page.waitForTimeout(150);
  await grow();
  await page.waitForTimeout(500);
  await isAtNewest(page, of);
  await grow();
  await isAtNewest(page, of);
  await expect(newest).toHaveCount(0);
  await up();
  // It grows in the very frame in which the glide arrives.
  await newest.evaluate((own) => new Promise<void>((done) => {
    const all = document.querySelector("[data-page] [data-scrolls]")!, to = all.scrollHeight - all.clientHeight, put = all.scrollTo;
    all.scrollTo = function (this: Element, ...how: any[]) {
      (put as any).apply(this, how);
      if (all.scrollTop < to - 1) return;
      all.scrollTo = put;
      const more = document.createElement("div");
      more.style.cssText = "height: 300px";
      document.querySelector("[data-page] [data-pictures]")!.append(more);
      done();
    } as any;
    (own as HTMLElement).click();
  }));
  await isAtNewest(page, of);
  await up();
  // In one go, as a finger that is put down on the way.
  await newest.evaluate((own) => new Promise<void>((done) => { (own as HTMLElement).click(); setTimeout(() => { document.querySelector("[data-page] [data-scrolls]")!.dispatchEvent(new Event("wheel")); done(); }, 60); }));
  const at = await left(page, of);
  expect(at).toBeGreaterThan(60);
  await page.waitForTimeout(500);
  await grow();
  await page.waitForTimeout(300);
  expect(Math.abs(await left(page, of) - at - 300)).toBeLessThanOrEqual(1);
});

test("after a press on the header, a press on the open tab goes to its start", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "in the dock it stays");
  await page.goto(`${choreo.url}/${SPEC}/timeline`);
  await expect(tab(page, "Timeline")).toBeVisible();
  await page.locator("[data-panel=timeline]").evaluate((own) => { const more = document.createElement("div"); more.style.cssText = "height: 3000px; flex: none"; own.append(more); });
  await page.evaluate(() => scrollTo({ top: 900, behavior: "instant" }));
  await isAway(page);
  await page.waitForTimeout(100);
  await page.locator("header").first().click({ position: { x: page.viewportSize()!.width / 2, y: 24 } });
  await expect.poll(async () => (await top(page).boundingBox())!.y).toBeGreaterThanOrEqual(47);
  await tab(page, "Timeline").click();
  const height = await top(page).evaluate((own) => (own as HTMLElement).offsetHeight);
  await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(height);
  await isAway(page);
});

test("what is opened while \"To the newest\" is on its way stays in its place", async ({ page, choreo }) => {
  talk(choreo, "agent-1");
  await page.goto(`${choreo.url}/${SPEC}?thread=agent-1`);
  const of = "[data-page] [data-pictures]";
  await isAtNewest(page, of);
  await (await scrolls(page, of)).evaluate((all) => all.scrollBy({ top: -1500, behavior: "instant" }));
  await page.getByRole("button", { name: "To the newest" }).evaluate((own) => new Promise<void>((done) => {
    (own as HTMLElement).click();
    setTimeout(() => {
      const opens = document.createElement("button");
      document.querySelector("[data-page] [data-pictures]")!.append(opens);
      opens.click();
      opens.style.cssText = "display: block; height: 600px";
      done();
    }, 100);
  }));
  await page.waitForTimeout(600);
  expect(await left(page, of)).toBeGreaterThan(590);
});

test("a press on the open chat gets to the newest also while it grows", async ({ page, choreo }) => {
  say(choreo);
  await page.goto(`${choreo.url}/${SPEC}`);
  await isAtNewest(page);
  await scrollBy(page, -1500);
  await isFromNewest(page, 1500);
  await tab(page, "Chat").evaluate((own) => new Promise<void>((done) => {
    (own as HTMLElement).click();
    setTimeout(() => {
      const more = document.createElement("div");
      more.style.cssText = "height: 300px; flex: none";
      document.querySelector("[role=log]")!.append(more);
      done();
    }, 120);
  }));
  await page.waitForTimeout(600);
  await isAtNewest(page);
});

test("a wheel that begins in a long draft does not run on into the chat", async ({ page, choreo }) => {
  test.skip(isPhone(page), "with a mouse only");
  say(choreo);
  await page.goto(`${choreo.url}/${SPEC}`);
  await composer(page).fill("Line\n".repeat(12));
  await isAtNewest(page);
  await composer(page).evaluate((own) => { own.scrollTop = own.scrollHeight; });
  await page.waitForTimeout(300);
  await composer(page).hover();
  // The events get times of their own, 10 ms apart, since a busy machine can leave more between two of them than one movement has.
  await page.evaluate(() => {
    let at = performance.now();
    addEventListener("wheel", (event) => { at += 10; Object.defineProperty(event, "timeStamp", { value: at }); }, { capture: true, passive: true });
    addEventListener("nextmovement", () => { at += 1000; });
  });
  for (let turn = 0; turn < 20; turn += 1) await page.mouse.wheel(0, -40);
  await expect.poll(() => composer(page).evaluate((own) => own.scrollTop)).toBe(0);
  await page.waitForTimeout(300);
  expect(await left(page)).toBeLessThanOrEqual(1);
  await page.evaluate(() => { dispatchEvent(new Event("nextmovement")); });
  await page.mouse.wheel(0, -40);
  await expect.poll(() => left(page)).toBeGreaterThan(30);
});
