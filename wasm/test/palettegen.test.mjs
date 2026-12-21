// Tests for the WebAssembly build. Run with `npm test` from wasm/ after `npm run build`.
//
// If PALETTEGEN_PARITY_JSON points at a file written by test/parity_dump.rb, the
// parity test also checks that every fixture gives exactly the same palette as
// the Ruby gem.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  fromBytes,
  fromPixels,
  Palette,
  PalettegenError,
  DecodeError,
  ImageTooLargeError,
} from "../index.js";

const FIXTURES = fileURLToPath(new URL("../../test/fixtures/", import.meta.url));
const fixture = (name) => readFileSync(FIXTURES + name);

const RED = [237, 28, 36];
const WHITE = [255, 255, 255];
const BLUE = [20, 60, 200];
const GREEN = [30, 160, 70];
const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

// Vertical stripes of equal width, one per colour, as an RGBA image.
function stripes(colors, { widthPer = 4, height = 4, alpha = 255 } = {}) {
  const row = colors.flatMap((c) => Array(widthPer).fill([...c, alpha]));
  const data = new Uint8ClampedArray(row.flat().concat(...Array(height - 1).fill(row.flat())));
  return { data, width: row.length, height };
}

test("exact colours and shares for a flat image", async () => {
  const palette = await fromPixels(stripes([RED, WHITE, BLUE, GREEN]), { colors: 4 });
  assert.ok(palette instanceof Palette);
  assert.deepEqual([...palette.hex].sort(), [RED, WHITE, BLUE, GREEN].map(hex).sort());
  for (const c of palette) assert.ok(Math.abs(c.share - 0.25) < 1e-9);
});

test("never returns duplicate colours", async () => {
  const palette = await fromPixels(stripes([RED, WHITE]), { colors: 10 });
  assert.equal(palette.size, 2);
});

test("sorted by dominance", async () => {
  const palette = await fromPixels(stripes([RED, RED, RED, BLUE]), { colors: 2 });
  assert.equal(palette.colors[0].hex, hex(RED));
  assert.ok(Math.abs(palette.colors[0].share - 0.75) < 1e-9);
});

test("transparent pixels are ignored", async () => {
  const image = stripes([RED, BLUE]);
  for (let i = 0; i < image.data.length; i += 4) if (image.data[i] === BLUE[0]) image.data[i + 3] = 0;
  assert.deepEqual((await fromPixels(image, { colors: 3 })).hex, [hex(RED)]);
});

test("fully transparent image raises", async () => {
  await assert.rejects(fromPixels(stripes([RED], { alpha: 0 })), (e) => e instanceof PalettegenError && /no opaque pixels/.test(e.message));
});

test("decodes PNG bytes with the gem's decoder", async () => {
  assert.deepEqual((await fromBytes(fixture("green.png"), { colors: 3 })).hex, ["#00ff00"]);
  // ArrayBuffer input too. (Small Node Buffers share a pooled ArrayBuffer, so copy out just this file.)
  const buf = fixture("green.png");
  const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  assert.deepEqual((await fromBytes(arrayBuffer, { colors: 3 })).hex, ["#00ff00"]);
});

test("deterministic for the same seed", async () => {
  const bytes = fixture("apple.png");
  const a = await fromBytes(bytes, { colors: 6, seed: 7 });
  const b = await fromBytes(bytes, { colors: 6, seed: 7 });
  assert.deepEqual(a.hex, b.hex);
});

test("corrupt data raises DecodeError", async () => {
  await assert.rejects(fromBytes(new Uint8Array([1, 2, 3, 4])), DecodeError);
});

test("WebP bytes raise a DecodeError that points to fromImage", async () => {
  const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
  await assert.rejects(fromBytes(webp), (e) => e instanceof DecodeError && /fromImage/.test(e.message));
});

test("limits raise ImageTooLargeError", async () => {
  await assert.rejects(fromBytes(fixture("apple.png"), { maxBytes: 10 }), ImageTooLargeError);
  await assert.rejects(fromBytes(fixture("apple.png"), { maxPixels: 10 }), ImageTooLargeError);
  await assert.rejects(fromPixels(stripes([RED]), { maxPixels: 10 }), ImageTooLargeError);
});

test("invalid options are rejected", async () => {
  await assert.rejects(fromPixels(stripes([RED]), { colors: 12 }), RangeError);
  await assert.rejects(fromPixels(stripes([RED]), { colors: 2.5 }), TypeError);
  await assert.rejects(fromPixels(stripes([RED]), { colorSpace: "hsv" }), RangeError);
  await assert.rejects(fromPixels({ data: new Uint8Array(3), width: 1, height: 1 }), PalettegenError);
});

test("renders PNG and JPEG strips", async () => {
  const palette = await fromPixels(stripes([RED, BLUE]), { colors: 2 });
  const png = await palette.toPng({ square: 10 });
  assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  // Round-trip: the PNG is lossless, so decoding it gives the same colours back.
  assert.deepEqual((await fromBytes(png, { colors: 2 })).hex.sort(), palette.hex.sort());
  const jpeg = await palette.toJpeg({ square: 10, quality: 90 });
  assert.deepEqual([...jpeg.subarray(0, 2)], [0xff, 0xd8]);
});

test("matches the Ruby gem on every fixture", { skip: !process.env.PALETTEGEN_PARITY_JSON }, async () => {
  const expected = JSON.parse(readFileSync(process.env.PALETTEGEN_PARITY_JSON, "utf8"));
  const covered = new Set(expected.map((e) => e.file));
  for (const f of readdirSync(FIXTURES)) assert.ok(covered.has(f), `no Ruby results for fixture ${f}`);

  for (const { file, options, colors } of expected) {
    const label = `${file} ${JSON.stringify(options)}`;
    const palette = await fromBytes(fixture(file), options);
    assert.deepEqual(palette.hex, colors.map(([h]) => h), label);
    palette.colors.forEach((c, i) => assert.ok(Math.abs(c.share - colors[i][1]) < 1e-9, label));
  }
});
