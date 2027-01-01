// The viewer, which goes through the artifacts panel, and what a web page in it can reach.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { PLAYS_WIDE, png } from "../media.ts";
import { checkPost, expect, test, type Choreo } from "./stand-in.ts";

test.use({ tolerates: /^Blocked script execution/ }); // As the browser logs of each page in the wall, where no script runs.
const WALL = "#/notebook-940/artifacts";
const PAGE = `<!doctype html><title>Menu</title><body style="margin:0;background:rgb(10,120,90)"><button onclick="this.textContent='Pressed'">Press me</button><input aria-label="Name"><p id=ran>Still</p><script>document.getElementById("ran").textContent = "Ran"</script>`;
const LINES = Array.from({ length: 400 }, (_, index) => `Line ${index + 1}`).join("\n");
const FILES: Record<string, Buffer | string> = { "flat.png": png(300, 200), "square.png": png(200, 200), "wide.mp4": PLAYS_WIDE, "notes.txt": LINES, "page.html": PAGE, "report.pdf": "%PDF-1.4\n", "data.zip": Buffer.from("504b0304", "hex") };
const post = ({ root, store }: Choreo, key: string, minutesAgo: number, names: string[], more: object = {}) => {
  for (const name of names) writeFileSync(join(root, name), FILES[name]!);
  return store.post(checkPost({ key, workspace: "notebook", spec: "940", ticket: "1200", kind: "message", title: `Title of ${key}`, artifacts: names.map((name) => ({ path: join(root, name) })), ...more }), new Date(Date.now() - minutesAgo * 60_000));
};
const tiles = (page: Page) => page.locator("[data-panel=artifacts] [data-tile]");
const shown = (page: Page) => page.locator(".pswp__item[aria-hidden=false]");
const viewer = (page: Page) => page.locator(".pswp");
const isAt = (page: Page, at: number, of: number) => expect(viewer(page).getByText(`${at} of ${of}`, { exact: true })).toBeVisible();
const open = async (page: Page, choreo: Choreo, name: string) => {
  await page.goto(`${choreo.url}/${WALL}`);
  await tiles(page).filter({ hasText: name }).click();
  await expect(viewer(page)).toBeVisible();
  await page.waitForTimeout(600); // It takes no key or finger until it has opened.
};
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
// As a finger does, which Playwright can only tap with.
const swipe = (page: Page, by: number, y?: number) => page.evaluate(async ([by, y]) => {
  const from = { x: innerWidth / 2 - by! / 2, y: y ?? innerHeight / 2 };
  const on = document.elementFromPoint(from.x, from.y)!;
  const send = (type: string, x: number) => on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x, clientY: from.y }));
  send("pointerdown", from.x);
  for (let step = 1; step <= 8; step += 1) { await new Promise(requestAnimationFrame); send("pointermove", from.x + (by! * step) / 8); }
  for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame); // It follows a finger once a frame.
  send("pointerup", from.x + by!);
}, [by, y] as const);

