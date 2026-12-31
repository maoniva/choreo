import { normalizeWorkspaceModel, type SplitNode, type TabsetNode, type WorkspaceModel } from "react-resizable-panels"
import type { Tab } from "./route.ts"

export const TITLES: Record<Tab, string> = { chat: "Chat", tickets: "Tickets", timeline: "Timeline", artifacts: "Artifacts", thread: "Thread", notes: "Notes" }

type Node = SplitNode | TabsetNode
const tabsets = (node: Node): TabsetNode[] => (node.type === "tabset" ? [node] : node.children.flatMap(tabsets))
export const groupsIn = ({ root }: WorkspaceModel) => tabsets(root)
export const groupOf = (model: WorkspaceModel, tab: Tab) => groupsIn(model).find(({ tabs }) => tabs.some(({ id }) => id === tab))!.id
const parsed = (text: string): unknown => { try { return JSON.parse(text) } catch { return null } }

const made = (id: Tab) => ({ id, title: TITLES[id], data: null, disableClose: true })
const usual = (all: readonly Tab[]): WorkspaceModel => ({ version: 1, root: { type: "tabset", id: "all", tabs: all.map(made) } })

// Which tabs are on the screen: the selected one of each group, or only of the group that covers the others.
export const shownIn = ({ root, maximizedTabsetId: over }: WorkspaceModel) =>
  tabsets(root).filter(({ id }) => !over || id === over).map(({ selectedId, tabs }) => (selectedId ?? tabs[0]?.id) as Tab)
// The selected tab of each group, also of those that are covered.
export const selectedIn = (model: WorkspaceModel) => shownIn({ ...model, maximizedTabsetId: undefined })

const showing = (node: Node, tab: Tab): Node =>
  node.type === "split" ? { ...node, children: node.children.map((each) => showing(each, tab)) }
    : node.tabs.some(({ id }) => id === tab) ? { ...node, selectedId: tab } : node

export function withShown(model: WorkspaceModel, tab: Tab): WorkspaceModel {
  if (shownIn(model).includes(tab)) return model
  const root = showing(model.root, tab)
  const over = tabsets(root).find(({ id }) => id === model.maximizedTabsetId)
  return { ...model, root, maximizedTabsetId: over?.tabs.some(({ id }) => id === tab) ? over.id : undefined }
}

// Where going on leads from a group, or from the one that covers the others: to its next tab (or, with -1, the one before), and after its last to the
// first of the next group, unless it `staysInGroup`. Around at the end.
export function goingFrom(model: WorkspaceModel, group: string, step: 1 | -1, staysInGroup: boolean): { group: string; tab: Tab } {
  const groups = groupsIn(model)
  const own = groups.find(({ id }) => id === (model.maximizedTabsetId ?? group)) ?? groups[0]!
  const tabs = (staysInGroup ? [own] : groups).flatMap(({ id, tabs }) => tabs.map((tab) => ({ group: id, tab: tab.id as Tab })))
  const at = tabs.findIndex(({ tab }) => tab === (own.selectedId ?? own.tabs[0]?.id))
  return tabs.at((at + step) % tabs.length)!
}

const added = (node: Node, group: string, tabs: Tab[]): Node =>
  node.type === "split" ? { ...node, children: node.children.map((each) => added(each, group, tabs)) }
    : node.id === group ? { ...node, selectedId: node.selectedId ?? node.tabs[0]?.id, tabs: [...node.tabs, ...tabs.map(made)] } : node

// The arrangement that was kept, or the usual one if it has a tab twice or one that is gone. Tabs that are new since come beside the first of `all`.
export function layoutFrom(stored: string, all: readonly Tab[], tab: Tab): WorkspaceModel {
  const kept = normalizeWorkspaceModel(parsed(stored))
  const has = kept ? tabsets(kept.root).flatMap(({ tabs }) => tabs.map(({ id }) => id as Tab)) : []
  if (!kept || has.length === 0 || new Set(has).size < has.length || !has.every((id) => all.includes(id))) return withShown(usual(all), tab)
  const group = groupOf(kept, has.includes(all[0]!) ? all[0]! : has[0]!)
  return withShown({ ...kept, root: added(kept.root, group, all.filter((id) => !has.includes(id))) }, tab)
}
