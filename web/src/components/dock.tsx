import type { TiptapEditorHTMLElement } from "@tiptap/core"
import { Maximize2Icon, Minimize2Icon } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { flushSync } from "react-dom"
import { Separator, TabsetMaximizeButton, useWorkspaceRef, Workspace, type Orientation, type WorkspaceClassNames, type WorkspaceImperativeHandle, type WorkspaceModel } from "react-resizable-panels"
import { FootPlace } from "@/components/foot"
import { buttonVariants } from "@/components/ui/button"
import { isViewing } from "@/components/viewer"
import { useIsMobile } from "@/hooks/use-mobile"
import { app, isTyping } from "@/lib/app"
import { goingFrom, groupOf, groupsIn, layoutFrom, selectedIn, shownIn, TITLES, withShown } from "@/lib/layout"
import { replaceWith, type Tab } from "@/lib/route"
import { glide, goToNewest, OPENS_AT_FOOT } from "@/lib/screen"
import { useStored } from "@/lib/stored"
import { cn } from "@/lib/utils"

const CLASSES: WorkspaceClassNames = {
  tabset: "flex h-full min-w-0 flex-col overflow-hidden bg-background",
  tabPanels: "min-h-0 flex-1",
  tabContent: "h-full",
  tabList: "flex min-w-0 flex-1 gap-7 overflow-x-auto [scrollbar-width:none]",
  tab: "relative flex shrink-0 cursor-default items-center gap-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset aria-selected:text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 aria-selected:after:bg-foreground group-[.active]/header:aria-selected:text-blue-600 group-[.active]/header:aria-selected:after:bg-blue-600 dark:group-[.active]/header:aria-selected:text-blue-400 dark:group-[.active]/header:aria-selected:after:bg-blue-400",
  toolbar: "flex shrink-0 items-center",
  dragPreview: "rounded-md border bg-popover px-3 py-1.5 text-sm font-medium text-popover-foreground shadow-md",
  dropIndicator: "rounded-md border-2 border-blue-600/60 bg-blue-600/15 transition-[inset] duration-150 motion-reduce:transition-none",
}

const HEADER = "group/header flex h-8 shrink-0 items-stretch border-b pr-2 pl-4 select-none"

const Divider = (orientation: Orientation) => (
  <Separator className={cn("bg-border outline-none transition-colors hover:bg-ring focus-visible:bg-ring data-[separator=active]:bg-ring", orientation === "horizontal" ? "w-px" : "h-px")} />
)
const Toolbar = () => (
  <TabsetMaximizeButton className={buttonVariants({ variant: "ghost", size: "icon-xs" })} aria-label="Fill the page" title={({ isMaximized }) => (isMaximized ? "Back beside the others" : "Fill the page")}>
    {({ isMaximized }) => (isMaximized ? <Minimize2Icon /> : <Maximize2Icon />)}
  </TabsetMaximizeButton>
)

// Gives a tab that shows the focus: where it can be written in, that.
const focus = (tab: string) => {
  const panel = document.querySelector<HTMLElement>(`[data-scrolls][data-panel=${tab}]`)
  const editor = panel?.querySelector<TiptapEditorHTMLElement>(".ProseMirror")?.editor
  if (editor) return editor.view.focus() // Its own way, which keeps the cursor and where the panel is scrolled to.
  ;(panel?.querySelector<HTMLElement>("[data-slot=chat-foot] textarea:enabled") ?? panel)?.focus({ preventScroll: true })
}

// A popover has the role of a dialog too, but the page goes on beside it.
const hasDialog = () => isViewing() || document.querySelector("[role=dialog]:not([data-slot=popover-content]), [role=alertdialog]") !== null

