import assert from "node:assert/strict";
import { test } from "node:test";
import { found, namesIn, SECRETS } from "../tools/check-public.ts";

// Put together here, so that the check does not find them in this file.
const SAMPLES = {
  "the name of a tailnet": `https://box.${"tail"}12ab34.ts.net:4747/`,
  "an address on a tailnet": ["100", "101", "2", "3"].join("."),
  "a private key": `-----BEGIN ${"PRIVATE"} KEY-----`,
  "a key of Anthropic, GitHub, Linear or AWS": `token=${"gh"}p_${"a".repeat(36)}`,
  "a signed link": `https://files.test/app.ipa?X-Amz-${"Signature"}=${"0f".repeat(32)}`,
  "an iPhone's id": `${"0000"}8130-${"0".repeat(15)}A`,
};

test("what must not be public is found, and said without showing it", () => {
  assert.deepEqual(Object.keys(SAMPLES), SECRETS.map((each) => each.what));
  for (const [what, sample] of Object.entries(SAMPLES)) assert.deepEqual(found(`fine\n${sample}`, (line) => `a.txt:${line}`), [`a.txt:2: ${what}`]);
  assert.deepEqual(found("https://machine.tail.ts.net/ on 127.0.0.1, 100.0.0.1, a detail, itms-services://", String), []);
});
test("the owner's own list is of whole names, whatever their case", () => {
  const names = namesIn("# comment\n\nmy-box\n");
  assert.equal(found("ssh MY-BOX.local\nmy-boxes\nnot-my-box", String, names).length, 1);
});
