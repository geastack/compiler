# Lua emission checks for TypeScriptToLua 1.37.6

The [upstream adapter](LUA.md#typescript-to-lua-upstream-suite) runs the pinned
Jest assertions unchanged. A source-text check can throw before a chained
execution assertion runs. The [independent VM tests](../test/lua-emission.mjs)
load geatsc's Lua and check the values, writes and calls directly. They do
not affect upstream pass counts.

Run from the compiler root with the shared build. The first command requires
`uv` and runs the local cases through Lupa 2.9. The second runs the selected
original tests and is expected to report remaining printer differences.

```sh
node --test test/lua-emission.mjs

GEA_TSTL_TARGET=lua DETAIL=1 \
MATCH='Math.atan2|array destructuring optimization|^in function call |^in array literal |template span|1591|loop variables|global variables|compileMembersOnly' \
npm exec --yes --package=typescript-to-lua@1.37.6 --package=typescript@6.0.2 \
  --package=jest-circus@29.7.0 --package=expect@29.7.0 \
  --package=javascript-stringify@2 --package=lua-wasm-bindings@0.5.3 \
  -- sh -c 'node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" "unit/(builtins/math|destructuring|spread|templateLiterals|language-extensions/multi|loops|annotations/compileMembersOnly|functions/noImplicitGlobalVariables)\.spec"'
```

## Runtime boundaries

The compiler targets Lua 5.4. The upstream adapter uses a modern VM even
when a test requests older source conventions. The local tests also run
specific generated chunks on Lua 5.1 and 5.2. These checks cover only the
operations named here. They cannot establish general support for legacy
VMs, LuaJIT or Luau.

| Fixture                   | Independent observation                                                                                                                                                                                                                                                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Math.atan2(4,5)`         | Lua 5.1 and 5.2 ignore a second argument to `math.atan`, yielding 1.3258176636680326. The compatibility path selects native `math.atan2` when available. The expected angle is 0.6747409422235526. The test also covers all four quadrants and the signs of both zero results and the branch cut at negative x.                        |
| Array destructuring       | Reading `[3,5,1]` binds a=3, b=5, c=1. A tuple union containing `"bar"` assigns that string. Skipping the middle element leaves 3 and 1. The source checks look for `unpack` even when direct element reads suffice.                                                                                                                   |
| Function and array spread | The function receives 0 and 1 followed by two rest slots, 2 and 3. Array spread yields exactly 0, 1, 2 with length 3. The VM test checks zero-based positions and counts. The printer checks require particular spellings of global, table or library unpack helpers.                                                                  |
| String template spans     | The three asserted empty strings remain empty. A two-code-point string containing a supplementary character survives a round trip. A host override rejects any call to `tostring` with a string argument. The prelude still contains that name for other types.                                                                        |
| `LuaIterable` #1591       | Supplying real closure iterators for the two declared hosts yields `1:3`, `2:6` and `x1:y1`, `x2:y2`. Each iterator runs three times. A nil first result terminates the loop even when a second result exists. The original loops have empty bodies and assert only the substring `a, b`.                                              |
| Loop scope #1631          | The counter lives in a private cell. The VM finds no global `val` after two iterations. The source assertion looks for the literal `local val`.                                                                                                                                                                                        |
| Script scope              | A fresh default TSTL script VM exposes the function `foo` and the value `bar=123`. With `noImplicitGlobalVariables` both names are absent. The adapter requests `luaScriptGlobals` in the former case only. A host write followed by a call into the script observes a live binding. Production compilation defaults to private cells. |
| `@compileMembersOnly`     | Numeric and string values are 0, 2, 3 and `"D"`. The namespace expression returns `"A"`. A separately exported namespace also exercises the Lua-visible keys.                                                                                                                                                                          |

## Direct Lua access

Several snapshot differences affect a Lua caller even when the TypeScript
result agrees. The nested namespace enum exports B and C as 0 and 1.
Its reverse keys are the strings `"0"` and `"1"`. Gea converts numeric
TypeScript property keys, while direct Lua indexing with 0 or 1 yields nil.
Gea preserves null separately from undefined with a tagged table. The
upstream result serializer projects that table to nil for comparison.
The Unicode default class can be constructed by calling it directly.
It does not expose TSTL's internal `prototype.____constructor` hook.

The destructured parameter fixture reads a then b in Lua 5.4. The host's
global a and b retained their original values of 41 and 51. A nil argument
raised an error. The source assertion looks for the original local names.

## Interpreting the remaining assertions

The original 93 Jest cases include the surrounding spread and destructuring
checks. Of these, 63 passed after execution, 9 passed at compile time, and
21 stopped at a source-text assertion. A focused rerun now passes all
three template assertions and their chained execution checks. A string
literal or an immediate read after its store can flow through a single
span without loading the string runtime. A typed parameter can still
receive a non-string value and uses the checked path.

The full rerun also found two expectations that require the literal
`tostring` when the same empty string is asserted to be `number` or
`string | any`. Those assertions are erased. All five programs produced
the empty string in Lua 5.4 without a conversion call. The two positive
substring checks remain failures. No result from the VM checks above
has been added to the upstream totals.

| Cases | What the source check asks for                                                                                                                                               |
| ----: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|     1 | Universal `atan2` expects the library helper named `__TS__MathAtan2`.                                                                                                        |
|     2 | Destructuring expects `unpack` in the output.                                                                                                                                |
|    11 | Spread expects `__TS__Unpack`, an unqualified `unpack` or `table.unpack` according to the requested version. Direct copying and explicit rest frames produce different code. |
|     3 | The prelude must contain no occurrence of `tostring` for the three string-like spans.                                                                                        |
|     2 | Both multi-value iterators must spell the binding list `a, b`.                                                                                                               |
|     1 | The counter must be printed as `local val`.                                                                                                                                  |
|     1 | The default script must contain no `local` anywhere, including generated helpers.                                                                                            |

The two `@compileMembersOnly` fixtures now pass unchanged. The additional
export test checks that annotated enum names are absent and their members
are directly present on both the top-level and nested Lua views. Normal
TypeScript exports retain the enum object.

The Lua 5.1 and 5.2 checks exercise real legacy parsing, argument unpacking
and angle calculations. The same pinned angle, destructuring and spread
inputs were also run via `luajit -` with both JIT and Universal output.
No Lua 5.0 or Luau VM was used. The modern VM associated with an upstream
option should not be mistaken for an execution on that historical runtime.

## The 19 failures after execution was requested

The separate filter below selected exactly 19 cases on the pinned revision.
The adapter exited 1. Its audit recorded 18 failed Lua code snapshots and
one bundle lookup error. The execution checks below do not change those
outcomes.

```sh
MATCH='^(?:Function default parameter with value "undefined"|Function default parameter with value "null"|optional chaining \("null"\)|optional chaining \("undefined"\)|optional chaining \("\{ foo: \\"foo\\" \}"\)|long optional chain|optional element function calls|unused expression|unused call|with preceding statements on right side|with preceding statements on right side modifying left|vararg spread optimization \$multi|switch empty fallthrough to default \(0\)|switch empty fallthrough to default \(1\)|switch hoisting hoisting from default clause is not duplicated when falling through|switch hoisting hoisting from fallthrough clause after default is not duplicated|bundle with source maps sourceMapTraceback saves correct sourcemap)$' \
GEA_TSTL_TARGET=lua GEA_TSTL_AUDIT_SNAPSHOTS=1 DETAIL=1 \
npm exec --yes --package=typescript-to-lua@1.37.6 --package=typescript@6.0.2 \
  --package=jest-circus@29.7.0 --package=expect@29.7.0 \
  --package=javascript-stringify@2 --package=lua-wasm-bindings@0.5.3 \
  -- sh -c 'node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" "^(test/unit/(functions/functions|optionalChaining|spread|switch)|test/transpile/bundle)\.spec\.ts$"'
```

For the independent execution check, compile each of the 18 reported
`input` strings as a separate Lua module with debug names, preserved
locals and TSTL syntax and table support. Supply the branded `MultiFunction`
declaration for the spread input. Call each module's `__main()` in a fresh
Lua 5.4 VM. All 18 returned the expected values.

- Both parameter defaults behaved correctly. An omitted `undefined` default
  returned nil without a branch. A `null` default retained its branch and
  returned the distinct JavaScript null sentinel.
- Eleven optional-chain checks returned nil, nil, `"foo"`, `"hello!"`,
  `25`, no result and `"bar"` in the first seven cases. The last four
  returned result/counter pairs of `undefined/0`, `0/1`, `undefined/0`
  and `1/1`. Both calls that could change the receiver ended with
  `obj === undefined`.
- The variadic multiple return produced `"b"`. The forwarding function
  returned `...` directly and the caller used a scalar assignment from
  `select(2, f(...))`. The [local tests](../test/lua-emission.mjs) also
  cover empty argument lists, trailing nils and a mutated rest array.
- Both empty switch cases returned only `"default"` in a one-element array.
  Both function-hoisting cases returned `"hoisted"`.

The nineteenth test searches for a literal TSTL export assignment.
The original bundle returned `132`. All six source positions agreed between
the v3 consumer and the VM's traceback table, as detailed in the
[bundle audit](TSTL-MAPS.md#bundle-and-anonymous-frames).
