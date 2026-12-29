# Project and plugin behavior in the Lua adapter

**Eight of the 72 project cases still fail.** Five fixtures have TypeScript
errors. Three snapshot assertions differ on the printed statements, file
layout and log messages. The counts below retain the original upstream
assertions.

The focused run used the [pinned tests](https://github.com/TypeScriptToLua/TypeScriptToLua/tree/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848/test/transpile)
and the shared geatsc build. Cases outside the adapter exercise upstream
tooling directly.

| Suite               | Runtime pass | Compile-only pass | Snapshot failure | Refusal | Outside |
| ------------------- | -----------: | ----------------: | ---------------: | ------: | ------: |
| `module-resolution` |           30 |                 8 |                0 |       0 |       5 |
| `paths`             |            0 |                 8 |                0 |       0 |       4 |
| `plugins/plugins`   |            3 |                 6 |                1 |       5 |       0 |
| `project`           |            0 |                 0 |                2 |       0 |       0 |

Use the [upstream runner environment](LUA.md#typescript-to-lua-upstream-suite)
from the compiler root. The first command is expected to report failures.
The other commands run independent Lua execution and source map checks.

```sh
DETAIL=1 node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" '/transpile/(module-resolution|project|paths|plugins/plugins)\.spec'
node --test test/lua-external-modules.mjs
node --test test/lua-source-map.mjs
```

## What the project assertions cover

All eight upstream `getEmitPath` assertions that use the adapter now pass.
They cover emission alongside the input, `rootDir`, `outDir`, bundle paths
and custom extensions with and without a leading dot. The project fixture
produces `index.lua` followed by `otherFile.lua`. Its snapshot expects the
dependency first and a separate `require` in the entry. geatsc emits a linked
entry and also publishes the individual dependency. Local project source
files qualify for publication through their linked module regions. The
verbose snapshot expects TSTL's internal compilation stages. The adapter
reports the stages it performs.

The printer and bundle printer checks pass. The adapter gives the pinned
plugin each actual generated file body as opaque text. A printer can wrap
that body and must retain it. It cannot traverse an equivalent TSTL
statement tree. A separate Lua execution check observes each wrapper once,
with the dependency initializer running before the entry.

The three executable visitor tests pass. For `statement comments`, the
adapter carries the visitor's strings and arrays in TypeScript printer
order. Inspection of the actual Lua sent to the upstream matcher confirmed
all 15 comments, including the empty and one-line arrays. Leading and
trailing comments surround the complete instruction group for the
declaration, assignment or loop. The original snapshot still expects a
single local declaration and a structured `while`. geatsc emits separate
value and binding instructions and an explicit loop back edge. A line
comment beginning with `[[` also gets a separating space after `--` to
prevent it from starting an unintended long comment. Each visitor comment
maps to the statement that received it. The source map regression also
executes a function with embedded line breaks and closing brackets in
comments and checks that no comment text executes.

The fixture contains an infinite empty loop. An independent execution
originally fell through the loop. With no body instruction to open its
control-flow frame, lowering had skipped the loop.
The closing marker now opens the frame when necessary. The actual generated
chunk reached the Lua debug hook's 10,000-instruction bound. A separate
test covers `while`, `do` and `for` loops and checks that the prelude runs
once. Native C++ gives an empty self-jump a volatile access so that the
optimizer must preserve the loop. A release-mode `-O2` execution of the
empty `while` loop reached the 10-second host timeout without returning.

The two namespace transformer fixtures encounter TS2591 for `module` in
the upstream checker. One also has TS1540. geatsc rejects the unresolved
invocation. The other three refusals involve `beforeEmit` and `afterEmit`
fixtures with TS2584 for `console` and TS2345 for pushing numbers into an
empty array inferred as `never[]`. These cases provide no evidence that
the corresponding plugin phases completed.

## Reproduce the comment checks

Run these commands from the compiler root in the upstream runner
environment linked above. The first command runs the original assertions
and exits nonzero. All five JSDoc diagnostic snapshots match. The five
JSDoc code snapshots and the plugin's statement snapshot differ. The
second command tests comment placement, source coordinates, suppression
when comments are disabled and runtime behavior on a terminating function.

```sh
GEA_TSTL_TARGET=lua GEA_TSTL_AUDIT_SNAPSHOTS=1 DETAIL=1 \
  MATCH='statement comments|JSDoc|tsdoc' \
  node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" \
  '(unit/comments|transpile/plugins/plugins)\.spec'
node --test --test-name-pattern='Visitor comments|JSDoc' test/lua-source-map.mjs
```

The check of the actual plugin chunk was a separate manual observation.
To repeat it, run the first command with Node’s debugger and pause in
`scripts/tstl-suite.mjs` immediately after `const result = match(...args)`
when `result.key` is `statement comments 1`. Inspect `args[0].received`
and compare the groups with the [visitor](https://github.com/TypeScriptToLua/TypeScriptToLua/blob/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848/test/transpile/plugins/add-comments.ts).
The declaration has two leading comments and one trailing comment, the
assignment has two leading and three trailing, and the loop has one
leading and six trailing. To check the loop independently, load the
received string in Lua 5.4 as `chunk` and run the following. The check
expects the instruction hook to fire. It leaves the original Jest verdict
unchanged.

```lua
local module = assert(load(chunk))()
local function stop()
  debug.sethook()
  error("bounded", 0)
end
debug.sethook(stop, "", 10000)
local ok, failure = pcall(module.__main)
assert(not ok and failure == "bounded")
```

## Separate checks for generated names

These observations concern unit specs outside the table. They leave every
failed upstream substring assertion in the suite totals.

- Both dotted path tests now pass. The published paths are
  `Foo_Bar/index.lua` and `foo_test.lua`. A module consisting entirely of
  primitive literal initializers can expose a read-only table with no
  mutable cells or getter closures per export. Functions and later writes
  still use live bindings.
- The three `@customName` assertions search for direct call or member text.
  The declaration fixture loads `_ENV["Test2"]` into a temporary. Running
  that chunk in Lua 5.4 with a trap on `Test` observed one call to `Test2`
  with zero arguments. The local execution tests also verify aliased and
  direct imports, live source exports and the external declaration loader.
- The `verbatimModuleSyntax` assertion and its execution check both pass.
  A direct read or write to the global realm no longer pulls in the full
  object descriptor runtime. The imported module's side effect is visible
  and the erased type binding is absent.

## Bundle imports and ordinary modules

The [bundle tests](https://github.com/TypeScriptToLua/TypeScriptToLua/blob/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848/test/unit/bundle.spec.ts)
expect a module to enter the cache after its initializer completes. When
`luaBundle` is requested, native startup uses the same direct imports as
the Lua loader. Revisiting an active module along these static edges would
repeat the same imports indefinitely. The native entry raises a catchable
stack overflow there and preserves the calls that precede that edge.
An earlier dependency that throws still wins. The cyclic and repeated
import tests pass in native execution, and the independent observer test
checks the earlier exception and a lazy read in an ordinary module.

Ordinary ES modules have a different contract. Native execution originally
read `false` for `a.a` before the exported `const a = true` ran. Node's
`vm.SourceTextModule` threw `ReferenceError: Cannot access 'a' before initialization`.
The module walk correctly avoided re-entry, but a namespace property lowered
to a plain read of default-initialized storage. In an ES module cycle,
shared lowering now compares a direct module-body read with the lexical
declaration's position in the existing evaluation order. Both named and
namespace imports use this check. It throws a ReferenceError at the read
site, so a surrounding catch can intercept it. Lua and native execution
checks cover both imports and a delayed call. The Lua tests also distinguish
`typeof` on uninitialized `let` from hoisted `var`.

The check is limited to direct module-body reads. It cannot infer when
a function will run from where it was declared. The lazy-read test covers
a call after initialization. This work does not cover early reads inside
functions called during initialization, mixed CommonJS graphs or dynamic
imports.

```sh
node --test --test-name-pattern='Empty unconditional loops' test/lua-language.mjs
GEA_NATIVE_RELEASE=1 GEA_TSTL_TARGET=cpp node --test --test-name-pattern='An optimized empty loop' test/tstl-native-observer.mjs
GEA_TSTL_TARGET=cpp node --test --test-name-pattern='Cyclic ES module|A bundled require' test/tstl-native-observer.mjs
GEA_TSTL_TARGET=cpp MATCH='cyclic imports|does not evaluate files multiple' node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" '/unit/bundle\.spec'
```

## Live globals and missing dictionary entries

The native fixture host links an explicit ambient `declare const _G: any`
when the fixture supplies a Lua header. Copying that binding into a
shorthand property keeps the same global table. A native regression checks
a write through one alias, a Lua metatable lookup through another and a
global that points back to the environment.

A computed destructuring lookup can miss even when the TypeScript index
signature says `string`. Previously, the C++ read returned an empty string
and wrote it into the target. For a computed assignment without a default
between matching scalar string-indexed dictionaries, the compiler now
preserves absence in the read and target storage. The test checks that
`Object.keys` still reports the written key, `JSON.stringify` omits it,
and a subsequent empty string is serialized. A nullable control keeps its
key and writes `null`.

The two dictionaries have the same C++ type. The one-argument JSON writer
uses the compiler's distinction between `undefined` and `null` at each
call. The scalar dictionary path also handles an array of strings and
dictionaries as returned by the upstream assignment tests. The native
regression checks that the generated program contains no `gea::Value::box`.
The Lua selection passed all five cases, including both defaults.

```sh
GEA_TSTL_TARGET=cpp node --test --test-name-pattern='A shorthand copy|Computed destructuring' test/tstl-native-observer.mjs
GEA_TSTL_TARGET=cpp MATCH='should support _G shorthand|assignment execution order object destructuring assignment' node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" '/unit/(objectLiteral|precedingStatements)\.spec'
```

## Array callbacks with an explicit receiver

The upstream `Valid lua lib function argument` case passes a captured
`function foo(this: any, value: string)` to `forEach`. Without a
`thisArg`, JavaScript supplies `undefined` as the receiver. The native
array adapter now supplies that slot from the checked callback signature
and forwards the element, index and array as declared. C++ parameter
types alone cannot distinguish `(this: any, value: number)` from
`(value: any, index: number)`.

The upstream case and the native regression both passed. The regression
exercises both numeric signatures, checks array identity and verifies
that the captured string accumulates both elements.

```sh
node scripts/run-runtime-tests.mjs --only native-array-dynamic-receiver
GEA_TSTL_TARGET=cpp MATCH='Valid lua lib function argument' node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" '/validFunctionAssignments'
```
