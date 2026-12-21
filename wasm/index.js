// palettegen for JavaScript: the same C++ k-means core as the Ruby gem,
// compiled to WebAssembly. Works in browsers, web workers and Node.js.
//
//   import { fromBytes, fromImage } from "@mattdangelo/palettegen";
//
//   (await fromBytes(pngBytes, { colors: 5 })).hex   // => ["#2b3a4f", ...]
//   (await fromImage(fileInput.files[0])).hex        // browser: File, Blob, <img>, ImageBitmap, canvas

import createPalettegen from "./dist/palettegen.mjs";

export const MIN_COLORS = 2;
export const MAX_COLORS = 10;
export const DEFAULT_COLORS = 5;
export const DEFAULT_MAX_PIXELS = 50_000_000; // 50 megapixels
export const DEFAULT_MAX_BYTES = 50 * 1024 * 1024; // 50 MB of encoded image data
export const DEFAULT_SQUARE = 100;
export const DEFAULT_QUALITY = 95; // > 90 disables chroma subsampling, keeping swatch edges clean

const COLOR_SPACES = { lab: 0, rgb: 1 };

export class PalettegenError extends Error {
  constructor(message) {
    super(message);
    this.name = new.target.name;
  }
}
/** Image data can't be decoded (corrupt or unsupported format). */
export class DecodeError extends PalettegenError {}
/** Input exceeds maxBytes, or the image exceeds maxPixels. */
export class ImageTooLargeError extends DecodeError {}

let modulePromise;
function load() {
  modulePromise ??= createPalettegen();
  return modulePromise;
}

/** Load and compile the WebAssembly module ahead of the first call (optional). */
export async function init() {
  await load();
}

/** One palette entry. `share` is the fraction (0..1) of the image's opaque pixels in this colour. */
export class Color {
  constructor(r, g, b, share) {
    this.r = r;
    this.g = g;
    this.b = b;
    this.share = share;
    Object.freeze(this);
  }

  get hex() {
    return "#" + [this.r, this.g, this.b].map((c) => c.toString(16).padStart(2, "0")).join("");
  }

  get rgb() {
    return [this.r, this.g, this.b];
  }

  toString() {
    return this.hex;
  }
}

/** An ordered list of colours, most dominant first. */
export class Palette {
  constructor(colors) {
    this.colors = Object.freeze([...colors]);
    Object.freeze(this);
  }

  get size() {
    return this.colors.length;
  }

  /** => ["#aabbcc", ...] */
  get hex() {
    return this.colors.map((c) => c.hex);
  }

  [Symbol.iterator]() {
    return this.colors[Symbol.iterator]();
  }

  /** PNG bytes: one `square` x `square` block per colour, left to right. Lossless. */
  async toPng({ square = DEFAULT_SQUARE } = {}) {
    return encode(this.colors, 1, integer(square, "square", 1), 100);
  }

  /** JPEG bytes: one `square` x `square` block per colour, left to right. */
  async toJpeg({ square = DEFAULT_SQUARE, quality = DEFAULT_QUALITY } = {}) {
    return encode(this.colors, 0, integer(square, "square", 1), integer(quality, "quality", 1, 100));
  }
}

/**
 * Build a Palette from encoded image bytes (JPEG, PNG, GIF or BMP), decoded by the
 * same decoder as the Ruby gem, so results match it exactly.
 * @param {Uint8Array | ArrayBuffer} bytes
 */
export async function fromBytes(bytes, options = {}) {
  if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
  if (!(bytes instanceof Uint8Array)) throw new TypeError("bytes must be a Uint8Array or ArrayBuffer");

  const opts = parseOptions(options);
  if (bytes.byteLength > opts.maxBytes) {
    throw new ImageTooLargeError(`image data is too large (${bytes.byteLength} bytes, limit is ${opts.maxBytes})`);
  }

  const mod = await load();
  return toPalette(
    mod.extractEncoded(bytes, opts.colors, opts.space, opts.seed, opts.maxSamples, opts.alphaThreshold, opts.maxPixels),
  );
}

/**
 * Build a Palette from raw 8-bit RGBA pixels, e.g. an ImageData from a canvas.
 * @param {{ data: Uint8Array | Uint8ClampedArray, width: number, height: number }} image
 */
