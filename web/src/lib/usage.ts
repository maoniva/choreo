import type { UsageWindow } from "../../../src/shared.ts"

export type Pace = "ahead" | "behind" | "empty"
export const PACES: Record<Pace, string> = { ahead: "Ahead of the week", behind: "Behind the week", empty: "Nearly empty" }
export const OLD_MS = 30 * 60_000

// How much of a window is left and how much of its time, both in percent. `percent` is `left` as it is written, rounded. Null where that is not known, as after its reset.
export const leftIn = (window: UsageWindow | null, now: number): { left: number; percent: number; time: number; pace: Pace } | null => {
  const remains = window ? Date.parse(window.resetsAt) - now : 0
  if (!window || remains <= 0) return null
  const left = 100 - window.used
  const time = Math.min(100, (remains / (window.minutes * 60_000)) * 100)
  return { left, percent: Math.round(left), time, pace: left < 10 ? "empty" : left < time ? "behind" : "ahead" }
}
