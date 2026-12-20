# Security policy

## Supported versions

Security fixes are made on `main` and released in the next version of both
packages (the Ruby gem and the npm package). Only the latest release is
supported.

## Reporting a vulnerability

Please **don't open a public issue** for security problems. Report them
privately through GitHub instead:

**[Report a vulnerability](https://github.com/mattdangelo/palettegen/security/advisories/new)**
(Security tab → "Report a vulnerability")

Include the input that triggers the problem (e.g. an image file) if you can,
and which package and version you used.

This is a personal project maintained on a best-effort basis. I'll acknowledge
reports as soon as I can and credit you in the advisory unless you'd rather not
be named.

## Scope

palettegen is meant to be safe to run on untrusted images (see "Untrusted input"
in the README). Things I'd consider vulnerabilities include:

* crashes, memory-safety bugs or undefined behaviour in the C++ core
  (`ext/palettegen/`), including the vendored stb decoders as palettegen uses them
* input that makes memory use exceed the documented limits
  (roughly `max_bytes + 4 × max_pixels`)
* input that makes extraction hang or run far longer than its size warrants
