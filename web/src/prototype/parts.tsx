// PROTOTYPE for issue #70. The small pieces that the variants put in different places.
import { BanIcon, BotIcon, ChevronRightIcon, CircleCheckIcon, CircleDashedIcon, CircleSlashIcon, CircleXIcon, CloudIcon, ExternalLinkIcon, FileTextIcon, GitPullRequestIcon, LightbulbIcon, LinkIcon, MessageSquareIcon, PackageIcon, WrenchIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Picture } from "@/components/artifacts"
import { Lines } from "@/components/description"
import { Age, OutLink, agentUrl } from "@/components/links"
import { Prose } from "@/components/prose"
import { StageIcon } from "@/components/stage-icon"
import { Failed, Title } from "@/components/status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { pictureLink } from "@/components/viewer"
import { useDetails, useLive, useNow, type Artifact, type Finding, type Post, type Spec, type Ticket, type TimelineRow } from "@/lib/live"
import { postsOf } from "@/lib/posts"
import { cn } from "@/lib/utils"
import { checksText, dayOf, inShort, lasting, mergeText, modelName, plural } from "@/lib/words"
import type { Check } from "../../../src/shared.ts"

const GOOD = "text-green-700 dark:text-green-400"
const BUSY = "text-amber-700 dark:text-amber-400"

export const Nothing = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <Empty className="py-10"><EmptyHeader><EmptyMedia variant="icon">{icon}</EmptyMedia><EmptyTitle>{title}</EmptyTitle><EmptyDescription>{children}</EmptyDescription></EmptyHeader></Empty>
)

