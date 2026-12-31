import type { ShownWorkspace } from "../../../src/workspaces.ts"
import { useLive } from "./live"
import { useStored } from "./stored"

// The workspace the list of specs keeps to, or null for all of them. This browser keeps its name, under what a workspace was called before.
export function useWorkspace() {
  const { state } = useLive()
  const [stored, setStored] = useStored("project")
  const used = new Set([...state.specs, ...state.past].map((spec) => spec.workspace))
  const workspaces = state.workspaces.filter(({ id }) => used.has(id)).sort((a, b) => (a.name < b.name ? -1 : 1))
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
