import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import type { Locator, Page } from "@playwright/test";
import type { openStore } from "../../src/store.ts";
import { checkPost, expect, test } from "./stand-in.ts";

type Store = ReturnType<typeof openStore>;

const SPEC = "#/notebook-940";
const isTouch = (page: Page) => page.viewportSize()!.width < 768;
const row = (page: Page, key: string) => page.locator(`[role=log] > [data-said="message ${key}"]`);
const foot = (of: Locator) => of.locator("[data-slot=said-foot]");
const box = async (of: Locator) => (await of.boundingBox())!;
const start = Date.now() - 10 * 60_000;
const post = (store: Store, key: string, minute: number, more: object = {}) =>
  store.post(checkPost({ key, workspace: "notebook", spec: "940", ticket: "1200", kind: "message", title: `Title of ${key}`, ...more }), new Date(start + minute * 60_000));

const png = (width: number, height: number) => {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([70, 130, 180]))]);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(Array(height).fill(line)))), chunk("IEND", Buffer.alloc(0))]);
};

for (const [where, address] of [["the chat", SPEC], ["a ticket's details", `${SPEC}/tickets/1200`]] as const) {
  const canReply = address === SPEC;

  test(`in ${where} a time shows below its message when asked for, and nothing moves`, async ({ page, choreo }) => {
    for (const [index, key] of ["one", "two", "three"].entries()) post(choreo.store, key, index);
    await page.goto(`${choreo.url}/${address}`);
    const [one, two, three] = [row(page, "one"), row(page, "two"), row(page, "three")];
    await expect(three).toBeVisible();
    await expect(page.locator("[role=log] time")).toHaveCount(3); // One each, so none beside a message too.
    await expect(one.getByRole("button", { name: "Reply" })).toHaveCount(canReply ? 1 : 0);
    await three.scrollIntoViewIfNeeded();
    await expect(foot(one)).toHaveCSS("opacity", "0");
    // The newest has its time by touch, and with a mouse none has.
    await expect(foot(three)).toHaveCSS("opacity", isTouch(page) ? "1" : "0");
    // A sheet may still be sliding in.
    let before = { x: NaN, y: NaN, width: 0, height: 0 };
    await expect.poll(async () => { const was = before; before = await box(two); return was.x === before.x && was.y === before.y; }).toBe(true);
    const words = one.getByText("Title of one");
    if (isTouch(page)) await words.tap(); else await words.hover();
    await expect(foot(one)).toHaveCSS("opacity", "1");
    expect(await box(two)).toEqual(before);
    const [time, said] = [await box(foot(one)), await box(words)];
    expect(time.y).toBeGreaterThanOrEqual(said.y + said.height - 1);
    expect(time.y + time.height).toBeLessThanOrEqual(before.y + 1);
    if (isTouch(page)) { await words.tap(); await expect(foot(one)).toHaveCSS("opacity", "0"); return; }
    // The way to what is below the message does not hide it.
    await page.mouse.move(time.x + 5, time.y + time.height / 2);
    await expect(foot(one)).toHaveCSS("opacity", "1");
    await two.getByText("Title of two").hover();
    await expect(foot(one)).toHaveCSS("opacity", "0");
  });

  test(`in ${where} a caption is as wide as its photo, and a file has no box`, async ({ page, choreo }) => {
    const caption = "What the menu looks like now that it opens above the word, with all of its entries and averyveryverylongwordthatfitsnowhere in it";
    for (const [name, width, height] of [["narrow", 20, 400], ["wide", 500, 400]] as const) {
      const path = join(choreo.root, `${name}.png`);
      writeFileSync(path, png(width, height));
      post(choreo.store, name, name === "narrow" ? 0 : 1, { artifacts: [{ path, caption }] });
    }
    const path = join(choreo.root, "report.pdf");
    writeFileSync(path, "%PDF-1.4\n");
    post(choreo.store, "file", 2, { artifacts: [{ path, caption: "The whole report" }] });
    await page.goto(`${choreo.url}/${address}`);
    for (const [name, atLeast] of [["narrow", 160], ["wide", 0]] as const) {
      const photo = row(page, name).locator("img");
      await photo.scrollIntoViewIfNeeded();
      await expect(photo).toHaveCSS("opacity", "1");
      const [shown, link, words] = [await box(photo), await box(row(page, name).getByRole("link", { name: /^Open/ })), await box(row(page, name).locator("figcaption"))];
      expect(words.width).toBeCloseTo(Math.max(shown.width, atLeast), 0);
      expect(link.width).toBeCloseTo(shown.width, 0); // Nothing around the photo.
      expect(await photo.evaluate((of) => parseFloat(getComputedStyle(of).borderTopLeftRadius))).toBeGreaterThan(0);
      // All of it can be read.
      expect(await row(page, name).locator("figcaption").evaluate((of) => [of.scrollHeight - of.clientHeight, of.scrollWidth - of.clientWidth])).toEqual([0, 0]);
    }
    const file = row(page, "file").locator("[data-slot=attachment]");
    await file.scrollIntoViewIfNeeded();
    await expect(file).toContainText("The whole report");
    await expect(file).toContainText("report.pdf");
    if (!isTouch(page)) await file.hover();
    for (const each of [file, file.locator("[data-slot=attachment-media]")]) {
      await expect(each).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(each).toHaveCSS("border-top-width", "0px");
    }
    const [whole, opens] = [await box(file), await box(file.getByRole("link"))];
    expect(opens.width).toBeCloseTo(whole.width, 0);
    expect(opens.height).toBeCloseTo(whole.height, 0);
  });
}

