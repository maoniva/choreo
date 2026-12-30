// This repository is public, and so is every commit pushed to it. Looks for what must not be in one: names of machines and
// tailnets, keys, install links and device ids, in the files as they are and in the messages and added lines of the commits
// since --base. ~/.config/choreo/private-names, which stays on the owner's machine, holds more, one on each line.
// Usage: node tools/check-public.ts [--base <ref>]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SECRETS: { what: string; pattern: RegExp }[] = [
  { what: "the name of a tailnet", pattern: /\btail[0-9a-f]{4,}\b/i },
  { what: "an address on a tailnet", pattern: /\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/ },
  { what: "a private key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { what: "a key of Anthropic, GitHub, Linear or AWS", pattern: /\b(sk-ant-[\w-]{8,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|lin_(api|oauth)_\w{8,}|(AKIA|ASIA)[A-Z0-9]{16})\b/ },
  { what: "a signed link", pattern: /[?&]X-Amz-Signature=[0-9a-f]{16,}/i },
  { what: "an iPhone's id", pattern: /\b0000[0-9A-F]{4}-[0-9A-F]{16}\b/ },
];
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const namesIn = (list: string) => list.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#"))
  .map((name) => ({ what: "a private name", pattern: new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`, "i") }));

// Says where, and never what, since what it says ends up in a public log.
export const found = (text: string, where: (line: number) => string, secrets = SECRETS): string[] =>
  text.split("\n").flatMap((line, index) => secrets.filter(({ pattern }) => pattern.test(line)).map(({ what }) => `${where(index + 1)}: ${what}`));

const main = () => {
  const root = join(import.meta.dirname, "..");
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  const at = process.argv.indexOf("--base");
  const base = at === -1 ? "origin/main" : process.argv[at + 1];
  if (!base) { console.error("--base needs a ref"); process.exit(2); }
  const kept = join(homedir(), ".config/choreo/private-names");
  const secrets = [...SECRETS, ...(existsSync(kept) ? namesIn(readFileSync(kept, "utf8")) : [])];
  const problems = git("ls-files", "-z").split("\0").filter(Boolean).flatMap((file) => {
    if (!existsSync(join(root, file))) return [];
    const content = readFileSync(join(root, file));
    return content.includes(0) ? [] : found(content.toString("utf8"), (line) => `${file}:${line}`, secrets);
  });
  for (const commit of git("rev-list", `${base}..HEAD`).split("\n").filter(Boolean)) {
    const short = commit.slice(0, 9);
    problems.push(...found(git("log", "-1", "--format=%B", commit), () => `the message of ${short}`, secrets));
    const added = git("show", "--format=", "--unified=0", "--no-color", commit).split("\n").filter((line) => line.startsWith("+")).join("\n");
    problems.push(...found(added, () => `a line that ${short} adds`, secrets));
  }
  if (problems.length === 0) return;
  console.error([...new Set(problems)].join("\n"));
  process.exit(1);
};
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
