import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

// Safari plays a video only from a server that answers byte ranges.
export const sendMedia = (request: IncomingMessage, response: ServerResponse, { path, type }: { path: string; type: string }) => {
  const size = statSync(path).size;
  const headers: Record<string, string | number> = {
    "content-type": type, "accept-ranges": "bytes", "cache-control": "private, max-age=31536000, immutable",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
  };
  const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
  let start = 0;
  let end = size - 1;
  if (asked && (asked[1] || asked[2])) {
    if (asked[1]) { start = Number(asked[1]); if (asked[2]) end = Math.min(end, Number(asked[2])); }
    else start = Math.max(0, size - Number(asked[2]));
    if (start > end) return void response.writeHead(416, { "content-range": `bytes */${size}` }).end();
    headers["content-range"] = `bytes ${start}-${end}/${size}`;
  }
  response.writeHead(headers["content-range"] ? 206 : 200, { ...headers, "content-length": end - start + 1 });
  if (request.method === "HEAD") return void response.end();
  createReadStream(path, { start, end }).on("error", () => response.destroy()).pipe(response);
};
