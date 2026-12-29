# Tests from a fresh clone

Install the locked npm packages, then run the serial test suite:

```sh
npm ci --ignore-scripts
npm test
```

The build, compiled unit tests, standalone integrations, runtime fixtures, and
Node differential oracle run in separate processes. A failing command makes
`npm test` fail after the remaining commands have run. Existing TODO assertions
and optional external-corpus skips are reported by the individual tests.

Native tests require Clang with C++20 and sanitizer support. Framework headers
come from the declared npm development dependencies and their shipping source
manifest; no sibling core, Apple, or corpus checkout is required. The Node
project integration packs this compiler and installs that tarball into its test
application, so its native driver uses the compiler under test through normal
npm resolution. This integration needs access to the npm registry or cache.

Lua execution tests use `uv` to run Python with `lupa==2.9`. Native tests
that link Lua fixtures also require LuaJIT headers and libraries. Install
`pkg-config libluajit-5.1-dev` on Ubuntu or `pkgconf luajit` with Homebrew
on macOS. Verify the worker environment with `pkg-config --cflags --libs luajit`.

`GEA_APPS_ROOT` and `GEA_NODE_COMPAT_ROOT` optionally enable additional tests of
external applications. They are not needed for the self-contained Node project
integration. The upstream Test262 dataset is a separate conformance sweep.

Correctness programs build at `-O0` against a runtime compiled once and linked
in; tests about allocation counts, optimizer assumptions or CPU shape keep their
optimized levels. `GEA_NATIVE_RELEASE=1 node test/run.mjs` builds every
correctness program at `-O2` with the runtime compiled into it, where
undefined-behaviour and aliasing defects surface. See
[NATIVE-BUILD-CACHE.md](NATIVE-BUILD-CACHE.md).

## Full local release check

From the compiler checkout, run `npm run release:check`. The workspace
coordinator is discovered by its `workspace:suite` npm script.
The compiler runs its checks, build and emitted-set gate in sequence. If all
three succeed, `test:release` runs the complete workspace suite. A failed
stage stops the check. Missing required scripts and unexpected skips fail the run.

Use `npm run release:check -- --list` to see the stages, commands and host
exclusions without running builds or switching package links. Use
`npm run test:release -- --only=<lane>` for focused testing.

Local runs use the sibling checkouts as they are, including local edits.
No remote build host is needed. The workspace root defaults to the parent
of this checkout. Set `GEASTACK_ROOT` only to select another workspace.
For a fresh workspace, install the workspace coordinator beside this checkout
and run `node scripts/release-setup.mjs` to prepare dependencies.

`npm run gate` reports changed C++ hashes, added and removed fixtures, and
diagnostic report changes. The same comparison runs during `release:check`.
Compiler exceptions, failed shards and previously emitted programs that now
fail to emit still fail the check. For a refactor that must preserve output,
use `npm run gate -- --strict`. Neither mode rewrites the baselines.

## Inventory compiler regressions

Run `npm run test:inventory-regressions` against the current `dist/` compiler.
The focused runtime run uses the shipping single-translation-unit runtime path.
The focused invocation test checks that intrinsic refusals settle their guard
state while successful source calls do not. The compiler-owned reactive inventory
fixture is compiled, then its emitted record protocol is exercised natively:
reads expose typed values, writes notify once, incompatible reads refuse, and a
live-view signal reader follows the original owner and subsequent writes.
The runtime runner also checks getter-local dependency ownership with captured
list rows, and compares fractional `reduce`/`reduceRight` results with Node for
both primitive weights and item quantities. No IMS checkout or generated demo
artifact is required. The reactive protocol probe resolves the installed core package's
shipping `ui/signal.h` through the normal host include manifest; it deliberately exercises the real Signal implementation.
These fixtures participate in the ordinary runtime corpus as well.
