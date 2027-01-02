import { useMemo } from "react"
import { cn } from "@/lib/utils"
import { useNumbers } from "@/components/ticket-number"
import { markdown } from "@/lib/markdown"

// `markdown` escapes every character of the writer's, so none of their html gets here.
const NONE = {}
export function Prose({ text, pictures = NONE, className }: { text: string; pictures?: Record<string, string>; className?: string }) {
  const numbers = useNumbers()
  const html = useMemo(() => ({ __html: markdown(text, pictures, numbers) }), [text, pictures, numbers])
  return <div className={cn("prose", className)} dangerouslySetInnerHTML={html} />
}
