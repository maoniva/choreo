import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutFrom, shownIn, withShown } from "../web/src/lib/layout.ts";

const tab = (id: string) => ({ id, data: null });
const kept = (children: unknown[], more = {}) => JSON.stringify({ version: 1, root: { type: "split", id: "s", orientation: "horizontal", children }, ...more });
const split = [
  { type: "tabset", id: "left", tabs: [tab("chat"), tab("artifacts")], selectedId: "chat" },
  { type: "split", id: "right", orientation: "vertical", children: [{ type: "tabset", id: "up", tabs: [tab("tickets")] }, { type: "tabset", id: "down", tabs: [tab("timeline")] }] },
];

test("without an arrangement that was kept, all tabs are in one group, with the one of the address up", () => {
  for (const stored of ["", "{", "{}", "null"]) assert.deepEqual(shownIn(layoutFrom(stored, "timeline")), ["timeline"]);
});

test("an arrangement comes back, with the tab of the address up in its group", () => {
  assert.deepEqual(shownIn(layoutFrom(kept(split), "tickets")), ["chat", "tickets", "timeline"]);
  assert.deepEqual(shownIn(layoutFrom(kept(split), "artifacts")), ["artifacts", "tickets", "timeline"]);
});

test("an arrangement that lacks a tab, has one twice or one that is gone, gives way to the usual one", () => {
  for (const children of [split.slice(0, 1), [...split, { type: "tabset", id: "x", tabs: [tab("messages")] }]]) assert.deepEqual(shownIn(layoutFrom(kept(children), "chat")), ["chat"]);
});

test("a group that fills the page makes way for a tab of another", () => {
  const model = layoutFrom(kept(split, { maximizedTabsetId: "up" }), "tickets");
  assert.deepEqual(shownIn(model), ["tickets"]);
  assert.equal(withShown(model, "tickets"), model);
  assert.deepEqual(shownIn(withShown(model, "artifacts")), ["artifacts", "tickets", "timeline"]);
});
