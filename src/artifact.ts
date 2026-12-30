// What an artifact is, and so how it is shown. Whether it shows in place is read from its content; the name
// only tells html from other text, and html opens in a sandbox.
export type Shown = "image" | "video" | "open" | "download";

// HEIC and AVIF pictures share the MP4 container, so its brand decides.
const MP4_BRANDS = /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash|f4v )$/;
const PROLOGUE = /^\uFEFF?\s*(<\?xml[^>]*\?>\s*|<!--[\s\S]*?-->\s*|<!doctype svg[^>]*>\s*)*/i;

const textOf = (content: Buffer): string | null => {
  const head = content.subarray(0, 65536);
  // Escape stays: logs are coloured with it.
  if (head.some((byte) => byte < 9 || (byte > 13 && byte < 32 && byte !== 27))) return null;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true }); } catch { return null; }
};

export const typeOf = (content: Buffer, name: string): { type: string; shown: Shown } => {
  const ascii = (from: number, to: number) => content.toString("latin1", from, to);
  const image = (type: string) => ({ type: `image/${type}`, shown: "image" as const });
  if (content.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return image("png");
  if (content.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return image("jpeg");
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return image("webp");
  if (/^GIF8[79]a$/.test(ascii(0, 6))) return image("gif");
  if (ascii(4, 8) === "ftyp") {
    if (ascii(8, 12) === "qt  ") return { type: "video/quicktime", shown: "video" };
    if (MP4_BRANDS.test(ascii(8, 12))) return { type: "video/mp4", shown: "video" };
  }
  if (ascii(0, 5) === "%PDF-") return { type: "application/pdf", shown: "open" };
  const text = textOf(content);
  if (text === null) return { type: "application/octet-stream", shown: "download" };
  const start = text.replace(PROLOGUE, "").slice(0, 200);
  if (/^<svg[\s>]/i.test(start)) return image("svg+xml");
  if (/^<(!doctype html|html|head|body)[\s>]/i.test(start) || /\.html?$/i.test(name)) return { type: "text/html; charset=utf-8", shown: "open" };
  return { type: "text/plain; charset=utf-8", shown: "open" };
};
