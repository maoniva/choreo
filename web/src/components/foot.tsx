import { ArrowDownIcon } from "lucide-react"
import { createContext, useContext, type ReactNode, type Ref } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"

// Where what floats over the foot of a page goes, once that is there. A panel of the dock has its own: null.
export const FootPlace = createContext<{ place: HTMLElement | null } | null>(null)

// At the bottom right of what opens at its newest, once the reader scrolled up.
export const ToNewest = ({ onPress }: { onPress: () => void }) => (
  <Button variant="outline" size="icon" className="absolute right-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] rounded-full shadow-sm dark:bg-secondary" aria-label="To the newest" onClick={onPress}><ArrowDownIcon /></Button>
)

// What floats over the foot of a chat or a thread: the message box. It is outside of what scrolls, or it would bounce with it, and what
// was said goes on behind it, down to the foot of the screen. In what scrolls only its room stays (`useStaysAtFoot`).
export function Foot({ box, children }: { box: Ref<HTMLDivElement>; children: ReactNode }) {
  const outside = useContext(FootPlace)
  const foot = <div ref={box} data-slot="chat-foot" className="reading pointer-events-none text-sm *:pointer-events-auto pb-[max(env(safe-area-inset-bottom),0.75rem)]">{children}</div>
  return <div data-slot="chat-room">{outside ? outside.place && createPortal(foot, outside.place) : foot}</div>
}
