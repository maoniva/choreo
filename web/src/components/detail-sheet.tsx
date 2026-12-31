import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer"
import { useState, type ReactNode } from "react"
import { Drawer, DrawerContent } from "@/components/ui/drawer"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { isViewing } from "@/components/viewer"
import { useIsMobile } from "@/hooks/use-mobile"
import { useThreadRoute } from "@/lib/route"
import { cn } from "@/lib/utils"
import { PrototypeBar } from "@/prototype/variant"

// Details beside the page, and on a phone from its foot, where a swipe closes them. They make way for a thread that is
// opened from them, and are there again after it.
export function DetailSheet({ open: isOpen, onClose, title, about, children, bare = false, className = "data-[side=right]:sm:max-w-lg" }: { bare?: boolean; className?: string; open: boolean; onClose: () => void; title: ReactNode; about?: ReactNode; children: ReactNode }) {
  const mobile = useIsMobile()
  const open = useThreadRoute() === null && isOpen
  const onOpenChange = (to: boolean) => { if (!to && !isViewing()) onClose() }
  // PROTOTYPE: `bare` leaves the header and the scrolling to what is inside.
  const inside = bare ? <>{children}<PrototypeBar /></> : (
    <>
      <SheetHeader className="gap-1 pr-12 max-md:pr-4">
        <SheetTitle className="leading-snug wrap-anywhere">{title}</SheetTitle>
        {about && <SheetDescription className="flex flex-wrap items-center gap-x-1.5">{about}</SheetDescription>}
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-pb-[calc(var(--keyboard,0px)+1rem)] pb-[calc(max(env(safe-area-inset-bottom),var(--keyboard,0px))+1rem)] select-text">{children}</div>
      <PrototypeBar />
    </>
  )
  if (!mobile) return <Sheet open={open} onOpenChange={onOpenChange}><SheetContent className={cn("gap-0", className)}>{inside}</SheetContent></Sheet>
  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerPrimitive.VirtualKeyboardProvider>
        <DrawerContent className="data-[swipe-axis=y]:[--drawer-content-height:90dvh] data-[swipe-axis=y]:[--drawer-content-max-height:90dvh]">{inside}</DrawerContent>
      </DrawerPrimitive.VirtualKeyboardProvider>
    </Drawer>
  )
}
