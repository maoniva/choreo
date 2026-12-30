import type { ComponentProps, MouseEvent, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { useLive, useNow, type Agent } from "@/lib/live"
import { openThread, threadHref, threadIn } from "@/lib/route"
import { age, ago } from "@/lib/words"

export function useThreadUrl() {
  const { state } = useLive()
  return (thread: string) => `t3code://threads/${encodeURIComponent(state.environmentId)}/${encodeURIComponent(thread)}`
}
// A cloud session is only on claude.ai, and a thread is read here.
export const agentUrl = (agent: Agent) => agent.url ?? (agent.threadId ? threadHref(agent.threadId) : "#")

// A link to an app stays in this tab, where a new one would be left empty, and so does one to a part of this page.
export function OutLink({ href, onClick, ...props }: ComponentProps<"a"> & { href: string }) {
  const thread = href.startsWith("#") ? threadIn(href) : null
  const press = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (thread === null || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    openThread(thread)
  }
  return <a href={href} onClick={press} {...(/^(t3code:|itms-services:|choreo:|#)/.test(href) ? {} : { target: "_blank", rel: "noopener" })} {...props} />
}
export function ButtonLink({ href, children, variant = "outline", size = "sm", ...props }: { href: string; children: ReactNode } & Omit<ComponentProps<typeof Button>, "render">) {
  return <Button nativeButton={false} variant={variant} size={size} render={<OutLink href={href} />} {...props}>{children}</Button>
}
export function Age({ since, past = false }: { since: string; past?: boolean }) {
  const now = useNow()
  return <time dateTime={since} title={new Date(since).toLocaleString()}>{(past ? ago : age)(since, now)}</time>
}
