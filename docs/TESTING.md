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

`GEA_APPS_ROOT` and `GEA_NODE_COMPAT_ROOT` optionally enable additional tests of
external applications. They are not needed for the self-contained Node project
integration. The upstream Test262 dataset is a separate conformance sweep.

Correctness programs build at `-O0` against a runtime compiled once and linked
in; tests about allocation counts, optimizer assumptions or CPU shape keep their
optimized levels. `GEA_NATIVE_RELEASE=1 node test/run.mjs` builds every
correctness program at `-O2` with the runtime compiled into it, where
undefined-behaviour and aliasing defects surface. See
[NATIVE-BUILD-CACHE.md](NATIVE-BUILD-CACHE.md).

`npm run test:release` (`scripts/release-suite.mjs`) is the release gate. It runs
that release-mode suite with the real-app corpus cases enabled, and beside it every
suite this compiler ships against: each test and native example-app pipeline of
core's `run-tests.sh`, every example app's `test`, `test:native` and `check`, and
the `parallel` and `node-compat` package suites. `GEASTACK_ROOT` names the directory
holding the sibling checkouts; a missing checkout and any skipped test fail it.

The `mosaico` release lane also builds the sibling `demos/apps/axel` camera and
worker application through the Gea CLI for ESP32-S31 with ESP-IDF 6.2 and GCC.
It uses the candidate compiler and framework checkouts and a build-only board
alias; no connected device or credentials are required. Missing demos or the
S31 toolchain fail the release. Run only this lane with
`GEASTACK_ROOT=<dir> node scripts/release-suite.mjs --only=mosaico`.

`npm run gate` reports changed C++ hashes, added and removed fixtures, and
diagnostic report changes. The same comparison runs during `release:check`.
Compiler exceptions, failed shards and previously emitted programs that now
fail to emit still fail the check. For a refactor that must preserve output,
use `npm run gate -- --strict`. Neither mode rewrites the baselines.

Pebble's SDK-dependent size check is documented in [PEBBLE-SIZE.md](PEBBLE-SIZE.md).

## The release gate

Nothing is released until `npm run release:gate -- <repository>` passes. Run it from
the Mac, in `compiler/`; it does the work on the machine `GATE_HOST` names (an ssh host; `WSL_HOST`
runs it in a Windows machine's WSL instead). One of the two must be set.

```bash
npm run release:gate                 # releasing the compiler
npm run release:gate -- core         # releasing core (or targets, cli, apple, ...)
npm run release:gate -- compiler targets   # releasing several repositories together
npm run release:gate -- compiler targets@main   # targets as GitHub main has it
```

`<repository>@main` takes that candidate from GitHub `main` instead of the Mac: what a
release of it would merge. Use it when the Mac checkout holds someone else's unfinished
work; push the change being released to `main` first.

A release of one repository is checked against what is already **released** of every
other repository, and nothing else:

- **The candidates**, the repositories named on the command line (default `compiler`),
  are the only content taken from the Mac. Name several when they must ship together,
  for example when released core broke a released `targets` test and both go out
  together. Its tree is copied as it is, uncommitted changes
  included: it is the change about to be released.
- **Every other repository** comes from GitHub at `origin/release`, the published state,
  even when its Mac checkout is dirty or ahead. `examples`, `demos` and `benchmarks` are
  not published and have no release branch; they come from `origin/main`. No Mac working
  tree and no unreleased commit of a sibling ever enters the check.
- **Dependencies** are installed from each repository's lockfile (`npm ci` wherever the
  lockfile changed since the last install), so siblings resolve the published
  `@geastack` packages their lockfiles name, never a stale `node_modules`.

It runs in a workspace of its own on that machine, `~/geastack-release-check`
(override with `GATE_ROOT`), that nobody edits in: the gate fetches every repository
there, puts each at its ref (detached), cleans out untracked leftovers, copies the
candidate over, runs `scripts/release-setup.mjs` with the builds the suite imports
(compiler `dist/`, core's `geatsc-plugin-gea`, `@geastack/windows`) deleted so they are
rebuilt, and then runs `npm run release:check` (checks, build, gate, release suite) with
`GEASTACK_ROOT` set to the workspace, on every CPU (the release suite opens a quarter as
many lanes beside the compiler suite), in a systemd unit given all of the machine's
memory but 2 GB, with the build checks (`GEATSC_BUILD_CHECK_JOBS`; all at once they
outgrow the memory) and the compiler suite's workers (`TEST_JOBS`) sized from the
machine's CPU count, since it runs nothing else during a gate. It
waits, prints
every failed step and the exit code, and exits non-zero unless the check passed. The full
log is `~/geastack-release-check/release-gate.log` on that machine; the setup log is
`release-gate-setup.log` beside it. `--prepare-only` sets the workspace up without running
the check. One gate runs at a time. The check runs detached in its unit (lingering
is turned on so it outlives the session). Under WSL the distro powers off about 15 seconds
after its last `wsl.exe` session ends, units and all, so the Mac waits inside one open session for the whole run and reconnects within
seconds when SSH drops. Do not replace that with periodic short polls. `npm run release:gate -- --wait <repos>`
re-attaches to a gate that is already running.

Do not run `release:check` in the shared mirror `~/geastack` (what `scripts/wsl-mirror.sh`
writes) as a release gate: that tree holds the Mac's uncommitted and unreleased work in
every sibling and whatever `node_modules` it was last installed with, so a failure there
says nothing about the release. A compiler release check run there on 2026-12-15 failed
on an unreleased `targets` test, an unreleased `gea3d` package and a months-old core in
`targets/node_modules`, none of it the compiler's change.

After the gate passes, release as the repository's release workflow says: bump the
version on `main`, push `main`, and merge `main` into `release`.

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
