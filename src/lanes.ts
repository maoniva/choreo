// Which lane each line of the timeline is drawn in, and where it is left out because too many go on at once.

// The rows a line has a dot on, oldest first, and the one it ends at, or null while it goes on.
export type Line = { dots: number[]; end: number | null };
// A stretch of a line that is drawn without a break, by the first and last row it is on.
export type Piece<L extends Line> = { line: L; lane: number; from: number; to: number };

// At most `most` lines stand beside each other. Where there are more, those that have nothing happen for longest are left
// out between their dots, so what is close together stays connected.
export const layOut = <L extends Line>(lines: L[], count: number, most: number): Piece<L>[] => {
  const dotted = new Set(lines.flatMap(({ dots }) => dots));
  const passing = new Array<number>(count).fill(0);
  // From a dot to the next one, or to where the line ends or to the newest row.
  const gaps = lines.flatMap((line) => line.dots.map((from, index) => {
    const next = line.dots[index + 1];
    const to = next ?? line.end ?? count - 1;
    return { line, from, to, through: next === undefined ? to : to - 1, drawn: false };
  }));
  for (const gap of gaps.toSorted((a, b) => a.through - a.from - (b.through - b.from) || b.from - a.from)) {
    const rows = Array.from({ length: gap.through - gap.from }, (_, index) => gap.from + 1 + index);
    if (rows.some((row) => passing[row]! + (dotted.has(row) ? 1 : 0) >= most)) continue;
    gap.drawn = true;
    for (const row of rows) passing[row]! += 1;
  }
  const pieces: Piece<L>[] = [];
  for (const { line, from, to, drawn } of gaps) {
    const piece = pieces.at(-1);
    const until = drawn ? to : from;
    if (piece?.line === line && piece.to === from) piece.to = until;
    else pieces.push({ line, lane: 0, from, to: until });
  }
  const taken: number[] = []; // The last row each lane is in use on.
  for (const piece of pieces.sort((a, b) => a.from - b.from)) {
    let lane = 1;
    while ((taken[lane] ?? -1) >= piece.from) lane += 1;
    taken[lane] = piece.to;
    piece.lane = lane;
  }
  return pieces;
};
