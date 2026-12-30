import { useMemo } from "react"
import { cn } from "@/lib/utils"
import { markdown } from "@/lib/markdown"

// `markdown` escapes every character of the writer's, so none of their html gets here.
export function Prose({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => ({ __html: markdown(text) }), [text])
  return <div className={cn("prose", className)} dangerouslySetInnerHTML={html} />
}
