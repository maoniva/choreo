import { useCallback, useLayoutEffect, useRef, useState } from "react"

const NEAR = 60
const scrollToFoot = (behavior: ScrollBehavior) => window.scrollTo({ top: document.documentElement.scrollHeight, behavior })

// Opens a page at its foot, and stays there as the page grows until the reader scrolls up.
export function useStaysAtFoot() {
  const page = useRef<HTMLDivElement>(null)
  const [atFoot, setAtFoot] = useState(true)
  const stays = useRef(true)
  useLayoutEffect(() => {
    const look = () => {
      stays.current = document.documentElement.scrollHeight - window.scrollY - window.innerHeight < NEAR
      setAtFoot(stays.current)
    }
    const grown = new ResizeObserver(() => { if (stays.current) scrollToFoot("instant"); else look() })
    grown.observe(page.current!)
    window.addEventListener("scroll", look, { passive: true })
    return () => { grown.disconnect(); window.removeEventListener("scroll", look) }
  }, [])
  const toFoot = useCallback(() => { stays.current = true; scrollToFoot("smooth") }, [])
  return { page, atFoot, toFoot }
}
