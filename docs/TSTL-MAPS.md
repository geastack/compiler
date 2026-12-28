# Lua source maps against TypeScriptToLua 1.37.6

**Twelve upstream assertions still fail on generated Lua text.** One additional
case, the `loadstring` fixture, stops at a TypeScript diagnostic. Of the 34
selected tests, 17 pass without execution and four pass after execution.
Eleven failures precede execution and one follows bundle execution. The checks
below run separately and leave the upstream tests, snapshots and counts intact.

The audit used the [pinned archive](https://github.com/TypeScriptToLua/TypeScriptToLua/tree/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848/test).
The three suites that assert source positions or traceback contents are
[printer/sourcemaps](https://github.com/TypeScriptToLua/TypeScriptToLua/blob/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848/test/unit/printer/sourcemaps.spec.ts),
[bundle](https://github.com/TypeScriptToLua/TypeScriptToLua/blob/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848/test/transpile/bundle.spec.ts)
and [error](https://github.com/TypeScriptToLua/TypeScriptToLua/blob/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848/test/unit/error.spec.ts).
The two CLI specs that mention source maps check option parsing.

## How to reproduce

Use the shared build in `compiler/dist`. From the compiler root, run the
[upstream adapter](LUA.md#typescript-to-lua-upstream-suite) with this filter.
A nonzero exit is expected. `DETAIL` prints each failing input and assertion.

```sh
GEA_TSTL_TARGET=lua DETAIL=1 MATCH='sourceMapTraceback|Source map has|Inline sourcemaps' \
npm exec --yes --package=typescript-to-lua@1.37.6 --package=typescript@6.0.2 \
  --package=jest-circus@29.7.0 --package=expect@29.7.0 \
  --package=javascript-stringify@2 --package=lua-wasm-bindings@0.5.3 \
  -- sh -c 'node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" "(unit/printer/sourcemaps|unit/error|transpile/bundle)\.spec"'
```

Run these independent regressions one file at a time. They use `source-map-js`
to decode the emitted v3 map, and `uv` with Lupa 2.9 to execute actual Lua 5.4.

```sh
node --test test/lua-source-map-consumer.mjs
node --test test/lua-bundle-source-map.mjs
node --test test/lua-source-map.mjs
node --test test/lua-external-modules.mjs
node --test --test-name-pattern='traceback maps' test/lua-errors.mjs
```

## Printer checks

The upstream helper uses the **first substring match anywhere in the output**.
A missing string gives line and column `-1`. A generic substring such as `2`
can occur first in the Lua prelude, which has no TypeScript source.

For the independent audit, each of the 11 original `code` strings was compiled
with Lua debug names, source maps and local preservation enabled. For the
ignored imports the external module set contained `foo`. Ambient declarations
without a provider were marked unbound as in the suite. For each instruction
below, query `originalPositionFor` at the generated instruction or name and
compare with the original input token's file, one-based line and zero-based
UTF-16 column. All **27 positions** matched. The
[consumer tests](../test/lua-source-map-consumer.mjs) exercise these instruction
shapes with local examples, including mixed line separators and a live subclass.

| Input                            | Upstream expectation and difference                                                                                                                                                                                                           | Verified positions |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -----------------: |
| Three string constants           | The six name and initializer checks pass unchanged.                                                                                                                                                                                           |                  6 |
| Functions `abc`, `def`           | `return def(` becomes a separate call and return. The first `end` need not close `def`. Checked both function starts, the return and the closing `end` of `def`.                                                                              |                  4 |
| Const enum                       | The first `2` is unrelated. The enum access is an indexed read, separate from the initializer. Checked `xyz` and `abc.foo`.                                                                                                                   |                  2 |
| Named and namespace imports      | `require("foo")` becomes a lookup of the host loader and a separate call. Checked the loader at the specifier and each `Foo` binding.                                                                                                         |                  4 |
| Undeclared base                  | Reading `Foo` throws before `Bar` can be initialized. There is no reachable class allocation, name, prototype link or constructor in this fixture. Checked the throw site and verified those class operations separately with a defined base. |                  1 |
| Empty class and class with field | The test looks for `Foo.prototype.____constructor`. The implicit constructor `local function initialize(self,...)` maps to the class declaration in both cases.                                                                               |                  2 |
| Two for-of loops                 | Checked the ambient array read or factory call, both element writes and the factory loop's iterator setup. Lua uses explicit iterator steps and cells. An unbound read raises a reference error before iteration.                             |                  5 |
| Indexed loop                     | Checked the initialization write, comparison and increment at `i = 0`, `i <` and `++i`. The output uses temporaries and a length field.                                                                                                       |                  3 |

The separate upstream path, source-root and name tests all pass (5, 4 and 7
respectively). So do the runtime map save, two traceback smoke tests and
inline-map equality. The `loadstring` input uses a top-level `return` in a
TypeScript module. TS1108 prevents execution. Its requested `foo.ts` frame
remains unverified.

## Bundle and anonymous frames

The [pinned bundle](https://github.com/TypeScriptToLua/TypeScriptToLua/tree/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848/test/transpile/bundle/bundle-source-maps)
produced `132` and one traceback table keyed by `bundle.lua`. A consumer and
the runtime table agreed on all six original file and line pairs.

| Generated Lua anchor                    | TypeScript position |
| --------------------------------------- | ------------------- |
| Local binding for `myNumber`            | index.ts:7          |
| Class factory for `Calculator`          | largeFile.ts:4      |
| Class factory for `CalculatorMul`       | largeFile.ts:25     |
| Local function `resolveCalculatorClass` | largeFile.ts:39     |
| String operand `"Unknown operation "`   | largeFile.ts:47     |
| Local function `getNumber`              | largeFile.ts:51     |

The upstream test looks up `____exports.myNumber = getNumber(` and dereferences
a missing row. geatsc emits an export getter, class factories, local functions
and a separate string operand. The [bundle test](../test/lua-bundle-source-map.mjs)
checks six corresponding positions in a compact project with a distinct output directory.

Issue #1665 first asserts an exact `__TS__SourceMapTraceBack` registration
with hard-coded Lua lines 5–11. geatsc supplies a lexical map for the actual
generated lines. The independent execution loads a nested closure as
`@main.lua` with no mocked traceback. Its three caller/anonymous frame pairs
are `main.ts:4` / `<main.ts:3>`, `main.ts:3` / `<main.ts:2>` and
`main.ts:2` / `<main.ts:1>`. No `main.lua` frame remains.
