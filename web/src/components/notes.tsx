import { Editor } from "@tiptap/core"
import { Slice, type Schema } from "@tiptap/pm/model"
import type { EditorView } from "@tiptap/pm/view"
import { BoldIcon, CodeIcon, HeadingIcon, ItalicIcon, LinkIcon, ListChecksIcon, ListIcon, ListOrderedIcon, TextQuoteIcon, TriangleAlertIcon, type LucideIcon } from "lucide-react"
import { useEffect, useReducer, useRef, useState } from "react"
import { Prose } from "@/components/prose"
import { TryAgain } from "@/components/status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Toggle } from "@/components/ui/toggle"
import { useNotes } from "@/lib/notes"
import type { NotesState } from "@/lib/notes-keeper"
import { EXTENSIONS, fromMarkdown, isLink, partToMarkdown, toMarkdown } from "@/lib/notes-markdown"
import { isOnlyColoured, withoutStyles } from "@/lib/notes-paste"

// The notes of a project, which are saved as they are typed. It needs only the project's id.
export function Notes({ project }: { project: string }) {
  const notes = useNotes(project)
  if (notes.text === null) return notes.failure?.lasting
    ? <Empty role="alert"><EmptyHeader><EmptyTitle>The notes could not be loaded</EmptyTitle><EmptyDescription>{notes.failure.message}</EmptyDescription></EmptyHeader><EmptyContent><TryAgain of={[notes.failure]} /></EmptyContent></Empty>
    : <Empty><Spinner className="size-6 text-muted-foreground" /></Empty>
  return <Page {...notes} text={notes.text} />
}

const SAYS: Record<NotesState["status"], string> = { saved: "Saved", saving: "Saving…", waiting: "Not saved yet", refused: "Not saved", conflict: "Not saved yet" }
type PageProps = Omit<NotesState, "text"> & { text: string; write: (text: string) => void; settle: (which: "mine" | "other" | "both") => void }
function Page({ text, given, status, problem, other, write, settle }: PageProps) {
  const { place, editor } = useEditor(text, given, write)
  return (
    <div className="flex flex-1 flex-col">
      <div className="sticky top-[calc(var(--top)+2.5rem+1px)] z-10 border-b bg-background">
        <Toolbar editor={editor}><p role="status" className="shrink-0 pr-4 pl-2 text-xs text-muted-foreground">{SAYS[status]}</p></Toolbar>
        {problem && status !== "conflict" && <p role="alert" className="px-4 pb-2 text-sm text-destructive">{problem} {status === "waiting" ? "What you write is kept on this device and saved once it can be." : "What you write is kept on this device."}</p>}
      </div>
      {other && <Conflict other={other.text} settle={settle} />}
      <div ref={place} className="flex flex-1 flex-col" />
    </div>
  )
}

function Conflict({ other, settle }: { other: string; settle: PageProps["settle"] }) {
  return (
    <Alert className="mx-4 mt-4 w-auto">
      <TriangleAlertIcon />
      <AlertTitle>Another device changed these notes too</AlertTitle>
      <AlertDescription>
        <p>Below is what you wrote here. It is kept on this device until you choose.</p>
        <details className="mb-3"><summary className="cursor-pointer py-1 text-foreground">What the other device saved</summary>
          {other === "" ? <p>Nothing: it emptied them.</p> : <Prose text={other} className="mt-1 max-h-72 overflow-y-auto rounded-md border p-3 text-foreground" />}
        </details>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => settle("both")}>Keep both</Button>
          <Button size="sm" variant="outline" onClick={() => settle("mine")}>Only what is here</Button>
          <Button size="sm" variant="outline" onClick={() => settle("other")}>Only the other</Button>
        </div>
      </AlertDescription>
    </Alert>
  )
}

