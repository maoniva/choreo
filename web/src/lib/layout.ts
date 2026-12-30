import { normalizeWorkspaceModel, type SplitNode, type TabsetNode, type WorkspaceModel } from "react-resizable-panels"
import { TABS, type Tab } from "./route.ts"

export const TITLES: Record<Tab, string> = { chat: "Chat", tickets: "Tickets", timeline: "Timeline", artifacts: "Artifacts" }

type Node = SplitNode | TabsetNode
const tabsets = (node: Node): TabsetNode[] => (node.type === "tabset" ? [node] : node.children.flatMap(tabsets))
export const groupsIn = ({ root }: WorkspaceModel) => tabsets(root)
export const groupOf = (model: WorkspaceModel, tab: Tab) => groupsIn(model).find(({ tabs }) => tabs.some(({ id }) => id === tab))!.id
const parsed = (text: string): unknown => { try { return JSON.parse(text) } catch { return null } }

const usual = (): WorkspaceModel => ({ version: 1, root: { type: "tabset", id: "all", tabs: TABS.map((id) => ({ id, title: TITLES[id], data: null, disableClose: true })) } })

// Which tabs are on the screen: the selected one of each group, or only of the group that covers the others.
export const shownIn = ({ root, maximizedTabsetId: over }: WorkspaceModel) =>
  tabsets(root).filter(({ id }) => !over || id === over).map(({ selectedId, tabs }) => (selectedId ?? tabs[0]?.id) as Tab)

const showing = (node: Node, tab: Tab): Node =>
  node.type === "split" ? { ...node, children: node.children.map((each) => showing(each, tab)) }
    : node.tabs.some(({ id }) => id === tab) ? { ...node, selectedId: tab } : node

export function withShown(model: WorkspaceModel, tab: Tab): WorkspaceModel {
  if (shownIn(model).includes(tab)) return model
  const root = showing(model.root, tab)
  const over = tabsets(root).find(({ id }) => id === model.maximizedTabsetId)
  return { ...model, root, maximizedTabsetId: over?.tabs.some(({ id }) => id === tab) ? over.id : undefined }
}

// The arrangement that was kept, or the usual one if it does not have each tab once, as when a tab is new since.
export function layoutFrom(stored: string, tab: Tab): WorkspaceModel {
  const kept = normalizeWorkspaceModel(parsed(stored))
  const has = kept ? tabsets(kept.root).flatMap(({ tabs }) => tabs.map(({ id }) => id)) : []
  const whole = has.length === TABS.length && TABS.every((id) => has.includes(id))
  return withShown(kept && whole ? kept : usual(), tab)
}
