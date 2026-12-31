import { useLayoutEffect, useRef, type ReactNode } from "react"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TITLES } from "@/lib/layout"
import type { Tab } from "@/lib/route"
import { cn } from "@/lib/utils"

const PEEK = 32 // Of the tab beside the open one, to show that the row goes on.

// The tabs of a page in one row, which scrolls sideways where they do not fit, with the open one in view.
export function TabRow({ tabs, open, onPress, count, landed, className }: { tabs: readonly Tab[]; open: Tab; onPress?: (tab: Tab) => void; count?: ReactNode; landed?: ReactNode; className?: string }) {
  const row = useRef<HTMLDivElement>(null)
  // Again once the row or a tab changes its size, as with the count on the chat's.
  useLayoutEffect(() => {
    const own = row.current!
    const look = () => {
      // Only then is a sideways swipe the row's. Else it goes back to the list, as elsewhere on the page.
      own.toggleAttribute("data-sideways", own.scrollWidth > own.clientWidth)
      const tab = own.querySelector(`[data-tab=${open}]`)!.getBoundingClientRect()
      const { left, right } = own.getBoundingClientRect()
      // Not `scrollIntoView`, which would scroll the page too.
      if (tab.left < left + PEEK) own.scrollLeft -= left + PEEK - tab.left
      else if (tab.right > right - PEEK) own.scrollLeft += tab.right + PEEK - right
    }
    const resized = new ResizeObserver(look)
    for (const each of [own, ...own.children]) resized.observe(each)
    look()
    return () => resized.disconnect()
  }, [open])
  return (
    // One pixel over the line below it, on which the mark of the open tab is.
    <TabsList ref={row} variant="line" className={cn("not-data-sideways:touch-pan-y -mb-px flex w-full justify-start gap-7 overflow-x-auto overflow-y-hidden overscroll-x-contain px-4 pt-0 pb-px [scrollbar-width:none] group-data-horizontal/tabs:h-[calc(2.5rem+1px)]", className)}>
      {tabs.map((tab) => (
        <TabsTrigger key={tab} data-tab={tab} value={tab} onClick={() => onPress?.(tab)} className="h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-1px]">{TITLES[tab]}{tab === "chat" && count}{tab === "tickets" && landed}</TabsTrigger>
      ))}
    </TabsList>
  )
}