// Where a key leads: `step` tabs on, through all groups or only those of one.
const stepOf = ({ key, code, shiftKey, metaKey, ctrlKey, altKey }: KeyboardEvent): { step: 1 | -1; staysInGroup: boolean } | null => {
  if (altKey || !(metaKey || ctrlKey)) return null
  // Browsers keep Ctrl Tab to themselves.
  if (key === "Tab") return app?.platform === "macos" && !metaKey ? { step: shiftKey ? -1 : 1, staysInGroup: true } : null
  // By their sign, and by their place, since on many keyboards the signs need the Alt key.
  const step = "]}".includes(key) ? 1 : "[{".includes(key) ? -1 : code === "BracketRight" ? 1 : code === "BracketLeft" ? -1 : null
  return step && { step, staysInGroup: shiftKey }
}
const isFill = ({ key, code, shiftKey, metaKey, ctrlKey, altKey, isComposing }: KeyboardEvent) =>
  !metaKey && !ctrlKey && !altKey && !isComposing && (key === "`" || (code === "Backquote" && !shiftKey))

// Cmd or Ctrl with ] and [ goes through the tabs of all groups, and with Shift, or with Ctrl Tab in the Mac app, through those of one.
// ` fills the page with the group the reader is in, and brings the others back.
function useKeys(dock: RefObject<WorkspaceImperativeHandle | null>, active: string) {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const way = stepOf(event)
      if (!way && (!isFill(event) || isTyping())) return
      event.preventDefault() // Also with a dialog open, or the browser would go back with Cmd [.
      if (hasDialog()) return
      const model = dock.current!.getModel()
      if (!way) {
        if (event.repeat) return
        const held = document.activeElement as HTMLElement | null
        flushSync(() => { if (model.maximizedTabsetId) dock.current!.restoreTabset(); else dock.current!.maximizeTabset(active) })
        if (document.activeElement !== held) held?.focus({ preventScroll: true }) // Safari takes the focus from a panel that is moved.
        return
      }
      const { group, tab } = goingFrom(model, active, way.step, way.staysInGroup)
      flushSync(() => {
        if (model.maximizedTabsetId && model.maximizedTabsetId !== group) dock.current!.maximizeTabset(group)
        dock.current!.selectTab(tab)
      })
      focus(tab)
    }
    addEventListener("keydown", press)
    return () => removeEventListener("keydown", press)
  }, [dock, active])
}

// On a wide screen the tabs of a page can be arranged beside each other. A phone has them in one row, and so has the iPad's app, whose keyboard
// needs the page to scroll as a whole.
export function useHasDock() {
  const mobile = useIsMobile()
  return !mobile && !app?.keyboard
}

