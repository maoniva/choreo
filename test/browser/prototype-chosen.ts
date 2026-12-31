// PROTOTYPE, throwaway (issue #73). Pictures and checks of what the owner chose: list B and bar C. The prototype has to run.
// node test/browser/prototype-chosen.ts <folder>
import { chromium, webkit } from "@playwright/test";
import { join } from "node:path";
const folder = process.argv[2]!, base = "http://127.0.0.1:4754/";
const chrome = await chromium.launch(), safari = await webkit.launch();
const wrong: string[] = [];
await Promise.all(["light", "dark"].flatMap((theme) => (["wide", "phone"] as const).map(async (size) => {
  const page = await (size === "wide" ? await chrome.newContext({ viewport: { width: 1440, height: 900 } })
    : await safari.newContext({ viewport: { width: 393, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  page.setDefaultTimeout(8000);
  let isTaking = false;
  const say = (is: boolean, what: string) => { if (!is) wrong.push(`${size} ${theme}: ${what}`); };
  page.on("pageerror", (error) => wrong.push(error.message));
  page.on("console", (line) => { if (line.type() === "error" && !isTaking) wrong.push(line.text()); });
  const take = async (name: string) => { await page.waitForTimeout(500); isTaking = true; await page.screenshot({ path: join(folder, `${name}-${size}-${theme}.png`) }); await page.waitForTimeout(50); isTaking = false; };
  await page.goto(`${base}?theme=${theme}#/notebook-940/tickets`);
  await page.waitForSelector("[data-prototype]"); await page.waitForTimeout(700);
  say(await page.locator('header a[href^="t3code:"]').count() === 0, "the button to T3 is still in the header");
  say(await page.locator("h1 + div [data-stage]").count() > 0, "no counts below the title");
  const progress = (await page.getByRole("button", { name: "Progress" }).boundingBox())!, head = (await page.locator("header").first().boundingBox())!;
  say(head.x + head.width - progress.x - progress.width <= 16, `the bar leaves ${head.x + head.width - progress.x - progress.width} at the right`);
  await take("top");
  await page.getByRole("tab", { name: "Thread" }).click(); await page.waitForTimeout(500);
  say(await page.locator('[data-panel=thread] a[href^="t3code:"]').count() === 1, "no link to T3 Code in the Thread tab");
  await take("thread");
  await page.getByRole("tab", { name: "Tickets" }).click(); await page.waitForTimeout(500);
  if (size === "phone") {
    await page.evaluate(() => scrollTo(0, 420)); await take("scrolled");
    say(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page is wider than the screen");
    await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300);
    await page.getByRole("button", { name: "All projects" }).click(); await take("list");
  }
  const list = page.locator("[data-slot=sidebar-content]");
  say(await page.getByRole("button", { name: /^Workspace:/ }).count() === 0, "the workspace switcher is still there");
  const heads = list.locator("[data-slot=sidebar-group-label].sticky");
  const topOf = async (at: number) => Math.round((await heads.nth(at).boundingBox())!.y - (await list.boundingBox())!.y);
  await list.evaluate((own) => { own.scrollTop = 260; }); await page.waitForTimeout(200);
  say(await topOf(0) === 0, `the first heading is at ${await topOf(0)} once scrolled`);
  await take("sticky");
  await heads.nth(0).click(); await page.waitForTimeout(400);
  say(await topOf(0) >= 0, "a folded heading is scrolled away");
  await heads.nth(0).click();
  await list.evaluate((own) => { own.scrollTop = own.scrollHeight; }); await page.waitForTimeout(200);
  const add = page.getByRole("button", { name: "New project" });
  const last = (await list.locator("[data-slot=collapsible]").last().boundingBox())!, button = (await add.boundingBox())!;
  say(last.y + last.height <= button.y + 1, "the button lies over the last project");
  const meter = (await page.getByText("Room for the usage meter").boundingBox())!;
  say(Math.abs(meter.y + meter.height / 2 - button.y - button.height / 2) <= 1, "the button is not in line with the meter");
  say(await list.getByText(/^(Choreo|Ecos|Notebook) (#|·|AVH)/).count() === 0, "a project still says its workspace");
  await add.click(); await take("new");
  if (theme === "light") {
    const before = page.url();
    await page.getByRole("menuitem").first().click(); await page.waitForTimeout(1500);
    say(page.url() !== before, "a new project does not open");
  }
})));
await chrome.close(); await safari.close();
console.log(wrong.length === 0 ? "All as it should be, and no errors in the page." : [...new Set(wrong)].join("\n"));
