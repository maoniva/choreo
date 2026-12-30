import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app"
import "./style.css"

const dark = matchMedia("(prefers-color-scheme: dark)")
const applyTheme = () => document.documentElement.classList.toggle("dark", dark.matches)
applyTheme()
dark.addEventListener("change", applyTheme)

// On iOS the keyboard covers the page without making it smaller, so the page follows what is left to see.
const seen = window.visualViewport
const fitToScreen = () => {
  if (!seen || seen.scale > 1.01) return // Zoomed in: let it be.
  document.documentElement.style.setProperty("--seen-height", `${seen.height}px`)
  if (window.scrollY !== 0) window.scrollTo(0, 0)
}
fitToScreen()
seen?.addEventListener("resize", fitToScreen)

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>)