// Folds what is under it.
export function Fold({ title, count, open = false, icon, children, about }: { title: ReactNode; count?: number; open?: boolean; icon?: ReactNode; about?: ReactNode; children: ReactNode }) {
  return (
    <Collapsible defaultOpen={open} className="group/fold">
      <CollapsibleTrigger className="flex min-h-10 w-full items-center gap-2 px-4 py-2 text-left text-sm font-medium outline-none select-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-open/fold:rotate-90" />
        {icon}<span>{title}</span>
        {count !== undefined && <span className="font-normal text-muted-foreground tabular-nums">{count}</span>}
        {about && <span className="ml-auto text-xs font-normal text-muted-foreground">{about}</span>}
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}

export const Alarms = ({ ticket }: { ticket: Ticket }) => (["stopped", "paused"] as const).map((each) => ticket[each] && (
  <Alert key={each} variant="destructive"><AlertTitle>{each === "stopped" ? "Stopped" : "Paused"}</AlertTitle><AlertDescription className="wrap-anywhere">{ticket[each]}</AlertDescription></Alert>
))

// --- The ticket's text

export function Words({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const { value, failure } = useDetails({ spec: spec.key, ticket: ticket.id, view: "issue" })
  if (!value) return failure?.lasting ? <Failed of={failure} /> : <Lines />
  return (
    <>
      {value.body?.trim() ? <Prose text={value.body} /> : <p className="text-muted-foreground">It has no description.</p>}
      <section className="flex flex-col gap-4 border-t pt-4">
        <h3 className="flex items-center gap-2 font-medium"><MessageSquareIcon className="size-4 text-muted-foreground" />{value.comments.length === 0 ? "No comments" : plural(value.comments.length, "comment")}</h3>
        {value.comments.map((each) => (
          <article key={each.id} className="flex flex-col gap-1.5">
            <p className="text-muted-foreground"><span className="font-medium text-foreground">{each.by}</span> · <Age since={each.at} past /></p>
            <Prose text={each.body} />
          </article>
        ))}
      </section>
    </>
  )
}

// --- Checks

const seconds = (from: string, to: string) => {
  const all = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))
  return all < 60 ? `${all}s` : all < 3600 ? `${Math.floor(all / 60)}m ${all % 60 ? `${all % 60}s` : ""}`.trim() : `${Math.floor(all / 3600)}h ${Math.floor((all % 3600) / 60)}m`
}
const CHECKS = { failed: { Icon: CircleXIcon, colour: "text-destructive" }, pending: { Icon: CircleDashedIcon, colour: BUSY }, passed: { Icon: CircleCheckIcon, colour: GOOD } }
export function CheckList({ checks, className }: { checks: Check[]; className?: string }) {
  const now = useNow()
  return (
    <ul className={cn("flex flex-col", className)}>
      {(["failed", "pending", "passed"] as const).flatMap((state) => checks.filter((check) => check.state === state)).map((check) => {
        const { Icon, colour } = CHECKS[check.state]
        return (
          <li key={check.name}><OutLink href={check.url ?? "#"} className="flex min-h-9 items-center gap-2 rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
            <Icon role="img" aria-label={check.state} className={cn("size-4 shrink-0", colour)} />
            <span className="min-w-0 flex-1 truncate">{check.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{check.startedAt === null ? "waits" : check.endedAt ? seconds(check.startedAt, check.endedAt) : `running for ${lasting({ from: check.startedAt, to: new Date(now).toISOString() })}`}</span>
          </OutLink></li>
        )
      })}
    </ul>
  )
}
export const worstOf = (checks: { state: Check["state"] }[]) => (["failed", "pending", "passed"] as const).find((state) => checks.some((check) => check.state === state)) ?? null
export function ChecksBadge({ checks, open, onPress }: { checks: Check[]; open: boolean; onPress: () => void }) {
  const worst = worstOf(checks)
  if (!worst) return null
  const { Icon, colour } = CHECKS[worst]
  const count = (state: Check["state"]) => checks.filter((check) => check.state === state).length
  const said = [count("failed") && `${count("failed")} failed`, count("pending") && `${count("pending")} running`].filter(Boolean).join(" · ") || `${count("passed")} passed`
  return (
    <button type="button" aria-expanded={open} onClick={onPress} className="flex h-7 w-fit items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium outline-none hover:bg-muted aria-expanded:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
      <Icon aria-hidden className={cn("size-3.5", colour)} />{said}<ChevronRightIcon aria-hidden className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-90")} />
    </button>
  )
}

export function PullChecks({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const pull = useDetails({ spec: spec.key, ticket: ticket.id, view: "pull" }).value?.pull
  return pull && pull.checks.length > 0 && <div className="rounded-lg border px-3 py-1"><CheckList checks={pull.checks} /></div>
}

const STATES: Record<string, string> = { OPEN: "Open", MERGED: "Merged", CLOSED: "Closed" }
// The top of a pull request, which stays while its description scrolls. `more` stands beside the badge.
export function PullTop({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const { value } = useDetails({ spec: spec.key, ticket: ticket.id, view: "pull" })
  const [open, setOpen] = useState(false)
  if (!value?.pull) return <Lines />
  const { pull } = value
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <OutLink href={value.url} aria-label={`Open ${ticket.pr!.label}`} className="flex h-7 items-center gap-1 rounded-md font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{ticket.pr!.label.replace("PR ", "")}<ExternalLinkIcon aria-hidden className="size-3.5 text-muted-foreground" /></OutLink>
        <Badge variant="secondary" className="h-7 px-2.5">{pull.draft && value.state === "OPEN" ? "Draft" : (STATES[value.state] ?? value.state)}</Badge>
        <ChecksBadge checks={pull.checks} open={open} onPress={() => setOpen(!open)} />
        <span className="text-xs text-muted-foreground tabular-nums"><span className={GOOD}>+{pull.added}</span> <span className="text-destructive">−{pull.removed}</span> · {plural(pull.files, "file")}</span>
      </div>
      {open && <CheckList checks={pull.checks} className="max-h-[45dvh] overflow-y-auto" />}
    </div>
  )
}
export function PullWords({ spec, ticket }: { spec: Spec; ticket: Ticket }) {
  const { value } = useDetails({ spec: spec.key, ticket: ticket.id, view: "pull" })
  if (!value) return <Lines />
  return <>
    <div><h3 className="font-medium wrap-anywhere">{value.title}</h3><p className="text-xs text-muted-foreground wrap-anywhere">{value.pull?.from} into {value.pull?.into} · opened <Age since={value.at} past /></p></div>
    <Prose text={value.body ?? ""} />
  </>
}
export const NoPull = ({ ticket }: { ticket: Ticket }) => <Nothing icon={<GitPullRequestIcon />} title="No pull request yet">{ticket.stage === "landed" ? "It landed without one." : "It opens once the reviews pass."}</Nothing>

// --- Findings

const STANDS = {
  fixing: { name: "Being fixed", Icon: WrenchIcon, colour: BUSY }, open: { name: "Open", Icon: CircleDashedIcon, colour: "text-muted-foreground" },
  fixed: { name: "Fixed", Icon: CircleCheckIcon, colour: GOOD }, declined: { name: "Not changed", Icon: CircleSlashIcon, colour: "text-muted-foreground" },
}
export const stands = (state: Finding["state"]) => STANDS[state]
export const Blocks = ({ blocking }: { blocking: boolean }) => (blocking
  ? <Badge variant="destructive"><BanIcon />Blocks</Badge>
  : <Badge variant="secondary"><LightbulbIcon />Suggestion</Badge>)
// `says` is what the place it is in does not say already: how it stands, or of which review it is.
export function FindingRow({ of, says }: { of: Finding; says: "state" | "round" | "both" }) {
  const { name, Icon, colour } = STANDS[of.state]
  return (
    <li className="flex flex-col gap-1.5 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <Blocks blocking={of.blocking} />
        {says !== "round" && <span className={cn("flex items-center gap-1", colour)}><Icon className="size-3.5" />{name}</span>}
        {says !== "state" && <span>Review {of.round}</span>}
      </div>
      <Prose text={of.text} />
      <p className="font-mono text-xs text-muted-foreground wrap-anywhere">{of.place}</p>
      {of.answer && <Prose text={of.answer} className="border-l-2 pl-2.5 text-muted-foreground" />}
    </li>
  )
}
export const byWeight = (findings: Finding[]) => findings.toSorted((a, b) => Number(b.blocking) - Number(a.blocking) || b.round - a.round)
export const unsettled = (findings: Finding[]) => findings.filter(({ state }) => state === "open" || state === "fixing")
export const findingsText = (findings: Finding[]) => {
  const left = unsettled(findings), blocking = left.filter((each) => each.blocking).length
  const fixed = findings.filter(({ state }) => state === "fixed").length, declined = findings.filter(({ state }) => state === "declined").length
  return [blocking && `${blocking} blocking`, left.length - blocking && plural(left.length - blocking, "suggestion"), fixed && `${fixed} fixed`, declined && `${declined} not changed`].filter(Boolean).join(" · ")
}

// --- Artifacts of the ticket

export const usePosts = (spec: Spec, ticket: Ticket): Post[] => postsOf(useLive().groups, spec).filter((post) => post.ticket === ticket.id)
type Thing = { id: string; name: string; href: string; at: string; file: Artifact | null }
export const thingsIn = (posts: Post[]): Thing[] => posts.flatMap((post) => [
  ...post.artifacts.map((file) => ({ id: file.id, name: file.caption || file.name, href: `/media/${file.id}`, at: post.postedAt, file })),
  ...post.links.map(({ label, url }, index) => ({ id: `${post.key} ${index}`, name: label, href: url, at: post.postedAt, file: null })),
])
export const Shots = ({ of, className }: { of: Thing[]; className?: string }) => {
  const shots = of.filter((each) => each.file?.shown === "image")
  return shots.length > 0 && (
    <div data-pictures className={cn("flex gap-2 overflow-x-auto [scrollbar-width:none]", className)}>
      {shots.map((each) => <a key={each.id} href={each.href} {...pictureLink(each.file!)} aria-label={`Open ${each.name}`} className="relative block h-36 min-w-16 flex-none overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&_img]:h-full [&_img]:w-auto"><Picture src={each.href} alt={each.name} /></a>)}
    </div>
  )
}
export const FileRows = ({ of }: { of: Thing[] }) => (
  <ul className="flex flex-col">
    {of.filter((each) => each.file?.shown !== "image").map((each) => (
      <li key={each.id}><a href={each.href} target="_blank" rel="noopener" className="flex min-h-11 items-center gap-2.5 rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
        {each.file ? <FileTextIcon className="size-4 shrink-0 text-muted-foreground" /> : <LinkIcon className="size-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate">{each.name}</span><span className="text-xs text-muted-foreground"><Age since={each.at} past /></span>
      </a></li>
    ))}
  </ul>
)
export function ArtifactsOf({ things }: { things: Thing[] }) {
  if (things.length === 0) return <Nothing icon={<PackageIcon />} title="No artifacts yet">What agents post for this ticket shows here.</Nothing>
  return (
    <>
      <div data-pictures className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {things.filter((each) => each.file?.shown === "image").map((each) => (
          <figure key={each.id}>
            <a href={each.href} {...pictureLink(each.file!)} aria-label={`Open ${each.name}`} className="relative block aspect-3/4 overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&_img]:size-full [&_img]:object-cover [&_img]:object-top"><Picture src={each.href} alt={each.name} /></a>
            <figcaption className="line-clamp-2 pt-1 text-xs text-muted-foreground">{each.name}</figcaption>
          </figure>
        ))}
      </div>
      <FileRows of={things} />
    </>
  )
}

// --- The timeline of one ticket, in one line without lanes. How a timeline looks is for #71.

export function FlatTimeline({ rows, ticket, posts }: { rows: TimelineRow[]; ticket: Ticket; posts: Post[] }) {
  const now = useNow()
  const all = [
    ...rows.map((row) => ({ id: row.id, at: row.at, row, post: null })), ...posts.map((post) => ({ id: `${post.kind} ${post.key}`, at: post.postedAt, row: null, post })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1))
  if (all.length === 0) return <Nothing icon={<BotIcon />} title="Nothing yet">Each agent and each step shows here.</Nothing>
  return (
    <ol className="flex flex-col">
      {all.map(({ id, at, row, post }, index) => {
        const day = dayOf(at, now)
        const stage = row ? (row.turn ?? row.event)!.stage : null
        const agent = row?.turn?.agent
        const about = agent ? [agent.cloud ? "Claude cloud session" : modelName(agent.model), lasting({ from: agent.startedAt, to: agent.endedAt ?? new Date(now).toISOString() }), row!.turn!.notes.length > 0 && countsIn(row!.turn!.notes)]
          : row?.merge ? [lasting({ from: at, to: row.merge.endedAt ?? new Date(now).toISOString() }), mergeText(row.merge, checksText(ticket.pr))]
          : row ? [inShort(row.event!.notes)] : [[post!.artifacts.length > 0 && plural(post!.artifacts.length, "file"), post!.links.length > 0 && plural(post!.links.length, "link")].filter(Boolean).join(", ")]
        const inside = (
          <>
            <time dateTime={at} className="w-10 shrink-0 pt-0.5 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">{new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</time>
            <span className="relative flex w-5 shrink-0 justify-center self-stretch pt-0.5"><i aria-hidden className={cn("absolute -bottom-5 w-px bg-border", index === 0 ? "top-3" : "-top-2", index === all.length - 1 && "hidden")} /><span className="relative h-5 bg-popover text-(--stage,var(--muted-foreground))">{post ? <PackageIcon className="size-4" /> : stage ? <StageIcon stage={stage} className="size-4" /> : <BotIcon className="size-4" />}</span></span>
            <span className="min-w-0 flex-1">
              <span className="block wrap-anywhere"><Title running={agent?.running ?? row?.event?.now ?? false}>{agent?.role ?? row?.event?.title ?? (post!.title || "Files")}</Title></span>
              <span className="block text-xs text-muted-foreground wrap-anywhere">{about.filter(Boolean).join(" · ")}</span>
            </span>
            {agent && <span className="flex h-6 shrink-0 items-center gap-1 text-xs text-muted-foreground">{agent.cloud ? <CloudIcon className="size-3.5" /> : null}Thread<ChevronRightIcon className="size-3.5" /></span>}
          </>
        )
        const line = "flex items-start gap-2.5 px-4 py-2 outline-none"
        return (
          <li key={id} data-stage={stage}>
            {(index === 0 || dayOf(all[index - 1]!.at, now) !== day) && index > 0 && <p className="px-4 pt-3 pb-1 pl-15 text-xs font-medium text-muted-foreground">{day}</p>}
            {agent ? <OutLink href={agentUrl(agent)} className={cn(line, "hover:bg-muted/50 active:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset")}>{inside}</OutLink> : <div className={line}>{inside}</div>}
          </li>
        )
      })}
    </ol>
  )
}
const countsIn = (notes: { label: string; text: string }[]) => {
  const count = (label: string) => notes.filter((note) => note.label === label).length
  return [count("Blocking") && `${count("Blocking")} blocking`, count("Suggestion") && plural(count("Suggestion"), "suggestion"), inShort(notes, true)].filter(Boolean).join(", ")
}
