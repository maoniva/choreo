// What is checked of a request before anything answers it. First who asks, which must be the owner. Tailscale serves Choreo to the tailnet
// under this machine's name and says who asks in a header, which it takes out of what a client sent itself. What comes straight to
// 127.0.0.1 is a program that runs as the owner on this machine.
import { execFile } from "node:child_process";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { promisify } from "node:util";

export type Owner = { name: string; login: string };
const LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
const AGAIN_MS = 30_000;

export const ownerIn = (status: any): Owner | null => {
  const name = String(status?.Self?.DNSName ?? "").replace(/\.$/, "").toLowerCase();
  const login = status?.User?.[status?.Self?.UserID]?.LoginName;
  return name && typeof login === "string" && login ? { name, login } : null;
};
export const allows = (headers: IncomingHttpHeaders, owner: Owner | null): boolean => {
  const host = (headers.host ?? "").toLowerCase();
  // A request that Tailscale passed on is not from this machine, whatever name it asks for.
  if (LOCAL.test(host)) return headers["tailscale-user-login"] === undefined && headers["x-forwarded-for"] === undefined;
  return owner !== null && host.replace(/:\d+$/, "") === owner.name && headers["tailscale-user-login"] === owner.login;
};

// Another website can make a browser send a request here, but not with this page's origin and a JSON body.
export const sameOrigin = (headers: IncomingHttpHeaders): boolean => {
  const { origin, host } = headers;
  const site = headers["sec-fetch-site"];
  if (!origin || !host || !URL.canParse(origin) || new URL(origin).host !== host) return false;
  return (site === undefined || site === "same-origin") && /^application\/json\s*(;|$)/i.test(headers["content-type"] ?? "");
};

const MAX_BODY = 3_000_000; // A hundred answers with the longest texts, where JSON writes one character as six.
// Null for one that is longer.
export const readBody = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) { size += chunk.length; if (size > MAX_BODY) return null; chunks.push(chunk); }
  return Buffer.concat(chunks).toString("utf8");
};

export type Guard = ReturnType<typeof openGuard>;
// Asks Tailscale once, and again when a name is unknown: it can start after this server, or be given another name.
export const openGuard = (cli = process.env.TAILSCALE_CLI ?? "tailscale") => {
  let owner: Owner | null = null;
  let asked = -Infinity;
  let asking: Promise<void> | null = null;
  const ask = async () => {
    asked = Date.now();
    try { owner = ownerIn(JSON.parse((await promisify(execFile)(cli, ["status", "--json"], { timeout: 10_000, maxBuffer: 1 << 24 })).stdout)) ?? owner; }
    catch { console.error("Tailscale does not say who the owner is, so only this machine is answered."); }
  };
  return async (headers: IncomingHttpHeaders): Promise<boolean> => {
    if (allows(headers, owner)) return true;
    if (LOCAL.test(headers.host ?? "")) return false;
    if (asking === null && Date.now() - asked > AGAIN_MS) asking = ask().finally(() => { asking = null; });
    await asking;
    return allows(headers, owner);
  };
};
