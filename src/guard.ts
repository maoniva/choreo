// Who may ask this server anything: the owner. Tailscale serves it to the tailnet under this machine's name and says who asks in a header,
// which it takes out of what a client sent itself. What comes straight to 127.0.0.1 is a program that runs as the owner on this machine.
import { execFile } from "node:child_process";
import type { IncomingHttpHeaders } from "node:http";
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
