import { useEffect, useRef } from "react"
import type { State } from "@/lib/live"

// The Mac or iPhone app this page shows in (src-tauri), which says so before the page loads. In a browser there is none.
// With `frames`, the page can frame artifacts, which others open in a browser. With `photos`, it saves pictures to Photos. With `keyboard`, it tells the page of the keyboard and does nothing about it itself, and has no back gesture. Older builds differ.
declare global { interface Window { choreoApp?: { platform: "macos" | "ios"; build: number; frames?: true; keyboard?: true; photos?: true } } }
export const app = window.choreoApp ?? null

const JUST_NOW_MS = 5000
const loaded = () => new Set([...document.querySelectorAll<HTMLElement>("script[src], link[href]")].map((each) => each.getAttribute("src") ?? each.getAttribute("href")))
export const isTyping = () => document.activeElement?.matches("input:not([type=checkbox], [type=radio]), textarea, [contenteditable=true]") === true && document.hasFocus()

// An app stays open for days, where a browser's tab is loaded anew. So it takes a newer page when nobody is looking: when
// its window is not the one in use, or as it is opened again. What was typed is kept, and the address too.
export function useNewestPage({ page }: State) {
  const seenSince = useRef(Date.now())
  useEffect(() => {
    if (!app || page.length === 0 || page.every((file) => loaded().has(file))) return
    const take = () => { if (!isTyping() && (document.hidden || !document.hasFocus() || Date.now() - seenSince.current < JUST_NOW_MS)) location.reload() }
    take()
    addEventListener("blur", take)
    return () => removeEventListener("blur", take)
  }, [page])
  useEffect(() => {
    const seen = () => { if (!document.hidden) seenSince.current = Date.now() }
    document.addEventListener("visibilitychange", seen)
    return () => document.removeEventListener("visibilitychange", seen)
  }, [])
}

// Where to get the app, or a newer one than this.
export const appLink = ({ apps }: State): { href: string; label: string } | null => {
  const toInstall = `itms-services://?action=download-manifest&url=${encodeURIComponent(`${location.origin}/app/ios.plist`)}`
  if (app?.platform === "macos") return apps.mac !== null && apps.mac > app.build ? { href: "choreo:update", label: "Update the app" } : null
  if (apps.ios === null) return null
  if (app) return apps.ios > app.build ? { href: toInstall, label: "Update the app" } : null
  return /iPhone/.test(navigator.userAgent) ? { href: toInstall, label: "Get the app" } : null
}