const SHOWN_ABOVE = 110 // The header and what sticks below it.
const SHOWN_BELOW = 24
// Tiptap in `place`. It takes `text` again whenever `given` changes, and says with `write` what it holds after each change.
function useEditor(text: string, given: number, write: (text: string) => void) {
  const place = useRef<HTMLDivElement>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const now = useRef({ text, write })
  now.current = { text, write }
  const held = useRef("") // What it holds, as the editor writes it, which can differ a little from the text it was given.
  const takeText = useRef<() => void>(() => {})
  const lastGiven = useRef(given)
  useEffect(() => {
    const pastedSlice = (pasted: string, schema: Schema) => Slice.maxOpen(fromMarkdown(pasted.replace(/\r\n?/g, "\n"), schema).content)
    const margin = (keyboard = 0) => ({ top: SHOWN_ABOVE, right: 0, bottom: SHOWN_BELOW + keyboard, left: 0 })
    const props = {
      attributes: { class: "notes prose reading", role: "textbox", "aria-multiline": "true", "aria-label": "Notes" },
      clipboardTextSerializer: (copied: Slice, { state: { schema } }: EditorView) => partToMarkdown(copied, schema),
      // Pasted "as plain text", the signs stay signs, which is what the editor does without this.
      clipboardTextParser: (pasted: string, _: unknown, isPlain: boolean, { state: { schema } }: EditorView) =>
        (isPlain ? undefined! : pastedSlice(pasted, schema)),
      handlePaste: (view: EditorView, { clipboardData }: ClipboardEvent) => {
        const [text, html, mode] = ["text/plain", "text/html", "vscode-editor-data"].map((type) => clipboardData?.getData(type) ?? "") as [string, string, string]
        if (!text || !html || view.state.selection.$from.parent.type.spec.code || !isOnlyColoured(html, mode)) return false
        view.dispatch(view.state.tr.replaceSelection(pastedSlice(text, view.state.schema)).scrollIntoView())
        return true
      },
      transformPastedHTML: withoutStyles,
      handleClickOn: (_: EditorView, __: number, ___: unknown, ____: number, event: MouseEvent) => {
        const link = (event.target as Element).closest?.("a")
        if (!link || !isLink(link.href)) return false
        window.open(link.href, "_blank", "noopener,noreferrer")
        return true
      },
      scrollMargin: margin(), scrollThreshold: margin(),
    }
    // Its styles are in style.css, since the page allows none that a script puts in.
    const made = new Editor({ element: place.current!, extensions: EXTENSIONS, injectCSS: false, editorProps: props })
    takeText.current = () => {
      const { state, view } = made
      const next = fromMarkdown(now.current.text, state.schema)
      const start = state.doc.content.findDiffStart(next.content)
      const end = state.doc.content.findDiffEnd(next.content)
      // Only what differs, so that the cursor stays where it is.
      if (start !== null && end) {
        const overlap = Math.max(0, start - Math.min(end.a, end.b))
        view.dispatch(state.tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap)).setMeta("addToHistory", false).setMeta("preventUpdate", true))
      }
      held.current = toMarkdown(made.state.doc)
    }
    takeText.current()
    made.on("update", () => {
      const markdown = toMarkdown(made.state.doc)
      if (markdown === held.current) return
      held.current = markdown
      now.current.write(markdown)
    })
    made.on("transaction", redraw)
    setEditor(made)
    // The iPhone app's keyboard covers the page, and what is written has to stay above it.
    const follow = ({ detail: { height } }: WindowEventMap["keyboard"]) => {
      made.setOptions({ editorProps: { ...props, scrollMargin: margin(height), scrollThreshold: margin(height) } })
      if (height > 0 && made.isFocused) made.commands.scrollIntoView()
    }
    addEventListener("keyboard", follow)
    return () => { removeEventListener("keyboard", follow); setEditor(null); made.destroy() }
  }, [])
  useEffect(() => { if (lastGiven.current !== given) { lastGiven.current = given; takeText.current() } }, [given])
  return { place, editor }
}

