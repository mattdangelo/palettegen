// WebAssembly binding for the palettegen C++ core (the same sources the Ruby gem
// compiles). Exposes a small, flat API to JavaScript via embind; wasm/index.js
// wraps it in the public JS API.
//
// Errors are returned as { error, kind } rather than thrown across the JS
// boundary, so the wrapper can map them onto proper JS error classes.

#include "palettegen.hpp"

#include <emscripten/bind.h>
#include <emscripten/val.h>

#include <cmath>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

using emscripten::val;

namespace {

val error_result(const char* kind, const std::string& message) {
    val out = val::object();
    out.set("error", message);
    out.set("kind", std::string(kind));
    return out;
}

palettegen::Options make_options(int colors, int space, double seed, double max_samples, int alpha_threshold) {
    palettegen::Options opts;
    opts.colors = colors;
    opts.space = space == 1 ? palettegen::ColorSpace::Rgb : palettegen::ColorSpace::Lab;
    opts.seed = static_cast<std::uint64_t>(seed);  // JS wrapper checks it's a safe non-negative integer
    opts.max_samples = static_cast<std::size_t>(max_samples);
    opts.alpha_threshold = static_cast<std::uint8_t>(alpha_threshold);
    return opts;
}

val swatches_result(const std::vector<palettegen::Swatch>& swatches) {
    val list = val::array();
    for (const auto& s : swatches) {
        val item = val::object();
        item.set("r", s.color.r);
        item.set("g", s.color.g);
        item.set("b", s.color.b);
        item.set("share", s.share);
        list.call<void>("push", item);
    }
    val out = val::object();
    out.set("swatches", list);
    return out;
}

template <typename Fn>
val guarded(Fn&& fn) {
    try {
        return fn();
    } catch (const palettegen::TooLargeError& e) {
        return error_result("too_large", e.what());
    } catch (const palettegen::DecodeError& e) {
        return error_result("decode", e.what());
    } catch (const palettegen::Error& e) {
        return error_result("error", e.what());
    } catch (const std::bad_alloc&) {
        return error_result("error", "out of memory");
    } catch (const std::exception& e) {
        return error_result("error", e.what());
    }
}

// Cluster raw 8-bit RGBA pixels (e.g. ImageData.data from a canvas).
val extract_rgba(const std::string& rgba, int width, int height, int colors, int space, double seed,
                 double max_samples, int alpha_threshold) {
    return guarded([&] {
        if (width <= 0 || height <= 0) return error_result("error", "image is empty");
        const auto expected = static_cast<std::size_t>(width) * static_cast<std::size_t>(height) * 4;
        if (rgba.size() != expected) {
            return error_result("error", "pixel data is " + std::to_string(rgba.size()) + " bytes, expected " +
                                             std::to_string(expected) + " (width * height * 4)");
        }

        palettegen::Image image;
        image.width = width;
        image.height = height;
        auto* buf = static_cast<std::uint8_t*>(std::malloc(expected));
        if (!buf) throw std::bad_alloc();
        std::memcpy(buf, rgba.data(), expected);
        image.pixels.reset(buf);  // freed by palettegen::free_pixels (std::free)

        return swatches_result(palettegen::extract(image, make_options(colors, space, seed, max_samples, alpha_threshold)));
    });
}

// Decode an encoded image (JPEG/PNG/GIF/BMP) with the same decoder as the gem, then cluster.
val extract_encoded(const std::string& bytes, int colors, int space, double seed, double max_samples,
                    int alpha_threshold, double max_pixels) {
    return guarded([&] {
        const auto image = palettegen::decode(reinterpret_cast<const std::uint8_t*>(bytes.data()), bytes.size(),
                                              static_cast<std::uint64_t>(max_pixels));
        return swatches_result(palettegen::extract(image, make_options(colors, space, seed, max_samples, alpha_threshold)));
    });
}

// Render a palette strip. `rgb` is packed [r, g, b, r, g, b, ...]; format 0 = JPEG, 1 = PNG
// (same codes as the Ruby extension's Native.encode).
val encode_strip(const std::string& rgb, int format, int square, int quality) {
    return guarded([&] {
        if (rgb.empty() || rgb.size() % 3 != 0) return error_result("error", "expected packed RGB triples");
        std::vector<palettegen::Rgb> colors;
        for (std::size_t i = 0; i < rgb.size(); i += 3) {
            colors.push_back({static_cast<std::uint8_t>(rgb[i]), static_cast<std::uint8_t>(rgb[i + 1]),
                              static_cast<std::uint8_t>(rgb[i + 2])});
        }
        const auto bytes = format == 1 ? palettegen::encode_png(colors, square)
                                       : palettegen::encode_jpeg(colors, square, quality);
        val out = val::object();
        // new Uint8Array(view) copies out of wasm memory, so the result outlives `bytes`.
        out.set("bytes", val::global("Uint8Array").new_(emscripten::typed_memory_view(bytes.size(), bytes.data())));
        return out;
    });
}

}  // namespace

EMSCRIPTEN_BINDINGS(palettegen) {
    emscripten::function("extractRgba", &extract_rgba);
    emscripten::function("extractEncoded", &extract_encoded);
    emscripten::function("encodeStrip", &encode_strip);
    emscripten::constant("MIN_COLORS", palettegen::kMinColors);
    emscripten::constant("MAX_COLORS", palettegen::kMaxColors);
    emscripten::constant("DEFAULT_MAX_PIXELS", static_cast<double>(palettegen::kDefaultMaxPixels));
}
