import { RotateCwIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Spinner } from "@/components/ui/spinner"
import { refreshUsage, useLive } from "@/lib/live"
import { followPullDown } from "@/lib/pull-down"
import { cn } from "@/lib/utils"

const FAR = 48 // Pixels, from where it reads again once it is let go. It stays this high meanwhile.
const FURTHEST = 72
const SHOWN_MS = 500 // So that a quick answer is seen too.

// The first thing in what scrolls. That is pulled down from its top, by a finger or by scrolling on, to read again what the page shows and how much of Claude is used.
export function PullToRefresh() {
  const { refresh } = useLive()
  const reads = useRef(refresh)
  reads.current = refresh
  const own = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  const [held, setHeld] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let isBusy = false
    let isGone = false
    const stop = followPullDown(own.current!.parentElement!, {
      far: FAR,
      isOff: () => isBusy,
      moves: (by) => { setHeld(true); setHeight(Math.min(FURTHEST, by)) },
      ends: async (goes) => {
        setHeld(false)
        setHeight(goes ? FAR : 0)
        if (!goes) return
        isBusy = true
        setBusy(true)
        await Promise.all([reads.current(), refreshUsage(), new Promise((done) => setTimeout(done, SHOWN_MS))])
        isBusy = false
        if (isGone) return
        setBusy(false)
        setHeight(0)
      },
    })
    return () => { isGone = true; stop() }
  }, [])
  return (
    <div ref={own} data-slot="pull-to-refresh" style={{ height }} className={cn("flex shrink-0 items-center justify-center overflow-hidden text-muted-foreground", !held && "transition-[height] duration-200 motion-reduce:transition-none")}>
      {busy ? <Spinner aria-label="Refreshing" /> : height > 0 && <RotateCwIcon aria-hidden className={cn("size-4", height >= FAR && "text-foreground")} style={{ rotate: `${height * 5}deg`, opacity: Math.min(1, height / FAR) }} />}
    </div>
  )
}
