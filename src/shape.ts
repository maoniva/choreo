// The width and height of a picture or a video, as a browser shows it, read from its own content. The content comes from agents, so
// nothing it says is trusted: only so many small parts of a file are read, and what cannot be made out has no shape.
import { closeSync, openSync, readSync } from "node:fs";
import { PROLOGUE } from "./artifact.ts";
import type { Shape } from "./shared.ts";

const MOST_READS = 2000;
const MOST = 65_535; // Pixels on a side. No browser shows a larger picture.
const MOST_EXIF = 65_535; // Bytes.
const NONE: Shape = { width: null, height: null };
type Size = [width: number, height: number];
// Gives `length` bytes from `from`, and fails where there are fewer.
type Read = (from: number, length: number) => Buffer;
const damaged = (): never => { throw new Error("damaged"); };

// --- Pictures -----------------------------------------------------------------------------------

// Whether what a camera wrote (a TIFF, as in Exif) says that the picture is seen on its side. Damaged, it says nothing.
const isOnSide = (tiff: Buffer): boolean => {
  try {
    const isLittle = tiff.toString("latin1", 0, 2) === "II";
    const short = (at: number) => (isLittle ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
    const list = isLittle ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    for (let index = 0; index < short(list); index += 1) {
      const entry = list + 2 + 12 * index;
      if (short(entry) !== 0x112) continue;
      const isShort = short(entry + 2) === 3; // Browsers pass over any other kind of number.
      return isShort && short(entry + 8) >= 5 && short(entry + 8) <= 8;
    }
  } catch { /* It ends too soon. */ }
  return false;
};
const seen = ([width, height]: Size, onSide: boolean): Size => (onSide ? [height, width] : [width, height]);

// One that says it is turned is seen so in Chromium. The WebKit of the tests does not turn it.
const png = (read: Read): Size => {
  const head = read(16, 8);
  const size: Size = [head.readUInt32BE(0), head.readUInt32BE(4)];
  for (let at = 33; ;) {
    const chunk = read(at, 8);
    const [length, type] = [chunk.readUInt32BE(0), chunk.toString("latin1", 4)];
    if (type === "eXIf") return seen(size, isOnSide(read(at + 8, Math.min(length, MOST_EXIF))));
    if (type === "IDAT" || type === "IEND") return size;
    at += 12 + length;
  }
};

const jpeg = (read: Read): Size => {
  let size: Size | null = null;
  let onSide: boolean | null = null;
  for (let at = 2; ;) {
    const [start, marker] = read(at, 2) as unknown as [number, number];
    if (start !== 0xff) return damaged();
    if (marker === 0xff) { at += 1; continue; } // It may be filled up with these.
    if (marker === 0xda) return size ? seen(size, onSide === true) : damaged(); // The picture itself.
    const length = read(at + 2, 2).readUInt16BE();
    if (length < 2) return damaged();
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) { const frame = read(at + 5, 4); size = [frame.readUInt16BE(2), frame.readUInt16BE(0)]; }
    if (marker === 0xe1 && onSide === null && length >= 8) {
      const about = read(at + 4, length - 2);
      if (about.toString("latin1", 0, 6) === "Exif\0\0") onSide = isOnSide(about.subarray(6));
    }
    at += 2 + length;
  }
};

const gif = (read: Read): Size => {
  const head = read(6, 7);
  const [width, height, flags] = [head.readUInt16LE(0), head.readUInt16LE(2), head[4]!];
  let at = 13 + (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  // What comes before the first picture, each in parts that say how long they are, up to an empty one.
  while (read(at, 1)[0] === 0x21) {
    at += 2;
    for (let length; (length = read(at, 1)[0]!) > 0;) at += 1 + length;
    at += 1;
  }
  const first = read(at, 9);
  if (first[0] !== 0x2c) return damaged();
  const [left, top, across, down] = [1, 3, 5, 7].map((each) => first.readUInt16LE(each)) as [number, number, number, number];
  if (left + across <= width && top + down <= height) return [width, height];
  // Browsers make room for one that does not fit, but not all the same way unless it covers the whole.
  return left === 0 && top === 0 && across >= width && down >= height ? [across, down] : damaged();
};

// What a camera wrote in a WebP is left out, as browsers do.
const webp = (read: Read): Size => {
  const kind = read(12, 4).toString("latin1");
  if (kind === "VP8X") { const head = read(24, 6); return [head.readUIntLE(0, 3) + 1, head.readUIntLE(3, 3) + 1]; }
  if (kind === "VP8L") { const bits = read(21, 4).readUInt32LE(); return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]; }
  if (kind === "VP8 ") { const head = read(26, 4); return [head.readUInt16LE(0) & 0x3fff, head.readUInt16LE(2) & 0x3fff]; }
  return damaged();
};

