import { glide, scroller } from "@/lib/screen"

declare global { interface WindowEventMap { keyboard: CustomEvent<{ height: number; ms: number }> } }

const CURVE = "cubic-bezier(0.38, 0.7, 0.125, 1)" // The keyboard's own.
const ROOM = 16

// The iPhone app says when its keyboard comes, changes or goes, and how long that takes (src-tauri/src/ios.rs). The page keeps
// its size and goes on behind the keyboard, while the message box and what was said move up with it.
export function followKeyboard() {
  const root = document.documentElement
  root.dataset.inner = ""
  let up = 0
  let moved = 0
  addEventListener("keyboard", ({ detail: { height, ms } }) => {
    if (height === up) return
    const page = scroller()
    const before = page.scrollTop
    const room = document.querySelector<HTMLElement>("[data-slot=chat-room]")
    const had = room?.offsetHeight ?? 0
    root.style.setProperty("--keyboard", `${height}px`)
    root.style.setProperty("--keyboard-ms", `${ms}ms`)
    up = height
    const typedIn = document.activeElement
    if (typedIn?.closest("[data-slot=drawer-popup]")) return void typedIn.scrollIntoView({ block: "nearest", behavior: "smooth" })
    if (!room) return
    const more = room.offsetHeight - had
    // A question's own field moves only as far as it takes to be seen, or it could leave at the top.
    const inQuestion = height > 0 && typedIn?.closest("[data-said]")
    const by = height === 0 ? -moved : inQuestion ? Math.min(more, Math.max(0, typedIn!.getBoundingClientRect().bottom + ROOM - (innerHeight - room.offsetHeight))) : more
    page.scrollTop = before + by
    moved = height === 0 ? 0 : moved + by
    document.dispatchEvent(new Event("placed")) // Now, so that whoever keeps the page at its foot knows whether it still is.
    const went = page.scrollTop - before
    document.querySelector("[data-panel=chat] [role=log], [data-panel=thread] [role=log]")?.animate([{ translate: `0 ${went}px` }, { translate: "0 0" }], { duration: ms, easing: CURVE })
  })
  addEventListener("totop", () => glide(0))
  // Pulled down onto the keyboard, the page puts it away.
  let from: number | null = null
  addEventListener("touchstart", ({ touches }) => { from = up > 0 ? touches[0]!.clientY : null }, { passive: true })
  addEventListener("touchmove", ({ touches }) => {
    const edge = innerHeight - up
    if (from === null || from > edge || touches[0]!.clientY < edge) return
    from = null
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }, { passive: true })
}
