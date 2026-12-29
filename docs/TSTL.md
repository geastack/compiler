# geatsc against TypeScriptToLua 1.37.6

**The suite is failing.** These are counts of upstream Jest cases. They
include generated permutations, repeated programs with different compiler
options, deliberate errors and TSTL-specific features. They do not measure
the fraction of TypeScript implemented.

[Run the suite](LUA.md#typescript-to-lua-upstream-suite) against the shared
`dist/compiler.js`. The [adapter](../scripts/tstl-suite.mjs) loads the
[upstream tests](https://github.com/TypeScriptToLua/TypeScriptToLua/tree/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848/test)
in memory. It runs their test registrations via Jest Circus, including
`test.each`, using the actual upstream builder inputs, JavaScript oracle,
expected values and Lua WASM runner. The adapter replaces the Lua compilation
step with geatsc. It supplies ESNext declarations and the Lua extension
declarations when requested. It executes the Lua 5.4 output on the upstream Lua 5.5 VM for Lua 5.5 and Universal requests, and on Lua 5.4 otherwise. It converts zero-based returned
arrays to the indexing expected by the upstream JSON serializer. No other
compiler gets a second attempt at a geatsc refusal.

## Reading the results

- Runtime pass requires a test to reach geatsc, request execution and pass
  its assertions. These include smoke tests that only check for execution
  errors. A failure after execution was requested can include a later check
  on emitted text, a Lua error, an oracle error or an incorrect value.
- Refused means geatsc returned no Lua. This includes invalid programs and
  fixtures where upstream suppresses TypeScript diagnostics. When geatsc
  reports a structured receiver, syntax or language-extension diagnostic,
  the adapter uses upstream message factories and TypeScript's diagnostic
  ordering. geatsc makes the diagnostic decision. A negative case can pass
  the diagnostic checks and fail a subsequent emitted-code snapshot because
  geatsc stops before emitting a rejected program.
- Compile-only checks include TSTL snapshots, source layout and diagnostics.
  They also include crash-only assertions where TypeScript diagnostics are
  a valid compiler result. No Lua execution is counted in this column.
  A different printer or a different diagnostic ID can fail these. Upstream
  snapshot files are read in memory and never updated.
- Outside means the test ran without invoking geatsc through the adapter.
  Skip counts upstream skipped or pending tests. Setup unavailable counts
  cases that could not begin due to a failed setup step.
- Project fixtures use a virtual source overlay, with an explicit main file
  or a bundle entry. Library projects expose the original dependencies at
  their virtual output paths and emit declarations through TypeScript.
  Lua dependencies with supported host signatures run through the
  [fixture linker](../scripts/tstl-lua-modules.mjs). C++ builds of those
  fixtures use LuaJIT via pkg-config. TypeScript transformers run against checked nodes from the pinned inputs. A missing transformer is diagnosed before comparison. Project options, plugin hooks and
  output layouts are partially supported. The six files outside this
  table are `cli/{errors,parse,tsconfig,watch}`, `transpile/directories` and
  `transpile/resolve-plugin/resolve-plugin`. They directly exercise TSTL
  tooling without a test-builder compilation.
- The initial 71-file unit run recorded 2,798 runtime passes, 334 failures
  after execution was requested and 2,568 refusals. The adapter subsequently
  gained fixture declarations, Jest snapshot state and module enumeration
  through Lua's live exports. The change in totals includes these adapter
  corrections as well as compiler fixes.

## What the counts mean

Of 6,559 registered cases, 166 ran outside the adapter, 2 were skipped,
and 2 did not reach comparison. The checker
reported errors in 245 of the 6,389 paired cases.

The remaining **6,144** cases break down as follows.

| Lua outcome for checker-clean cases | Cases |
| ----------------------------------- | ----: |
| Executed and passed                 | 4,908 |
| Refused                             |     0 |
| Failed after execution requested    |    19 |
| Compile-only assertions passed      |   946 |
| Compile-only assertions failed      |   271 |
| Total                               | 6,144 |

The suite-wide 4,929 runtime passes include another 21 cases that
the paired checker flagged. These counts include parameter combinations.

## Paired compilation

Run the command in LUA.md with `GEA_TSTL_COMPARE=1`. The table classifies
TestBuilder cases by Lua outcome and C++ source emission. Among the 6,144
cases with no checker errors, 0 had a Lua refusal, 16 had a C++ refusal,
and 0 had both. A case can contain several programs.
The observer added to read native exports can itself cause a refusal. These
counts include Lua extensions and TSTL-specific diagnostics.

| Lua outcome                      | C++ generated | C++ refused | Upstream checker error |
| -------------------------------- | ------------: | ----------: | ---------------------: |
| Runtime pass                     |         4,908 |           0 |                     21 |
| Refused                          |             0 |           0 |                    147 |
| Failed after execution requested |            19 |           0 |                      0 |
| Compile-only pass                |           945 |           1 |                      9 |
| Compile-only failure             |           256 |          15 |                     68 |
| Total                            |         6,128 |          16 |                    245 |

Generation does not verify C++ compilation, linking or execution. Run
`GEA_TSTL_TARGET=cpp` to check those separately. The focused native runs
passed all 23 function property cases, 28 accessor cases, 18 selected string
cases, 19 generator cases, 13 instanceof cases and 11 executable resource
management cases. The final native Promise run passed all 78 cases, up from 73. Focused native runs passed all 8 spread and 33 iterable tests.
The previously failing multiple-return case (#1411) and its companion
both passed on rerun after support for the Lua host's select count form.
Further focused native runs passed the 9 array intersection and descriptor
checks, 10 generic array checks, 4 inherited toString checks, declared
namespace and String.upper calls, the dynamic import case and both
any/unknown nullish cases. These runs overlap and are not additive.
Two disagreements with TSTL expectations are the string returned by `Symbol(1).description` and an empty grouping serialized as `{}`. TSTL expects a number and `[]`, respectively. The native test host installs a synchronous Promise job
sink to match TSTL. Set `QUEUED_PROMISES=1` for standard queued dispatch.
Production hosts retain their normal scheduling. The initial native sweep was split across development builds. Filtering the
rerun by the original failed names also selects 15 additional cases
with shared test names. These numbers do not describe one uninterrupted
run on a single revision.

Across 79 adapter files, the initial native executions recorded 4,635
passes, 183 failed assertions and 104 build failures. The other cases
were 1,224 with no native execution assertion, 245 checker errors, 166
outside the adapter and two upstream skips. Rerunning the failure set on
the shared build across 31 files produced 219 passes and 83 remaining
assertion failures. No compiler refusal, build failure or process crash
remained in that selection.

The subsequent full native run used one shared build across seven serial
shards and all 85 files. Of 6,559 cases, 4,842 passed and 83 failed an
assertion. The remaining 1,221 had no native execution assertion, 245
had checker errors, 166 were outside the adapter and two were skipped
upstream. There were no native build failures or crashes. The sorted
list of failing files and test names matched the focused rerun exactly.

| Native differences on rerun                                           | Cases |
| --------------------------------------------------------------------- | ----: |
| Generated-code snapshots                                              |    18 |
| Lua printer patterns for names and receiver conventions               |     5 |
| Lua source-map data in the Lua global table                           |     2 |
| Platform math precision                                               |     9 |
| Array semantics or exception text                                     |    12 |
| Weak collection exception text                                        |    10 |
| Empty groups (2) or empty module namespaces (8) serialized as objects |    10 |
| String conversion of a plain object or a symbol description           |     2 |
| Catching undefined on Lua 5.5 or Universal                            |     2 |
| Overload and implicit receiver conventions                            |     7 |
| Lua spelling of undefined in a template                               |     1 |
| Lua export rename for an annotated variable                           |     1 |
| Optional access on false and calling an absent method                 |     2 |
| Type of a class or null                                               |     2 |
| Total                                                                 |    83 |

The six untyped callback calls without an explicit receiverless annotation
return the first actual argument, zero, in both JavaScript and native
execution. TSTL consumes that argument as the receiver and expects the
following string. Both explicitly receiverless controls returned the
string. The two targets also disagree on `typeof` for classes and null,
the spelling of `undefined`, and the value of `false?.foo`. Native returns
`"function"`, `"object"`, `"undefined"` and undefined respectively.
Calling the missing method throws with native error text. Module
namespaces without runtime exports serialize as `{}`. The Lua-specific
`@customName` renames an exported variable on Lua only. Neither Lua
source-map storage assertion applies to C++ stack frames. These are
separate from any unresolved compilation or diagnostic failures.

## Native execution differences

These are still failures in the original suite. The following comparisons
use the source from `DETAIL=1`, a JavaScript run with Node 26.12.0 and
the native observer. Values are compared after the same JSON boundary for
objects. Errors are compared separately.

- Twelve array cases matched Node, including invalid lengths, empty slots,
  joining an object or symbol, popping null, array detection and bounded
  fill. Six invalid lengths raised the same error message.
- Empty Map and Object groups serialize as `{}`. String conversion of the
  plain object gave `abc:[object Object]`. The description of `Symbol(1)`
  was the string `"1"`. Both throw-undefined cases returned undefined,
  including the one with Lua 5.5's `<no error object>` expectation.
  The two-argument overload with a TypeScript-only `this: void` signature
  returned `foobaz` on both Node and native. TSTL expects `bazbar`.
- On each of WeakMap and WeakSet, calling clear, keys, values, entries
  or forEach raised a JavaScript TypeError. Native execution reported
  `undefined is not a function`. The test expects Lua's nil-call wording.
  The observer only records the native message, not the exception class.
- Nine strict numeric comparisons differ by one unit in the last place.
  The platform math library independently reproduced all three native
  results on macOS arm64. No tolerance was added to the suite.

| Expression        |               Node |             Native | Cases |
| ----------------- | -----------------: | -----------------: | ----: |
| `Math.acos(0.42)` | 1.1373510067250105 | 1.1373510067250108 |     1 |
| `Math.tan(42)`    | 2.2913879924374863 |  2.291387992437486 |     1 |
| `Math.atan2(4,5)` | 0.6747409422235527 | 0.6747409422235526 |     7 |

The focused rerun covering the numeric class method, merged enums,
15 error-stack assertions and three Lua argument-count probes passed
all 20 cases on each target. See the [map checks](TSTL-MAPS.md) and
[project checks](TSTL-PROJECTS.md) for the corresponding printer audit.

All 30 native JSX cases passed after literal reads on an `any` receiver
recovered declared static fields and class names from native constructors.
All 17 selected object-literal cases passed after direct-call selection
preserved the receiver adapter for arrows stored in method slots.
The ordinary ESM and TSTL bundle cycle tests exercise different contracts.
See the [diagnostic audit](TSTL-DIAGNOSTICS.md) and [Lua emission checks](TSTL-EMISSION.md).

## Recheck of the original refusals

The original 275 cases comprised 65 Lua and 259 native refusals with 49
in common. Empty JSON now raises the expected exception at runtime. Both
fixtures that reference an external `foo` module generate C++ with a
declared host binding. This is not a claim that the module is installed.

| Reason                                                                | Lua refused | C++ refused |
| --------------------------------------------------------------------- | ----------: | ----------: |
| Unsupported JSX preserve configuration                                |           0 |           1 |
| Unsupported uses of the branded range function                        |           0 |           4 |
| Lua table methods used as values, through casts or with optional call |           0 |           6 |
| Module arguments used outside a direct module-level spread            |           0 |           5 |

All 16 C++ refusals concern negative tests. The suite expects Lua
diagnostics. The type checker can accept a declaration without a runtime
implementation. In particular, a Lua table extension describes a call
operation. Detached `.has` is not a callable stored on the table.
Several negative tests also request a printer snapshot after diagnostics.
geatsc does not emit a program it has rejected.

The native rerun selected the original names in 33 upstream files. Two
nullish-coalescing inputs share a name, so it matched 276 tests. It
recorded **56 passes, 2 failures after execution and 218 cases without
native execution**. Both failures passed in a subsequent focused rerun.
The native fixture linker now connects scalar console methods to the Lua
VM hosting the test header. This allows its own print hook to capture a
real traceback and makes the assertion call throw in that VM. It leaves
the production C++ console unchanged. There are no native runtime results
for the 218 checks that did not request native execution.

## Checking diagnostics independently

Run the upstream command with `GEA_TSTL_AUDIT_SNAPSHOTS=1` to print
each original Jest snapshot result. Filter the JSON lines on
`diagnostic: true`. A later request to read code can mask an earlier
diagnostic failure in the test summary. The audit preserves both results.

A focused rerun across 28 files checked 320 cases, including 102 code
snapshot differences and 223 diagnostic cases with five in both groups.
All 218 diagnostic snapshots reached in this run matched. These include
26 bitwise operations targeting Lua 5.0 and 5.1 and 28 unresolved names
or shorthand values. Four checker-invalid shift programs expect a target
restriction that geatsc does not have on Lua 5.3 and 5.4. One case expects
a warning for ignoring a returned decorator initializer. geatsc executes
the initializer. These five cases remain failures.

The 320 cases split into 102 printer differences, 196 stops after
diagnostics, 17 checker refusals (13 reached matching diagnostics), one
warning difference and four passes. This focused selection excludes the
separately tested function-validation matrix.

## Remaining failures

All 147 Lua refusals coincide with errors from the upstream checker. The namespaced decorator regression (#1634) passed, as did the runtime constructor choice.
All 1,624 function-validation cases passed (853 runtime, 771 compile-only).

Of 19 failures after execution was requested, 18 were printer snapshots
(two default parameters, eleven optional chains, one variadic spread and
four switch cases). The bundle traceback assertion locates instructions
by searching for exact TSTL statements. Those searches return line -1 on
the Gea output. A separate run checked six actual source spans and the
bundle result of 132. No upstream assertions were replaced.

Of the 339 compile-only failures across all cases, 196 attempted to read
Lua after a diagnostic stopped emission and 107 failed snapshot checks.
Of these 196, 54 previously stopped at a checker refusal. They now pass
the diagnostic comparison before their request for generated code fails.
This changes which column counts them. The 36 remaining compile-only
failures include source positions, expected text, plugin contracts
and diagnostic differences. The field decorator warning assumes returned
initializers are ignored. A local Lua runtime test verifies geatsc applies
each initializer once per instance. Both dotted path assertions now pass with the emitted paths
`Foo_Bar/index.lua` and `foo_test.lua`. A focused rerun after declaration
emission changes passed the `@noSelfInFile` roundtrip.

Of the **271 checker-clean compile-only failures**, 138 requested output
after a matching diagnostic, 98 compared snapshots, 24 checked source
text patterns, 10 looked up positions by generated text and one expected
the field decorator warning. Three checker-flagged transformation cases
now emit code and fail their snapshots. These cover punctuation in named
and renamed imports and a namespace import with an unused default.

Independent checks found and corrected observable differences inside
failing snapshots. The original assertions still report failures.

- Both LF and CRLF interpreter directives survive as the first line of
  the Lua file. Embedded chunks stay loadable without the file header.
- All eight `@noSelf` snapshots called the installed functions with no
  arguments, including both static accesses on the ambient class.
- All 18 Unicode chunks tested on LuaJIT matched the reference results.
  Six had failed when the VM lacked the Lua 5.3 UTF-8 library.
- All 27 emitted transformation cases passed separate behavior checks,
  including host module keys, renamed functions, destructured globals
  and empty namespace tables.
- Console messages matched in 29 of 30 comparisons, excluding trace
  locations. For `console.trace("Hello", "there")` the reference passes
  the second string as a stack level and raises an error. Gea prints
  both message arguments.

The complete upstream async/await and Promise files passed all 163 native
execution assertions. A further 27 had no native execution assertion.
The host drains nested promise jobs iteratively so 500,000 consecutive
settled awaits no longer exhaust the stack. Its test-only error reader
projects name, message and the native trace captured at construction.
Explicit stack values take precedence. The reader runs after subject
evaluation, leaving ordinary JSON calls in the subject unaffected.

Two later native optional-chain regressions were found by execution.
Clearing a method during argument evaluation required a writable optional
callable slot. Reading a nested optional method after its receiver moved
required keeping the field read ahead of competing merge transfers.
Both native runtime regressions passed. The nested call passed on both
targets. Clearing the method now passes the upstream value comparison
and fails the subsequent printer snapshot on both targets.

The native array run passed 268, failed 12 after execution and had 11
without an execution assertion. The failures include exception messages
and differences in table length, null, fill, join and Array.isArray behavior.
The same 12 upstream inputs were executed independently on Node and
native Gea. All twelve results or exception messages matched Node.
For instance, assigning length 7 to a three-element array gives 7, while
the Lua expectation is 3. Array.isArray({}) returns false, while the
upstream test expects true. These are still upstream failures.
Focused reruns do not change the counts in the full run.

[Compiler and runtime performance measurements](COMPILER-PERFORMANCE.md)
use the same shared compiler and a committed control.

## Results by file

Paths omit `test/` and `.spec.ts`. Each upstream case contributes to one column after Cases.

| Upstream spec                                               | Cases | Runtime pass | Refused | Failed after execution requested | Compile pass | Compile fail | Skip | Outside | Setup unavailable |
| ----------------------------------------------------------- | ----: | -----------: | ------: | -------------------------------: | -----------: | -----------: | ---: | ------: | ----------------: |
| Unit                                                        |  6321 |         4886 |     138 |                               18 |          934 |          309 |    2 |      34 |                 0 |
| Translation and transpile                                   |   238 |           43 |      12 |                                1 |           23 |           27 |    0 |     132 |                 0 |
| Total                                                       |  6559 |         4929 |     147 |                               19 |          957 |          339 |    2 |     166 |                 0 |
| `translation/transformation`                                |    30 |            0 |       3 |                                0 |            0 |           27 |    0 |       0 |                 0 |
| `transpile/bundle`                                          |     6 |            2 |       0 |                                1 |            0 |            0 |    0 |       3 |                 0 |
| `transpile/lualib`                                          |   121 |            0 |       1 |                                0 |            0 |            0 |    0 |     120 |                 0 |
| `transpile/module-resolution`                               |    43 |           30 |       0 |                                0 |            8 |            0 |    0 |       5 |                 0 |
| `transpile/paths`                                           |    12 |            0 |       0 |                                0 |            8 |            0 |    0 |       4 |                 0 |
| `transpile/plugins/plugins`                                 |    15 |            3 |       5 |                                0 |            6 |            1 |    0 |       0 |                 0 |
| `transpile/project`                                         |     2 |            0 |       0 |                                0 |            0 |            2 |    0 |       0 |                 0 |
| `transpile/transformers/transformers`                       |     9 |            8 |       0 |                                0 |            1 |            0 |    0 |       0 |                 0 |
| `unit/annotations/compileMembersOnly`                       |     2 |            2 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/annotations/customConstructor`                        |     2 |            1 |       0 |                                0 |            0 |            1 |    0 |       0 |                 0 |
| `unit/assignments`                                          |   188 |          183 |       0 |                                0 |            1 |            4 |    0 |       0 |                 0 |
| `unit/builtins/array`                                       |   291 |          280 |       0 |                                0 |           11 |            0 |    0 |       0 |                 0 |
| `unit/builtins/async-await`                                 |   112 |           85 |       0 |                                0 |           27 |            0 |    0 |       0 |                 0 |
| `unit/builtins/console`                                     |    31 |            1 |       0 |                                0 |            0 |           30 |    0 |       0 |                 0 |
| `unit/builtins/globalThis`                                  |     4 |            4 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/builtins/loading`                                     |    11 |            5 |       0 |                                0 |            5 |            1 |    0 |       0 |                 0 |
| `unit/builtins/map`                                         |    48 |           48 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/builtins/math`                                        |    88 |           79 |       0 |                                0 |            8 |            1 |    0 |       0 |                 0 |
| `unit/builtins/numbers`                                     |   445 |          443 |       0 |                                0 |            0 |            0 |    2 |       0 |                 0 |
| `unit/builtins/object`                                      |    55 |           55 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/builtins/promise`                                     |    78 |           78 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/builtins/set`                                         |    57 |           57 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/builtins/string`                                      |   468 |          466 |       0 |                                0 |            2 |            0 |    0 |       0 |                 0 |
| `unit/builtins/symbol`                                      |    11 |           11 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/builtins/weakMap`                                     |    16 |           16 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/builtins/weakSet`                                     |    12 |           12 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/bundle`                                               |    14 |           11 |       0 |                                0 |            3 |            0 |    0 |       0 |                 0 |
| `unit/classes/accessors`                                    |    28 |           28 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/classes/classes`                                      |    71 |           68 |       2 |                                0 |            1 |            0 |    0 |       0 |                 0 |
| `unit/classes/decorators`                                   |    45 |           42 |       0 |                                0 |            0 |            3 |    0 |       0 |                 0 |
| `unit/classes/instanceof`                                   |    13 |           13 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/comments`                                             |     6 |            0 |       0 |                                0 |            1 |            5 |    0 |       0 |                 0 |
| `unit/conditionals`                                         |    63 |           45 |       0 |                                0 |           18 |            0 |    0 |       0 |                 0 |
| `unit/destructuring`                                        |   261 |          257 |       0 |                                0 |            1 |            3 |    0 |       0 |                 0 |
| `unit/enum`                                                 |    16 |           15 |       0 |                                0 |            0 |            1 |    0 |       0 |                 0 |
| `unit/error`                                                |   110 |          109 |       0 |                                0 |            0 |            1 |    0 |       0 |                 0 |
| `unit/expressions`                                          |   281 |          173 |      74 |                                0 |            0 |           34 |    0 |       0 |                 0 |
| `unit/file`                                                 |    10 |            8 |       0 |                                0 |            0 |            2 |    0 |       0 |                 0 |
| `unit/find-lua-requires`                                    |    27 |            0 |       0 |                                0 |            0 |            0 |    0 |      27 |                 0 |
| `unit/functions/functionProperties`                         |    23 |           23 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/functions/functions`                                  |    92 |           85 |       1 |                                2 |            1 |            3 |    0 |       0 |                 0 |
| `unit/functions/generators`                                 |    21 |           19 |       0 |                                0 |            2 |            0 |    0 |       0 |                 0 |
| `unit/functions/noImplicitGlobalVariables`                  |     2 |            0 |       0 |                                0 |            1 |            1 |    0 |       0 |                 0 |
| `unit/functions/noImplicitSelfOption`                       |     7 |            2 |       0 |                                0 |            3 |            0 |    0 |       2 |                 0 |
| `unit/functions/noSelfAnnotation`                           |    14 |            6 |       0 |                                0 |            0 |            8 |    0 |       0 |                 0 |
| `unit/functions/validation/functionExpressionTypeInference` |    89 |           88 |       0 |                                0 |            1 |            0 |    0 |       0 |                 0 |
| `unit/functions/validation/invalidFunctionAssignments`      |   768 |            0 |       0 |                                0 |          768 |            0 |    0 |       0 |                 0 |
| `unit/functions/validation/validFunctionAssignments`        |   767 |          765 |       0 |                                0 |            2 |            0 |    0 |       0 |                 0 |
| `unit/hoisting`                                             |    24 |           23 |       0 |                                0 |            1 |            0 |    0 |       0 |                 0 |
| `unit/identifiers`                                          |   331 |          244 |       5 |                                0 |            0 |           82 |    0 |       0 |                 0 |
| `unit/jsx`                                                  |    31 |           30 |       0 |                                0 |            1 |            0 |    0 |       0 |                 0 |
| `unit/language-extensions/iterable`                         |    35 |           33 |       0 |                                0 |            0 |            2 |    0 |       0 |                 0 |
| `unit/language-extensions/multi`                            |    58 |           36 |       0 |                                0 |            0 |           22 |    0 |       0 |                 0 |
| `unit/language-extensions/operators`                        |   109 |           65 |       3 |                                0 |            1 |           40 |    0 |       0 |                 0 |
| `unit/language-extensions/pairsIterable`                    |    14 |           12 |       0 |                                0 |            0 |            2 |    0 |       0 |                 0 |
| `unit/language-extensions/range`                            |    10 |            3 |       0 |                                0 |            0 |            7 |    0 |       0 |                 0 |
| `unit/language-extensions/table`                            |    67 |           42 |       7 |                                0 |            2 |           16 |    0 |       0 |                 0 |
| `unit/language-extensions/vararg`                           |    12 |            7 |       0 |                                0 |            0 |            5 |    0 |       0 |                 0 |
| `unit/loops`                                                |   129 |           82 |       0 |                                0 |           40 |            2 |    0 |       5 |                 0 |
| `unit/modules/modules`                                      |    58 |           58 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/modules/resolution`                                   |    19 |            0 |      10 |                                0 |            8 |            1 |    0 |       0 |                 0 |
| `unit/namespaces`                                           |    11 |           11 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/nullishCoalescing`                                    |    19 |           19 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/objectLiteral`                                        |    19 |           19 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/optionalChaining`                                     |    63 |           44 |       0 |                               11 |            1 |            7 |    0 |       0 |                 0 |
| `unit/overloads`                                            |     6 |            6 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/precedingStatements`                                  |   128 |          126 |       2 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/printer/deadCodeAfterBreak`                           |    18 |           12 |       0 |                                0 |            6 |            0 |    0 |       0 |                 0 |
| `unit/printer/deadCodeAfterReturn`                          |     8 |            8 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/printer/parenthesis`                                  |    29 |            2 |      27 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/printer/semicolons`                                   |     4 |            0 |       4 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/printer/sourcemaps`                                   |    32 |            4 |       1 |                                0 |           17 |           10 |    0 |       0 |                 0 |
| `unit/spread`                                               |   264 |          250 |       2 |                                1 |            0 |           11 |    0 |       0 |                 0 |
| `unit/statements`                                           |     2 |            1 |       0 |                                0 |            0 |            1 |    0 |       0 |                 0 |
| `unit/switch`                                               |    80 |           75 |       0 |                                4 |            0 |            1 |    0 |       0 |                 0 |
| `unit/templateLiterals`                                     |    35 |           33 |       0 |                                0 |            0 |            2 |    0 |       0 |                 0 |
| `unit/typeof`                                               |    41 |           41 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
| `unit/using`                                                |    12 |           11 |       0 |                                0 |            1 |            0 |    0 |       0 |                 0 |
| `unit/void`                                                 |     6 |            6 |       0 |                                0 |            0 |            0 |    0 |       0 |                 0 |
