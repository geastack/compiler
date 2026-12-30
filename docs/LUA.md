# Lua 5.4 target

Use this target to call TypeScript code from a Lua application. The
compiler checks your program, lowers it to the same intermediate
representation used for native builds, and emits a Lua module.

For a complete XTEINK application, follow the
[InkApp guide](https://github.com/geastack/cli/blob/main/docs/inkapp.md).
The Gea CLI also builds the interface and packages the app for XTOS.

## Call TypeScript from Lua

Save this example as `view.ts`.

```ts
export class Meter {
  constructor(public level: number) {}
  raise() {
    this.level++
  }
}
export function twice(n: number) {
  return n * 2
}
```

From a compiler checkout, run `npm run build` first. With `geatsc` on
your PATH, compile the file and start Lua in the output directory so
`require` can find `view.lua`.

```sh
geatsc compile view.ts --target lua --no-project --out-dir dist
cd dist
lua
```

At the Lua prompt, construct a meter and pass its updated value to
the exported function.

```lua
local m = require("view")
local meter = m.Meter(2)
meter:raise()
assert(m.twice(meter.level) == 6)
```

Without a project, the frontend defaults to ES2022. For newer library
declarations, use a project with an appropriate `lib` or a TypeScript
triple-slash library reference.

The compiler keeps public bindings and the code they depend on. The entry
returns a read-only table with live export lookups. Call exported functions
with dot syntax and instance methods with colon syntax. Indices in emitted
arrays start at zero. Use `.length` for their logical length. An exported
async function returns a promise. Call `p:drain()` at host event boundaries
to run pending jobs. The module drains initialization jobs once.

## How InkApp loads a component

InkApp component trees use ordinary modules with live exports for slot
bindings and frame callbacks. Self-contained reactive components use a
separate factory convention. In a single unexported module with a
straight-line body ending in a zero-argument class construction, the final
construction becomes a factory. Call `require("view").create()` to make each
instance. Use explicit exports for ordinary modules with initialization effects.
The Gea plugin projects component IR into this input shape. The CLI supplies
the XTOS layout and event adapter. The example and emulator test are in the
CLI's `docs/inkapp.md`. A compiler feature alone does not extend the set of
component trees or CSS properties supported by that adapter.

## Reading generated Lua

A straight-line function can reuse a local after its last read. A closure
keeps its captured bindings, and each call gets its own storage if the
function exceeds the local register budget. In ordinary control flow,
execution can continue directly into the next block after any simultaneous
assignments. Source maps and protected calls can require explicit jumps.

Records with required fields can use plain Lua tables, including nested
records and simple arrays. When the program needs property descriptors,
the runtime checks for a stored field before looking up an accessor or an
inherited value. A stored `false` counts as a present field.

## TypeScriptToLua compatibility options

Use `--target lua --lua-tstl` for the upstream suite's conventions. This
enables syntax and receiver diagnostics, immediate Promise reactions with
numeric states, and TSTL table conventions. A literal loses any trailing
null or undefined values once all its spreads have been evaluated. The
syntax check reports interior null or undefined literals and the standard
single-length Array constructor. In this mode, pushing trailing
undefined values can shorten the result, increasing an array length alone
adds no elements, and fill can extend an array. Empty tables count as arrays
in Array.isArray. Table strings in joins use Lua formatting. The default retains explicit array lengths and a queued Promise
runtime. Use `--lua-tstl-promises` for the Promise behavior alone.

The corresponding compile options are `luaTstlSyntax: true`,
`luaReceiverCheck: {}`, `luaTstlTables: true`, `luaPromiseMode: 'tstl'` and
`globalThisAliases: ['_G']`. The latter lets a host identify its realm object
through an ambient declaration such as `declare const _G: typeof globalThis`.
Local bindings with the same spelling retain their own identity.
The adapter passes a test's explicit constant-condition exclusions through
`luaAllowedConstantDiagnostics`. Only TS2869 (unreachable fallback), TS2871
(always nullish) and TS2872 (always truthy) are eligible. By default all
three diagnostics remain enabled.

With both `luaTstlSyntax` and `luaReceiverCheck`, the chosen signature
controls whether a call supplies a receiver. If an implicit-self callback
passes through `any` and is called through a `this: void` signature, its
first explicit argument occupies the receiver slot. The receiver check
accepts `noImplicitSelf` to change the default convention. A bare call in a
non-strict script uses the private realm as its implicit receiver. Modules
and strict scripts supply nil. A projectless TSTL script defaults to
non-strict calls unless its source declares strict mode.

With `luaLanguageVersion` set to `5.0`, `5.1`, `universal` or `Luau`, ordinary
multi-block functions dispatch through a local program counter. This avoids
`goto` while keeping the same control-flow graph and parallel assignments
at joins. This option alone does not provide complete compatibility with
older runtimes. Some helpers still use newer standard library APIs.

The Lua 5.0 compatibility setting in table mode computes the constructor
depth for the single-message traceback API. Execution still targets Lua 5.4.
With `luaTstlSyntax`, `luaSourceMap` and `luaHostSourceMap` enabled, a host
can supply `__TS__sourcemap` and the wrapper line count `__TS__sourcemapOrigin`.
The compiler exposes a no-argument `debug.traceback()` that translates generated
file and line references without replacing the host library. Each file map
uses decimal line strings and holds original line numbers or file and line
pairs. Unmapped frames keep their original text.

The compiler resolves supported language extension brands through the
TypeScript checker before IR lowering. It does not invoke TypeScriptToLua.

The fixture adapter also enables `luaDecoratorClassNames` for class
decorators and opts into `luaSetmetatable` for isolated sources without a
host header. The latter requires a trusted, unmodified Lua host and a sealed
module-local method table. In table compatibility mode, augmented string
methods `upper` and `lower` use bytewise casing. Ordinary TypeScript
`toUpperCase` and `toLowerCase` retain their usual semantics.

## TypeScriptToLua upstream suite

See the [per-file results and limitations](TSTL.md). Run from the compiler
root after building. The command needs Node, npm, curl and Python 3. It
fetches the upstream archive and verifies its SHA-256 before executing its
test code. The upstream compiler is a test dependency only.

```sh
npm exec --yes --package=typescript-to-lua@1.37.6 --package=typescript@6.0.2 --package=jest-circus@29.7.0 --package=expect@29.7.0 --package=javascript-stringify@2 --package=lua-wasm-bindings@0.5.3 -- sh -c 'node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json"'
```

The same runner accepts `GEA_TSTL_TARGET=cpp` to build and run native
executables serially, or `GEA_TSTL_TARGET=cpp-emit` to check emission alone.
Set the variable before the npm command. The native driver imports the
original fixture in memory, reads the requested export and passes the result
back to the upstream assertion. The upstream JavaScript comparison maps empty
objects to empty tables. Native results undergo that normalization only for
that comparison. C++ execution uses the normal locked `measurements/cxx`
output and requires the native toolchain. C++ emission needs no output lock.
The native test host selects immediate delivery through `setPromiseJobSink`
to match the upstream Promise library. Set `QUEUED_PROMISES=1` for standard
queued scheduling on both backends. Production native hosts keep their own
scheduler.

Set `GEA_TSTL_COMPARE=1` on a Lua run to request C++ generation for each
checker-clean case. A paired run still executes only the Lua output.

The adapter resolves the configured bundle entry before compilation.
TypeScript transformer fixtures from the verified archive run against
the original program using TypeScript's transformation API. Both backends
receive the transformed sources. A missing transformer is a configuration
diagnostic before paired emission. The adapter runs pinned plugin hooks
for literal and return replacements, option updates, file edits and diagnostics.
It does not implement the complete Lua AST or custom printer API.

Use `luaSourceMap: true` to collect `luaMappings` from the generated Lua
and its IR source locations. Lines start at one and UTF-16 columns at zero.
Mapping alone preserves the emitted bytes. The upstream harness additionally
requests debug names and source comments. Its [source map adapter](../scripts/tstl-source-map.mjs)
adjusts for the injected ES declarations and the Lua dependency loader.
Mapping assertions based on exact TSTL output can still fail when geatsc
uses different instructions or eliminates a source expression.

When an upstream project supplies Lua files with scalar declarations, the
[fixture linker](../scripts/tstl-lua-modules.mjs) builds typed import wrappers
in memory. The actual dependency code runs in the upstream Lua VM for Lua
tests. For native execution, the [host](../scripts/tstl-lua-host.h) embeds
LuaJIT for those dependency calls. Install LuaJIT and pkg-config and verify
`pkg-config --cflags --libs luajit` for those cases. The native compiler
and ordinary native programs have no LuaJIT dependency. The two VMs can
differ on dialect-specific features. A host failure or a missing module
remains a failure. For unbundled projects the adapter exposes the original Lua
dependencies under the configured output directory alongside the linked
entry. TypeScript library fixtures publish their compiled module files too.

`luaSharedArrays: true` extracts the used `map` and `indexOf` helpers into
`result.luaArrayHelpers`. The host combines the returned functions and
exports them by name from `lualib_bundle.lua`. This module belongs to geatsc.
The calls pass per-module array operations and the callback convention.
In the default mode helpers stay inline. Handwritten Lua dependencies
that import upstream runtime helpers use the fixture package's own library.
For explicit minimal imports the adapter follows that library's dependency
manifest.

Explicitly ambient `require` can return dynamic objects and detached
functions. The native adapter copies named exports and maps the library's
well-known symbols by identity. This is a fixture bridge with scalar
arguments. It does not mirror arbitrary mutable Lua objects or metatables.
The native fixture linker also binds direct scalar field reads, numeric
slots and nullary methods of an ambient array supplied by a Lua header.
The methods receive the original Lua table. Aliases and arbitrary access
patterns remain unsupported.
An ambient `_G: any` can supply scalar global writes before a native
`require`. It does not expose a live view of the entire Lua VM.

The test VM has no external script linker. For scripts without supplied
headers the adapter names absent ambient variables and functions through
`unboundScriptGlobals`. Direct reads raise ReferenceError and `typeof`
reports undefined. An installed binding still takes precedence. The option
does not change the default compiler's external linkage policy.

Immediate scheduling supports a limited form of top-level dynamic import
when a local module contains only function declarations, has no then export
and its namespace is used only through static member reads inside the
reaction. A module with initialization effects or an escaping namespace
requires an actual dynamic loader.

The native report distinguishes `checker-error` from a geatsc refusal by
running the pinned upstream TypeScript checker with each builder's options.
A checker error can come from missing ambient declarations or module resolution
as well as from intentionally invalid source. `cpp-emitted` only confirms that
geatsc generated source for the fixture and its observer. `build-failed` means
the native toolchain failed. `no-native-assertion` covers tests such as Lua
printer snapshots that never request native execution. These categories
do not count as runtime passes.

Set `FAILURES=1` for JSON lines containing failing test names and errors,
or `DETAIL=1` for the upstream input snippets as well.

Append a file path regular expression after the package path inside the
shell command to select files. For example, use `"/builtins/array[.]spec"`.
Set `DETAIL=1` for failing case names, errors and abbreviated sources.
Set `MATCH` to a Jest test name pattern for a focused rerun. The runner
emits JSON lines and returns a nonzero exit code for failures or refusals.

## Implementation and test inventory

The target uses geatsc's frontend, representation plan, SSA lowering and
certification. The Lua modules consume those operations and emit only the
runtime helpers selected by the program. Incoming phi assignments run in
parallel. A renewed loop binding gets a new cell and closures created in
one iteration share it. Unsupported target operations produce refusals.
There is no TypeScriptToLua dependency in compilation or packaging.

The table groups the TypeScriptToLua visitor and runtime surfaces checked
against the Lua backend. Each row describes examples exercised on typed
paths. Passing a method name does not cover every overload or receiver.

| Area                    | Exercised behavior                                                                                                                                                                                                                                                                          | Test files in `test/`                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Modules and types       | Imports, live named and default exports, recursion, namespaces, merging, enums and reverse keys, generics, tuples, structural records, assertions, narrowing                                                                                                                                | lua-language, lua-target, lua-coverage script       |
| Calls and classes       | Parameters, rest, spread, closures, class expressions, field initialization, constructors, inheritance, super, static blocks, accessors, instanceof, call, apply, bind, length, name and toString                                                                                           | lua-language, lua-functions, lua-objects            |
| Control and expressions | Boolean coercion, arithmetic, shifts, updates, short-circuiting, optional chains, loops, switch, exceptions, generators, tagged and ordinary templates                                                                                                                                      | lua-operators, lua-language, lua-arrays, lua-errors |
| Arrays                  | Array.from, of, isArray, indexed writes, length, push, pop, shift, unshift, at, concat, entries, every, fill, filter, find, findIndex, flat, flatMap, forEach, includes, indexOf, join, map, reduce, reduceRight, reverse, slice, some, sort, splice, toReversed, toSorted, toSpliced, with | lua-arrays                                          |
| String                  | UTF-16 indices, length, fromCharCode, charAt, charCodeAt, concat, endsWith, includes, indexOf, padEnd, padStart, repeat, replace, replaceAll, slice, split, startsWith, substr, substring, case conversion, trim and its directional variants                                               | lua-strings                                         |
| Objects                 | Object.assign, defineProperty, entries, fromEntries, getOwnPropertyDescriptor(s), groupBy, keys, values, own checks, rest, spread, delete, in, for-in, descriptors and accessors                                                                                                            | lua-objects, lua-records                            |
| Numeric                 | Math constants and functions, Number constants, isFinite, isInteger, isNaN, parseFloat, parseInt, toFixed, toString and global conversions                                                                                                                                                  | lua-math                                            |
| Collections and symbols | Map, Set, WeakMap, WeakSet, insertion order, iterators, Set algebra, Map.groupBy, Symbol creation, registry and well-known symbols                                                                                                                                                          | lua-collections, lua-functions                      |
| Asynchrony and errors   | async, await, Promise construction, resolve, reject, then, catch, finally, all, allSettled, race, any, built-in errors, subclasses, console methods                                                                                                                                         | lua-promises, lua-errors                            |

## Separate hand-picked regression comparison

Run the Lua tests sequentially. The separate comparison takes an external
TypeScriptToLua package path. npm exec can supply that installation without
changing the compiler's package dependencies.

```sh
node --test --test-concurrency=1 test/lua-*.mjs
npm exec --yes --package=typescript-to-lua@1.37.6 --package=typescript@6.0.2 -- sh -c 'node scripts/lua-coverage.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json"'
```

The script compiles each identical input independently, runs both outputs in
fresh Lua 5.4 runtimes via uv and Lupa 2.9, and compares each scalar result
to its explicit expected value. Compiler errors, missing output, runtime
errors and wrong results are distinct failures. Set `VERBOSE=1` to print
compiler diagnostics. The comparison covers fixed examples and excludes
compile time, memory, device performance and probabilistic coverage claims.
The operator and library tests also check individual values against JavaScript.

### Earlier local comparison

With Node 26.12.0, TypeScriptToLua 1.37.6, TypeScript 6.0.2 and Lua 5.4,
the script verified all 100 expected results by transpiling the fixtures to
JavaScript and running them in Node. geatsc matched all 100. TypeScriptToLua
matched 91. Of the nine remaining TypeScriptToLua cases, five failed during
compilation, one raised a Lua error and three returned different values.

| TypeScriptToLua outcome in this harness | Cases                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------- |
| Diagnostic                              | Object grouping over array.values(), object literal getter, labelled loop         |
| Compiler exception                      | Two block-scoped using examples                                                   |
| Lua error                               | Bound function with a null receiver                                               |
| Different value                         | UTF-16 length of an emoji, numeric logical assignment, closure over loop variable |

These examples were selected to exercise implementation work and include
regressions. They do not measure the percentage of TypeScript accepted by
either compiler. A TypeScriptToLua diagnostic here describes this input and
configuration only. See its [documented JavaScript differences](https://typescripttolua.github.io/docs/caveats/).
The async examples in the comparison check Promise identity. The dedicated
promise tests check the actual completion values, timing and rejection paths.

## Limits

- The target only emits Lua 5.4. TypeScriptToLua's
  [language extensions](https://typescripttolua.github.io/docs/advanced/language-extensions/)
  have partial coverage. Branded operators, table operations and numeric
  range iteration have execution tests. Synchronous functions can forward
  multiple Lua results. An async function fulfills its promise with a
  single tuple, preserving all elements across await, try and catch.
  Arbitrary external declarations and iterator protocols remain incomplete.
- Explicit `unknown` parameters support checked primitive assertions. Explicit
  `any` records support dynamic reads. Dynamic writes, foreign calling
  conventions and arbitrary host APIs remain restricted. Two accepted probes
  retain informational census findings for an escaping parameter and
  an unresolved return dependency. Both produce certified Lua with zero
  opt-in fallback values.
- An exported generic with several specializations can share an implementation
  if its capture-free functions have identical plans. Distinct plans require
  runtime dispatch and are refused.
- Lua reserves direct locals for function parameters and binding cells before
  assigning SSA temporaries. Large functions spill excess values into a private
  table per call, so recursion and captured variables keep independent storage.
  A parameter list that exhausts the local budget can still be refused.
- The frontend lowers local legacy class, property, method and parameter
  decorator calls, including local factories. The replacement class case
  requires a known compatible constructor. Imported decorators, arbitrary
  replacement expressions, descriptor rewrites and standard decorator
  contexts are outside this support.
- Delegated yield handles statement iteration and forwards next inputs and
  completion values for supported whole initializers and direct returns.
  Nested expressions, generator throw and return forwarding, and arbitrary
  iterable protocols are incomplete. Block-scoped resource cleanup does
  not model every disposal protocol or SuppressedError chain.
- By default Promise jobs require an explicit host drain. Arbitrary foreign thenables
  have no assimilation protocol. Tagged template arrays preserve site
  identity, but the readonly type does not enforce runtime freezing through
  mutable aliases. The runtime has no general RegExp implementation.
- Standalone JSX runtimes, dynamic module loaders, and all TypeScriptToLua
  plugin conventions are outside the measured set. Gea JSX uses the existing
  Gea frontend and its own component restrictions.
