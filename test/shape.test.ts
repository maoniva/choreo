// The width and height that the server reads from the content of a picture or a video.
import assert from "node:assert/strict";
import { closeSync, ftruncateSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { shapeOf } from "../src/shape.ts";
import { box, gif, jpeg, png, pngChunk, segment, svg, tiff, track, video, webp } from "./media.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-shape-"));
after(() => rmSync(root, { recursive: true, force: true }));
const of = (type: string, content: Buffer | string) => {
  const path = join(root, "file");
  writeFileSync(path, content);
  const { width, height } = shapeOf(path, type);
  return width === null && height === null ? null : [width, height];
};

test("PNG, JPEG, GIF and WebP pictures have the shape that their content gives", () => {
  assert.deepEqual(of("image/png", png(300, 200)), [300, 200]);
  assert.deepEqual(of("image/jpeg", jpeg(300, 200)), [300, 200]);
  assert.deepEqual(of("image/jpeg", jpeg(300, 200, { frame: 0xc2 })), [300, 200]); // A progressive one.
  assert.deepEqual(of("image/gif", gif(300, 200)), [300, 200]);
  for (const kind of ["VP8 ", "VP8L", "VP8X"] as const) assert.deepEqual(of("image/webp", webp(kind, 300, 200)), [300, 200], kind);
});

test("a GIF is as large as its first picture where that does not fit in it", () => {
  assert.deepEqual(of("image/gif", gif(100, 100, [0, 0, 300, 200])), [300, 200]);
  assert.deepEqual(of("image/gif", gif(100, 100, [10, 20, 95, 30])), null); // Here browsers differ.
  assert.deepEqual(of("image/gif", gif(300, 200, [10, 20, 30, 40])), [300, 200]);
});

test("a photo that is turned by its own data has the shape in which it is seen", () => {
  for (const turn of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const seen = turn > 4 ? [200, 300] : [300, 200];
    for (const order of ["II", "MM"] as const) assert.deepEqual(of("image/jpeg", jpeg(300, 200, { exif: tiff(turn, order) })), seen, `${turn} ${order}`);
    assert.deepEqual(of("image/png", png(300, 200, pngChunk("eXIf", tiff(turn, "MM")))), seen, `${turn} png`);
  }
  for (const order of ["II", "MM"] as const) assert.deepEqual(of("image/jpeg", jpeg(300, 200, { exif: tiff(6, order, 4) })), [300, 200]); // A browser takes only a short number.
  // What says how it is turned can be damaged, and the picture is still shown.
  for (const exif of [Buffer.from("II"), Buffer.from("MM\0*\xff\xff\xff\xff", "latin1"), tiff(6, "II").subarray(0, 14)]) assert.deepEqual(of("image/jpeg", jpeg(300, 200, { exif })), [300, 200]);
});

test("an SVG has the shape that a browser gives it", () => {
  for (const [attributes, seen] of [
    ['width="60" height="40"', [60, 40]], ["width='60px' height = '40.4'", [60, 40]], ['width="6cm" height="40mm"', [227, 151]], ['width="1in" height="6pc"', [96, 96]],
    ['width="120" viewBox="0 0 60 40"', [120, 80]], ['height="120" viewBox="0 0 60 40"', [180, 120]],
    // One without a size of its own fills what a browser takes for that, 300 by 150.
    ['viewBox="0 0 60 40"', [225, 150]], ['viewBox="0,0,600,40" width="100%" height="100%"', [300, 20]], ["", [300, 150]], ['width="60"', [60, 150]],
    ['stroke-width="5" data-a="width=7" viewBox="0 0 40 60"', [100, 150]],
    ['width="50%" height="40" viewBox="0 0 60 40"', [60, 40]], ['width="auto" height="40" viewBox="0 0 60 40"', [60, 40]],
    // What depends on the font, or cannot be read, is not taken as if it were not there.
    ['width="20ex" height="60ex"', null], ['width="&#54;0" height="400"', null], ['width="60" viewBox="0 0 &#54;0 40"', null], ['viewBox="0 0 60"', null],
    // An empty width or height leaves that side open. An empty viewBox cannot be used, which matters only where a side is left open.
    ['width="" height="" viewBox="0 0 60 40"', [225, 150]], ['width=" 60 " height=" "', [60, 150]], ['width="300" height="200" viewBox=""', [300, 200]], ['width="300" viewBox=""', null],
    // Where nothing sets a font or its size, `em` is 16 pixels.
    ['width="1em" height="1em" viewBox="0 0 24 24"', [16, 16]], ['width="6rem" height="4em"', [96, 64]],
    ...['font-size="10"', 'style="font-size:10px"', 'font-family="monospace"'].map((more) => [`${more} width="6em" height="4em"`, null] as const),
    ['class="a" width="1em" height="1em"', [16, 16]], ['style="color:red" width="60" height="40"', [60, 40]],
    ['width="0" height="40"', null], ['width="1e9" height="40"', null], ['width="60" height="40', null],
  ] as const) assert.deepEqual(of("image/svg+xml", svg(attributes)), seen, attributes);
  for (const sheet of ["<style>svg{font-size:9px}</style>", "<s:style/>"]) assert.equal(of("image/svg+xml", svg('width="1em" height="1em"').replace("<rect", `${sheet}<rect`)), null);
  // Only the start of a file is read, and a style sheet can come after that.
  const long = (attributes: string) => svg(attributes).replace("<rect", `<!--${"-".repeat(66_000)}--><style>.a{font-size:40px}</style><rect`);
  assert.equal(of("image/svg+xml", long('class="a" width="2em" height="32"')), null);
  assert.deepEqual(of("image/svg+xml", long('class="a" width="60" height="40"')), [60, 40]);
  assert.deepEqual(of("image/svg+xml", `\uFEFF<?xml version="1.0"?>\n<!-- <svg width="1" height="1"> -->\n${svg('width="60" height="40"')}`), [60, 40]);
});

