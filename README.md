# palettegen

Extract a colour palette (2–10 colours) from an image with k-means clustering.
No ImageMagick or OpenCV needed.

One C++ core, two packages:

* **Ruby gem**: a native extension (see [Ruby](#ruby)).
* **npm package** (`@mattdangelo/palettegen`): the same core compiled to WebAssembly, for browsers, web
  workers and Node.js (see [JavaScript](#javascript)).

Both run identical code, so the same image and options give the same palette in
either. CI checks this on every fixture.

## Ruby

```ruby
require "palettegen"

# Hex codes, most dominant colour first
Palettegen.hex("photo.jpg", colors: 5)
# => ["#2b3a4f", "#d9c8a1", "#8a5a3c", "#f4efe6", "#5e7d8c"]

# Palette image: a horizontal strip of equal squares, as JPEG bytes...
jpeg_bytes = Palettegen.jpeg("photo.jpg", colors: 5)
# ...or written straight to a file
Palettegen.jpeg("photo.jpg", colors: 5, to: "palette.jpg", square: 120)

# Or work with the palette object
palette = Palettegen.from_file("photo.jpg", colors: 6)
palette.hex                 # => ["#2b3a4f", ...]
palette.colors.first        # => #<Palettegen::Color #2b3a4f 41.3%>
palette.colors.first.share  # => 0.413 (fraction of the image's pixels)
palette.to_jpeg(square: 80) # => JPEG bytes
palette.to_png              # => PNG bytes (lossless)
palette.save("palette.png") # format picked from the extension

# From bytes in memory (uploads, HTTP responses, ActiveStorage...)
Palettegen.from_blob(params[:image].read, colors: 4).hex
```

## JavaScript

```sh
npm install @mattdangelo/palettegen
```

```js
import { fromBytes, fromImage, fromPixels } from "@mattdangelo/palettegen";

// Browser: a File/Blob (e.g. from <input type="file">), <img>, ImageBitmap or canvas.
// Any format the browser can decode works, including WebP and AVIF.
const palette = await fromImage(input.files[0], { colors: 5 });
palette.hex;                 // => ["#2b3a4f", "#d9c8a1", ...]
palette.colors[0];           // => Color { r: 43, g: 58, b: 79, share: 0.413 }
palette.colors[0].hex;       // => "#2b3a4f"
await palette.toPng();       // => Uint8Array (PNG strip of squares)
await palette.toJpeg({ square: 80, quality: 90 });

// Node or browser: encoded JPEG/PNG/GIF/BMP bytes, decoded by the same decoder
// as the gem, so results match it exactly.
import { readFile } from "node:fs/promises";
(await fromBytes(await readFile("photo.jpg"), { colors: 5 })).hex;

// Raw RGBA pixels, e.g. an ImageData from a canvas.
(await fromPixels(ctx.getImageData(0, 0, w, h))).hex;
```

The WebAssembly module (about 250 KB, embedded in the package's JS file so
bundlers need no extra config) loads on the first call. Call `await init()` to
load it earlier. Everything runs on the user's device; nothing is uploaded.

`fromImage` lets the browser decode the image, which may colour-manage it, so
its palette can differ very slightly from `fromBytes` on the same file. Use
`fromBytes` when you need results that match the gem exactly.

TypeScript types are included.

## Options

The options are the same in both packages: snake_case in Ruby, camelCase in JavaScript.

| Ruby              | JavaScript       | default | |
|-------------------|------------------|---------|---|
| `colors`          | `colors`         | `5`     | 2..10. Fewer are returned if the image has fewer distinct colours (you never get duplicates). |
| `color_space`     | `colorSpace`     | `:lab` / `"lab"` | `lab` clusters perceptually (CIELAB); `rgb` clusters in raw sRGB. |
| `seed`            | `seed`           | `0`     | Results are deterministic: the same image and seed always give the same palette. |
| `max_samples`     | `maxSamples`     | `250_000` | Large images are sampled down to this many pixels. |
| `alpha_threshold` | `alphaThreshold` | `128`   | Pixels more transparent than this (0..255) are ignored. |
| `max_bytes`       | `maxBytes`       | 50 MB   | Input larger than this is rejected (`from_file` checks the file size before reading it). |
| `max_pixels`      | `maxPixels`      | `50_000_000` | Images whose width × height exceed this are rejected from the header, before any pixels are decoded (`fromImage` can only check after the browser has decoded the image). |

Palette image options: `square` (pixels per swatch, default 100) and
`quality` (JPEG, default 95).

## Errors

| Ruby | JavaScript | When |
|------|------------|------|
| `ArgumentError` | `TypeError` / `RangeError` | Invalid options (e.g. `colors: 12`) |
| `Palettegen::ImageTooLargeError` | `ImageTooLargeError` | Input over `max_bytes` or `max_pixels` (a subclass of `DecodeError`) |
| `Palettegen::DecodeError` | `DecodeError` | Corrupt or unsupported image data |
| `Palettegen::Error` | `PalettegenError` | Other failures (e.g. a fully transparent image) |

In both packages, everything except invalid options inherits from the base
error class (`Palettegen::Error` / `PalettegenError`). In JavaScript the
functions are async, so errors arrive as rejected promises.

## Untrusted input

The defaults are meant to be safe for user uploads:

* Oversized images are rejected from their header, so a tiny file that claims to
  be 500000 × 500000 never gets decoded. Peak memory per call is roughly
  `max_bytes + 4 × max_pixels` (about 250 MB with the defaults); lower the limits
  if many extractions run at once on a small server.
* JavaScript: that header check applies to `fromBytes`. `fromImage` leaves decoding
  to the browser, so `maxPixels` is only checked once the image is decoded.
* Only the JPEG, PNG, GIF and BMP decoders (and WebP, if enabled) are compiled in.
* Ruby: clustering checks for interrupts, so `Timeout.timeout`, `Thread#raise`
  and Ctrl-C stop a long extraction promptly.
* JavaScript: extraction runs synchronously on the calling thread once the
  module is loaded. For large images in a browser, call it from a web worker to
  keep the page responsive.

```ruby
begin
  Palettegen.from_blob(upload.read, max_pixels: 20_000_000).hex
rescue Palettegen::ImageTooLargeError
  head :payload_too_large
rescue Palettegen::Error
  head :unprocessable_entity
end
```

## Supported formats

JPEG, PNG (including 16-bit and transparency), GIF (first frame) and BMP. These
are decoded by the vendored [stb_image](https://github.com/nothings/stb), so there
are no system dependencies.

**WebP** is enabled automatically if libwebp's headers are present when the gem
is installed (`apt install libwebp-dev`, `brew install webp`,
`pacman -S mingw-w64-ucrt-x86_64-libwebp`). Check with `Palettegen.webp_supported?`.

TIFF, HEIC, AVIF, TGA, PSD and HDR aren't supported directly. Convert them first (e.g. with
`ruby-vips`) and pass the PNG bytes to `from_blob`.

In JavaScript, `fromBytes` supports the same formats except WebP (the wasm build
doesn't include libwebp). In a browser, `fromImage` accepts anything the browser
can decode, WebP and AVIF included.

Images over `max_pixels` (50 megapixels by default) are rejected to protect
servers from decompression bombs.

## How it works

1. Up to `max_samples` pixels are sampled (one random pixel per block), and
   transparent pixels are skipped.
2. Identical colours are merged into weighted points.
3. Colours are converted to CIELAB, so cluster averages match what the eye sees
   rather than muddy gamma-encoded RGB averages.
4. Weighted k-means++ seeding plus Lloyd iterations, best of 3 restarts. Empty
   clusters are re-seeded instead of left dead.
5. Centroids are converted back to sRGB and sorted by how much of the image they cover.

In Ruby, clustering runs without the GVL, so it runs in parallel under Puma or
Sidekiq threads, and it can be interrupted (e.g. by `Timeout`).

## Development

### Repository layout

```
ext/palettegen/      C++ core, shared by both packages
  palettegen.hpp       core API (no Ruby or JS dependencies)
  kmeans.cpp           sampling and clustering
  image_io.cpp         decoding and palette-strip encoding (vendored stb)
  palettegen_ext.cpp   Ruby binding (the only Ruby-facing C++ file)
lib/                 Ruby API (Palettegen, Palette, Color)
test/                Ruby tests, shared image fixtures, parity_dump.rb
wasm/                npm package
  src/binding.cpp      WebAssembly binding (the only JS-facing C++ file)
  index.js, index.d.ts JavaScript API and types
  build.sh             Emscripten build
  test/                JavaScript tests
fuzz/                libFuzzer harness for the C++ core
```

A fix to the core lands in both packages. The gem and the npm package always
share a version number and are released together from the same tag.

### Ruby gem

You need Ruby (>= 3.0) **and a C/C++ toolchain**, since the gem compiles a native
extension.

* **Windows**: install Ruby with DevKit, e.g. `winget install
  RubyInstallerTeam.RubyWithDevKit`, then run `ridk install` (choose the MSYS2
  base + toolchain) and open a new terminal.
* **macOS**: `brew install ruby` (Xcode command-line tools provide the compiler).
* **Linux**: install Ruby plus `build-essential` (or your distro's equivalent).

Verify with `ruby -v` and `gem -v`.

Build:

```sh
bin/build            # macOS / Linux
bin/build.ps1        # Windows (PowerShell)
```

This installs dependencies, compiles the native extension, and packages the gem
into `pkg/palettegen-<version>.gem`.

Other common tasks:

```sh
bundle exec rake            # compile the extension and run the tests
bundle exec rake compile    # just compile the native extension
gem install pkg/palettegen-<version>.gem   # install the built gem locally
```

### npm package (WebAssembly)

You need Node.js (>= 22 to run the tests) and either
[Emscripten](https://emscripten.org/docs/getting_started/downloads.html) or Docker.

```sh
wasm/build.sh        # with Emscripten (emcc) on PATH
# or, with Docker (any OS):
docker run --rm -v "$PWD":/src -w /src emscripten/emsdk:4.0.10 wasm/build.sh

cd wasm
npm test             # run the JavaScript tests
npm pack             # package mattdangelo-palettegen-<version>.tgz
```

The build writes `wasm/dist/palettegen.mjs`, with the `.wasm` embedded.

To check the npm package against the gem locally (CI does this on every push),
record the gem's palettes and point the tests at them:

```sh
bundle exec rake compile
bundle exec ruby test/parity_dump.rb tmp/parity.json
PALETTEGEN_PARITY_JSON=../tmp/parity.json npm test --prefix wasm
```

### Releasing

1. Bump the version in **both** `lib/palettegen/version.rb` and
   `wasm/package.json` (CI fails if they differ).
2. Merge to `main`, then push a matching tag, e.g. `git tag v0.2.1 && git push origin v0.2.1`.

The release workflow builds and tests both packages, then attaches
`palettegen-<version>.gem` and `mattdangelo-palettegen-<version>.tgz` to a GitHub
Release.

Publishing to npm is opt-in. The first version has to be published by hand
(download the `.tgz` from the GitHub Release, then run
`npm publish ./mattdangelo-palettegen-<version>.tgz --access public`). After that, set up
[trusted publishing](https://docs.npmjs.com/trusted-publishers) for this repo
and the `release.yml` workflow on npmjs.com, then set the repository variable
`NPM_PUBLISH` to `true`. Releases then publish to npm automatically, with
provenance and no stored token.

Until then, you can install a release straight from GitHub:

```sh
npm install https://github.com/mattdangelo/palettegen/releases/download/v<version>/mattdangelo-palettegen-<version>.tgz
```

## License

MIT. Bundles [stb_image / stb_image_write](https://github.com/nothings/stb) (public domain / MIT).
