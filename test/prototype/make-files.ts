// PROTOTYPE, throwaway: the stand-in artifacts themselves. Made once, with Chromium and ffmpeg, into node_modules/.prototype-artifacts.
import { chromium, type Browser } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const FILES = join(import.meta.dirname, "../../node_modules/.prototype-artifacts");

type Look = { dark?: boolean; tint?: string };
const css = ({ dark = false, tint = "#c2592e" }: Look) => `*{box-sizing:border-box;margin:0}body{font:15px/1.5 system-ui,sans-serif;background:${dark ? "#17171a" : "#fbfaf7"};color:${dark ? "#eee" : "#222"};--tint:${tint};--line:${dark ? "#333338" : "#e6e2da"};--soft:${dark ? "#232328" : "#f1ede5"};--dim:${dark ? "#8d8d96" : "#8a857b"}}
h1{font-size:26px;line-height:1.2}.row{display:flex;gap:12px;align-items:center}.dim{color:var(--dim)}.pill{background:var(--tint);color:#fff;border-radius:99px;padding:4px 12px;font-weight:600;font-size:13px}`;
const NOTES = ["Trip to the coast", "Reading list", "Bread, second try", "Garden plan", "Meeting with Noa", "What the menu says", "Ideas for the shelf", "Letters to answer", "Winter tyres", "Songs for Friday", "Film with the kids", "Paint for the hall"];
const TEXT = "The tide was out when we got there, so we walked as far as the second rock and had the sandwiches early. ";

const phoneList = (o: Look, n = 9) => `<style>${css(o)}.i{padding:12px 20px;border-bottom:1px solid var(--line)}</style><div style="padding:56px 20px 14px" class="row"><h1 style="flex:1">Notes</h1><span class="pill">New</span></div>${Array.from({ length: n }, (_, i) => `<div class="i"><b>${NOTES[i % 12]}</b><div class="dim">${i + 1} Dec · ${TEXT.slice(i, 38 + i)}</div></div>`).join("")}`;
const phoneMenu = (o: Look, above: boolean) => `<style>${css(o)}p{margin:0 0 14px;font-size:18px;line-height:1.6}mark{background:color-mix(in srgb,var(--tint) 35%,transparent);color:inherit}.m{position:absolute;left:40px;right:40px;${above ? "top:236px" : "top:330px"};background:${o.dark ? "#333" : "#fff"};box-shadow:0 8px 30px #0004;border-radius:14px;display:flex;justify-content:space-around;padding:13px;font-weight:500}</style><div style="padding:64px 22px"><h1 style="margin-bottom:16px">Trip to the coast</h1><p>${TEXT}</p><p>We <mark>walked as far</mark> as the lighthouse. ${TEXT}</p><p>${TEXT}</p><p>${TEXT}</p></div><div class="m"><span>Cut</span><span>Copy</span><span>Bold</span><span>Link</span></div>`;
const desktop = (o: Look, extra = "") => `<style>${css(o)}body{display:grid;grid-template-columns:270px 1fr;height:100vh}.s{border-right:1px solid var(--line);padding:24px 14px;background:var(--soft)}.s div{padding:9px 12px;border-radius:8px}.s .on{background:var(--tint);color:#fff}main{padding:64px 12%;font-size:19px;line-height:1.7;position:relative}main p{margin-top:18px}</style><div class="s">${NOTES.map((n, i) => `<div class="${i === 2 ? "on" : ""}">${n}</div>`).join("")}</div><main><h1 style="font-size:40px">Bread, second try</h1><p>${TEXT.repeat(2)}</p><p>${TEXT.repeat(3)}</p>${extra}</main>`;
const table = `<div style="margin-top:24px;border:1px solid var(--line);border-radius:10px;overflow:hidden">${["Flour|500 g|Strong", "Water|360 g|Warm", "Salt|10 g|Fine", "Yeast|4 g|Dry"].map((r) => `<div class="row" style="padding:10px 16px;border-bottom:1px solid var(--line)">${r.split("|").map((c) => `<span style="flex:1">${c}</span>`).join("")}</div>`).join("")}</div>`;
const chart = (o: Look) => `<style>${css(o)}body{padding:40px}.b{display:flex;align-items:end;gap:14px;height:360px;border-bottom:2px solid var(--line);margin-top:30px}.b i{flex:1;background:var(--tint);border-radius:6px 6px 0 0}</style><h1>Time to open a note, ms</h1><p class="dim">50 runs on each build, lower is better</p><div class="b">${[310, 296, 305, 240, 214, 220, 176, 150, 131, 128, 122, 119].map((v) => `<i style="height:${v}px"></i>`).join("")}</div>`;
const hill = (a: string, b: string, c: string) => `<style>*{margin:0}body{height:100vh;background:linear-gradient(${a},${b} 62%,${c});overflow:hidden}svg{position:absolute;inset:0;width:100%;height:100%}</style><svg viewBox="0 0 100 100" preserveAspectRatio="none"><circle cx="72" cy="30" r="6" fill="#fff8"/><path d="M0 72 Q18 50 34 66 T70 58 T100 66 V100 H0Z" fill="#0004"/><path d="M0 84 Q24 66 48 80 T100 76 V100 H0Z" fill="#0006"/></svg>`;
const icon = (tint: string) => `<style>*{margin:0}body{height:100vh;background:${tint};display:grid;place-items:center;color:#fff;font:700 55vh Georgia}</style>N`;
const palette = `<style>*{margin:0}body{display:flex;height:100vh;font:14px system-ui}div{flex:1;padding:14px;color:#fff;display:flex;align-items:end}</style>${["#1f2933", "#334e68", "#486581", "#829ab1", "#c2592e", "#e08a4f", "#f0b27a", "#3f7d58", "#6fae86"].map((c) => `<div style="background:${c}">${c}</div>`).join("")}`;
const pair = `<style>${css({})}body{display:grid;grid-template-columns:1fr 1fr;height:100vh}div{padding:36px;border-right:1px solid var(--line)}</style><div><span class="pill" style="background:#888">Before</span><h1 style="margin-top:20px">Bread, second try</h1><p style="margin-top:14px">${TEXT}</p></div><div><span class="pill">After</span><h1 style="margin-top:20px;font-family:Georgia">Bread, second try</h1><p style="margin-top:14px;font-family:Georgia;font-size:18px">${TEXT}</p></div>`;

