import { createReadStream, statSync } from "node:fs";
import { pipeline } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Artifact } from "./shared.ts";

// Artifacts come from agents, so none may act as this page: a sandbox without allow-same-origin gives html
// and svg an origin of their own, and html may load nothing from elsewhere.
const NOTHING = "default-src 'none'; frame-ancestors 'self'";
const policyOf = (type: string) =>
  type.startsWith("text/html") ? `${NOTHING}; sandbox allow-scripts; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'`
    : type === "application/pdf" ? "frame-ancestors 'self'" // A browser's own PDF viewer does not open in a sandbox.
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

export const sendMedia = (request: IncomingMessage, response: ServerResponse, { path, type, shown, name }: Artifact & { path: string }) => sendFile(request, response, path, {
  "content-type": type, "cache-control": "private, max-age=31536000, immutable", "referrer-policy": "no-referrer", "content-security-policy": policyOf(type),
  "content-disposition": `${shown === "download" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
});
