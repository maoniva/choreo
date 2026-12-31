// PROTOTYPE, throwaway (issue #73). Pictures of every variant, on a phone and a wide screen, light and dark. The prototype has to run.
// node test/browser/prototype-shots.ts <folder>
import { chromium, webkit } from "@playwright/test";
import { join } from "node:path";
const folder = process.argv[2]!, base = "http://127.0.0.1:4754/";
const chrome = await chromium.launch(), safari = await webkit.launch();
const wrong: string[] = [];
// A phone and a wide screen, light and dark, all four at once.
await Promise.all(["light", "dark"].flatMap((theme) => (["wide", "phone"] as const).map(async (size) => {
  const page = await (size === "wide" ? await chrome.newContext({ viewport: { width: 1440, height: 900 } })
    : await safari.newContext({ viewport: { width: 393, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  let isTaking = false; // A picture puts in a style of its own, which the page's policy refuses.
  page.on("pageerror", (error) => wrong.push(error.message));
  page.on("console", (line) => { if (line.type() === "error" && !isTaking) wrong.push(line.text()); });
  const open = async (list: string, bar: string) => { await page.goto(`${base}?list=${list}&bar=${bar}&theme=${theme}#/notebook-940/tickets`); await page.waitForSelector("[data-prototype]"); await page.waitForTimeout(700); };
  const take = async (name: string) => { isTaking = true; await page.screenshot({ path: join(folder, `${name}-${theme}.png`) }); await page.waitForTimeout(50); isTaking = false; };
  for (const list of ["a", "b", "c", "d"]) {
    await open(list, "a");
    if (size === "phone") { await page.getByRole("button", { name: "All projects" }).click(); await page.waitForTimeout(700); }
    else if (list === "d") { await page.getByRole("button", { name: "What needs you first" }).click(); await page.waitForTimeout(400); }
    await take(`list-${list}-${size}`);
  }
  for (const bar of ["a", "b", "c"]) {
    await open("a", bar);
    await take(`bar-${bar}-${size}`);
    if (size === "phone") { await page.evaluate(() => scrollTo(0, 420)); await page.waitForTimeout(500); await take(`bar-${bar}-scrolled`); }
    if (bar === "c") { await page.getByRole("button", { name: "Progress" }).click(); await page.waitForTimeout(400); await take(`bar-c-${size}-open`); }
  }
})));
await chrome.close(); await safari.close();
console.log(wrong.length === 0 ? "No errors in the page." : [...new Set(wrong)].join("\n"));