type Shot = { name: string; html: string; width: number; height: number; scale?: number; jpeg?: boolean };
const phone = { width: 390, height: 844, scale: 2 };
const wide = { width: 1440, height: 900 };
const SHOTS: Shot[] = [
  { name: "menu-above-the-word.png", html: phoneMenu({}, true), ...phone }, { name: "menu-below-the-word.png", html: phoneMenu({}, false), ...phone },
  { name: "menu-dark.png", html: phoneMenu({ dark: true }, true), ...phone }, { name: "IMG_4417.jpg", html: phoneList({}), ...phone, jpeg: true },
  { name: "list-dark.png", html: phoneList({ dark: true }), ...phone }, { name: "list-blue.png", html: phoneList({ tint: "#2f6fbd" }), ...phone },
  { name: "whole-list-scrolled-2026-12-30T10-14-22.png", html: phoneList({}, 44), width: 390, height: 3300 }, { name: "ipad-portrait.png", html: desktop({ tint: "#3f7d58" }), width: 820, height: 1180 },
  { name: "editor-wide.png", html: desktop({}), ...wide }, { name: "editor-wide-dark.png", html: desktop({ dark: true }), ...wide },
  { name: "table-in-a-note.png", html: desktop({}, table), ...wide }, { name: "table-in-a-note-dark.png", html: desktop({ dark: true }, table), ...wide },
  { name: "editor-ultrawide.png", html: desktop({ tint: "#6b4fa0" }), width: 2560, height: 1080 }, { name: "open-times.png", html: chart({}), width: 1000, height: 520 },
  { name: "open-times-dark.png", html: chart({ dark: true, tint: "#5b9bd5" }), width: 1000, height: 520 }, { name: "before-and-after.png", html: pair, width: 1200, height: 600 },
  { name: "palette.png", html: palette, width: 1600, height: 200 }, { name: "icon-1024.png", html: icon("#c2592e"), width: 1024, height: 1024 },
  { name: "icon-dark-1024.png", html: icon("#1f2933"), width: 1024, height: 1024 }, { name: "favicon.png", html: icon("#c2592e"), width: 32, height: 32 },
  { name: "cover-coast.jpg", html: hill("#f7b267", "#f4845f", "#7a4b6d"), width: 1600, height: 1067, jpeg: true }, { name: "cover-forest.jpg", html: hill("#cfe8d5", "#6fae86", "#1f4a38"), width: 1067, height: 1600, jpeg: true },
  { name: "cover-night.jpg", html: hill("#0f1b3d", "#30406e", "#86658f"), width: 1600, height: 1067, jpeg: true }, { name: "panorama.jpg", html: hill("#9ad1f5", "#e8f4fb", "#d9b779"), width: 3000, height: 600, jpeg: true },
  { name: "toolbar.png", html: `<style>${css({})}body{padding:10px 18px}</style><div class="row" style="font-size:20px"><b>B</b><i>I</i><u>U</u><span class="dim">|</span>List<span>Table</span>Link<span class="pill">Share</span></div>`, width: 420, height: 56, scale: 2 },
];

