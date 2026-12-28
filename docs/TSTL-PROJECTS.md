# Project and plugin behavior in the Lua adapter

**Eight of the 72 project cases still fail.** Five fixtures have TypeScript
errors. Three snapshot assertions differ. One of these covers a real gap in
statement comment preservation. The other two compare file layout and log
messages. The counts below retain the original upstream assertions.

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
The second runs independent Lua execution checks.

```sh
DETAIL=1 node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" '/transpile/(module-resolution|project|paths|plugins/plugins)\.spec'
node --test test/lua-external-modules.mjs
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
visitor runs and the transformed TypeScript contains the added leading,
trailing and multiline comments. The Lua output retains only part of the
leading declaration comments and drops the remaining statement trivia.
This is a loss of plugin output. The fixture also contains an infinite
empty loop, so matching its snapshot alone would give no runtime evidence.
An independent execution originally fell through the loop. With no body
instruction to open its control-flow frame, lowering had skipped the loop.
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

## Separate checks for generated names

These observations concern unit specs outside the table. They leave every
failed upstream substring assertion in the suite totals.

- The two dotted path tests find files by searching for `answer = 42`.
  The published paths are `Foo_Bar/index.lua` and `foo_test.lua`. The
  generated chunks assign `42.0` to a temporary and export `answer` through
  a live binding.
- The three `@customName` assertions search for direct call or member text.
  The declaration fixture loads `_ENV["Test2"]` into a temporary. Running
  that chunk in Lua 5.4 with a trap on `Test` observed one call to `Test2`
  with zero arguments. The local execution tests also verify aliased and
  direct imports, live source exports and the external declaration loader.
- A `verbatimModuleSyntax` assertion looks for the absence of `.Type`.
  The runtime contains `jsError.TypeError`. The independent execution test
  observes the imported module's side effect and checks the absence of the
  erased type export.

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
