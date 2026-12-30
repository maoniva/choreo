import assert from "node:assert/strict";
import { test } from "node:test";
import { hrefTo, parseRoute } from "../web/src/lib/route.ts";

test("an address names a spec, a tab and a ticket, and is read back the same", () => {
  assert.deepEqual(parseRoute(hrefTo("notebook-940", "timeline", "1200")), { spec: "notebook-940", tab: "timeline", ticket: "1200", pull: false, all: null });
  assert.deepEqual(parseRoute(hrefTo("notebook-on:a/b", "messages")), { spec: "notebook-on:a/b", tab: "messages", ticket: null, pull: false, all: null });
  assert.deepEqual(parseRoute(hrefTo("notebook-940", "tickets", "1200", true)), { spec: "notebook-940", tab: "tickets", ticket: "1200", pull: true, all: null });
  assert.equal(parseRoute(hrefTo("notebook-940", "artifacts")).tab, "artifacts");
  assert.deepEqual(parseRoute(""), { spec: null, tab: "tickets", ticket: null, pull: false, all: null });
});

test("the feed and the messages of every spec have addresses of their own", () => {
  assert.equal(parseRoute("#/feed").all, "feed");
  assert.equal(parseRoute("#/messages").all, "messages");
});

test("addresses from before the tabs, and from when the timeline was the activity, still work", () => {
  assert.deepEqual(parseRoute("#/notebook-940/activity/1200"), parseRoute("#/notebook-940/timeline/1200"));
  assert.deepEqual(parseRoute("#/ecos-AVH-26/AVH-47"), { spec: "ecos-AVH-26", tab: "tickets", ticket: "AVH-47", pull: false, all: null });
  });
