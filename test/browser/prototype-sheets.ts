// PROTOTYPE, throwaway (issue #73). Puts the pictures of prototype-chosen.ts on sheets, light above dark.
// node test/browser/prototype-sheets.ts <folder of pictures> <folder of sheets>
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const [from, to] = process.argv.slice(2);
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1700, height: 800 } });
for (const [name, height, of] of [["chosen-list", 760, ["list-phone", "sticky-phone", "new-phone"]], ["chosen-bar", 760, ["top-phone", "scrolled-phone", "thread-phone"]], ["chosen-wide", 900, ["top-wide"]]] as const) {
  const row = (theme: string) => `<div style="display:flex;gap:12px;padding:6px">${of.map((each) => `<img height=${height} src="data:image/png;base64,${readFileSync(`${from}/${each}-${theme}.png`).toString("base64")}">`).join("")}</div>`;
  await page.setContent(`<body style="margin:0;background:#888;width:max-content">${row("light")}${row("dark")}`);
  await page.waitForTimeout(300);
  await page.locator("body").screenshot({ path: `${to}/${name}.png` });
}
await browser.close();
