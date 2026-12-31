import { useEffect } from "react"
import { useLive, type Spec } from "./live"
import { conversation, isTheirs, questionsIn, type Said } from "./posts"
import { store, useAllStored, useStored } from "./stored"

const keyOf = (of: string) => `seen ${of}`
const SINCE = "unread since"
// What was over before this browser first counted, and never opened in it, is not news. The rest is, until it is seen.
export function useUnread(specs: Spec[]): number[] {
  const { state, groups } = useLive()
  const [since, setSince] = useStored(SINCE)
  const seen = useAllStored(specs.map((spec) => keyOf(spec.key)))
  useEffect(() => { if (since === "") setSince(new Date().toISOString()) })
  return specs.map((spec, index) => {
    if (spec.status === "next") return 0
    const after = seen[index] || (spec.status === "past" || spec.status === "unknown" ? since || "9" : "")
    // Of one that is over, the state has only when each thing was said, beside the questions.
    const saidAt = state.saidAt[spec.key]
    const times = saidAt ? [...saidAt, ...questionsIn(spec).map(({ question }) => question.askedAt)] : conversation(groups, spec).filter(isTheirs).map((said) => said.at)
    return times.filter((at) => at > after).length
  })
}
// Marks what is on the page as seen, while it is `on` the screen and the page itself is.
export function useSeen(of: string, all: Said[], on: boolean) {
  const newest = all.at(-1)?.at ?? ""
  useEffect(() => {
    const mark = () => { if (on && !document.hidden && newest !== "") store(keyOf(of), newest) }
    mark()
    document.addEventListener("visibilitychange", mark)
    return () => document.removeEventListener("visibilitychange", mark)
  }, [of, newest, on])
}