type Kind = { name: string; icon: LucideIcon; is: (editor: Editor) => boolean; press: (editor: Editor) => void }
const KINDS: Kind[] = [
  { name: "Heading", icon: HeadingIcon, is: (editor) => editor.isActive("heading"), press: (editor) => {
    const level = editor.getAttributes("heading").level ?? 2
    editor.chain().focus().toggleHeading({ level }).run()
  } },
  { name: "Bold", icon: BoldIcon, is: (editor) => editor.isActive("bold"), press: (editor) => editor.chain().focus().toggleBold().run() },
  { name: "Italic", icon: ItalicIcon, is: (editor) => editor.isActive("italic"), press: (editor) => editor.chain().focus().toggleItalic().run() },
  { name: "List", icon: ListIcon, is: (editor) => editor.isActive("bulletList"), press: (editor) => editor.chain().focus().toggleBulletList().run() },
  { name: "Numbered list", icon: ListOrderedIcon, is: (editor) => editor.isActive("orderedList"), press: (editor) => editor.chain().focus().toggleOrderedList().run() },
  { name: "Checklist", icon: ListChecksIcon, is: (editor) => editor.isActive("taskList"), press: (editor) => editor.chain().focus().toggleTaskList().run() },
  { name: "Quote", icon: TextQuoteIcon, is: (editor) => editor.isActive("blockquote"), press: (editor) => editor.chain().focus().toggleBlockquote().run() },
  // Of marked words in a line, and otherwise a block.
  { name: "Code", icon: CodeIcon, is: (editor) => editor.isActive("code") || editor.isActive("codeBlock"), press: (editor) => {
    const { empty, $from, $to } = editor.state.selection
    const isInLine = editor.isActive("code") || (!empty && $from.sameParent($to) && !editor.isActive("codeBlock"))
    if (isInLine) editor.chain().focus().toggleCode().run(); else editor.chain().focus().toggleCodeBlock().run()
  } },
]

function Toolbar({ editor, children }: { editor: Editor | null; children: React.ReactNode }) {
  const [address, setAddress] = useState<string | null>(null) // Null while no link is being made.
  const stay = (event: React.PointerEvent | React.MouseEvent) => event.preventDefault() // The words stay marked, and a phone's keyboard open.
  const link = () => {
    const typed = address!.trim()
    const href = typed === "" || isLink(typed) ? typed : `https://${typed}`
    setAddress(null)
    const chain = editor!.chain().focus()
    if (href === "") chain.extendMarkRange("link").unsetLink().run()
    else if (editor!.state.selection.empty && !editor!.isActive("link")) chain.insertContent({ type: "text", text: typed, marks: [{ type: "link", attrs: { href } }] }).unsetMark("link").run()
    else chain.extendMarkRange("link").setLink({ href }).run()
  }
  return (
    <>
      <div className="flex items-center">
        <div role="toolbar" aria-label="Formatting" data-sideways className="flex min-w-0 flex-1 overflow-x-auto px-2 py-1">
          {KINDS.map(({ name, icon: Icon, is, press }) => (
            <Toggle key={name} className="shrink-0" aria-label={name} title={name} disabled={!editor} pressed={editor !== null && is(editor)} onMouseDown={stay} onPressedChange={() => press(editor!)}><Icon /></Toggle>
          ))}
          <Toggle className="shrink-0" aria-label="Link" title="Link" disabled={!editor} pressed={editor?.isActive("link") ?? false} onMouseDown={stay}
            onPressedChange={() => setAddress(address === null ? editor!.getAttributes("link").href ?? "" : null)}><LinkIcon /></Toggle>
        </div>
        {children}
      </div>
      {address !== null && (
        <form className="flex gap-2 px-4 pb-2" onSubmit={(event) => { event.preventDefault(); link() }}>
          <Input autoFocus aria-label="Address of the link" placeholder="https://" inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="off" value={address}
            onChange={(event) => setAddress(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setAddress(null); editor!.commands.focus() } }} />
          <Button type="submit" variant="outline">{address.trim() === "" && editor?.isActive("link") ? "Remove" : "Link"}</Button>
        </form>
      )}
    </>
  )
}