type Props = {
  tabs: readonly Tab[]; tab: Tab; hrefOf: (tab: Tab) => string
  kept: "layout" | "layout project" // Under which name the browser keeps the arrangement.
  show: (tab: Tab) => ReactNode // The same function until what it shows changes.
  count?: ReactNode // On the chat's tab.
}
// The tabs of a page on a wide screen: any of them can be dragged beside, above or below another. The arrangement is the same for every spec, and
// another for every project without one, and stays in this browser. The address names one that shows.
export function Dock({ tabs, tab: open, hrefOf, kept, show, count }: Props) {
  const [stored, setStored] = useStored(kept)
  const [first] = useState(() => layoutFrom(stored, tabs, open))
  const dock = useWorkspaceRef()
  const shown = useRef(shownIn(first))
  const selected = useRef(selectedIn(first))
  // Tabs that were gone to and have yet to show. One that was only covered, by a panel that filled the page, is not among them.
  const opened = useRef(new Set<Tab>())
  // The tab the address names. `open` follows it only later, and would bring a tab back that was left meanwhile.
  const named = useRef(open)
  // The group the reader is in, by a press or the focus. The dock itself only knows of those in a header.
  const [active, setActive] = useState(() => groupOf(first, open))
  useKeys(dock, active)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const own = root.current!
    const enters = ({ target }: Event) => { const group = (target as Element).closest<HTMLElement>("[data-tabset-id]")?.dataset.tabsetId; if (group) setActive(group) }
    // Or Safari, as a tab is dragged, selects the words it passes and scrolls the panels.
    const holds = (event: MouseEvent) => { if ((event.target as Element).closest("[data-tabset-header]")) event.preventDefault() }
    own.addEventListener("mousedown", holds)
    own.addEventListener("focusin", enters)
    own.addEventListener("pointerdown", enters, true)
    return () => { own.removeEventListener("mousedown", holds); own.removeEventListener("focusin", enters); own.removeEventListener("pointerdown", enters, true) }
  }, [])
  const classes = useMemo((): WorkspaceClassNames => ({ ...CLASSES, header: ({ id }, { isRoot }) => cn(HEADER, id === active && !isRoot && "active") }), [active])
  useEffect(() => {
    named.current = open
    const now = dock.current!.getModel()
    const next = withShown(now, open)
    if (next !== now) dock.current!.setModel(next)
  }, [dock, open])
  const changed = (model: WorkspaceModel) => {
    setStored(JSON.stringify(model))
    const now = selectedIn(model)
    for (const tab of now) if (!selected.current.includes(tab)) opened.current.add(tab)
    selected.current = now
    const before = shown.current
    shown.current = shownIn(model)
    const news = shown.current.find((tab) => !before.includes(tab)) ?? shown.current[0]!
    if (!groupsIn(model).some(({ id }) => id === active)) setActive(groupOf(model, news))
    if (!shown.current.includes(named.current)) { named.current = news; replaceWith(hrefOf(news)) }
  }
  const panel = useCallback(({ id }: { id: string }) => <Panel tab={id as Tab} opened={opened.current}>{show(id as Tab)}</Panel>, [show])
  return (
    <Workspace workspaceRef={dock} defaultModel={first} onModelChanged={changed} classNames={classes} elementRef={root} className="min-h-0 flex-1" tabsetMinWidth="200px" tabsetMinHeight="80px"
      hiddenTabBehavior="activity" lazyTabContent renderSeparator={Divider} renderTabsetToolbar={Toolbar} renderTabContent={panel}
      renderTab={({ id }, props) => (
        <div {...props} onClick={(event) => {
          // A press on the tab that shows goes to its start, and in the chat, the timeline or a thread to its end.
          if (props["aria-selected"]) { const panel = document.querySelector(`[data-panel=${id}]`); if (panel && OPENS_AT_FOOT.includes(id as Tab)) goToNewest(panel); else if (panel) glide(0, panel) }
          flushSync(() => props.onClick?.(event))
          focus(id)
        }}>{TITLES[id as Tab]}{id === "chat" && count}</div>
      )} />
  )
}

function Panel({ tab, opened, children }: { tab: Tab; opened: Set<Tab>; children: ReactNode }) {
  // Safari forgets how far a panel was scrolled once another tab hides it, or it is moved. The effect runs each time it shows again.
  const panel = useRef<HTMLDivElement>(null)
  const place = useRef(0)
  useLayoutEffect(() => {
    const own = panel.current!
    const back = () => { own.scrollTop = place.current; own.dispatchEvent(new Event("putback")) }
    back()
    if (opened.delete(tab)) own.dispatchEvent(new Event("opened")) // A chat, a timeline or a thread then shows its newest.
    // Before the scroll that a move makes is told of, or that would count as the reader's.
    const moved = new MutationObserver((changes) => { if (changes.some(({ addedNodes }) => [...addedNodes].some((node) => node.contains(own)))) back() })
    moved.observe(own.closest("[data-workspace]")!, { childList: true, subtree: true })
    return () => moved.disconnect()
  }, [tab, opened])
  return (
    <div className="relative isolate h-full">{/* With what is behind the page in it (`Bounce` in timeline.tsx). */}
      <div ref={panel} onScroll={({ target, currentTarget: own }) => { if (target === own && own.clientHeight > 0) place.current = own.scrollTop }} data-panel={tab} data-scrolls tabIndex={-1} className="outline-none flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain text-sm">
        <FootPlace value={null}>{children}</FootPlace>
      </div>
    </div>
  )
}
