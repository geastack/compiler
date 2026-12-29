# TypeScriptToLua diagnostic audit

## Stops after a matching diagnostic

All 138 checker-clean cases that subsequently requested missing output
matched the upstream diagnostic snapshot. Observing the compiler result
before the adapter handled it showed no Lua in all 138. In 118 cases the
Lua planner refused emission. In 20 cases IR or conversion checks stopped
compilation earlier. The adapter reports the diagnostic and records an
empty file list. The later upstream request for source fails.

The cases comprise 92 language extension uses, 29 invalid host identifiers,
five optional chains, four var declarations, three function length reads,
two decorator signatures and one each for a custom constructor, iteration
over an array with for-in and an unsupported statement. A passing diagnostic
in compatibility mode alone says nothing about ordinary compilation.
Testing the same inputs with the optional syntax and receiver checks off
exposed missing presence checks on built-ins such as `Number?.('3')`.

The ordinary Lua path now runs the optional Number, String, Math, Array
and console calls. The compiler checks the declaration and mutation history
of each guarded binding. Tests cover a shadowing parameter, argument side
effects and four writes through globals, members and aliases. The native
runtime fixture also covers a nested call to `Array?.isArray([])`. The
old normalization marked it as both an intrinsic carrier predicate and a
conditional call. Certification rejected that contradictory combination.

All 14 checker-clean ambient shorthand cases were also run in ordinary
mode with an assertion appended to observe the object. Lua 5.4 read the host
value 31 under each original key, including keywords and Unicode names.
The opt-in TSTL checks still diagnose the names as invalid Lua identifiers.
The two iterator examples for #1591 now retain their declared host binding
through the adapter and each call its host three times, stopping on nil.

The [upstream run](TSTL.md) has two different kinds of evidence. A Jest
diagnostic snapshot checks the reported problems, including their locations
and order. A later assertion can still fail when it asks for the Lua text of
a rejected program or compares two printers. The runner reports each
snapshot independently when `GEA_TSTL_AUDIT_SNAPSHOTS=1` is set.

## Functions on Lua and C++

The paired run covered **791 cases without execution**. The C++ observer
generated source for all 789 cases accepted by the upstream TypeScript
checker. It recorded two checker errors. No native build or execution
claim follows from this comparison. The receiver restrictions tested here
describe how Lua passes a hidden argument. C++ can accept those same
TypeScript assignments without issuing Lua-specific diagnostics.

| Selection                              | Cases | C++ generated | Checker error | Lua compile-only pass | Lua compile-only failure | Lua refused |
| -------------------------------------- | ----: | ------------: | ------------: | --------------------: | -----------------------: | ----------: |
| Invalid function assignment matrix     |   768 |           767 |             1 |                   768 |                        0 |           0 |
| Other function tests without execution |    23 |            22 |             1 |                    10 |                       12 |           1 |
| Total                                  |   791 |           789 |             2 |                   778 |                       12 |           1 |

