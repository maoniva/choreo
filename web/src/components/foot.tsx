import { createContext, useContext, type ReactNode, type Ref } from "react"
import { createPortal } from "react-dom"

// Where what floats over the foot of a page goes, once that is there. A panel of the dock has its own: null.
export const FootPlace = createContext<{ place: HTMLElement | null } | null>(null)

// What floats over the foot of a chat or a thread: the message box. It is outside of what scrolls, or it would bounce with it, and what
// was said goes on behind it, down to the foot of the screen. In what scrolls only its room stays (`useStaysAtFoot`).
export function Foot({ box, children }: { box: Ref<HTMLDivElement>; children: ReactNode }) {
  const outside = useContext(FootPlace)
  const foot = <div ref={box} data-slot="chat-foot" className="reading pointer-events-none text-sm *:pointer-events-auto pb-[max(env(safe-area-inset-bottom),0.75rem)]">{children}</div>
  return <div data-slot="chat-room">{outside ? outside.place && createPortal(foot, outside.place) : foot}</div>
}