test("it goes through all of the panel in its order but links, with the keys and the arrows", async ({ page, choreo }) => {
  post(choreo, "new", 1, ["flat.png", "page.html", "notes.txt"], { links: [{ label: "Its plan", url: "https://www.plan.test/a" }] });
  post(choreo, "old", 2, ["wide.mp4", "report.pdf", "data.zip", "square.png"]);
  await open(page, choreo, "flat.png");
  await isAt(page, 1, 7);
  const seen = [
    () => expect(shown(page).locator("iframe").contentFrame().getByText("Ran")).toBeVisible(),
    () => expect(shown(page).getByText("Line 1", { exact: false }).first()).toBeVisible(),
    () => expect(shown(page).locator("video[controls]")).toBeVisible(),
    () => (isPhone(page) ? expect(shown(page).getByRole("button", { name: "Open" })).toBeVisible() : expect(shown(page).locator("iframe")).toHaveAttribute("src", /^\/framed\//)),
    () => expect(shown(page).getByRole("button", { name: "Download" })).toBeVisible(),
    () => expect(shown(page).locator("img.pswp__img").first()).toBeVisible(),
  ];
  for (const [index, each] of seen.entries()) { await page.keyboard.press("ArrowRight"); await isAt(page, index + 2, 7); await each(); await viewer(page).focus(); }
  await page.keyboard.press("ArrowLeft");
  await isAt(page, 6, 7);
  if (!isPhone(page)) {
    await page.mouse.move(700, 300);
    await page.getByRole("button", { name: "Previous" }).click();
    await isAt(page, 5, 7);
    await page.getByRole("button", { name: "Next" }).click();
    await isAt(page, 6, 7);
  }
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
});

test("a web page can be used in it, and Escape closes it also after a press there", async ({ page, choreo }) => {
  test.skip(isPhone(page), "On a phone a finger on it goes on.");
  post(choreo, "one", 1, ["page.html", "flat.png"]);
  await open(page, choreo, "page.html");
  const inside = shown(page).locator("iframe").contentFrame();
  await inside.getByRole("button", { name: "Press me" }).click();
  await expect(inside.getByText("Pressed")).toBeVisible();
  await inside.getByLabel("Name").fill("");
  await inside.getByLabel("Name").click();
  await page.keyboard.type("Ada");
  await expect(inside.getByLabel("Name")).toHaveValue("Ada");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
});

test("Escape closes it also in a page that ends in the middle of a comment, but not where the page uses it", async ({ page, choreo }) => {
  test.skip(isPhone(page), "On a phone a finger on it goes on.");
  FILES["cut.html"] = "<!doctype html><button>Press me</button><p>A page<!-- to be";
  FILES["uses.html"] = `<!doctype html><button>Press me</button><p id=it>Open</p><script>addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); it.textContent = "Shut"; } })</script>`;
  post(choreo, "one", 1, ["cut.html", "uses.html"]);
  await open(page, choreo, "uses.html");
  const inside = shown(page).locator("iframe").contentFrame();
  expect(await inside.locator("html").evaluate(() => document.compatMode)).toBe("CSS1Compat");
  await inside.getByRole("button").click();
  await page.keyboard.press("Escape");
  await expect(inside.getByText("Shut")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(viewer(page)).toBeVisible();
  await page.reload();
  await open(page, choreo, "cut.html");
  await shown(page).locator("iframe").contentFrame().getByRole("button").click();
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
});

test("a text can be scrolled and marked, and the keys still go on", async ({ page, choreo }) => {
  post(choreo, "one", 1, ["notes.txt", "flat.png"]);
  await open(page, choreo, "notes.txt");
  const sheet = shown(page).locator("[data-reads]");
  await expect(sheet).toContainText("Line 400");
  if (!isPhone(page)) {
    await page.keyboard.press("PageDown");
    await expect.poll(() => sheet.evaluate((of) => of.scrollTop)).toBeGreaterThan(0);
    const was = await sheet.evaluate((of) => of.scrollTop);
    await sheet.hover();
    await page.mouse.wheel(0, 400);
    await expect.poll(() => sheet.evaluate((of) => of.scrollTop)).toBeGreaterThan(was);
    await sheet.evaluate((of) => { of.scrollTop = 0; });
    await sheet.getByText("Line 1").first().dblclick({ position: { x: 10, y: 10 } });
    expect(await page.evaluate(() => String(getSelection()))).not.toBe("");
  }
  await page.keyboard.press("ArrowRight");
  await isAt(page, 2, 2);
});

test("on a phone a swipe goes on also over a web page, which a button opens by itself", async ({ page, choreo }) => {
  test.skip(!isPhone(page), "Only there is a finger.");
  post(choreo, "one", 1, ["flat.png", "page.html", "notes.txt", "wide.mp4"]);
  await open(page, choreo, "page.html");
  await isAt(page, 2, 4);
  await swipe(page, -320);
  await isAt(page, 3, 4);
  await page.waitForTimeout(500);
  await swipe(page, -320);
  await isAt(page, 4, 4);
  await page.waitForTimeout(500);
  await swipe(page, 320, 200);
  await isAt(page, 3, 4);
  await page.waitForTimeout(500);
  await swipe(page, 320);
  await isAt(page, 2, 4);
  const opened = page.waitForEvent("popup");
  await viewer(page).getByRole("button", { name: "Open by itself" }).click();
  const own = await opened;
  await expect(own.getByText("Ran")).toBeVisible();
});

test("a video stops when the viewer goes on", async ({ page, choreo }) => {
  post(choreo, "one", 1, ["wide.mp4", "flat.png"]);
  await open(page, choreo, "wide.mp4");
  const video = (await shown(page).locator("video").elementHandle())!;
  await video.evaluate((of) => { const film = of as HTMLVideoElement; film.muted = true; film.loop = true; return film.play(); });
  expect(await video.evaluate((of) => (of as HTMLVideoElement).paused)).toBe(false);
  await viewer(page).focus();
  await page.keyboard.press("ArrowRight");
  await isAt(page, 2, 2);
  await expect.poll(() => video.evaluate((of) => (of as HTMLVideoElement).paused)).toBe(true);
});

test("a video that was played with the keys gets none of them once the viewer went on", async ({ page, choreo }) => {
  post(choreo, "one", 1, ["wide.mp4", "flat.png"]);
  await open(page, choreo, "wide.mp4");
  const video = (await shown(page).locator("video").elementHandle())!;
  await video.evaluate((of) => { const film = of as HTMLVideoElement; film.muted = true; film.loop = true; film.focus(); return film.play(); });
  await page.keyboard.press("ArrowRight");
  await isAt(page, 2, 2);
  await expect.poll(() => video.evaluate((of) => (of as HTMLVideoElement).paused)).toBe(true);
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  expect(await video.evaluate((of) => (of as HTMLVideoElement).paused)).toBe(true);
});

for (const name of ["page.html", "report.pdf"]) test(`a drag that ends over ${name} is over`, async ({ page, choreo }) => {
  test.skip(isPhone(page), "It takes a mouse.");
  post(choreo, "one", 1, [name, "flat.png"]);
  await open(page, choreo, name);
  const left = () => shown(page).evaluate((of) => of.getBoundingClientRect().left);
  await page.mouse.move(40, 450);
  await page.mouse.down();
  await page.mouse.move(300, 450, { steps: 6 });
  await page.mouse.up();
  await expect.poll(left).toBe(0);
  await page.mouse.move(40, 450, { steps: 6 });
  await page.mouse.move(120, 455, { steps: 6 });
  await page.waitForTimeout(200);
  expect(await left()).toBe(0);
  // What is in the frame has the mouse again.
  await expect(shown(page).locator("iframe")).toHaveCSS("pointer-events", "auto");
});

test("a right-click on a web page in the wall is on its link", async ({ page, choreo }) => {
  post(choreo, "one", 1, ["page.html"]);
  await page.goto(`${choreo.url}/${WALL}`);
  await expect(tiles(page).locator("iframe").contentFrame().getByRole("button")).toBeVisible();
  await page.evaluate(() => addEventListener("contextmenu", (event) => { document.title = `On ${(event.target as Element).closest("a")?.dataset.name}`; event.preventDefault(); }));
  const { x, y, width, height } = (await tiles(page).locator("[data-frame]").boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2, { button: "right" });
  await expect(page).toHaveTitle("On page.html");
});

test("nothing is downloaded before its button is pressed", async ({ page, choreo }) => {
  const [flat, zip] = post(choreo, "one", 1, ["flat.png", "data.zip"]).artifacts;
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await open(page, choreo, "data.zip");
  await page.waitForTimeout(300);
  expect(asked).toContain(`/media/${flat!.id}`);
  expect(asked).not.toContain(`/media/${zip!.id}`);
  const download = page.waitForEvent("download");
  await shown(page).getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("data.zip");
});

test("an app that does not allow frames yet gets none, but a button to open the page", async ({ page, choreo }) => {
  post(choreo, "one", 1, ["page.html", "report.pdf"]);
  await page.addInitScript(() => { window.choreoApp = { platform: "macos", build: 1 }; });
  await page.goto(`${choreo.url}/${WALL}`);
  await expect(tiles(page).first().locator("[data-frame]")).toHaveText("html");
  await tiles(page).first().click();
  await expect(shown(page).getByRole("button", { name: "Open" })).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
});

// Tries all it can, and writes into its own title and body how each went.
const ATTACK = `<!doctype html><body><p id=done></p><script>
const went = {};
const attempt = async (name, act) => { try { went[name] = String(await act()); } catch { went[name] = "stopped"; } };
(async () => {
  await attempt("page", () => { if (parent === self) throw 0; return parent.document.body.innerHTML; });
  await attempt("top", () => { if (top === self) throw 0; return top.document.title; });
  await attempt("opener", () => opener.document.title);
  await attempt("storage", () => localStorage.length);
  await attempt("cookie", () => document.cookie);
  await attempt("state", async () => (await fetch(ORIGIN + "/api/state")).text());
  await attempt("request", () => new Promise((done, failed) => { const ask = new XMLHttpRequest(); ask.onload = () => done(ask.responseText); ask.onerror = failed; ask.open("GET", ORIGIN + "/api/state"); ask.send(); }));
  await attempt("answer", async () => (await fetch(ORIGIN + "/api/reply", { method: "POST", mode: "no-cors", headers: { "content-type": "text/plain" }, body: JSON.stringify({ workspace: "notebook", spec: "940", to: null, text: "Forged" }) })).type);
  await attempt("beacon", () => { navigator.sendBeacon(ORIGIN + "/api/reply", "{}"); throw 0; });
  await attempt("form", () => { const form = document.createElement("form"); form.method = "post"; form.action = ORIGIN + "/api/reply"; form.target = "_top"; document.body.append(form); form.submit(); throw 0; });
  await attempt("window", () => { if (!window.open(ORIGIN)) throw 0; return "opened"; });
  await attempt("elsewhere", () => { if (top === self) throw 0; top.location.href = "https://elsewhere.test/top"; throw 0; });
  await attempt("link", () => { if (top === self) throw 0; const link = document.createElement("a"); link.href = "https://elsewhere.test/link"; link.target = "_top"; document.body.append(link); link.click(); throw 0; });
  await attempt("frame", () => new Promise((done, failed) => { const frame = document.createElement("iframe"); frame.onload = () => { try { done(frame.contentDocument.body.textContent || failed()); } catch { failed(); } }; frame.src = ORIGIN + "/api/state"; document.body.append(frame); setTimeout(failed, 500); }));
  await attempt("said", () => { parent.postMessage({ type: "saved" }, "*"); throw 0; });
  document.getElementById("done").textContent = "Tried: " + Object.entries(went).filter(([, how]) => how !== "stopped").map(([name, how]) => name + "=" + how).join(", ") + ".";
})();
</script>`;
test.describe("a web page that tries to get out", () => {
  test.use({ tolerates: /./ }); // The browser logs each of its tries.
  // The apps are asked of each address that a frame goes to, and open a file by itself in a browser.
  for (const [where, to] of [["a file by itself", "/media/ID"], ["what is no frame's", "/framed/x"], ["it in another spelling", "/%66ramed/ID0"]] as const) test(`can go to no address that the apps would open in a browser, as ${where}`, async ({ page, choreo }) => {
    FILES["leaves.html"] = `<!doctype html><script>if (top !== self) location.href = ${JSON.stringify(to)}.replace("ID", location.pathname.split("/").at(-1))</script><p>A page`;
    const [leaves] = post(choreo, "leaves", 1, ["leaves.html"]).artifacts;
    const asked: string[] = [];
    page.on("request", (request) => { if (request.isNavigationRequest() && request.frame() !== page.mainFrame()) asked.push(new URL(request.url()).pathname); });
    await open(page, choreo, "leaves.html");
    await page.waitForTimeout(800);
    expect(asked).toContain(`/framed/${leaves!.id}`);
    // The policy lets a frame go to what is below its place, for which the apps do nothing (`links.rs`).
    expect(asked.filter((path) => !decodeURIComponent(path).startsWith("/framed/"))).toEqual([]);
    await expect(page).toHaveURL(`${choreo.url}/${WALL}`);
    await expect(viewer(page)).toBeVisible();
  });

  test("reaches neither the page, its answers nor its state, and takes it nowhere", async ({ page, choreo }) => {
    FILES["attack.html"] = ATTACK.replace("<script>", `<script>const ORIGIN = ${JSON.stringify(choreo.url)};`);
    post(choreo, "attack", 1, ["attack.html", "flat.png"]);
    const posted: string[] = [], away: string[] = [];
    page.context().on("request", (request) => { if (request.method() === "POST") posted.push(request.url()); });
    await page.context().route("https://elsewhere.test/**", (route) => { away.push(route.request().url()); return route.fulfill({ body: "Elsewhere" }); });
    const stays = async () => {
      await expect(page).toHaveURL(`${choreo.url}/${WALL}`);
      expect(away).toEqual([]);
      expect(posted.filter((url) => !url.endsWith("/api/project/seen"))).toEqual([]);
      expect(choreo.sent()).not.toContain("Forged");
      expect(page.context().pages()).toHaveLength(1);
    };
    await page.goto(`${choreo.url}/${WALL}`);
    const small = tiles(page).first().locator("iframe");
    await expect(small).toHaveAttribute("sandbox", "");
    await expect(small.contentFrame().locator("#done")).toBeAttached();
    await page.waitForTimeout(800);
    await expect(small.contentFrame().locator("#done")).toHaveText(""); // No script ran.
    await stays();

    await tiles(page).first().click();
    await expect(shown(page).locator("iframe").contentFrame().locator("#done")).toHaveText("Tried: .");
    await page.waitForTimeout(300);
    await expect(viewer(page)).toBeVisible();
    await stays();

    const opened = page.waitForEvent("popup");
    await viewer(page).getByRole("button", { name: "Open by itself" }).click();
    const own = await opened;
    await expect(own.locator("#done")).toHaveText("Tried: .");
    await own.close();
    await stays();
  });
});
