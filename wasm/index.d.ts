export declare const MIN_COLORS: 2;
export declare const MAX_COLORS: 10;
export declare const DEFAULT_COLORS: 5;
export declare const DEFAULT_MAX_PIXELS: number;
export declare const DEFAULT_MAX_BYTES: number;
export declare const DEFAULT_SQUARE: number;
export declare const DEFAULT_QUALITY: number;

export interface Options {
  /** Number of colours, 2..10 (default 5). Fewer are returned if the image has fewer distinct colours. */
  colors?: number;
  /** "lab" (default) clusters perceptually in CIELAB; "rgb" clusters in raw sRGB. */
  colorSpace?: "lab" | "rgb";
  /** Results are deterministic: the same image and seed always give the same palette (default 0). */
  seed?: number;
  /** Large images are sampled down to this many pixels (default 250000). */
  maxSamples?: number;
  /** Pixels more transparent than this (0..255) are ignored (default 128). */
  alphaThreshold?: number;
  /** Encoded input larger than this many bytes is rejected (default 50 MB). */
  maxBytes?: number;
  /** Images whose width * height exceeds this are rejected (default 50 million): before decoding in fromBytes, after it in fromImage. */
  maxPixels?: number;
}

export declare class PalettegenError extends Error {}
export declare class DecodeError extends PalettegenError {}
export declare class ImageTooLargeError extends DecodeError {}

export declare class Color {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** Fraction (0..1) of the image's opaque pixels in this colour. */
  readonly share: number;
  /** e.g. "#2b3a4f" */
  readonly hex: string;
  readonly rgb: [number, number, number];
  toString(): string;
}

export declare class Palette implements Iterable<Color> {
  /** Most dominant first. */
  readonly colors: readonly Color[];
  readonly size: number;
  /** e.g. ["#2b3a4f", "#d9c8a1", ...] */
  readonly hex: string[];
  [Symbol.iterator](): Iterator<Color>;
  toPng(options?: { square?: number }): Promise<Uint8Array>;
  toJpeg(options?: { square?: number; quality?: number }): Promise<Uint8Array>;
}

export interface RgbaImage {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

export type DrawableImage = Blob | HTMLImageElement | ImageBitmap | HTMLCanvasElement | OffscreenCanvas;

/** Load and compile the WebAssembly module ahead of the first call (optional). */
export declare function init(): Promise<void>;
/** Encoded JPEG/PNG/GIF/BMP bytes, decoded exactly as the Ruby gem does. */
export declare function fromBytes(bytes: Uint8Array | ArrayBuffer, options?: Options): Promise<Palette>;
/** Raw RGBA pixels, e.g. an ImageData from a canvas. */
export declare function fromPixels(image: RgbaImage, options?: Options): Promise<Palette>;
/** Browser only: a File/Blob in any format the browser decodes, an <img>, ImageBitmap or canvas. */
export declare function fromImage(source: DrawableImage, options?: Options): Promise<Palette>;