export async function fromPixels(image, options = {}) {
  const { data, width, height } = image ?? {};
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) {
    throw new TypeError("image.data must be a Uint8Array or Uint8ClampedArray of RGBA pixels");
  }
  integer(width, "width", 1);
  integer(height, "height", 1);

  const opts = parseOptions(options);
  checkPixels(width, height, opts.maxPixels);

  const mod = await load();
  return toPalette(mod.extractRgba(data, width, height, opts.colors, opts.space, opts.seed, opts.maxSamples, opts.alphaThreshold));
}

/**
 * Browser only. Build a Palette from anything the browser can draw: a File or Blob
 * (any format the browser decodes, including WebP and AVIF), an <img>, ImageBitmap,
 * <canvas> or OffscreenCanvas.
 *
 * Results can differ very slightly from fromBytes for the same file, because the
 * browser may colour-manage the image while decoding it.
 */
export async function fromImage(source, options = {}) {
  const opts = parseOptions(options);
  let bitmap = source;
  let owned = false;
  if (typeof Blob !== "undefined" && source instanceof Blob) {
    if (source.size > opts.maxBytes) {
      throw new ImageTooLargeError(`image data is too large (${source.size} bytes, limit is ${opts.maxBytes})`);
    }
    try {
      bitmap = await createImageBitmap(source);
    } catch (e) {
      throw new DecodeError(`could not decode image: ${e.message}`);
    }
    owned = true;
  }

  try {
    const width = bitmap.naturalWidth || bitmap.videoWidth || bitmap.width;
    const height = bitmap.naturalHeight || bitmap.videoHeight || bitmap.height;
    if (!width || !height) throw new DecodeError("image has no size (is it loaded?)");
    checkPixels(width, height, opts.maxPixels);

    const canvas =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, width, height);
    return fromPixels(imageData, options);
  } finally {
    if (owned) bitmap.close?.();
  }
}

// --- internals ---------------------------------------------------------------

function parseOptions({
  colors = DEFAULT_COLORS,
  colorSpace = "lab",
  seed = 0,
  maxSamples = 250_000,
  alphaThreshold = 128,
  maxBytes = DEFAULT_MAX_BYTES,
  maxPixels = DEFAULT_MAX_PIXELS,
} = {}) {
  if (!(colorSpace in COLOR_SPACES)) {
    throw new RangeError(`colorSpace must be one of ${Object.keys(COLOR_SPACES).join(", ")}, got ${JSON.stringify(colorSpace)}`);
  }
  return {
    colors: integer(colors, "colors", MIN_COLORS, MAX_COLORS),
    space: COLOR_SPACES[colorSpace],
    seed: integer(seed, "seed", 0, Number.MAX_SAFE_INTEGER),
    maxSamples: integer(maxSamples, "maxSamples", 1),
    alphaThreshold: integer(alphaThreshold, "alphaThreshold", 0, 255),
    maxBytes: integer(maxBytes, "maxBytes", 1),
    maxPixels: integer(maxPixels, "maxPixels", 1),
  };
}

function integer(value, name, min, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value)) throw new TypeError(`${name} must be an integer, got ${String(value)}`);
  if (value < min || value > max) {
    throw new RangeError(`${name} must be between ${min} and ${max}, got ${value}`);
  }
  return value;
}

function checkPixels(width, height, maxPixels) {
  if (width * height > maxPixels) {
    throw new ImageTooLargeError(`image is ${width}x${height} (${width * height} pixels), limit is ${maxPixels}`);
  }
}

function unwrap(result) {
  if (result.error === undefined) return result;
  const ErrorClass = { too_large: ImageTooLargeError, decode: DecodeError }[result.kind] ?? PalettegenError;
  throw new ErrorClass(result.error);
}

function toPalette(result) {
  const { swatches } = unwrap(result);
  return new Palette(swatches.map(({ r, g, b, share }) => new Color(r, g, b, share)));
}

async function encode(colors, format, square, quality) {
  const mod = await load();
  return unwrap(mod.encodeStrip(new Uint8Array(colors.flatMap((c) => c.rgb)), format, square, quality)).bytes;
}
