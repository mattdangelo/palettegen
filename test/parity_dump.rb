# frozen_string_literal: true

# Writes the gem's palettes for every fixture (under a few option sets) as JSON,
# so the WebAssembly build can check it produces exactly the same results:
#
#   bundle exec ruby test/parity_dump.rb parity.json
#   PALETTEGEN_PARITY_JSON=../parity.json npm test --prefix wasm
#
# Options are written with the JS API's camelCase names.

$LOAD_PATH.unshift File.expand_path("../lib", __dir__)
require "palettegen"
require "json"

OPTION_SETS = [
  {},
  { colors: 2 },
  { colors: 10 },
  { colors: 6, color_space: :rgb },
  { colors: 5, seed: 42 },
  { colors: 4, max_samples: 1_000 }
].freeze

def camel(options)
  options.to_h { |k, v| [k.to_s.gsub(/_(\w)/) { Regexp.last_match(1).upcase }, v.is_a?(Symbol) ? v.to_s : v] }
end

fixtures = File.expand_path("fixtures", __dir__)
results = Dir.children(fixtures).sort.flat_map do |file|
  data = File.binread(File.join(fixtures, file))
  OPTION_SETS.map do |options|
    palette = Palettegen.from_blob(data, **options)
    { file: file, options: camel(options), colors: palette.map { |c| [c.hex, c.share] } }
  end
end

File.write(ARGV.fetch(0), JSON.pretty_generate(results))
puts "Wrote #{results.size} palettes to #{ARGV[0]}"
