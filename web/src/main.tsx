import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app"
import { app } from "./lib/app"
import { followKeyboard } from "./lib/keyboard"
import { keepNotesSaved } from "./lib/notes"
import { onVariant, variantNow } from "./prototype/variants"
import "./style.css"

if (app) document.documentElement.dataset.app = app.platform
if (app?.keyboard) followKeyboard()
keepNotesSaved()

const dark = matchMedia("(prefers-color-scheme: dark)")
const applyTheme = () => document.documentElement.classList.toggle("dark", variantNow("theme") === "auto" ? dark.matches : variantNow("theme") === "dark")
applyTheme()
dark.addEventListener("change", applyTheme)
onVariant(applyTheme)

// Without a listener for touches, iOS shows nothing on what is being pressed.
document.addEventListener("touchstart", () => {}, { passive: true })

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>)
