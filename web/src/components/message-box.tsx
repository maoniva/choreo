import { ArrowUpIcon } from "lucide-react"
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { FieldError } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { sendsWith } from "@/lib/keys"
import { cn } from "@/lib/utils"

// Where the owner writes to an agent. `above` stands in the box, over the text, and `beside` next to its button. While it is `sending` the text cannot change.
// `ready` says whether it can go, where that is not for the text alone to say. Without `hasText` there is only what is above.
export function MessageBox({ input, label, placeholder, text, onText, maxLength, error, disabled = false, sending = false, canSend = true, above, beside, name, hasText = true, ready = text.trim() !== "", submit = { label: "Send" }, onSubmit }: {
  input?: RefObject<HTMLTextAreaElement | null>; label: string; placeholder: string; text: string; onText: (text: string) => void; maxLength: number
  error: string | null; disabled?: boolean; sending?: boolean; canSend?: boolean; above?: ReactNode; beside?: ReactNode
  name?: string; hasText?: boolean; ready?: boolean; submit?: { label: string; icon?: ReactNode }; onSubmit: () => void
}) {
  const own = useRef<HTMLTextAreaElement>(null)
  const box = input ?? own
  // From the length at which one line no longer holds it, the text has the whole width and the button goes below it.
  const [wrapsAt, setWrapsAt] = useState(Infinity)
  const tall = Boolean(above) || text.includes("\n") || text.length >= wrapsAt
  useLayoutEffect(() => { if (text === "") setWrapsAt(Infinity); else if (!tall && box.current && box.current.scrollHeight > 50) setWrapsAt(text.length) }, [text, tall, box])
  return (
    <form aria-label={name} className="pointer-events-none! mx-auto w-full max-w-3xl px-4 pt-1 *:pointer-events-auto" onSubmit={(event) => { event.preventDefault(); onSubmit() }}>
      {error && <FieldError className="pb-1">{error}</FieldError>}
      <InputGroup className="composer min-h-[50px]" data-tall={tall || undefined}>
        {above}
        {hasText && <InputGroupTextarea ref={box} aria-label={label} placeholder={placeholder} disabled={disabled} readOnly={sending} rows={1} maxLength={maxLength}
          className={cn("max-h-40 min-h-0 px-4.5 text-base leading-6 md:text-base", tall ? "pt-3 pb-0" : "py-[13px]")}
          value={text} onChange={(event) => onText(event.target.value)}
          onKeyDown={sendsWith(onSubmit)} />}
        <InputGroupAddon align={tall ? "block-end" : "inline-end"} className={tall ? "justify-end px-[9px] pt-1 pb-[9px]" : "py-0 pr-[13px]"}>
          {beside}
          <InputGroupButton type="submit" size="icon-sm" className="size-8 rounded-full bg-blue-600 text-white hover:bg-blue-600/90 hover:text-white disabled:bg-foreground/10 disabled:text-muted-foreground disabled:opacity-100 dark:hover:bg-blue-600/90" aria-label={submit.label} disabled={!ready || disabled || sending || !canSend}>{sending ? <Spinner /> : submit.icon ?? <ArrowUpIcon className="size-5" />}</InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