test("MP4 and QuickTime videos have the shape in which they are seen, wherever that is said", () => {
  for (const type of ["video/mp4", "video/quicktime"]) {
    assert.deepEqual(of(type, video([track(640, 360)])), [640, 360]);
    for (const [turn, seen] of [[90, [360, 640]], [180, [640, 360]], [270, [360, 640]]] as const) assert.deepEqual(of(type, video([track(640, 360, { turn })])), seen, String(turn));
  }
  assert.deepEqual(of("video/mp4", video([track(640, 360, { turn: "none" })])), [640, 360]);
  // Where all of it is turned, and not the track alone, browsers differ.
  for (const [all, turn, seen] of [[90, 0, null], [90, 90, null], [180, 90, [360, 640]], ["none", 0, [640, 360]]] as const) assert.deepEqual(of("video/mp4", video([track(640, 360, { turn })], undefined, all)), seen, `${all} ${turn}`);
  const [media, long] = [box("mdat", Buffer.alloc(5000)), box("mdat", Buffer.alloc(5000), "long")];
  for (const before of [media, long]) assert.deepEqual(of("video/mp4", video([track(640, 360)], before)), [640, 360]);
  assert.deepEqual(of("video/mp4", video([track(0, 0, { kind: "soun" }), track(100, 20, { kind: "sbtl" }), track(640, 360, { version: 1 })])), [640, 360]);
  assert.equal(of("video/mp4", video([track(0, 0, { kind: "soun" })])), null);
});

test("what is damaged, or made to mislead, has no shape, and soon", () => {
  const whole: [string, Buffer][] = [["image/png", png(300, 200)], ["image/jpeg", jpeg(300, 200)], ["image/gif", gif(300, 200)], ["image/webp", webp("VP8 ", 300, 200)], ["image/webp", webp("VP8L", 300, 200)], ["image/webp", webp("VP8X", 300, 200)], ["video/mp4", video([track(640, 360)])]];
  for (const [type, content] of whole) {
    // Cut off anywhere, it has its shape or none, and never fails.
    for (let length = 0; length < content.length; length += 1) { const found = of(type, content.subarray(0, length)); assert.ok(found === null || found.every((each) => each! > 0), `${type} ${length}`); }
    assert.equal(of(type, content.subarray(0, 9)), null);
  }
  assert.equal(of("image/png", png(0, 200)), null);
  assert.equal(of("image/png", png(1, 0xffffffff)), null);
  assert.equal(of("image/jpeg", jpeg(300, 0)), null);
  // Boxes that say they are smaller than their own head, or larger than what holds them.
  for (const size of [1, 4, 0xffffffff]) { const bad = video([track(640, 360)]); bad.writeUInt32BE(size, bad.indexOf("trak") - 4); assert.equal(of("video/mp4", bad), null, String(size)); }
  const small = Buffer.alloc(8); small.writeUInt32BE(8); small.write("free", 4);
  for (const [type, content] of [
    ["video/mp4", Buffer.concat(Array(1_000_000).fill(small))],
    ["image/jpeg", Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(8_000_000, 0xff)])],
    ["image/jpeg", Buffer.concat([Buffer.from([0xff, 0xd8]), ...Array(500_000).fill(segment(0xe2, Buffer.alloc(0)))])],
    ["image/svg+xml", svg(`width="${"1".repeat(60_000)}x" height="4"`)], ["image/svg+xml", `<svg${" ".repeat(60_000)}`], ["image/svg+xml", svg(`width="${"1".repeat(60_000)}x%"`)],
    ...["width", "viewBox"].flatMap((name) => ["", "1", "auto"].map((first) => ["image/svg+xml", svg(`${name}="${first}${" ".repeat(64_000)}x" height="1"`)] as const)), ["image/svg+xml", `<svg ${"a".repeat(60_000)}`],
  ] as const) {
    const began = performance.now();
    of(type, content);
    assert.ok(performance.now() - began < 1000, `${type} ${String(content).slice(0, 60)}`);
  }
  assert.deepEqual(shapeOf(join(root, "gone"), "image/png"), { width: null, height: null });
});

test("a large file is not read whole", () => {
  const path = join(root, "large");
  const file = openSync(path, "w");
  ftruncateSync(file, 3 * 1024 ** 3); // More than one read can take. It is empty on the disk.
  closeSync(file);
  const head = Buffer.alloc(8); head.write("mdat", 4); // It goes on to the end.
  writeFileSync(path, Buffer.concat([video([track(640, 360)]), head]), { flag: "r+" });
  assert.deepEqual(shapeOf(path, "video/mp4"), { width: 640, height: 360 });
});

test("what is no picture or video has no shape", () => {
  for (const type of ["text/plain; charset=utf-8", "application/pdf", "image/avif"]) assert.equal(of(type, png(300, 200)), null);
});
