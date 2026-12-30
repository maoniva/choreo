import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer"
import { useState, type ReactNode } from "react"
import { Drawer, DrawerContent } from "@/components/ui/drawer"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useIsMobile } from "@/hooks/use-mobile"

// Details beside the page, and on a phone from its foot, where a swipe closes them.
export function DetailSheet<Of>({ of, onClose, children }: { of: Of | null; onClose: () => void; children: (of: Of) => { title: ReactNode; about: ReactNode; body: ReactNode } }) {
  const mobile = useIsMobile()
  // What it showed stays while it slides away.
  const [last, setLast] = useState(of)
  if (of !== null && of !== last) setLast(of)
  const onOpenChange = (open: boolean) => { if (!open) onClose() }
  const shown = last === null ? null : children(last)
  const inside = shown && (
    <>
      <SheetHeader className="border-b md:pr-12">
        <SheetTitle>{shown.title}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-x-1.5">{shown.about}</SheetDescription>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] select-text">{shown.body}</div>
    </>
  )
  if (!mobile) return <Sheet open={of !== null} onOpenChange={onOpenChange}><SheetContent className="gap-0 data-[side=right]:sm:max-w-lg">{inside}</SheetContent></Sheet>
  return (
    <Drawer open={of !== null} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerPrimitive.VirtualKeyboardProvider>
        <DrawerContent className="data-[swipe-axis=y]:[--drawer-content-max-height:90dvh]">{inside}</DrawerContent>
      </DrawerPrimitive.VirtualKeyboardProvider>
    </Drawer>
  )
}
