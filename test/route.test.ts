import assert from "node:assert/strict";
import { test } from "node:test";
import { hrefTo, parseRoute, TABS } from "../web/src/lib/route.ts";

test("an address names a spec, a tab and a ticket, and is read back the same", () => {
  assert.deepEqual(parseRoute(hrefTo("notebook-940", "timeline", "1200")), { spec: "notebook-940", tab: "timeline", ticket: "1200", pull: false, all: null });
  assert.deepEqual(parseRoute(hrefTo("notebook-on:a/b", "chat")), { spec: "notebook-on:a/b", tab: "chat", ticket: null, pull: false, all: null });
  assert.deepEqual(parseRoute(hrefTo("notebook-940", "tickets", "1200", true)), { spec: "notebook-940", tab: "tickets", ticket: "1200", pull: true, all: null });
  for (const tab of TABS) for (const ticket of [null, "1200"]) assert.deepEqual(parseRoute(hrefTo("notebook-940", tab, ticket)), { spec: "notebook-940", tab, ticket, pull: false, all: null });
  assert.equal(parseRoute("#/notebook-940").tab, "chat");
  assert.equal(parseRoute(hrefTo("notebook-940", "artifacts")).tab, "artifacts");
  assert.deepEqual(parseRoute(""), { spec: null, tab: "chat", ticket: null, pull: false, all: null });
});

test("the feed and the messages of every spec have addresses of their own", () => {
  assert.equal(parseRoute("#/feed").all, "feed");
  assert.equal(parseRoute("#/messages").all, "messages");
});

test("addresses from before the tabs, and with the names tabs had before, still work", () => {
  assert.deepEqual(parseRoute("#/notebook-940/activity/1200"), parseRoute("#/notebook-940/timeline/1200"));
  assert.deepEqual(parseRoute("#/notebook-940/messages"), parseRoute("#/notebook-940/chat"));
  assert.deepEqual(parseRoute("#/ecos-AVH-26/AVH-47"), { spec: "ecos-AVH-26", tab: "tickets", ticket: "AVH-47", pull: false, all: null });
  });
