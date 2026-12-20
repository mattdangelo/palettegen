#!/usr/bin/env bash
# Build the WebAssembly package from the same C++ core the Ruby gem compiles.
# Output: wasm/dist/palettegen.mjs (an ES module with the .wasm embedded).
#
# Needs Emscripten (emcc) on PATH. Without it, use Docker:
#   docker run --rm -v "$PWD":/src -w /src emscripten/emsdk:4.0.10 wasm/build.sh
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p wasm/dist

# -fwasm-exceptions: the core reports errors with C++ exceptions, which the
#   binding catches; without exception support every throw would abort.
# -sSINGLE_FILE: embed the .wasm in the .mjs so bundlers (Next.js, Vite, ...)
#   need no extra config to find it.
# No WebP: PALETTEGEN_HAVE_WEBP is left undefined, as for a gem built without
#   libwebp. Browsers can decode WebP themselves; use fromPixels for that.
em++ -std=c++17 -O3 -fwasm-exceptions \
  -Iext/palettegen -Iext/palettegen/vendor \
  ext/palettegen/kmeans.cpp ext/palettegen/image_io.cpp wasm/src/binding.cpp \
  -lembind \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createPalettegen \
  -sENVIRONMENT=web,worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=2GB \
  -sSINGLE_FILE=1 \
  -sFILESYSTEM=0 \
  -o wasm/dist/palettegen.mjs

echo "Built: wasm/dist/palettegen.mjs ($(wc -c < wasm/dist/palettegen.mjs) bytes)"