const report = (title: string, tint: string, body: string, dark = false) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>${title}</title><style>${css({ tint, dark })}body{padding:clamp(20px,6vw,72px)}h1{font-size:clamp(28px,5vw,46px);margin-bottom:12px}.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin:28px 0}.c{background:var(--soft);border:1px solid var(--line);border-radius:14px;padding:20px}.n{font-size:34px;font-weight:700;color:var(--tint)}td,th{text-align:left;padding:10px 18px 10px 0;border-bottom:1px solid var(--line)}button{font:inherit;padding:10px 18px;border:0;border-radius:10px;background:var(--tint);color:#fff}</style><h1>${title}</h1>${body}</html>`;
const cards = (all: [string, string][]) => `<div class="g">${all.map(([n, t]) => `<div class="c"><div class="n">${n}</div>${t}</div>`).join("")}</div>`;
const rows = `<table>${["Menus|Above the word|Kept", "Tables|Scroll sideways|Kept", "Covers|Cut to 3:2|Changed", "Search|As you type|New", "Sharing|A link|New"].map((r) => `<tr>${r.split("|").map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
const HTML: Record<string, string> = {
  "design-options.html": report("Three ways to show a menu", "#c2592e", `<p class="dim">Made to choose from. Each is shown as it opens.</p>${cards([["A", "Above the word, as the phone does"], ["B", "Below the word, near the next line"], ["C", "At the foot of the screen"]])}${rows}`),
  "coverage.html": report("Coverage", "#3f7d58", `${cards([["94%", "of lines"], ["88%", "of branches"], ["312", "tests"], ["0", "skipped"]])}${rows}`),
  "speed-report.html": report("How fast a note opens", "#5b9bd5", `<p>Down from 310 ms to 119 ms on the oldest phone we test.</p>${cards([["119 ms", "median"], ["204 ms", "slowest of twenty"]])}${rows}`, true),
  "try-the-table.html": report("Try the table", "#6b4fa0", `<p>Press to add a row.</p><p style="margin:20px 0"><button onclick="t.insertRow().insertCell().textContent='Another row'">Add a row</button></p><table id="t"><tr><td>First row</td></tr></table>`),
  "accessibility.html": report("Contrast and focus", "#b3365b", `${cards([["2", "to fix"], ["31", "passed"]])}<p>${TEXT.repeat(3)}</p>${rows}`),
};
const DOCS: Record<string, string> = {
  "decisions.md": `# What was decided\n\nThe menu opens **above** the word, as the phone's own does.\n\n## Why\n\n- A finger covers what is below\n- The keyboard takes the lower half\n- It matches \`UIMenuController\`\n\n## Left open\n\n1. What a menu does at the top of the screen\n2. Whether it follows a scroll\n\n| Case | Now |\n|---|---|\n| Top line | Below |\n| Long word | Middle |\n\n${TEXT.repeat(8)}`,
  "handover.md": `# Handover\n\n${TEXT.repeat(3)}\n\n## What works\n\n- [x] Tables scroll sideways\n- [x] Covers load late\n- [ ] Search across notes\n\n${TEXT.repeat(12)}`,
  "test-run.log": Array.from({ length: 90 }, (_, i) => `10:${String(i % 60).padStart(2, "0")}:04 ${i % 17 === 5 ? "WARN  slow" : "ok   "} notes/${NOTES[i % 12]!.toLowerCase().replaceAll(/\W+/g, "-")} (${20 + ((i * 37) % 180)} ms)`).join("\n"),
  "timings.csv": ["build,phone,ms", ...Array.from({ length: 40 }, (_, i) => `${100 + i},${i % 2 ? "old" : "new"},${310 - i * 4}`)].join("\n"),
  "schema.json": JSON.stringify({ note: { id: "string", title: "string", cover: "string?", blocks: [{ kind: "text | table | picture", text: "string" }] }, version: 7 }, null, 2),
};
const DOWNLOADS: Record<string, number> = { "Notebook-0.14.2-arm64-universal-signed-release-candidate.ipa": 900_000, "Notebook.dmg": 1_400_000, "fixtures.zip": 220_000, "old-notes.sqlite": 80_000 };

export const makeFiles = async () => {
  if (existsSync(join(FILES, "done"))) return;
  mkdirSync(FILES, { recursive: true });
  const at = (name: string) => join(FILES, name);
  const browser: Browser = await chromium.launch();
  for (const { name, html, width, height, scale = 1, jpeg = false } of SHOTS) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    await page.setContent(html);
    await page.screenshot({ path: at(name), ...(jpeg ? { type: "jpeg" as const, quality: 88 } : {}) });
    await page.close();
  }
  const page = await browser.newPage();
  for (const [name, html] of [["release-notes.pdf", HTML["design-options.html"]!], ["spec-as-sent.pdf", HTML["accessibility.html"]!]] as const) { await page.setContent(html); await page.pdf({ path: at(name), format: "A4", printBackground: true }); }
  await browser.close();
  for (const [name, text] of Object.entries({ ...HTML, ...DOCS })) writeFileSync(at(name), text);
  for (const [name, size] of Object.entries(DOWNLOADS)) writeFileSync(at(name), Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4, 0]), randomBytes(size)]));
  writeFileSync(at("flow.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 300" font-family="sans-serif" font-size="17"><rect width="640" height="300" fill="#fff"/>${["Written", "Kept", "Sent"].map((t, i) => `<rect x="${30 + i * 210}" y="110" width="160" height="76" rx="12" fill="#f1ede5" stroke="#c2592e"/><text x="${110 + i * 210}" y="154" text-anchor="middle">${t}</text>`).join("")}<path d="M190 148h48M400 148h48" stroke="#c2592e" stroke-width="3"/></svg>`);
  writeFileSync(at("cut-off.png"), Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), randomBytes(60)])); // One that cannot be shown.
  const film = (name: string, from: string, filter: string, seconds: number) =>
    execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-i", at(from), "-t", String(seconds), "-vf", `${filter},format=yuv420p`, "-r", "24", "-c:v", "libx264", "-movflags", "+faststart", at(name)]);
  film("scrolling-the-list.mp4", "whole-list-scrolled-2026-12-30T10-14-22.png", "crop=390:844:0:'min(t*220,ih-844)'", 9);
  film("opening-a-menu.mp4", "menu-above-the-word.png", "scale=390:844,fade=in:0:20", 5);
  film("table-walkthrough.mp4", "table-in-a-note.png", "crop=1000:624:'min(t*40,ih/3)':'min(t*25,200)'", 14);
  film("ScreenRecording_12-30-2026 10-21-07_1.mp4", "menu-dark.png", "scale=390:844,crop=390:844", 72);
  film("covers.mp4", "panorama.jpg", "crop=1066:600:'min(t*160,iw-1066)':0", 12);
  film("dark-switch.mp4", "editor-wide-dark.png", "scale=1280:800", 6);
  writeFileSync(at("done"), "");
};
