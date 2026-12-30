import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendFile } from "./media.ts";

// The Mac and iPhone apps, as tools/app.ts leaves them in Choreo's folder.
export const APP_ID = "com.maoniva.choreo";
export type Platform = "mac" | "ios";
export type Build = { build: number; version: string; signature?: string };
export const FILES: Record<Platform, string> = { mac: "Choreo.app.tar.gz", ios: "Choreo.ipa" };
export const appsFolder = (folder: string) => `${folder}/app`;

const newest = (folder: string, platform: Platform): Build | null => {
  const path = `${appsFolder(folder)}/${platform}.json`;
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Build : null;
};
export const newestBuilds = (folder: string) => ({ mac: newest(folder, "mac")?.build ?? null, ios: newest(folder, "ios")?.build ?? null });

// What iOS reads to install the app, from a link with itms-services.
const manifest = (url: string, { version }: Build) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>items</key><array><dict>
<key>assets</key><array><dict><key>kind</key><string>software-package</string><key>url</key><string>${url}</string></dict></array>
<key>metadata</key><dict><key>bundle-identifier</key><string>${APP_ID}</string><key>bundle-version</key><string>${version}</string><key>kind</key><string>software</string><key>title</key><string>Choreo</string></dict>
</dict></array></dict></plist>
`;

// `at` is the address this server was asked at. True when the path was one of these.
export const sendApp = (request: IncomingMessage, response: ServerResponse, folder: string, path: string, at: string) => {
  const mac = newest(folder, "mac");
  const ios = newest(folder, "ios");
  const say = (type: string, body: string) => void response.writeHead(200, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" }).end(body);
  if (path === "/app/mac.json" && mac) say("application/json", JSON.stringify({ version: mac.version, platforms: { "darwin-aarch64": { url: `${at}/app/mac/${FILES.mac}`, signature: mac.signature } } }));
  else if (path === "/app/ios.plist" && ios) say("text/xml; charset=utf-8", manifest(`${at}/app/ios/${FILES.ios}`, ios));
  else if (path === `/app/mac/${FILES.mac}` && mac) sendFile(request, response, `${appsFolder(folder)}/${FILES.mac}`, { "content-type": "application/gzip", "cache-control": "no-store" });
  else if (path === `/app/ios/${FILES.ios}` && ios) sendFile(request, response, `${appsFolder(folder)}/${FILES.ios}`, { "content-type": "application/octet-stream", "cache-control": "no-store" });
  else return false;
  return true;
};

// Which page is being served, by the names of its files, which change with what is in them.
export const pageFiles = (html: string) => [...new Set(html.match(/\/assets\/[\w.-]+/g) ?? [])];
