// The page, as `npm run build` leaves it.
import { existsSync, readFileSync } from "node:fs";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  svg: "image/svg+xml", png: "image/png", webmanifest: "application/manifest+json", woff2: "font/woff2",
};
const FILE = /^(index\.html|icon(-dark)?\.svg|icon\.png|app\.webmanifest|assets\/\w[\w.-]*\.(js|css|woff2))$/;

// Which page is being served, by the names of its files, which change with what is in them.
export const pageFiles = (html: string) => [...new Set(html.match(/\/assets\/[\w.-]+/g) ?? [])];

export type Page = ReturnType<typeof openPage>;
export const openPage = (folder: string) => ({
  files: () => (existsSync(`${folder}/index.html`) ? pageFiles(readFileSync(`${folder}/index.html`, "utf8")) : []),
  // One of its files, or null for a path that is none. An asset's name holds a hash of what is in it, so it is kept for good.
  file: (path: string) => {
    const name = path === "/" ? "index.html" : path.slice(1);
    if (!FILE.test(name) || !existsSync(`${folder}/${name}`)) return null;
    return { type: TYPES[name.split(".").at(-1)!]!, body: readFileSync(`${folder}/${name}`), forGood: name.startsWith("assets/") };
  },
});
