import type { KeyboardEvent } from "react"

// Command and Enter sends what is written, or Control and Enter where there is no Command key. Enter alone is a new line.
export const sendsWith = (send: () => void) => (event: KeyboardEvent) => {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return
  event.preventDefault()
  if (!event.repeat) send()
}
