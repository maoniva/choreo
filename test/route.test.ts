import assert from "node:assert/strict";
import { test } from "node:test";
import { hrefTo, parseRoute, projectHref, projectTabIn, PROJECT_TABS, TABS, threadHref, threadIn } from "../web/src/lib/route.ts";

test("an address names a spec, a tab and a ticket, and is read back the same", () => {
  assert.deepEqual(parseRoute(hrefTo("notebook-940", "timeline", "1200")), { spec: "notebook-940", tab: "timeline", ticket: "1200", pull: false });
  assert.deepEqual(parseRoute(hrefTo("notebook-on:a/b", "chat")), { spec: "notebook-on:a/b", tab: "chat", ticket: null, pull: false });
  assert.deepEqual(parseRoute(hrefTo("notebook-940", "tickets", "1200", true)), { spec: "notebook-940", tab: "tickets", ticket: "1200", pull: true });
  for (const tab of TABS) for (const ticket of [null, "1200"]) assert.deepEqual(parseRoute(hrefTo("notebook-940", tab, ticket)), { spec: "notebook-940", tab, ticket, pull: false });
  assert.equal(parseRoute("#/notebook-940").tab, "chat");
  assert.equal(parseRoute(hrefTo("notebook-940", "artifacts")).tab, "artifacts");
  assert.deepEqual(parseRoute(""), { spec: null, tab: "chat", ticket: null, pull: false });
});

test("a spec has six tabs, of which Thread and Notes are two", () => {
  assert.deepEqual(TABS, ["chat", "tickets", "timeline", "artifacts", "thread", "notes"]);
  assert.equal(hrefTo("notebook-940", "thread"), "#/notebook-940/thread");
  assert.equal(parseRoute("#/notebook-940/notes").tab, "notes");
});

test("addresses of the feed and the messages of every spec, which are gone, lead to the start", () => {
  for (const old of ["#/feed", "#/messages"]) assert.deepEqual(parseRoute(old), parseRoute(""));
});

test("addresses from before the tabs, and with the names tabs had before, still work", () => {
  assert.deepEqual(parseRoute("#/notebook-940/activity/1200"), parseRoute("#/notebook-940/timeline/1200"));
  assert.deepEqual(parseRoute("#/notebook-940/messages"), parseRoute("#/notebook-940/chat"));
  assert.deepEqual(parseRoute("#/ecos-AVH-26/AVH-47"), { spec: "ecos-AVH-26", tab: "tickets", ticket: "AVH-47", pull: false });
  });

test("a thread is read over any page, which its address still names", () => {
  const page = hrefTo("notebook-940", "tickets", "1200");
  const both = threadHref("thread:a/b?c", page);
  assert.equal(threadIn(both), "thread:a/b?c");
  assert.deepEqual(parseRoute(both), parseRoute(page));
  assert.equal(threadIn(threadHref("other", both)), "other");
  assert.equal(threadIn(threadHref("other", "")), "other");
  assert.equal(threadIn(page), null);
});

test("each tab of a project without a run has an address", () => {
  for (const tab of PROJECT_TABS) {
    assert.equal(projectTabIn(projectHref("abc", tab)), tab);
    assert.equal(parseRoute(projectHref("abc", tab)).spec, "abc");
  }
  assert.equal(projectTabIn(threadHref("t", projectHref("abc", "notes"))), "notes");
  for (const other of ["#/abc", "#/abc/chat", "#/abc/nothing", ""]) assert.equal(projectTabIn(other), "thread");
});