test("Reply is beside the time, by pointer and by keyboard, and in the menu", async ({ page, choreo }) => {
  for (const [index, key] of ["one", "two"].entries()) post(choreo.store, key, index);
  await page.goto(`${choreo.url}/${SPEC}`);
  const one = row(page, "one");
  const reply = one.getByRole("button", { name: "Reply" });
  const words = one.getByText("Title of one");
  const composer = page.getByRole("textbox", { name: "Message to the orchestrator" });
  const isReplying = page.getByRole("button", { name: "Do not reply to this message" });
  if (isTouch(page)) await words.tap(); else await words.hover();
  const [time, button] = [await box(one.locator("time")), await box(reply)];
  expect(Math.abs(time.y + time.height / 2 - button.y - button.height / 2)).toBeLessThanOrEqual(1);
  expect(button.x).toBeGreaterThanOrEqual(time.x + time.width);
  if (isTouch(page)) await reply.tap(); else await reply.click();
  await expect(isReplying).toBeVisible();
  await expect(composer).toBeFocused();
  await isReplying.click();

  if (isTouch(page)) { await words.tap(); } else await composer.hover();
  await expect(foot(one)).toHaveCSS("opacity", "0");
  await composer.focus();
  await expect(async () => { await page.keyboard.press("Shift+Tab"); await expect(reply).toBeFocused({ timeout: 100 }); }).toPass();
  await expect(foot(one)).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(isReplying).toBeVisible();
  await isReplying.click();

  await words.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reply" }).click();
  await expect(isReplying).toBeVisible();
});

test("Reply takes no press from a link that ends the message above it", async ({ page, choreo }) => {
  post(choreo.store, "link", 0, { links: [{ label: "The preview of this menu", url: "https://preview.test/" }] });
  await page.goto(`${choreo.url}/${SPEC}`);
  const link = row(page, "link").getByRole("link", { name: "The preview of this menu" });
  if (!isTouch(page)) await link.hover();
  await expect(foot(row(page, "link"))).toHaveCSS("opacity", "1");
  const [above, reply] = [await box(link), await box(row(page, "link").getByRole("button", { name: "Reply" }))];
  const x = reply.x + reply.width / 2;
  expect(x).toBeLessThan(above.x + above.width); // Else it would show nothing.
  for (const up of [1, 4, 7]) {
    expect(await link.evaluate((of, [x, y]) => of.contains(document.elementFromPoint(x!, y!)), [x, above.y + above.height - up]), `${up}px above its lower edge`).toBe(true);
  }
});
