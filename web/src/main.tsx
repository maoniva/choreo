import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app"
import { app } from "./lib/app"
import { followKeyboard } from "./lib/keyboard"
import { keepNotesSaved } from "./lib/notes"
import "./style.css"

if (app) document.documentElement.dataset.app = app.platform
if (app?.keyboard) followKeyboard()
keepNotesSaved()

const dark = matchMedia("(prefers-color-scheme: dark)")
// PROTOTYPE: ?theme= is over the system's.
const applyTheme = () => { const said = new URLSearchParams(location.search).get("theme"); document.documentElement.classList.toggle("dark", said ? said === "dark" : dark.matches) }
applyTheme()
dark.addEventListener("change", applyTheme)
addEventListener("params", applyTheme)

// Without a listener for touches, iOS shows nothing on what is being pressed.
document.addEventListener("touchstart", () => {}, { passive: true })

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>)
