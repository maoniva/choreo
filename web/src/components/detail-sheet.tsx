import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer"
import { useState, type ReactNode, type RefObject } from "react"
import { Drawer, DrawerContent } from "@/components/ui/drawer"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { isViewing } from "@/components/viewer"
import { useIsMobile } from "@/hooks/use-mobile"
import { useThreadRoute } from "@/lib/route"

// Details beside the page, and on a phone from its foot, where a swipe closes them. They make way for a thread that is
// opened from them, and are there again after it. `initialFocus`: what has the focus as they open, if not the first that can.
export function DetailFrame({ open: isOpen, onClose, initialFocus, children }: { open: boolean; onClose: () => void; initialFocus?: RefObject<HTMLElement | null>; children: ReactNode }) {
  const mobile = useIsMobile()
  const open = useThreadRoute() === null && isOpen
  const onOpenChange = (to: boolean) => { if (!to && !isViewing()) onClose() }
  if (!mobile) return <Sheet open={open} onOpenChange={onOpenChange}><SheetContent initialFocus={initialFocus} className="gap-0 data-[side=right]:sm:max-w-lg">{children}</SheetContent></Sheet>
  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerPrimitive.VirtualKeyboardProvider>
        <DrawerContent initialFocus={initialFocus} className="data-[swipe-axis=y]:[--drawer-content-height:90dvh] data-[swipe-axis=y]:[--drawer-content-max-height:90dvh]">{children}</DrawerContent>
      </DrawerPrimitive.VirtualKeyboardProvider>
    </Drawer>
  )
}

type Parts = { title: ReactNode; about?: ReactNode; children: ReactNode }
// What is in them: a title, and below it what scrolls.
export const DetailParts = ({ title, about, children }: Parts) => (
  <>
    <SheetHeader className="gap-1 pr-12 max-md:pr-4">
      <SheetTitle className="leading-snug wrap-anywhere">{title}</SheetTitle>
      {about && <SheetDescription className="flex flex-wrap items-center gap-x-1.5">{about}</SheetDescription>}
    </SheetHeader>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-pb-[calc(var(--keyboard,0px)+1rem)] pb-[calc(max(env(safe-area-inset-bottom),var(--keyboard,0px))+1rem)] select-text">{children}</div>
  </>
)
export const DetailSheet = ({ open, onClose, ...parts }: Parts & { open: boolean; onClose: () => void }) => <DetailFrame open={open} onClose={onClose}><DetailParts {...parts} /></DetailFrame>

// The row of their tabs, with what belongs to the open one at its right.
export const DetailTabs = <Value extends string>({ tabs, children }: { tabs: { value: Value; name: string }[]; children?: ReactNode }) => (
  <div className="flex h-9 items-center justify-between gap-3 px-4">
    <TabsList variant="line" className="gap-7 p-0 group-data-horizontal/tabs:h-9">
      {tabs.map(({ value, name }) => <TabsTrigger key={value} value={value} className="h-full flex-none px-0 group-data-horizontal/tabs:after:bottom-[-1px]">{name}</TabsTrigger>)}
    </TabsList>
    {children}
  </div>
)
export const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="flex flex-col gap-2"><h3 className="font-medium">{title}</h3>{children}</section>
