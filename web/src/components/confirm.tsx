import { AlertDialog } from "@base-ui/react/alert-dialog"
import type { ReactElement } from "react"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"

type Props = { trigger: ReactElement; title: string; text: string; action: string; busy: boolean; error: string | null; onConfirm: () => void; onOpen: () => void }
// Asks before something that cannot be undone. It stays open until what holds it goes, or the owner closes it, so that it can say what went wrong.
export function Confirm({ trigger, title, text, action, busy, error, onConfirm, onOpen }: Props) {
  return (
    <AlertDialog.Root onOpenChange={(to) => { if (to) onOpen() }}>
      <AlertDialog.Trigger render={trigger} />
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/10 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-xs" />
        <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-1/2 gap-4 rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 transition duration-150 outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 sm:max-w-sm">
          <div className="grid gap-1.5">
            <AlertDialog.Title className="font-heading text-base font-medium wrap-anywhere">{title}</AlertDialog.Title>
            <AlertDialog.Description className="text-muted-foreground">{text}</AlertDialog.Description>
            {error && <FieldError>{error}</FieldError>}
          </div>
          <div className="flex justify-end gap-2">
            <AlertDialog.Close render={<Button variant="outline" />}>Cancel</AlertDialog.Close>
            <Button variant="destructive" disabled={busy} onClick={onConfirm}>{action}</Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
