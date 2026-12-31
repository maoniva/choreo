import assert from "node:assert/strict";
import { test } from "node:test";
import { groupsIn, layoutFrom as layoutOf, shownIn, withShown } from "../web/src/lib/layout.ts";
import { PROJECT_TABS, TABS, type Tab } from "../web/src/lib/route.ts";

const layoutFrom = (stored: string, tab: Tab) => layoutOf(stored, TABS, tab);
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

const idsIn = (model: ReturnType<typeof layoutFrom>) => Object.fromEntries(groupsIn(model).map(({ id, tabs }) => [id, tabs.map((each) => each.id)]));

test("an arrangement from before Thread and Notes keeps its panels and gains the two beside the chat", () => {
  const model = layoutFrom(kept(split), "chat");
  assert.deepEqual(idsIn(model), { left: ["chat", "artifacts", "thread", "notes"], up: ["tickets"], down: ["timeline"] });
  assert.deepEqual(shownIn(model), ["chat", "tickets", "timeline"]);
  assert.deepEqual(shownIn(layoutFrom(kept(split), "notes")), ["notes", "tickets", "timeline"]);
  assert.deepEqual(idsIn(layoutFrom(JSON.stringify(model), "chat")), idsIn(model));
});

test("an arrangement that has a tab twice or one that is gone gives way to the usual one", () => {
  for (const id of ["messages", "tickets"]) assert.deepEqual(idsIn(layoutFrom(kept([...split, { type: "tabset", id: "x", tabs: [tab(id)] }]), "chat")), { all: [...TABS] });
});

test("a project without a run has an arrangement of its two tabs", () => {
  assert.deepEqual(idsIn(layoutOf("", PROJECT_TABS, "notes")), { all: ["thread", "notes"] });
  const beside = kept([{ type: "tabset", id: "a", tabs: [tab("thread")] }, { type: "tabset", id: "b", tabs: [tab("notes")] }]);
  assert.deepEqual(shownIn(layoutOf(beside, PROJECT_TABS, "thread")), ["thread", "notes"]);
});

test("a group that fills the page makes way for a tab of another", () => {
  const model = layoutFrom(kept(split, { maximizedTabsetId: "up" }), "tickets");
  assert.deepEqual(shownIn(model), ["tickets"]);
  assert.equal(withShown(model, "tickets"), model);
  assert.deepEqual(shownIn(withShown(model, "artifacts")), ["artifacts", "tickets", "timeline"]);
});
