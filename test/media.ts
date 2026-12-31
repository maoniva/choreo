// Pictures and videos for the tests, made as small as their formats allow. Only those of `png` and `svg`, and what begins with `DENSE` or `PLAYS` can also be shown.
import { crc32, deflateSync } from "node:zlib";

const be16 = (...values: number[]) => { const out = Buffer.alloc(2 * values.length); values.forEach((each, index) => out.writeUInt16BE(each, 2 * index)); return out; };
const be32 = (...values: number[]) => { const out = Buffer.alloc(4 * values.length); values.forEach((each, index) => out.writeUInt32BE(each >>> 0, 4 * index)); return out; };

export const pngChunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([be32(data.length), body, be32(crc32(body))]);
};
// `more`: chunks between its head and its content. One too large to be real has no content.
export const png = (width: number, height: number, more: Buffer = Buffer.alloc(0)) => {
  const line = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([70, 130, 180]))]);
  const content = height > 10_000 ? Buffer.alloc(0) : deflateSync(Buffer.concat(Array(height).fill(line)));
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), pngChunk("IHDR", Buffer.concat([be32(width, height), Buffer.from([8, 2, 0, 0, 0])])), more, pngChunk("IDAT", content), pngChunk("IEND", Buffer.alloc(0))]);
};

// What a camera says of a photo, of which only how it is turned is here, after a tag of another kind.
// `type` is that of the entry: 3, a short number, is the only one that counts.
export const tiff = (turn: number, order: "II" | "MM", type = 3) => {
  const swaps = order === "II";
  const words = be16(0x2a, 0, 8, 2, 0x10f, 2, 0, 1, 0, 0, 0x112, type, 0, 1, turn, 0, 0, 0);
  if (!swaps) return Buffer.concat([Buffer.from(order), words]);
  // The same with each value the other way round: a long one is two words, whose order changes too.
  const out = Buffer.alloc(words.length);
  let at = 0;
  for (const size of [2, 4, 2, 2, 2, 4, 4, 2, 2, 4, 2, 2, 4]) { Buffer.from(words.subarray(at, at + size)).reverse().copy(out, at); at += size; }
  return Buffer.concat([Buffer.from(order), out]);
};
export const segment = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker]), be16(data.length + 2), data]);
export const jpeg = (width: number, height: number, { exif, frame = 0xc0 }: { exif?: Buffer; frame?: number } = {}) => Buffer.concat([
  Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")), exif ? segment(0xe1, Buffer.concat([Buffer.from("Exif\0\0"), exif])) : Buffer.alloc(0),
  segment(0xc4, Buffer.alloc(20)), segment(frame, Buffer.concat([Buffer.from([8]), be16(height, width), Buffer.from([1, 1, 0x11, 0])])), segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0, 0xff, 0xd9]),
]);

// `frame`: the place and size of its first picture, which is as large as the whole unless said otherwise. A comment comes before it.
export const gif = (width: number, height: number, frame = [0, 0, width, height]) => {
  const words = (...values: number[]) => { const out = Buffer.alloc(2 * values.length); values.forEach((each, index) => out.writeUInt16LE(each, 2 * index)); return out; };
  return Buffer.concat([Buffer.from("GIF89a"), words(width, height), Buffer.from([0x80, 0, 0]), Buffer.from([70, 130, 180, 0, 0, 0]),
    Buffer.from([0x21, 0xfe, 3, 0x2c, 0x2c, 0x2c, 1, 0x2c, 0]), Buffer.from([0x2c]), words(...frame), Buffer.from([0, 2, 2, 0x44, 1, 0, 0x3b])]);
};

export const webp = (kind: "VP8 " | "VP8L" | "VP8X", width: number, height: number) => {
  const data = Buffer.alloc(20);
  if (kind === "VP8 ") { data.set([0x10, 0, 0, 0x9d, 1, 0x2a]); data.writeUInt16LE(width, 6); data.writeUInt16LE(height, 8); }
  if (kind === "VP8L") { data[0] = 0x2f; data.writeUInt32LE(((width - 1) | ((height - 1) << 14)) >>> 0, 1); }
  if (kind === "VP8X") { data.writeUIntLE(width - 1, 4, 3); data.writeUIntLE(height - 1, 7, 3); }
  const head = Buffer.from("RIFF    WEBP        ");
  head.writeUInt32LE(32, 4); head.write(kind, 12); head.writeUInt32LE(20, 16);
  return Buffer.concat([head, data]);
};

