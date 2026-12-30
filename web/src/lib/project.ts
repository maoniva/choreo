import { useLive } from "./live"
import { useStored } from "./stored"

// The project the sidebar, the feed and the messages keep to, or null for all of them.
export function useProject() {
  const { state } = useLive()
  const [stored, setStored] = useStored("project")
  const projects = [...new Set([...state.specs, ...state.past].map((spec) => spec.project))].sort()
  const project = projects.includes(stored) ? stored : null
  return { project, projects, setProject: (to: string | null) => setStored(to ?? "") }
}
