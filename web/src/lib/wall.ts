// How artifacts are laid out in rows that fill the width, each in its own shape.

export const GAP = 14
// As wide for its height as a tile can be. One that is taller than this is cut, and one that is wider is lower than its row.
const NARROWEST = 0.56, WIDEST = 3
// `ratio`: of its width to its height. It gets a tile of `width` in a row that is `rowHeight` high, in which it is `height` high itself.
export type Placed<A> = { of: A; width: number; rowHeight: number; height: number }

export function inRows<A extends { ratio: number }>(all: A[], width: number): Placed<A>[] {
  const wanted = width < 600 ? 150 : 190
  const ratioOf = ({ ratio }: A) => Math.min(WIDEST, Math.max(NARROWEST, ratio))
  const fullHeight = (row: A[]) => (width - GAP * (row.length - 1)) / row.reduce((sum, each) => sum + ratioOf(each), 0)
  const rows: { row: A[]; height: number }[] = []
  let row: A[] = []
  // A row ends before or after the one that no longer fits, whichever leaves it nearer to the height that is wanted.
  for (const each of all) {
    const more = [...row, each]
    if (fullHeight(more) > wanted) { row = more; continue }
    const endsBefore = row.length > 0 && fullHeight(row) / wanted < wanted / fullHeight(more)
    const done = endsBefore ? row : more
    rows.push({ row: done, height: fullHeight(done) })
    row = endsBefore ? [each] : []
  }
  if (row.length > 0) rows.push({ row, height: Math.min(wanted, fullHeight(row)) })
  // Rounded down, since a row that is a hair too wide would break.
  return rows.flatMap(({ row, height }) => row.map((of) => ({ of, width: Math.floor(height * ratioOf(of) * 100) / 100, rowHeight: height, height: height * Math.min(1, ratioOf(of) / of.ratio) })))
}
