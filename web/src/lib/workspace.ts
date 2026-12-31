import { projectsIn, useLive } from "./live"
import { useStored } from "./stored"
import type { ShownWorkspace } from "../../../src/shared.ts"

export const byName = (a: ShownWorkspace, b: ShownWorkspace) => (a.name < b.name ? -1 : 1)
// The workspace the list of projects keeps to, or null for all of them. This browser keeps its name, under what a workspace was called before.
export function useWorkspace() {
  const { state } = useLive()
  const [stored, setStored] = useStored("project")
  const used = new Set([...state.specs, ...state.past, ...projectsIn(state)].map((each) => each.workspace))
  const workspaces = state.workspaces.filter(({ id }) => used.has(id)).sort(byName)
  const workspace = workspaces.find(({ name }) => name === stored) ?? null
  return { workspace, workspaces, setWorkspace: (to: ShownWorkspace | null) => setStored(to?.name ?? "") }
}

export const nameIn = (all: ShownWorkspace[], workspace: string) => all.find(({ id }) => id === workspace)?.name ?? workspace
// An issue as its workspace writes it, such as #12.
export function useLabel() {
  const { workspaces } = useLive().state
  return (workspace: string, issue: string) => `${workspaces.find(({ id }) => id === workspace)?.prefix ?? ""}${issue}`
}
// What the page calls the site that an address leads to.
export const siteIn = (all: ShownWorkspace[], url: string) => all.find(({ site }) => new URL(site).host === new URL(url).host)?.tracker ?? new URL(url).host
