import { useLive } from "./live"
import type { ShownWorkspace } from "../../../src/shared.ts"

export const byName = (a: ShownWorkspace, b: ShownWorkspace) => (a.name < b.name ? -1 : 1)
// Under what this browser keeps whether a workspace is folded in the sidebar.
export const foldKey = (workspace: string) => `fold ${workspace}`

export const nameIn = (all: ShownWorkspace[], workspace: string) => all.find(({ id }) => id === workspace)?.name ?? workspace
// An issue as its workspace writes it, such as #12.
export function useLabel() {
  const { workspaces } = useLive().state
  return (workspace: string, issue: string) => `${workspaces.find(({ id }) => id === workspace)?.prefix ?? ""}${issue}`
}
// What the page calls the site that an address leads to.
export const siteIn = (all: ShownWorkspace[], url: string) => all.find(({ site }) => new URL(site).host === new URL(url).host)?.tracker ?? new URL(url).host
