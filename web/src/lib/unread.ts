import { useEffect } from "react"
import { isTheirs, type Said } from "./posts"
import { store, useStored } from "./stored"

const keyOf = (of: string) => `seen ${of}`
export function useUnread(of: string, all: Said[]) {
  const [seen] = useStored(keyOf(of))
  return all.filter((said) => isTheirs(said) && said.at > seen).length
}
// Marks what is on the page as seen, while the page itself is.
export function useSeen(of: string, all: Said[]) {
  const newest = all.at(-1)?.at ?? ""
  useEffect(() => {
    const mark = () => { if (!document.hidden && newest !== "") store(keyOf(of), newest) }
    mark()
    document.addEventListener("visibilitychange", mark)
    return () => document.removeEventListener("visibilitychange", mark)
  }, [of, newest])
}