All **771 diagnostic snapshots matched**. The invalid assignment matrix
checked 767 snapshots. Its last case, the union signature regression
[**#896**](https://github.com/TypeScriptToLua/TypeScriptToLua/issues/896),
checks the overload diagnostic by code. The separate valid assignment test
for the same issue expects no diagnostic and also passed. Two generator
cases check the unsupported-target diagnostic by code for Lua 5.0 and 5.1.

The checker errors were as follows.

- **TS2322** at `main.ts(5,13)` in `Invalid function tuple assignment`.
  The checker rejects assigning `[number, Meth]` to `[number, Func]`.
  The second signature requires `this: {}` where the destination allows
  `this: void`. The Lua snapshot matched both the checker error and the
  additional no-self conversion error at `main.ts(5,38)`.
- **TS1003** at `main.ts(2,18)` in `functions.spec.ts`, `missing declaration name`.
  The fixture contains `function () {}`. Its “Identifier expected.”
  diagnostic matched before the request for output failed.

Of the four snapshots outside the matrix, three cover `function.length`
on Lua 5.0, 5.1 and Universal. Each reported the unsupported target at
`main.ts(3,20)`, then stopped before the code comparison. The fourth was
TS1003 above. The other nine Lua compile-only failures comprise eight
`@noSelf` output snapshots and one `normal TSTL creates global variables`
text assertion. The latter rejects any occurrence of `local` in the
transpiled file, including inside the generated prelude.

### Separate native execution checks

The object literal tests in `functionExpressionTypeInference.spec.ts`
exercise runtime behavior and are outside the 791 cases above. Four
checker-clean arrow functions originally generated C++ that failed to
build. The compiler knew which arrow was stored in an interface method
but bypassed the adapter that consumes the method receiver. That passed
two arguments to a one-argument C++ body. After direct dispatch began
checking the stored receiver convention, all 17 selected object literal
cases passed native execution, including those four.

Three more focused native runs passed. They are outside the 791-case
comparison and do not change the original full-suite counts.

| Upstream selection                                                   | Passed | What the check established                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------- | -----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `functions/functions.spec.ts`, `Function using global as this`       |      1 | A direct call in a non-strict script read the value installed on the realm global. The local `test/unbound-script-globals.mjs` check also verified an explicit receiver and checked emission for strict file, strict function, strict compiler option and module cases.                             |
| `precedingStatements.spec.ts`, `assignment execution order new call` |      1 | The callee selects the constructor before evaluating `i++`. TypeScript inferred just one of two structurally equal constructor types. Preserving both identities let the selected constructor run.                                                                                                  |
| `spread.spec.ts`, `vararg spread optimization curry`                 |     14 | The direct callback and the callback read from an object both returned `"foobar"` across seven target settings each. A contextual `void` signature had discarded the result. The forwarding function and its caller now keep the primitive result when all private calls provide matching evidence. |

Both local runtime regressions passed. [Constructor order](../test/runtime/conditional-constructor-return-order.ts)
checks each branch, observing `3, 1` and `15, 2` for starting values zero
and one. [Forwarded callback results](../test/runtime/forwarded-void-callback-result.ts)
checks the two string results through inferred constants and a numeric
callback returning 42. Neither generated program boxes values. The
constructor check also rejects code that forces a particular union arm.

In `validFunctionAssignments.spec.ts`, 32 native cases aborted when a
detached method received `undefined` or a different object as `this`.
The generated adapter attempted to recover an instance of the declaring
class before entering a method that never read its receiver. All 32
passed native execution after the signature resolver used the existing
receiverless convention for such methods on closed classes. The paired
selection covered 70 cases across seven class definitions. All 70 passed
Lua execution and C++ emission.

The [local regression](../test/runtime/detached-receiver-independent-method.ts)
checks bare and object calls, identity across instances and a sibling
method that reads `this` in a default argument. The resolver tests also
cover lexical captures, explicit receivers, direct calls and inheritance.

## Independent snapshot audit across 28 files

The Lua-only rerun on December 28 used the shared compiler built from
`49713ab5b` plus the working-tree changes to Lua diagnostics. The SHA-256
prefixes of `dist/semantics/lua-syntax-diagnostics.js` and
`scripts/tstl-suite.mjs` were `f8bc60568bdb` and `12358ff0aee0`.
The upstream revision was `5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848`.
This selection did not generate or run C++ and does not replace the
full-suite totals.

This focused selection comprised **320 cases**. It included 223 diagnostic
cases and 102 cases with a code snapshot difference. Five JSDoc cases in
`comments.spec.ts` belong to both groups. The 320 cases exclude the
768-case function assignment matrix. They overlap the function audit above
by **12 cases** consisting of three `function.length` checks, the unnamed
function and eight `@noSelf` snapshots.

| Final result in the selection                            | Cases | Matching diagnostic snapshots |
| -------------------------------------------------------- | ----: | ----------------------------: |
| Different Lua code snapshot                              |   102 |                             5 |
| Stopped on the subsequent request for Lua                |   196 |                           196 |
| Checker-invalid input refused                            |    17 |                            13 |
| Missing warning expected by TSTL                         |     1 |                             0 |
| Bundle cases passed, three compile-only and one executed |     4 |                             4 |
| Total                                                    |   320 |                           218 |

All **218 diagnostic snapshots reached matched**. The runner reported
299 compile-only failures, 17 refusals, three compile-only passes and
one execution pass. The filter excluded 1,435 other registrations.

The previous audit reached 164 snapshots. The 54 additional matches
cover 26 bitwise operations on Lua 5.0 and 5.1 and 28 unresolved names.
Even when TestBuilder suppresses TypeScript errors, the syntax pass
can identify an operator the target cannot parse or a global name that
Lua cannot read. TestBuilder still asks for code after these diagnostic
comparisons, and the compiler still refuses to publish a rejected program.

**Five cases did not reach diagnostic comparison.** Four expressions
with missing operands expect an unsupported signed shift diagnostic on
Lua 5.3 and 5.4. geatsc implements signed shift with `math.floor` and a
masked shift count. The local test compiles both `>>` and `>>=` with the
5.3, 5.4 and Universal settings and executes the outputs on Lua 5.4,
including negative inputs and local names requiring escaping. A separate
upstream selection passed all 28 unsigned shift execution checks. The
remaining case expects warning 100048 about ignoring a returned field
initializer. geatsc executes the initializer.

Seven Universal operator snapshots now report the Lua 5.1 target required
by the upstream diagnostic for floor division, bitwise AND, OR, XOR, left
shift, right shift and complement. The optional language-extension call
reports both errors at `main.ts(2,17)`, with the unsupported optional call
first and the missing method receiver second.

### Checker errors in the 17 refusals

| Code   | Before comparison | Matched before refusal | Evidence                                                                                                                        |
| ------ | ----------------: | ---------------------: | ------------------------------------------------------------------------------------------------------------------------------- |
| TS2304 |                 4 |                      1 | Four signed shifts reference an undeclared `a`. The matched case references `LuaUnaryMinus`.                                    |
| TS2344 |                 0 |                      5 | `LuaTable` keys fail the `AnyNotNil` constraint for `null`, `undefined`, `number \| undefined`, `string \| null` and `unknown`. |
| TS2554 |                 0 |                      4 | Two operator or table calls expect two arguments and receive one. Two method calls receive zero and expect one or two.          |
| TS2337 |                 0 |                      1 | `super()` outside a constructor in `classes.spec.ts`.                                                                           |
| TS1211 |                 0 |                      1 | Unnamed class without the default modifier in `classes.spec.ts`.                                                                |
| TS1003 |                 0 |                      1 | Unnamed function in `functions.spec.ts`, also counted in the function audit.                                                    |
| Total  |                 4 |                     13 |                                                                                                                                 |

The additional matches include 14 TS2304 identifier reads and 14 TS18004
shorthand properties. They use `$$$`, `ɥɣɎɌͼƛಠ`,
`_̀ः٠‿`, `and`, `elseif`, `end`, `goto`, `local`, `nil`, `not`, `or`,
`repeat`, `then` and `until`. The bitwise group has 13 cases each for
Lua 5.0 and 5.1. The table counts a case
once, even when the checker reports multiple names within one expression.

## Reproduction

Run from the compiler root with the shared build. The package versions
follow the [suite instructions](LUA.md#typescript-to-lua-upstream-suite).
The first two runs use the Lua adapter with C++ emission enabled. The
second filter also runs six Lua execution cases, all of which passed.
Exclude `emitted/passed` when counting the 791 non-runtime results.

```sh
unset MATCH GEA_TSTL_COMPARE
export GEA_TSTL_TARGET=lua GEA_TSTL_AUDIT_SNAPSHOTS=1 DETAIL=1
tstl_audit() {
  npm exec --yes --package=typescript-to-lua@1.37.6 --package=typescript@6.0.2 \
    --package=jest-circus@29.7.0 --package=expect@29.7.0 \
    --package=javascript-stringify@2 --package=lua-wasm-bindings@0.5.3 -- \
    sh -c 'node scripts/tstl-suite.mjs "$(dirname "$(command -v tstl)")/../typescript-to-lua/package.json" "$1"' audit "$1"
}
GEA_TSTL_COMPARE=1 tstl_audit '^test/unit/functions/validation/invalidFunctionAssignments\.spec\.ts$'
GEA_TSTL_COMPARE=1 MATCH='function\.length unsupported|missing declaration name|#1325|generator yield inside try/catch|global variables|enables noSelfInFile behavior|generates declaration files with @noSelfInFile|@noSelf on |noSelfInFile works when first statement|#896|#1568' \
  tstl_audit '^test/unit/functions/(?!validation/invalidFunctionAssignments)'
node --test --test-name-pattern='TSTL syntax permits signed shifts' test/lua-language.mjs
MATCH='Unsigned right shift.*execution|ambient identifier must be a valid lua identifier|Bitop \[5\.[01]\]|Unsupported bitop 5\.[34]|undeclared identifier must be a valid lua identifier' \
  tstl_audit '/unit/(expressions|identifiers)\.spec'
```

To reproduce the three additional native runs, use the same shell
function with the [native toolchain](LUA.md#typescript-to-lua-upstream-suite).
Run these commands serially.

```sh
GEA_TSTL_TARGET=cpp MATCH='Function using global as this' tstl_audit '^test/unit/functions/functions\.spec\.ts$'
GEA_TSTL_TARGET=cpp MATCH='assignment execution order new call' tstl_audit '^test/unit/precedingStatements\.spec\.ts$'
GEA_TSTL_TARGET=cpp MATCH='vararg spread optimization curry' tstl_audit '^test/unit/spread\.spec\.ts$'
```

The detached-method filter includes controls alongside the 32 regressions.
Run the paired selection and the native selection separately.

```sh
methods='anonMethodClass|noSelfMethodClass|noSelfAnonMethodClass'
GEA_TSTL_COMPARE=1 MATCH="$methods" tstl_audit '^test/unit/functions/validation/validFunctionAssignments\.spec\.ts$'
GEA_TSTL_TARGET=cpp MATCH="$methods" tstl_audit '^test/unit/functions/validation/validFunctionAssignments\.spec\.ts$'
node --test dist/semantics/normalize/structural-receiver.test.js
```

For the 28-file selection, extract the diagnostic case names and the
printer groups from the same pinned upstream snapshot keys. The six
excluded transformation fixtures fall outside the 102 printer differences.
The 317 distinct names select 320 cases. Two files use `missing declaration
name`, and the non-numeric LuaMultiReturn access and optional-chain output
cases each have two registrations with the same name.

```sh
MATCH=$(curl -fsSL 'https://codeload.github.com/TypeScriptToLua/TypeScriptToLua/tar.gz/5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848' | python3 -c 'import io, re, sys, tarfile, hashlib
data = sys.stdin.buffer.read()
assert hashlib.sha256(data).hexdigest() == "4b9cb9b79615851e11c5eef89b83ce107831d07b04cac789977d6d672d0a8ef1"
names = set()
with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
    for f in archive:
        if "/test/" not in f.name or not f.name.endswith(".snap") or "invalidFunctionAssignments" in f.name:
            continue
        text = archive.extractfile(f).read().decode()
        for key in re.findall(r"^exports\[.(.*).\] =", text, re.M):
            key = re.sub(r"\\(.)", r"\1", key)
            if ": diagnostics " in key or re.match(
                r"(?:(?:Luau-specific )?Transformation \(|statement comments |console\.|"
                r"enum nested in namespace |Binary expressions ordering parentheses |(?:Null|Undefined) Expression |"
                r"shebang |@noSelf on |unicode |declaration-only variable with lua keyword as name |"
                r"unused result with preceding statements on right side |switch produces optimal output )", key
            ):
                if re.match(r"Transformation \((?:globalAugmentation|unusedDefaultWithNamespaceImport|modulesImport(?:Named|Renamed)SpecialChars|exportStatement|modulesChangedVariableExport)\)", key):
                    continue
                names.add(re.sub(r"(?:: diagnostics)? [0-9]+$", "", key))
print("(?:^| )(" + "|".join(map(re.escape, sorted(names))) + ")$")') || exit 1
MATCH="$MATCH" tstl_audit '^test/(translation/transformation|transpile/plugins/plugins|unit/(assignments|bundle|comments|expressions|identifiers|loops|optionalChaining|statements|enum|file|switch|annotations/customConstructor|builtins/(console|loading)|classes/(classes|decorators)|functions/(functions|noSelfAnnotation)|language-extensions/(iterable|multi|operators|pairsIterable|range|table|vararg)|modules/resolution))\.spec\.ts$'
```

Inspect JSON lines with `diagnostic: true` and count the `pass` flags
separately from the test summaries. Join cases by file, test name and
occurrence number. For the paired runs, `comparisonTotals` reports the
C++ observation and Lua outcome together. An emission stop or text mismatch
still produces a failing suite exit status.
