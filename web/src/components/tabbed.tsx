import type { ReactNode, RefObject } from "react"
import { TabRow } from "@/components/tab-row"
import { Tabs } from "@/components/ui/tabs"
import { replaceWith, type Tab } from "@/lib/route"
import { useTopPart } from "@/lib/screen"
import { cn } from "@/lib/utils"

// A page whose tabs are in one row, under a top part that makes room as the reader scrolls. `line` shows at the edge of the row.
// `still`: the page has the height of the screen, and what is in it scrolls. `children` gets the class of each tab's content.
export function Tabbed({ tabs, tab, hrefOf, top, line, count, rowClass, stays = false, still = false, setSmall, children }: {
  tabs: readonly Tab[]; tab: Tab; hrefOf: (tab: Tab) => string; top: ReactNode; line?: ReactNode; count?: ReactNode; rowClass?: string
  stays?: boolean; still?: boolean; setSmall: (to: boolean) => void; children: (panel: string) => ReactNode
}) {
  const at = useTopPart(tab, stays, setSmall)
  return (
    <Tabs ref={at.page} value={tab} onValueChange={(to) => replaceWith(hrefOf(to as Tab))} className={cn("gap-0", still ? "h-[calc(100svh-var(--header))] flex-none" : "flex-1", at.pinned && "[--pinned:6rem]")}>
      <div className={cn("sticky z-10 shrink-0 bg-background", at.pinned ? "top-(--top)" : "top-[calc(var(--top)-var(--top-part))]", at.slides && "transition-[top] duration-200 ease-out motion-reduce:transition-none")}>
        <div ref={at.top}>{top}</div>
        <div ref={at.tabs} className="relative border-b">{line}<TabRow tabs={tabs} open={tab} onPress={at.press} count={count} className={rowClass} /></div>
      </div>
      {children(at.fills && !stays ? "min-h-[calc(100lvh-var(--header)-2.5rem-1px)]" : "")}
    </Tabs>
  )
}