const UNITS: Record<string, number> = { "": 1, px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16, em: 16, rem: 16 };
// In pixels, or null where it leaves that open, as a percentage does. What cannot be read, or depends on a font that is not known, is no shape.
const lengthOf = (said = "", hasFont = false): number | null => {
  const value = said.trim(); // Else the patterns below would try each space of many in turn.
  if (/^(?:|auto|\+?(?:\d+(?:\.\d*)?|\.\d+)%)$/i.test(value)) return null;
  const [, number, unit = ""] = /^\+?(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+)([a-z]*)$/i.exec(value) ?? [];
  const pixels = UNITS[unit.toLowerCase()];
  if (hasFont && /em$/i.test(unit)) return damaged();
  return number === undefined || pixels === undefined ? damaged() : Number(number) * pixels;
};
// `isCut`: the file goes on after `head`.
const svg = (head: string, isCut: boolean): Size => {
  const text = head.replace(PROLOGUE, "");
  const attribute = /\s+([^\s=<>"'/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  const about = new Map<string, string>();
  attribute.lastIndex = "<svg".length;
  let end = attribute.lastIndex;
  for (let found; (found = attribute.exec(text)); end = attribute.lastIndex) about.set(found[1]!, found[2] ?? found[3]!);
  if (!/^\s*\/?>/.test(text.slice(end))) return damaged();
  // Without anything that sets a font or its size, `em` is 16 pixels. A class does so only with a style sheet, which can also be in what was not read.
  const hasFont = isCut || ["font-size", "font-family", "style"].some((each) => about.has(each)) || /<(?:[\w.-]+:)?style|<\?xml-stylesheet/i.test(head);
  const [width, height] = [lengthOf(about.get("width"), hasFont), lengthOf(about.get("height"), hasFont)];
  if (width !== null && height !== null) return [width, height];
  const box = about.get("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (box && !(box.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0)) return damaged();
  const ratio = box ? box[2]! / box[3]! : null;
  // As CSS has it for what does not say its size: the rest from its ratio, or else within 300 by 150.
  if (width === null && height === null) return ratio === null ? [300, 150] : [Math.min(300, 150 * ratio), Math.min(150, 300 / ratio)];
  return [width ?? (ratio === null ? 300 : height! * ratio), height ?? (ratio === null ? 150 : width! / ratio)];
};

// --- Videos -------------------------------------------------------------------------------------

type Box = { type: string; from: number; end: number };
// The boxes from `from` on. One that is larger than what holds it is damaged, unless it is at the top, where a file can be cut off.
function* boxes(read: Read, from: number, end = Infinity): Generator<Box> {
  while (from < end) {
    const head = read(from, 8);
    const said = head.readUInt32BE(0);
    const start = from + (said === 1 ? 16 : 8);
    const next = said === 1 ? from + Number(read(from + 8, 8).readBigUInt64BE()) : said === 0 ? end : from + said;
    if (next < start || (end !== Infinity && next > end)) damaged();
    yield { type: head.toString("latin1", 4), from: start, end: next };
    from = next;
  }
}
const inside = (read: Read, of: Box | undefined, type: string) => { if (of) for (const each of boxes(read, of.from, of.end)) if (each.type === type) return each; };

// Whether a matrix of nine turns what it is for on its side. One of only zeros says nothing.
const turnsOnSide = (matrix: Buffer) => { const [a, b, c, d] = [0, 4, 12, 16].map((each) => matrix.readInt32BE(each)); return a === 0 && d === 0 && b !== 0 && c !== 0; };
const video = (read: Read): Size => {
  for (const movie of boxes(read, 0)) {
    if (movie.type !== "moov") continue;
    // Not every browser turns a video for what is said of all of it, and not of its track.
    const all = inside(read, movie, "mvhd");
    if (all && turnsOnSide(read(all.from + (read(all.from, 1)[0] === 1 ? 48 : 36), 36))) return damaged();
    for (const track of boxes(read, movie.from, movie.end)) {
      if (track.type !== "trak") continue;
      const kind = inside(read, inside(read, track, "mdia"), "hdlr");
      const head = inside(read, track, "tkhd");
      if (!head || !kind || read(kind.from + 8, 4).toString("latin1") !== "vide") continue;
      // How it is turned, as a matrix of nine, and then its size. The second version has longer times before them.
      const about = read(head.from + (read(head.from, 1)[0] === 1 ? 52 : 40), 44);
      return seen([about.readUInt32BE(36) / 0x10000, about.readUInt32BE(40) / 0x10000], turnsOnSide(about));
    }
    break;
  }
  return damaged();
};

// ------------------------------------------------------------------------------------------------

const READERS: Record<string, (read: Read) => Size> = { "image/png": png, "image/jpeg": jpeg, "image/gif": gif, "image/webp": webp, "video/mp4": video, "video/quicktime": video };
const HEAD = 65_536;

export const shapeOf = (path: string, type: string): Shape => {
  const reader = READERS[type];
  if (!reader && type !== "image/svg+xml") return NONE;
  let file: number | null = null;
  try {
    file = openSync(path, "r");
    const upTo = (from: number, length: number) => { const part = Buffer.alloc(length); return part.subarray(0, readSync(file!, part, 0, length, from)); };
    let reads = 0;
    const read: Read = (from, length) => {
      if ((reads += 1) > MOST_READS) return damaged();
      const part = upTo(from, length);
      return part.length === length ? part : damaged();
    };
    const head = reader ? null : upTo(0, HEAD + 1);
    const [width, height] = (head ? svg(head.toString("utf8", 0, HEAD), head.length > HEAD) : reader!(read)).map(Math.round) as Size;
    return width >= 1 && height >= 1 && width <= MOST && height <= MOST ? { width, height } : NONE;
  } catch { return NONE; } finally { if (file !== null) closeSync(file); }
};
