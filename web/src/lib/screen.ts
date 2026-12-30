import { useLayoutEffect } from "react"

// A chat fills the screen and scrolls inside it. On iOS the keyboard covers the page without making it smaller, so
// there the page follows what is left to see. Any other page scrolls as a whole, which is what lets Safari shrink its bar.
export function useFitToScreen(fits: boolean) {
  useLayoutEffect(() => {
    const seen = window.visualViewport
    if (!fits || !seen) return
    const fit = () => {
      if (seen.scale > 1.01) return // Zoomed in: let it be.
      document.documentElement.style.setProperty("--seen-height", `${seen.height}px`)
      if (window.scrollY !== 0) window.scrollTo(0, 0)
    }
    fit()
    seen.addEventListener("resize", fit)
    return () => seen.removeEventListener("resize", fit)
  }, [fits])
}
