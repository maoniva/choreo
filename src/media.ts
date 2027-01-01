import { createReadStream, readFileSync, statSync } from "node:fs";
import { pipeline } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Artifact } from "./shared.ts";

// Artifacts come from agents, so none may act as this page: a sandbox without allow-same-origin gives html
// and svg an origin of their own, and html may load nothing from elsewhere. Only Choreo's own page may frame them.
const FRAMED_BY = "frame-ancestors 'self'";
const NOTHING = `default-src 'none'; ${FRAMED_BY}`;
const policyOf = (type: string) =>
  type.startsWith("text/html") ? `${NOTHING}; sandbox allow-scripts; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'`
    : type === "application/pdf" ? FRAMED_BY // A browser's own PDF viewer does not open in a sandbox.
      : `${NOTHING}; sandbox; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self'`;

// Safari plays a video only from a server that answers byte ranges.
export const sendFile = (request: IncomingMessage, response: ServerResponse, path: string, about: Record<string, string>) => {
  const size = statSync(path).size;
  const headers: Record<string, string | number> = { "accept-ranges": "bytes", "x-content-type-options": "nosniff", ...about };
  const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
  let start = 0;
  let end = Math.max(0, size - 1);
  if (asked && (asked[1] || asked[2])) {
    if (asked[1]) { start = Number(asked[1]); if (asked[2]) end = Math.min(end, Number(asked[2])); }
    else start = Math.max(0, size - Number(asked[2]));
    if (start > end) return void response.writeHead(416, { "content-range": `bytes */${size}` }).end();
    headers["content-range"] = `bytes ${start}-${end}/${size}`;
  }
  response.writeHead(headers["content-range"] ? 206 : 200, { ...headers, "content-length": size === 0 ? 0 : end - start + 1 });
  if (request.method === "HEAD" || size === 0) return void response.end();
  // Closes the file too when the browser stops reading, as Safari does while a video is scrubbed.
  pipeline(createReadStream(path, { start, end }), response, () => {});
};

// A frame keeps the keys that are pressed in it, so a web page there tells the viewer of Escape, unless it used that itself. This comes right after
// the doctype, since what the page leaves open at its end would take it in, and goes once it has run, so that the page is as it was.
const TELLS_ESCAPE = `<script>document.currentScript.remove(); addEventListener("keydown", (event) => { if (event.key === "Escape") setTimeout(() => { if (!event.defaultPrevented) parent.postMessage("escape", "*") }) })</script>`;
const DOCTYPE = /^(?:\xef\xbb\xbf)?(?:\s|<\?[^>]*>|<!--(?:(?!-->)[^])*-->)*<!doctype[^>]*>/i; // In latin1, where each byte is a letter.
const tellingEscape = (page: Buffer) => {
  const head = page.toString("latin1", 0, 65536);
  const at = (DOCTYPE.exec(head) ?? /^(?:\xef\xbb\xbf)?/.exec(head)!)[0].length;
  return Buffer.concat([page.subarray(0, at), Buffer.from(TELLS_ESCAPE), page.subarray(at)]);
};

// `framed`: for a frame of Choreo's page. The apps let such an address open in their window, so it is for nothing but a frame.
export const sendMedia = (request: IncomingMessage, response: ServerResponse, { path, type, shown, name }: Artifact & { path: string }, framed: boolean) => {
  const about = {
    "content-type": type, "cache-control": "private, max-age=31536000, immutable", "referrer-policy": "no-referrer", "content-security-policy": policyOf(type),
    "content-disposition": `${shown === "download" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
  };
  if (!framed || !type.startsWith("text/html")) return sendFile(request, response, path, about);
  const body = tellingEscape(readFileSync(path));
  response.writeHead(200, { ...about, "x-content-type-options": "nosniff", "content-length": body.length }).end(request.method === "HEAD" ? undefined : body);
};
