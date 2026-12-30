import type { ComponentProps, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { useLive, useNow, type Agent } from "@/lib/live"
import { useStored } from "@/lib/stored"
import { age, ago } from "@/lib/words"

const touch = /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
export function useOpensIn(): ["app" | "browser", (to: string) => void] {
  const [stored, setStored] = useStored("opens-in")
  return [stored === "app" || stored === "browser" ? stored : touch ? "app" : "browser", setStored]
}
export function useThreadUrl() {
  const { state } = useLive()
  const [opensIn] = useOpensIn()
  return (thread: string) => {
    const path = `${encodeURIComponent(state.environmentId)}/${encodeURIComponent(thread)}`
    return opensIn === "app" ? `t3code://threads/${path}` : `http://${location.hostname}:${state.t3Port}/${path}`
  }
}
export function useAgentUrl() {
  const threadUrl = useThreadUrl()
  return (agent: Agent) => agent.url ?? (agent.threadId ? threadUrl(agent.threadId) : "#")
}

// A link to an app stays in this tab: a new one would be left empty.
export function OutLink({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  return <a href={href} {...(href.startsWith("t3code:") ? {} : { target: "_blank", rel: "noopener" })} {...props} />
}
export function ButtonLink({ href, children, variant = "outline", size = "sm", ...props }: { href: string; children: ReactNode } & Omit<ComponentProps<typeof Button>, "render">) {
  return <Button nativeButton={false} variant={variant} size={size} render={<OutLink href={href} />} {...props}>{children}</Button>
}
export function Age({ since, past = false }: { since: string; past?: boolean }) {
  const now = useNow()
  return <time dateTime={since} title={new Date(since).toLocaleString()}>{(past ? ago : age)(since, now)}</time>
}