export const svg = (attributes: string) => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}><rect width="10" height="10"/></svg>`;

export const box = (type: string, data: Buffer, size: "short" | "long" = "short") =>
  Buffer.concat([be32(size === "long" ? 1 : data.length + 8), Buffer.from(type), size === "long" ? be32(0, data.length + 16) : Buffer.alloc(0), data]);
const ONE = 0x10000;
const TURNS = { 0: [ONE, 0, 0, ONE], 90: [0, ONE, -ONE, 0], 180: [-ONE, 0, 0, -ONE], 270: [0, -ONE, ONE, 0], none: [0, 0, 0, 0] };
const matrixOf = (turn: keyof typeof TURNS) => { const [a, b, c, d] = TURNS[turn] as [number, number, number, number]; return be32(a, b, 0, c, d, 0, 0, 0, 0x40000000); };
export const track = (width: number, height: number, { turn = 0, kind = "vide", version = 0 }: { turn?: keyof typeof TURNS; kind?: string; version?: 0 | 1 } = {}) => {
  const head = Buffer.concat([be32((version << 24) | 3), Buffer.alloc(version ? 48 : 36), matrixOf(turn), be32(width * ONE, height * ONE)]);
  return box("trak", Buffer.concat([box("tkhd", head), box("mdia", Buffer.concat([box("mdhd", Buffer.alloc(24)), box("hdlr", Buffer.concat([Buffer.alloc(8), Buffer.from(kind), Buffer.alloc(13)]))]))]));
};
// `before`: what is in the file before it says what it holds. `turn`: how all of it is turned, beside each track.
export const video = (tracks: Buffer[], before: Buffer = Buffer.alloc(0), turn: keyof typeof TURNS = 0) =>
  Buffer.concat([box("ftyp", Buffer.from("isom\0\0\0\0isom")), before, box("moov", Buffer.concat([box("mvhd", Buffer.concat([Buffer.alloc(36), matrixOf(turn), Buffer.alloc(28)])), ...tracks]))]);

// A video that plays, 64 by 36 and turned, so that it is seen as 36 by 64.
export const PLAYS = Buffer.from("AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAC5tZGF0AAAAImWIhAA///7mdfgUoKykhh+DdK6xVynnAWznTQ4fVSgMZ3MAAALybW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAAMgAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAkF0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAAMgAAAAAAAAAAAAAAAAAAAAAAAAAAP//AAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAABAAAAAAEAAAAAkAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAADIAAAAAAABAAAAAAG5bWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAACABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABZG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAASRzdGJsAAAAwHN0c2QAAAAAAAAAAQAAALBhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAEAAJABIAAAASAAAAAAAAAABDExhdmMgbGlieDI2NAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAANmF2Y0MBZAAK/+EAGWdkAAqs2UR/nwEQAAADABAAAAMAoPEiWWABAAZo6+PLIsD9+PgAAAAAEHBhc3AAAAABAAAAAQAAABRidHJ0AAAAAAAAcZgAAAXwAAAAGHN0dHMAAAAAAAAAAQAAAAEAAAgAAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAABAAAAAQAAABRzdHN6AAAAAAAAACYAAAABAAAAFHN0Y28AAAAAAAAAAQAAADAAAAA9dWR0YQAAADVtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAAAhpbHN0", "base64");
const withMatrix = (content: Buffer, turn: keyof typeof TURNS) => { const out = Buffer.from(content); matrixOf(turn).copy(out, out.indexOf("tkhd") + 44); return out; };
// The same as it was before it was turned, 64 by 36, and with a matrix that says nothing.
export const PLAYS_WIDE = withMatrix(PLAYS, 0);
export const PLAYS_UNSAID = withMatrix(PLAYS, "none");
// A JPEG of 75 by 104 whose Exif says that it is as dense as makes it 38 by 52, which is how large Chromium says it is.
export const DENSE = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/4QB0RXhpZgAATU0AKgAAAAgABAEaAAUAAAABAAAAPgEbAAUAAAABAAAARgEoAAMAAAABAAIAAIdpAAQAAAABAAAATgAAAAAAAACQAAAAAQAAAJAAAAABAAKgAgADAAAAAQAmAACgAwADAAAAAQA0AAAAAAAA/9sAQwAbEhQXFBEbFxYXHhwbIChCKyglJShROj0wQmBVZWRfVV1baniZgWpxkHNbXYW1hpCeo6utq2eAvMm6pseZqKuk/8AACwgAaABLAQERAP/EABUAAQEAAAAAAAAAAAAAAAAAAAAC/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwCQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAH/2Q==", "base64");
// The same photo as one of 33 by 100 that Chromium says is 17 by 50, where rounding changes the shape by 3%.
export const DENSE_NARROW = (() => {
  const out = Buffer.from(DENSE);
  const [exif, frame] = [out.indexOf("Exif") + 6, out.indexOf(Buffer.from([0xff, 0xc0]))];
  for (const [tag, value] of [[0xa002, 17], [0xa003, 50]] as const) out.writeUInt16BE(value, out.indexOf(be16(tag, 3, 0, 1), exif) + 8);
  out.writeUInt16BE(100, frame + 5);
  out.writeUInt16BE(33, frame + 7);
  return out;
})();
