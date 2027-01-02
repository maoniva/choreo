import { Lines, Words } from "@/components/description"
import { Age } from "@/components/links"
import { Failed } from "@/components/status"
import { useComments } from "@/lib/live"

// What was written below a ticket in its tracker, the oldest first, read while this is on screen. Nothing where Choreo cannot read it at all.
export function Comments({ of }: { of: { spec: string; ticket: string } }) {
  const { value, failure } = useComments(of)
  if (!value && !failure?.lasting) return <Lines /> // Without the heading, until it is known that they can be read.
  if (value?.comments === null) return null
  return (
    <section aria-label="Comments" className="flex flex-col gap-3">
      <h3 className="font-medium">Comments</h3>
      {!value && failure && <Failed of={failure} />}
      {value?.comments.length === 0 && <p className="text-muted-foreground">No comments yet.</p>}
      {value && value.comments.length > 0 && (
        <ol className="flex flex-col gap-4">
          {value.comments.map(({ author, at, text }, index) => (
            <li key={index} className="flex flex-col gap-1 border-t pt-3">
              <p className="flex items-baseline justify-between gap-3"><span className="min-w-0 font-medium wrap-anywhere">{author ?? "Someone"}</span><span className="shrink-0 text-muted-foreground tabular-nums"><Age since={at} past /></span></p>
              <Words text={text} whole />
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
