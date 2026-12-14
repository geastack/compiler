import { declaredNameOf } from './declared-name.js'
import ts from '#typescript'
import { checkerUnionOf } from '../checker-union.js'
import { censusRefusal, type CensusRefusal } from './census-refusal.js'
import {
  disjointUnionTypeOf,
  indexedStorageUnionOf,
  isStandardInterfaceType,
  joinOfWrites,
  literalMemberNameOf,
  widestOf
} from './derived-expression-type.js'
import { emptyParameterBindingCensus, type ParameterBindingCensus } from './parameter-bindings.js'
import { readsStatedDynamicValue } from './stated-dynamic-value.js'
import type { ValueFlowIndex, ValueWrite } from './flow/model.js'
import { arrayElementMethodWriteKindOf } from './flow/value-flow.js'
import { traceFailedCallLookups, traceFlowCensus } from './flow/flow-census-diagnostics.js'
import { closedArrayIsProvenEmpty, closedArrayStorageFamilyOf, closedArrayStoredValuesOf } from './flow/callable-reach.js'
import { isArrayElementReadCandidate } from './flow/array-element-continuation.js'
import { pairedCallbackArgumentTargetsOf } from './flow/source-executing-parameter-values.js'
import { callableCompletionValuesOf } from './flow/callable-completions.js'
import { seededOriginSolver } from './flow/seeded-origins.js'
import { lexicalNullableArrayRestoreRoots } from './flow/nullable-array-snapshot.js'
import { sourceCallableObjectOf } from './flow/source-callable-own-data.js'
import { computedSourceReadTypeOf, sourceValueSessionOf } from './flow/source-value-session.js'
import { recordFactoryWriterOriginsOf } from './flow/record-factory-writer-origins.js'
import { stridedArrayOf } from './flow/strided-array.js'
import { deferredIntrinsicProtocolLedgerOf, type IntrinsicProtocolRequirement } from './deferred-intrinsic-protocols.js'
import { forEachReachableStatement, type ProgramReachability } from './reachability.js'
import { forwardedBinaryResultOf } from './flow/expression-result.js'
import {
  dominatingBindingValueOf,
  functionLocalBindingWritesAreComplete,
  sequencedBindingValueOf,
  sourceBindingValuesOf
} from './flow/value-provenance.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { privateDirectArgumentsOf, privateDirectArgumentSourcesOf, variableInitializationPrecedesRead } from './property-key-domain.js'
import { isArrayIndexKey } from './host-mutation-keys.js'
import { sourceNativeResultAbsenceKnown } from '../host-declaration-provenance.js'

/**
 * The type arguments a bare `new Map()`/`new Set()`/`new WeakMap()`/`new
 * WeakSet()` NEVER states, inferred from how the collection is actually used.
 *
 * `new WeakMap()` with no type arguments and no constructor argument gives
 * the checker nothing to infer from, so `WeakMapConstructor`'s own declared
 * default (`new <K extends object = object, V = any>(...)`) wins: K becomes
 * the bare `object` keyword type. That default is TypeScript's fallback, not
 * a fact about the program -- exactly the shape `local-bindings.ts` already
 * handles for an unannotated `let` with no initializer, typed by joining its
 * writes instead of trusting the checker's `any`. This module is the same
 * move for a collection's type parameters: `buffers.set(attribute, {...})`
 * one line after `const buffers = new WeakMap();` says what K actually is
 * far more precisely than the constructor's own default does.
 *
 * Concretely, this is the common caching idiom of a JavaScript module that
 * keeps per-object side data (for host objects, buffers, handles) in a
 * module-scope `WeakMap` built with a bare `new WeakMap()`, keyed by whatever
 * untyped parameter the surrounding function receives. Without inference
 * every such use becomes a `conversion:dynamic(declared-any-never-narrowed)->
 * record(...)` obligation against the bare `object` keyword type
 * `structural.ts` interns for `WeakMap`'s defaulted `K`.
 *
 * ## What licenses inferring at all
 *
 * - Only a `new X()` with NO explicit type arguments and NO constructor
 *   argument: the moment either is present, the program has stated its own
 *   answer and this module has nothing to add -- overriding a stated type
 *   would not be inference, it would be a second, disagreeing opinion.
 * - `X` resolved by SYMBOL, never by spelling (`checker.resolveName`, the
 *   same mechanism `host-protocols.ts`'s `keyedCollectionDeclarationsOf` and
 *   `promiseDeclarationOf` already use to name `Map`/`Set`/`WeakMap`/
 *   `WeakSet`/`Promise`/`Date` independently of the program's own text): a
 *   program that declares its OWN `class WeakMap` is never touched, because
 *   its constructor symbol is not the one `resolveName` finds at global
 *   scope.
 * - The collection's identity is tracked by the SYMBOL it is assigned to
 *   (a `const`/`let` variable, or a later plain reassignment of one), exactly
 *   the way `local-bindings.ts`'s `assignmentsBySymbol` tracks a cell -- so
 *   a module-scope cache built once at module scope and
 *   rebuilt inside a reset function, is one logical collection whose two
 *   `new WeakMap()`s must describe the same K/V, not two independent guesses.
 * - Every key argument observed across every `.get`/`.set`/`.has`/`.delete`/
 *   `.add` call on that collection must agree (`widestOf`, the one join this
 *   compiler's censuses use elsewhere) or the whole collection refuses,
 *   rather than the union of disagreeing calls becoming a source-shaped guess
 *   nobody wrote. `V` (from `.set`'s second argument) is independent of `K`:
 *   a collection this module can bind `K` for but never sees `.set` called on
 *   (or whose `.set` calls disagree) still answers `K`, leaving `V` `null` --
 *   "no override", not "refuse everything because of the other half".
 *
 * ## Composition
 *
 * `parameters` is the already-composed parameter(+return+local) census,
 * asked at every argument BEFORE this module reads the checker's own answer
 * for it fails -- no, asked the same `known ?? resolve` way every other
 * census here does: the checker's own answer first, and only when that is
 * unusable evidence (`any`/`void`/`never`) does this module fall back to
 * whatever the upstream census has already resolved for that argument. This
 * is why the majority of these 56 sites will not bind on the parameter
 * census's own: the key argument at each one is currently an unannotated
 * local function parameter, `any` all the way down, and neither this module
 * nor the checker has anything else to read yet. When the parameter census's
 * own inference improves (an optimistic-fixpoint join over a
 * self-referential parameter's own call sites is a separate, already-planned
 * change), this module needs no change at all to start binding more of them
 * -- it already asks `parameters.typeAt` for every argument.
 *
 * ## Ownership and evidence come from the shared value-flow index
 *
 * Two holes used to make this census blind to real writes, not merely to
 * exotic syntax:
 *
 * - **The alias case.** `const helper = []; fill(helper); return helper` --
 *   `fill`'s own body does `arr.push(x)` on its PARAMETER, a different
 *   declaration than `helper`'s own. Ownership used to be tracked purely by
 *   declaration identity, so a write reaching the array only through a
 *   parameter it was passed to was invisible.
 * - **The non-identifier receiver.** `this.cache.set(k, v)` or `a.b.set(k, v)`
 *   -- evidence gathering used to require the receiver be a bare identifier
 *   (`m.set(...)`), so a collection held by a property was invisible even
 *   when its OWNER was tracked, and `this.m = new Map()` was refused
 *   `owner-not-tracked` outright because ownership resolution only matched a
 *   plain-identifier assignment target.
 *
 * Both are closed by reading `flow` (`flow/model.ts`), the one whole-program
 * walk that already states every `array-append`/`array-fill`/`index-
 * assignment`/`collection-key`/`collection-value` edge FOR ANY RECEIVER
 * SHAPE it can name (identifier, `x.prop`, or a literal-keyed bracket --
 * `flowTargetOf` draws that line once, for every consumer), and every
 * `call-argument`/`declaration-initializer`/`identifier-assignment`/
 * `property-assignment` edge that carries a value's IDENTITY into a new
 * cell. `aliasClosureOf` below follows exactly the latter four kinds,
 * restricted to the `whole`-slot write (the cell's entire contents became
 * this reference, not merely one of its members), transitively, from an
 * owner's own declaration: this closes the alias case for BOTH the `Map`/
 * `Set` family and the array family with the same walk, and the
 * non-identifier receiver case falls out for free because `flow` never
 * restricted itself to identifiers in the first place -- there is no
 * separate "non-identifier receiver" fix, just consulting the index instead
 * of re-deriving a narrower answer beside it.
 */

export interface CollectionTypeArguments {
  /**
   * The inferred key type, or `null` when the census could not resolve one --
   * see `refusalOf` for which of the four reasons. `null` here is NOT a
   * refusal of the whole collection: K and V are independent questions about
   * one storage, and the checker's own defaulted key argument stays in place
   * for a collection whose VALUE this census did resolve.
   */
  readonly key: ts.Type | null
  /**
   * The inferred value type, or `null` when no `.set` call was observed (or
   * its arguments disagreed) for this collection -- meaning no override, not
   * a refusal: `key` may still be usable on its own. Always `null` for a
   * `Set`/`WeakSet`, which has no value slot to infer.
   */
  readonly value: ts.Type | null
  /**
   * The `.set` VALUE arguments this census could not type, for the one
   * refusal a later layer can still answer: `value-unresolved`.
   *
   * The checker calls `map` in `properties.set( object, map )` `any`, and the
   * one authority that knows better -- the object-bag census -- cannot be
   * consulted from here. A bag's answer is an `ObjectBagShape`, not a
   * `ts.Type`, and only becomes one through `table.intern`; `frontend.ts`
   * places `bags` AFTER `compose()` for exactly that reason, so this census
   * runs first by construction. Publishing the expressions is what lets
   * `structural-array-element.ts` -- where the table, the bag census and this
   * one are all in scope -- finish the question this census had to leave open.
   *
   * Empty whenever `value` is non-null (nothing was left open) and whenever
   * the refusal was anything else: `values-disagree` is a real disagreement
   * about one storage, and no later layer makes it agree.
   */
  readonly valueEvidence: readonly ts.Expression[]
}

export interface CollectionBindingCensus {
  /** Shared original storage for complete array-only JavaScript bindings. */
  readonly initializedArrayStorageForBinding?: (
    declaration: ts.VariableDeclaration | ts.ParameterDeclaration
  ) => InferredInitializedArrayStorage | null
  /**
   * The inferred type arguments for a `new Map()`/`new Set()`/`new
   * WeakMap()`/`new WeakSet()` this census bound, or `null` when it did not
   * (including: not a candidate at all, or refused -- see `refusalOf`).
   */
  readonly typeArgumentsAt: (node: ts.NewExpression) => CollectionTypeArguments | null
  /** Sidecar Sets do not admit a forEach observer. Only normal collection keys can type its callback. */
  readonly stockSetCallbackKeyAt: (node: ts.NewExpression) => ts.Type | null
  /** Complete deferred native sidecar Sets against this census's flow and ledger. */
  readonly completeNativeSidecarSets?: () => void
  /** How many DISTINCT collections (by owning symbol) this census bound at least a key for. */
  readonly boundCount: number
  /**
   * Every candidate collection or array literal this census could not bind --
   * root, prose and owner, one `CensusRefusal` per refusal. See
   * `census-refusal.ts` for why this replaced a bare `ReadonlyMap<string,
   * number>`: a count says a cell went untyped, never WHICH one, so nothing
   * downstream could act on a single refusal. A caller that still wants the
   * old shape derives it with `censusRefusalCounts`.
   */
  readonly refusals: readonly CensusRefusal[]
  /** Why this particular `new X()` was not bound (or its owner's collection was not), or `null` if it was, or if it was never a candidate. */
  readonly refusalOf: (node: ts.NewExpression) => string | null
  /**
   * The inferred element type for an empty, unannotated array literal this
   * census bound (see the "Array element census" section below), or `null`
   * when it did not.
   */
  readonly arrayElementAt: (node: ts.ArrayLiteralExpression) => ts.Type | null
  /** Reaching values at an indexed read with a proven position in a shared array. */
  readonly arrayReadTypeAt: (node: ts.ElementAccessExpression) => ts.Type | null
  /** Why this particular empty array literal was not bound, or `null` if it was, or if it was never a candidate (including: `settleEvolving`'s territory, not this module's). */
  readonly arrayRefusalOf: (node: ts.ArrayLiteralExpression) => string | null
  /**
   * Whether this empty literal's array is filled with values the census could
   * not join to one element: an untyped write, disagreeing writes, or a
   * computed read that hands the array out untyped. Its `never[]` then states
   * nothing about what it holds.
   */
  readonly arrayHoldsUnjoinedWrites: (node: ts.ArrayLiteralExpression) => boolean
  /**
   * The element type for a READ of a cell this census bound an array for --
   * `state.probe` and `this.children`, not just the `[]` that filled them.
   *
   * The census tracks an array by its OWNING DECLARATION, because that is what
   * makes two `[]` literals assigned to one property one logical array. Every
   * read of that property is a read of the same storage, so it carries the same
   * element type, and this answers it from the same map rather than making the
   * consumer reconstruct the owner. `arrayElementAt` answers the literal;
   * this answers everywhere the literal's value is subsequently named.
   */
  readonly arrayElementForRead: (expression: ts.Expression) => ts.Type | null
  /**
   * The same element type, asked instead by the CELL'S OWN DECLARATION -- the
   * node a cell's own stored type is resolved from, which is neither the
   * literal that filled it nor a later read of it.
   *
   * `const uvBuffer = []` publishes its carrier at the `VariableDeclaration`,
   * and `checker.getTypeAtLocation` on that node answers `never[]`/`any[]`,
   * so without this the cell carries `array-object(undefined)` while every
   * READ of it carries `array-object(scalar(number))` from
   * `arrayElementForRead` -- two authorities over one storage, which surfaces
   * as an unsatisfiable `binding-read-conversion` obligation per read rather
   * than as an error anywhere. In JavaScript sources full of unannotated
   * `const xs = []` cells this mismatch is the largest family of unmet
   * obligations, and the census already has the answer for them.
   *
   * Owner-keyed, exactly like `typeArgumentsForOwner`: every literal feeding
   * one owner is already required to agree (see the module header), so this is
   * the SAME answer the literal and the reads get, not a second inference.
   */
  readonly arrayElementForOwner: (declaration: ts.Node) => ts.Type | null
  /** The element ABI when every argument reaches storage owned by this array component. */
  readonly arrayParameterElementAt: (node: ts.ParameterDeclaration | ts.Identifier) => ts.Type | null
  /** Closed actual record writers when a checker erasure masks an owned child array. */
  readonly recordArrayWritersAt: (node: ts.Node) => readonly ts.ObjectLiteralExpression[] | null
  /**
   * Why this declaration's array component was refused, or `null` if it was
   * bound or is not part of a tracked array at all.
   *
   * Keyed by ANY declaration in the alias component -- the literal's owner,
   * an alias variable, and the PARAMETER a callee receives the array through
   * -- because `ownerArrayRefusal` is already written for every one of them.
   * A refusal is a fact about one physical array, and every cell that names
   * that array has to hear it: otherwise the owner falls back to the
   * checker's `any[]` while `parameter-bindings.ts`, which resolves a
   * parameter from its call sites and has never consulted this census, binds
   * the SAME array to a concrete element type. Two carriers for one storage,
   * and the emitter's only way to reconcile them is to copy -- which for a
   * mutable `ArrayObject` silently drops every write the callee makes
   * (a key builder that passes its array to helper functions, measured).
   */
  readonly arrayRefusalForOwner: (declaration: ts.Node) => string | null
  /**
   * The same refusal, asked at a READ of the cell -- `arrayElementForRead`'s
   * counterpart, resolved through the same `ownerDeclOfExpr`.
   *
   * A refused array must read back the way it is STORED. TypeScript's
   * evolving-array analysis is flow-sensitive, so it answers `never[]` at
   * `const array = []` and a concrete union at a reference further down the
   * same function; when this census binds the array, `arrayElementForRead`
   * overrides both with one physical element and the two agree. When it
   * REFUSES, nothing overrides anything, and the declaration keeps the box
   * while a later read keeps the checker's narrower answer -- one storage,
   * two carriers, which the emitter can only reconcile by copying.
   */
  readonly arrayRefusalForRead: (expression: ts.Expression) => string | null
  /**
   * The same K/(V) `typeArgumentsAt` answers for one `new Map()`/`new Set()`/
   * `new WeakMap()`/`new WeakSet()` site, asked instead by the OWNER'S OWN
   * declaration (a `VariableDeclaration`/`PropertyDeclaration`) -- the node a
   * cell's own, un-annotated stored type is resolved from, which is not
   * generally the allocation expression itself: `private store = new Map()`
   * types the FIELD from `checker.getTypeAtLocation` on the
   * `PropertyDeclaration`, a different node than the `new Map()` it holds,
   * and a cell rebuilt in more than one place (`this.m = new Map()` in a
   * `reset()` method, alongside the constructor) has no single allocation
   * site to ask at all. Every allocation feeding one owner is already required
   * to agree (see the module header), so this is the same answer,
   * OWNER-keyed rather than allocation-site-keyed -- not a second inference.
   */
  readonly typeArgumentsForOwner: (declaration: ts.Node) => CollectionTypeArguments | null
  /**
   * `typeArgumentsForOwner`'s exact counterpart to `arrayElementForRead`: the
   * K/(V) for a READ of a cell this census bound a collection for --
   * `this.store` at `this.store.set(...)`, not just the `new Map()` that
   * filled it. Resolves the expression to its owning declaration the same
   * way every other read-site accessor here does, then defers to
   * `typeArgumentsForOwner`.
   */
  readonly typeArgumentsForRead: (expression: ts.Expression) => CollectionTypeArguments | null
  readonly nativeSidecarSetOwnerOf?: (access: ts.PropertyAccessExpression) => ts.PropertyAccessExpression | null
}

export interface InferredInitializedArrayStorage {
  readonly element: ts.Type
  readonly absences: readonly ts.Type[]
}

/** A census that binds nothing, for callers that state no program. */
export const emptyCollectionBindingCensus: CollectionBindingCensus = {
  typeArgumentsAt: () => null,
  stockSetCallbackKeyAt: () => null,
  boundCount: 0,
  refusals: [],
  refusalOf: () => null,
  arrayElementAt: () => null,
  arrayReadTypeAt: () => null,
  arrayRefusalOf: () => null,
  arrayHoldsUnjoinedWrites: () => false,
  arrayElementForRead: () => null,
  arrayElementForOwner: () => null,
  arrayParameterElementAt: () => null,
  recordArrayWritersAt: () => null,
  arrayRefusalForOwner: () => null,
  arrayRefusalForRead: () => null,
  typeArgumentsForOwner: () => null,
  typeArgumentsForRead: () => null
}

type CollectionFamily = 'map' | 'set' | 'weak-map' | 'weak-set'

/**
 * The four standard collection constructor names, to the family each is --
 * hardcoded for the same reason `host-protocols.ts`'s `keyedCollectionFamilies`
 * is: these are core ECMAScript (`lib.es2015.collection.d.ts`), not something
 * a host installs, so there is no table to read them from.
 */
const CONSTRUCTOR_NAMES: ReadonlyMap<string, CollectionFamily> = new Map([
  ['Map', 'map'],
  ['Set', 'set'],
  ['WeakMap', 'weak-map'],
  ['WeakSet', 'weak-set']
])

const isUnusableEvidence = (type: ts.Type): boolean => (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Void | ts.TypeFlags.Never)) !== 0

interface CollectionEntry {
  readonly family: CollectionFamily
  readonly nodes: ts.NewExpression[]
}

// An inferred record may cover another in both checker directions only
// because an unstated element field is `any`. Their mutable child arrays
// still occupy different native storage. Keep the enclosing records as
// alternatives instead of choosing one child array layout for both.
const differingMutableArrayMemberStorage = (checker: ts.TypeChecker, anchor: ts.Node, selected: ts.Type, incoming: ts.Type): boolean => {
  const unknown = ts.TypeFlags.Any | ts.TypeFlags.Unknown
  const erased = (type: ts.Type): boolean => (type.flags & unknown) !== 0
  if (selected === incoming || !checker.isTypeAssignableTo(selected, incoming)) return false
  return checker.getPropertiesOfType(selected).some((property) => {
    const other = checker.getPropertyOfType(incoming, property.getName())
    if (!other) return false
    const left = checker.getTypeOfSymbol(property)
    const right = checker.getTypeOfSymbol(other)
    if (
      left === right ||
      !isStandardInterfaceType(checker, anchor, 'Array', left) ||
      !isStandardInterfaceType(checker, anchor, 'Array', right)
    )
      return false
    const item = checker.getIndexTypeOfType(left, ts.IndexKind.Number)
    const peer = checker.getIndexTypeOfType(right, ts.IndexKind.Number)
    if (item === undefined || peer === undefined || item === peer) return false
    return (
      erased(item) !== erased(peer) ||
      checker.getPropertiesOfType(item).some((field) => {
        const match = checker.getPropertyOfType(peer, field.getName())
        return match !== undefined && erased(checker.getTypeOfSymbol(field)) !== erased(checker.getTypeOfSymbol(match))
      })
    )
  })
}

const masksMutableArrayMember = (checker: ts.TypeChecker, anchor: ts.Node, selected: ts.Type, incoming: ts.Type): boolean => {
  if (selected === incoming || (selected.flags & ts.TypeFlags.Object) === 0 || (incoming.flags & ts.TypeFlags.Object) === 0) return false
  return checker.getPropertiesOfType(incoming).some((property) => {
    const candidate = checker.getPropertyOfType(selected, property.getName())
    return (
      candidate !== undefined &&
      (checker.getTypeOfSymbol(candidate).flags & ts.TypeFlags.Any) !== 0 &&
      isStandardInterfaceType(checker, anchor, 'Array', checker.getTypeOfSymbol(property))
    )
  })
}

/**
 * Whole-program census of every bare collection constructor's inferred type
 * arguments, once every call site that reads/writes it agrees.
 *
 * `parameters` is the already-settled, composed census (parameter+return,
 * optionally +local) -- asked at every observed argument exactly the way
 * `local-bindings.ts` asks it at every write, so this module never reopens
 * that fixpoint and never duplicates its resolution logic.
 */
export const censusCollectionBindings = (
  checker: ts.TypeChecker,
  files: readonly ts.SourceFile[],
  reachable: ProgramReachability,
  parameters: ParameterBindingCensus = emptyParameterBindingCensus,
  /**
   * The whole-program value-flow index -- the ONE walk that states where every
   * write is. This module's own four collection passes read their edges from
   * it rather than re-deriving them; see `flow/model.ts`.
   */
  flow: ValueFlowIndex,
  deferNativeSidecarSets = false,
  deferInitializedArrayProofs = false
): CollectionBindingCensus => {
  const anchor = files[0]
  if (!anchor) return emptyCollectionBindingCensus

  const traceTiming = process.env.GEA_DEBUG_COLLECTION_TIMING === '1'
  let phaseStarted = traceTiming ? performance.now() : 0
  const reportPhase = (phase: string): void => {
    if (!traceTiming) return
    const now = performance.now()
    const elapsed = now - phaseStarted
    if (elapsed >= 100) process.stderr.write(`[COLLECTION-TIMING] ${phase}: ${(elapsed / 1000).toFixed(2)}s\n`)
    phaseStarted = now
  }
  const timeSourceQuery = <T>(site: ts.Expression, query: string, work: () => T): T => {
    if (!traceTiming) return work()
    const started = performance.now()
    const result = work()
    const elapsed = performance.now() - started
    if (elapsed >= 500) {
      const file = site.getSourceFile()
      const line = file.getLineAndCharacterOfPosition(site.getStart(file)).line + 1
      const label = site.getText(file).replace(/\s+/g, ' ').slice(0, 80)
      const outcome = result === null ? 'refused' : 'proved'
      process.stderr.write(
        `[COLLECTION-TIMING] ${file.fileName}:${line} ${label} ${query}: ${outcome} in ${(elapsed / 1000).toFixed(2)}s\n`
      )
    }
    return result
  }

  // The real global constructor VALUE symbols, resolved once -- comparing
  // AGAINST these (never against the spelling `X` in `new X()`) is what keeps
  // a program's own `class WeakMap` untouched: its constructor symbol is a
  // different symbol than the one `resolveName` finds at global scope.
  const constructorSymbols = new Map<CollectionFamily, ts.Symbol>()
  for (const [name, family] of CONSTRUCTOR_NAMES) {
    const symbol = checker.resolveName(name, anchor, ts.SymbolFlags.Value, false)
    if (symbol) constructorSymbols.set(family, symbol)
  }

  /** The family this expression constructs, if it is genuinely the standard-library constructor -- `null` otherwise. */
  const realConstructorFamily = (node: ts.NewExpression): CollectionFamily | null => {
    if (!ts.isIdentifier(node.expression)) return null
    const family = CONSTRUCTOR_NAMES.get(node.expression.text)
    if (!family) return null
    const expected = constructorSymbols.get(family)
    if (!expected) return null
    return checker.getSymbolAtLocation(node.expression) === expected ? family : null
  }

  /** A bare `new X()`: no explicit type arguments, no constructor argument -- the program stated nothing for this module to override. */
  const bareConstruction = (node: ts.NewExpression): boolean =>
    (node.typeArguments === undefined || node.typeArguments.length === 0) && (node.arguments === undefined || node.arguments.length === 0)

  // Declaration-node identity is the stable key for EVERY owner this module
  // tracks -- a variable, a class field, or a property -- not just the array
  // case below: a property symbol is late-bound per lookup (`checker.
  // getSymbolAtLocation` on a property name returns a DIFFERENT `ts.Symbol`
  // object at its declaration than at each later access), but its
  // declaration node is the same object every time. Keying `Map`/`Set`
  // ownership by symbol (as this module used to) meant `this.m = new Map()`
  // could never be tracked at all: a `BinaryExpression` whose LEFT is a
  // `PropertyAccessExpression` was rejected outright (`owner-not-tracked`),
  // and even resolving that symbol once would not have matched the DIFFERENT
  // symbol object `this.m.set(...)` resolves to later. Declaration-node
  // keying is what already lets the array census below track `state.probe`;
  // extending it to `Map`/`Set` closes both problems with the same key.
  const declNodeOf = (symbol: ts.Symbol | undefined): ts.Node | null => symbol?.getDeclarations()?.[0] ?? null
  const isUnstatedFieldOwner = (owner: ts.Node): boolean => {
    if ((owner.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 || ts.getJSDocType(owner)) return false
    if (ts.isPropertyAssignment(owner)) return true
    if (ts.isPropertyDeclaration(owner)) return owner.type === undefined
    return (
      ts.isBinaryExpression(owner) &&
      owner.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(owner.left) &&
      owner.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
      ts.getJSDocTypeTag(owner.parent) === undefined
    )
  }

  /** The declaration node backing a plain identifier or `x.prop` property access -- `null` for anything else. */
  const nativeSidecarCollectionOwners = new Map<ts.PropertyAccessExpression, ts.PropertyAccessExpression>()
  const nativeSidecarAllocationOwners = new Map<ts.NewExpression, ts.PropertyAccessExpression>()
  const nativeSidecarSetElements = new Map<ts.PropertyAccessExpression, ts.Type>()
  const ownerDeclOfExpr = (expr: ts.Expression): ts.Node | null => {
    if (ts.isIdentifier(expr)) return declNodeOf(checker.getSymbolAtLocation(expr))
    if (ts.isPropertyAccessExpression(expr)) return declNodeOf(checker.getSymbolAtLocation(expr.name))
    if (ts.isCallExpression(expr) || ts.isNewExpression(expr)) return receiverOwnerOfChain(expr)
    return null
  }

  /**
   * The declaration this construction is bound to -- a variable's own name,
   * a class field's own initializer, or the target of a plain `x = new
   * WeakMap()` / `this.m = new WeakMap()` reassignment (identifier OR
   * property access, via `ownerDeclOfExpr`). `null` for anything else
   * (destructuring, an argument passed inline, ...): this module tracks USE
   * SITES by declaration, so a construction with no trackable owner has
   * nothing for a later `.get`/`.set` to be found against, and refuses
   * rather than guessing at one.
   */
  const ownerDeclOf = (node: ts.NewExpression): ts.Node | null => {
    const parent = node.parent
    if (ts.isVariableDeclaration(parent) && parent.initializer === node && ts.isIdentifier(parent.name)) {
      return declNodeOf(checker.getSymbolAtLocation(parent.name))
    }
    if (ts.isPropertyDeclaration(parent) && parent.initializer === node && ts.isIdentifier(parent.name)) {
      return declNodeOf(checker.getSymbolAtLocation(parent.name))
    }
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node) {
      return ownerDeclOfExpr(parent.left)
    }
    return null
  }

  /**
   * A bare construction that is the receiver of a receiver-returning call
   * chain -- `new Map().set(key, value)` handed straight to a
   * function argument -- is one storage with no declaration of its own. It is its
   * own owner: its evidence is every write the chain's calls make to it, and
   * the cells its value lands in are the ones the chain's END is written to.
   *
   * "Receiver-returning" is read off the resolved signature's declared `this`
   * return, never the method's spelling, so any lib or user method that
   * states it returns its receiver continues the chain and nothing else does.
   */
  interface ReceiverChain {
    readonly writes: readonly ValueWrite[]
    readonly lands: readonly ts.Node[]
  }
  const returnsItsReceiver = (call: ts.CallExpression): boolean => {
    const declaration = checker.getResolvedSignature(call)?.declaration
    return declaration !== undefined && !ts.isJSDocSignature(declaration) && declaration.type?.kind === ts.SyntaxKind.ThisType
  }
  const receiverChainOf = (node: ts.NewExpression): ReceiverChain | null => {
    const writes: ValueWrite[] = []
    let end: ts.Expression = node
    for (;;) {
      const access = end.parent
      if (!ts.isPropertyAccessExpression(access) || access.expression !== end) break
      const call = access.parent
      if (!ts.isCallExpression(call) || call.expression !== access || !returnsItsReceiver(call)) break
      for (const write of flow.writesAtSite(call)) if (write.naming === end) writes.push(write)
      end = call
    }
    if (end === node) return null
    const lands: ts.Node[] = []
    const consumer = end.parent
    if (ts.isCallExpression(consumer) || ts.isNewExpression(consumer)) {
      // A call-argument write is sited at the argument itself.
      for (const write of flow.writesAtSite(end))
        if (write.value === end && write.slot === 'whole' && ALIAS_EDGES.has(write.edge) && write.target.declaration)
          lands.push(write.target.declaration)
      // An argument this index attributed to no parameter lands somewhere
      // unobserved, and writes there are evidence this census never saw.
      if (lands.length === 0) return null
    } else if (!ts.isExpressionStatement(consumer)) return null
    return { writes, lands }
  }
  const receiverChains = new Map<ts.NewExpression, ReceiverChain>()
  /** The chained construction a receiver-returning call's result IS, or `null`. */
  const receiverOwnerOfChain = (expression: ts.Expression): ts.NewExpression | null => {
    let current: ts.Expression = expression
    while (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression) && returnsItsReceiver(current))
      current = current.expression.expression
    return ts.isNewExpression(current) && receiverChains.has(current) ? current : null
  }

  /**
   * Every declaration this owner's value is ALIASED into by direct identity
   * -- `const b = a`, `b = a`, `o.p = a`, or `a` passed as a call argument
   * reaching a callee's parameter slot -- so a write reaching the SAME
   * reference through a different name is evidence for this owner too, not a
   * different, unrelated cell.
   *
   * Follows exactly the edges that carry a value's whole identity (`flow`'s
   * `whole`-slot writes only -- never the paired `member` write
   * `property-assignment`/`index-assignment` also record for the RECEIVER,
   * which states something about one of the receiver's members, not that the
   * receiver itself became this reference), transitively, via
   * `flowsFromDeclaration` -- the reverse edge `flow` already states for
   * every write, so this is a graph walk over data the shared index already
   * computed, not a second walk of the program.
   */
  const ALIAS_EDGES: ReadonlySet<string> = new Set([
    'declaration-initializer',
    'identifier-assignment',
    'property-assignment',
    'index-assignment',
    'call-argument'
  ])
  // An assignment expression publishes the same value to its lexical cell
  // and to any consumer of its normal result. Record the second route from
  // the existing write inventory, even when the value is a fresh allocation
  // with no source declaration to form an ordinary reverse edge.
  const resultAliases = new Map<ts.Node, Set<ts.Node>>()
  for (const write of flow.allWrites) {
    const consumer = write.target.declaration
    if (write.slot !== 'whole' || !ALIAS_EDGES.has(write.edge) || !write.value || !consumer) continue
    let value = unwrapErasedExpression(write.value)
    while (ts.isBinaryExpression(value)) {
      const forwarded = forwardedBinaryResultOf(value)
      if (!forwarded) break
      if (value.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        for (const inner of flow.writesAtSite(value)) {
          const owner = inner.target.declaration
          if (inner.slot !== 'whole' || !owner || owner === consumer) continue
          const lexical = inner.edge === 'identifier-assignment' && (ts.isVariableDeclaration(owner) || ts.isParameter(owner))
          const field = inner.edge === 'property-assignment' && isUnstatedFieldOwner(owner)
          if (!lexical && !field) continue
          let aliases = resultAliases.get(owner)
          if (!aliases) resultAliases.set(owner, (aliases = new Set()))
          aliases.add(consumer)
        }
      }
      value = unwrapErasedExpression(forwarded)
    }
  }
  const aliasClosureOf = (owner: ts.Node): ReadonlySet<ts.Node> => {
    const seen = new Set<ts.Node>([owner])
    const queue: ts.Node[] = [owner]
    const chain = ts.isNewExpression(owner) ? receiverChains.get(owner) : undefined
    for (const land of chain?.lands ?? []) {
      if (seen.has(land)) continue
      seen.add(land)
      queue.push(land)
    }
    while (queue.length > 0) {
      const current = queue.shift() as ts.Node
      for (const target of resultAliases.get(current) ?? []) {
        if (seen.has(target)) continue
        seen.add(target)
        queue.push(target)
      }
      for (const write of flow.flowsFromDeclaration(current)) {
        if (write.slot !== 'whole' || !ALIAS_EDGES.has(write.edge)) continue
        const target = write.target.declaration
        if (target && !seen.has(target)) {
          seen.add(target)
          queue.push(target)
        }
      }
    }
    return seen
  }

  /**
   * Render a refusal's subject -- the declaration or construction site a
   * human (or a later tool) can find and inspect, not a re-derivable index.
   * A tracked owner is always a `VariableDeclaration`/`PropertyDeclaration`/
   * `PropertyAssignment`, all of which name themselves with a plain
   * identifier; anything without one (a bare `new X()` this module could not
   * attach to a declaration at all) falls back to its own source text.
   */
  const describeOwner = (node: ts.Node): string => {
    const sourceFile = node.getSourceFile()
    const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
    const name = declaredNameOf(node)
    const label = name && (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) ? name.text : node.getText(sourceFile)
    return `${label} (${sourceFile.fileName}:${line})`
  }

  const censusRefusals: CensusRefusal[] = []

  // Pass 1: every candidate `new X()`, grouped by owning declaration.
  const byOwner = new Map<ts.Node, CollectionEntry>()
  const nodeOwner = new Map<ts.NewExpression, ts.Node>()
  const nodeRefusal = new Map<ts.NewExpression, string>()
  const nativeSidecarSetRequirements: IntrinsicProtocolRequirement[] = []
  const nativeSidecarSetCandidates = new Map<ts.NewExpression, ts.PropertyAccessExpression>()
  const nativeSidecarSetStore = (node: ts.NewExpression): ts.PropertyAccessExpression | null => {
    const assignment = node.parent
    if (
      !ts.isBinaryExpression(assignment) ||
      assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      assignment.right !== node ||
      !ts.isPropertyAccessExpression(assignment.left)
    )
      return null
    return assignment.left
  }
  const admitNativeSidecarSet = (node: ts.NewExpression, store: ts.PropertyAccessExpression): boolean => {
    const ledger = deferredIntrinsicProtocolLedgerOf(flow)
    if (!ledger) return false
    const started = traceFlowCensus ? performance.now() : 0
    const proof = traceFailedCallLookups(flow, store, () =>
      ledger.capture(() => sourceValueSessionOf(checker, flow).nativeSidecarSetUsesOf(store))
    )
    const uses = proof.value
    if (traceFlowCensus) {
      const elapsedMs = performance.now() - started
      const file = store.getSourceFile()
      const { line, character } = file.getLineAndCharacterOfPosition(store.getStart(file))
      console.error(
        '[COLLECTION-NATIVE-SIDECAR-SET]',
        JSON.stringify({
          site: `${file.fileName}:${line + 1}:${character + 1}`,
          member: store.name.text,
          elapsedMs,
          observers: uses?.length ?? null
        })
      )
    }
    const element =
      uses &&
      checkerUnionOf(
        checker,
        uses.flatMap(({ types }) => types)
      )
    if (!element || !uses) return false
    nativeSidecarSetRequirements.push(...proof.requirements)
    nativeSidecarAllocationOwners.set(node, store)
    nativeSidecarCollectionOwners.set(store, store)
    for (const { read } of uses) nativeSidecarCollectionOwners.set(read, store)
    nativeSidecarSetElements.set(store, element)
    return true
  }
  const refuseUntrackedOwner = (node: ts.NewExpression): void => {
    nodeRefusal.set(node, 'owner-not-tracked')
    censusRefusals.push(
      censusRefusal(
        'collection',
        'owner-not-tracked',
        `bare \`new ${node.expression.getText(node.getSourceFile())}()\` is not bound to a trackable declaration -- not a plain variable/field initializer, and not a reassignment through one`,
        describeOwner(node)
      )
    )
  }
  const completeNativeSidecarSets = (): void => {
    for (const [node, store] of nativeSidecarSetCandidates) {
      if (!admitNativeSidecarSet(node, store)) refuseUntrackedOwner(node)
    }
    nativeSidecarSetCandidates.clear()
    deferredIntrinsicProtocolLedgerOf(flow)?.replace('collection-native-sidecar-sets', nativeSidecarSetRequirements)
  }

  const collectConstructions = (node: ts.Node): void => {
    // Mirrors `value-flow.ts`'s own `visit` guard exactly (same `reachable`,
    // same predicate): a class member reachability has pruned as dead --
    // never dispatched by symbol (a static) or by key (an instance member) in
    // live code -- contributes no write evidence to `flow` at all, by design
    // ("excluded bodies cannot contribute callers or writes to the live
    // program's typing evidence"). Before this guard, THIS walk had no such
    // exclusion: it kept collecting a bare `new Map()`/`new Set()` inside a
    // pruned method as a live candidate needing evidence, while `flow` -- the
    // only source this module reads evidence from -- had already discarded
    // every write inside that same body. The two walks disagreeing about what
    // "the program" contains turned a dead body into a GUARANTEED refusal for
    // every collection literal in it, not a measured one.
    if (reachable.memberIsPruned(node)) return
    if (ts.isNewExpression(node)) {
      const family = realConstructorFamily(node)
      if (family && bareConstruction(node)) {
        const chain = ownerDeclOf(node) ? null : receiverChainOf(node)
        if (chain) receiverChains.set(node, chain)
        const owner = chain ? node : ownerDeclOf(node)
        if (!owner) {
          const store = family === 'set' ? nativeSidecarSetStore(node) : null
          if (store && deferNativeSidecarSets) nativeSidecarSetCandidates.set(node, store)
          else if (!store || !admitNativeSidecarSet(node, store)) refuseUntrackedOwner(node)
        } else {
          nodeOwner.set(node, owner)
          const existing = byOwner.get(owner)
          if (!existing) byOwner.set(owner, { family, nodes: [node] })
          else if (existing.family !== family) {
            nodeRefusal.set(node, 'family-disagreement')
            censusRefusals.push(
              censusRefusal(
                'collection',
                'family-disagreement',
                `this declaration already holds a \`${existing.family}\`; this \`new ${node.expression.getText(node.getSourceFile())}()\` assigns a disagreeing \`${family}\` to the same declaration`,
                describeOwner(owner)
              )
            )
          } else existing.nodes.push(node)
        }
      }
    }
    ts.forEachChild(node, collectConstructions)
  }
  for (const file of files) forEachReachableStatement(reachable, file, collectConstructions)
  deferredIntrinsicProtocolLedgerOf(flow)?.replace('collection-native-sidecar-sets', nativeSidecarSetRequirements)

  /** The checker's own answer, falling back to the composed parameter census -- the SAME `known ?? resolve` rule every other census here applies. */
  const argumentType = (expr: ts.Node): ts.Type | null => {
    // A parameter whose cell the census placed as a SYNTHESIZED union holds
    // every one of those arms, whatever the checker's upper bound spells:
    // a method `put(key, value: Record<string, any> | string)` that is handed
    // a caller's `Map` and stores it into `this.document` is the case. Joining
    // the upper bound instead typed the collection one arm short, and the
    // store then "narrowed" the live Map arm away without a check.
    const arms = parameters.unionArmsAt(expr)
    if (arms && arms.length > 1) {
      return checkerUnionOf(checker, arms)
    }
    const own = checker.getTypeAtLocation(expr)
    return isUnusableEvidence(own) ? parameters.typeAt(expr) : own
  }
  const usableArrayPayloadType = (type: ts.Type | null): type is ts.Type =>
    type !== null && !isUnusableEvidence(type) && (type.flags & ts.TypeFlags.Unknown) === 0
  const arrayPayloadOriginType = (origin: ts.Node, authenticateNative: (value: ts.Expression) => ts.Type | null): ts.Type | null => {
    if (origin.kind === ts.SyntaxKind.NullKeyword) return checker.getNullType()
    if (ts.isVoidExpression(origin)) return checker.getUndefinedType()
    if (readsStatedDynamicValue(parameters.statedTypeAt, origin)) return null
    const type = (origin.flags & ts.NodeFlags.Synthesized) === 0 ? argumentType(origin) : null
    if (usableArrayPayloadType(type)) return type
    const native = ts.isExpression(origin) ? authenticateNative(origin) : null
    return usableArrayPayloadType(native) ? native : null
  }

  // Pass 2: every `.get`/`.set`/`.has`/`.delete`/`.add` KEY/VALUE write that
  // reaches one of the tracked collections above OR any cell in its alias
  // closure -- read from `flow` rather than re-walked, so a receiver spelled
  // `this.cache.set(...)`, `a.b.set(...)`, or reached only through a
  // parameter the collection was passed to is evidence exactly like
  // `m.set(...)` is: `flow`'s own `collection-key`/`collection-value` edges
  // never restricted themselves to an identifier receiver in the first
  // place, only this module's old re-derivation did.
  const boundKey = new Map<ts.Node, ts.Type>()
  const boundValue = new Map<ts.Node, ts.Type>()
  const ownerRefusal = new Map<ts.Node, string>()
  const valueRefusal = new Map<ts.Node, string>()
  /** The `.set` value arguments of a collection refused `value-unresolved`, for `CollectionTypeArguments.valueEvidence`. */
  const unresolvedValueArgs = new Map<ts.Node, readonly ts.Expression[]>()

  /**
   * The type arguments the PROGRAM states for this collection where it lets
   * the collection go: an annotated declaration it is aliased into, or the
   * declared return type of the function that returns it.
   *
   * A function `getEnv(): Map<string, string | Wrapped> | null` that builds
   * `const env = new Map()`, sets strings and `Wrapped`s into it and
   * returns it is the case. The writes alone disagree (`string` beside
   * `Wrapped`), and a
   * join of them would be a union nobody wrote -- but the program DID write
   * one, on the function. The statement is adopted only when every
   * statement agrees exactly and every observed write is assignable to it
   * (see the caller); anything else leaves the ordinary write join standing.
   */
  const statedTypeArgumentsOf = (owner: ts.Node, family: CollectionFamily, aliases: ReadonlySet<ts.Node>): readonly ts.Type[] | null => {
    const name = family === 'map' ? 'Map' : family === 'set' ? 'Set' : null
    if (name === null) return null
    const statements: ts.Type[] = []
    for (const decl of aliases) {
      const annotation = ts.isVariableDeclaration(decl) || ts.isParameter(decl) || ts.isPropertyDeclaration(decl) ? decl.type : undefined
      if (annotation) statements.push(checker.getTypeFromTypeNode(annotation))
    }
    if (ts.isVariableDeclaration(owner) && ts.isIdentifier(owner.name)) {
      const symbol = checker.getSymbolAtLocation(owner.name)
      // Held as the function it is, assigned only once the test has answered:
      // a module-level owner has no enclosing function at all.
      let scope: ts.SignatureDeclaration | undefined
      for (let node: ts.Node | undefined = owner.parent; node; node = node.parent)
        if (ts.isFunctionLike(node)) {
          scope = node
          break
        }
      if (symbol && scope && scope.type && 'body' in scope && scope.body) {
        const returned = checker.getTypeFromTypeNode(scope.type)
        let returnsOwner = false
        const visit = (node: ts.Node): void => {
          if (ts.isFunctionLike(node)) return
          if (ts.isReturnStatement(node) && node.expression) {
            let expression: ts.Expression = node.expression
            while (ts.isParenthesizedExpression(expression)) expression = expression.expression
            if (ts.isIdentifier(expression) && checker.getSymbolAtLocation(expression) === symbol) returnsOwner = true
          }
          ts.forEachChild(node, visit)
        }
        ts.forEachChild(scope.body, visit)
        if (returnsOwner) statements.push(returned)
      }
    }
    if (statements.length === 0) return null
    let agreed: readonly ts.Type[] | null = null
    for (const statement of statements) {
      const present = checker.getNonNullableType(statement)
      if (!isStandardInterfaceType(checker, owner, name, present)) return null
      const args = checker.getTypeArguments(present as ts.TypeReference)
      if (args.length !== (family === 'map' ? 2 : 1)) return null
      if (args.some((arg) => isUnusableEvidence(arg) || (arg.flags & ts.TypeFlags.Unknown) !== 0)) return null
      if (agreed !== null && (agreed.length !== args.length || agreed.some((arg, index) => arg !== args[index]))) return null
      agreed = args
    }
    return agreed
  }

  for (const [owner, entry] of byOwner) {
    if (entry.nodes.some((node) => nodeRefusal.has(node))) {
      ownerRefusal.set(owner, 'family-disagreement')
      censusRefusals.push(
        censusRefusal(
          'collection',
          'family-disagreement',
          `at least one \`new\` assigned to this declaration disagreed on collection family with another (\`${entry.family}\` vs. a differing family)`,
          describeOwner(owner)
        )
      )
      continue
    }
    const keyArgs: ts.Expression[] = []
    const valueArgs: ts.Expression[] = []
    const aliases = aliasClosureOf(owner)
    for (const write of ts.isNewExpression(owner) ? (receiverChains.get(owner)?.writes ?? []) : []) {
      if (write.edge === 'collection-key' && write.value) keyArgs.push(write.value)
      else if (write.edge === 'collection-value' && write.value) valueArgs.push(write.value)
    }
    for (const decl of aliases) {
      for (const write of flow.writesToDeclaration(decl)) {
        if (write.edge === 'collection-key' && write.value) keyArgs.push(write.value)
        else if (write.edge === 'collection-value' && write.value) valueArgs.push(write.value)
      }
    }
    const stated = statedTypeArgumentsOf(owner, entry.family, aliases)
    if (stated) {
      const [statedKey, statedValue] = stated
      const fits = (args: readonly ts.Expression[], into: ts.Type | undefined): boolean =>
        into !== undefined &&
        args.every((arg) => {
          const type = argumentType(arg)
          // An argument the program itself leaves `any` (an
          // `errors.set(document.idx + offset, ...)` over an untyped parsed
          // document) states nothing about the
          // collection -- but the annotation does, and the checker already
          // admitted the argument into it. The stated argument stands, and
          // the call converts the dynamic value into it like any other
          // `any` passed to a typed parameter; refusing here left the
          // allocation `Map<any, V>` against a `Map<number, V>` field.
          if (type === null) return (checker.getTypeAtLocation(arg).flags & ts.TypeFlags.Any) !== 0
          return checker.isTypeAssignableTo(type, into)
        })
      if (statedKey && fits(keyArgs, statedKey) && (entry.family === 'set' || fits(valueArgs, statedValue))) {
        boundKey.set(owner, statedKey)
        if (statedValue) boundValue.set(owner, statedValue)
        continue
      }
    }
    // K and V are INDEPENDENT questions about one storage, and a `continue`
    // here answered neither because the first had no answer. A per-object
    // property store is the case that costs: `properties.set( object, map )`
    // keys a `WeakMap` by an untyped parameter, so K is `key-unresolved` --
    // while V is the many-member bag the whole program reads back out of it,
    // fully determined by that very same call. Every refusal below is a
    // statement about K alone, and the checker's own (defaulted, workable) key
    // argument survives each one exactly as it did when the whole collection
    // was refused: `overriddenCollectionShape` keeps `typeArguments[0]`
    // untouched when this census binds no key.
    const key = ((): ts.Type | null => {
      if (keyArgs.length === 0) {
        ownerRefusal.set(owner, 'no-key-uses')
        censusRefusals.push(
          censusRefusal(
            'collection',
            'no-key-uses',
            'no `.get`/`.set`/`.has`/`.delete`/`.add` call with a key argument was observed reaching this collection (or any of its aliases)',
            describeOwner(owner)
          )
        )
        return null
      }
      const keyTypes: ts.Type[] = []
      for (const arg of keyArgs) {
        const type = argumentType(arg)
        if (!type) {
          ownerRefusal.set(owner, 'key-unresolved')
          censusRefusals.push(
            censusRefusal(
              'collection',
              'key-unresolved',
              `the key argument \`${arg.getText(arg.getSourceFile())}\` could not be typed (the checker's own answer was unusable and the composed parameter census had nothing to add)`,
              describeOwner(owner)
            )
          )
          return null
        }
        keyTypes.push(type)
      }
      const joined = widestOf(checker, keyTypes)
      if (!joined) {
        ownerRefusal.set(owner, 'keys-disagree')
        censusRefusals.push(
          censusRefusal(
            'collection',
            'keys-disagree',
            `the key arguments observed across this collection's calls do not join to one type: ${keyTypes.map((type) => checker.typeToString(type)).join(', ')}`,
            describeOwner(owner)
          )
        )
        return null
      }
      // A `WeakMap`/`WeakSet` key must stay a REFERENCE -- ECMA-262 24.3/24.4
      // admit only objects (and unregistered symbols) as weak keys, and
      // `representation/collections.ts`'s `deriveKeyedCollection` refuses a
      // weak key that lacks one, by design (a `WeakMap<number, T>` has no
      // correct lowering, ever). Joining evidence across every `.set`/`.get`
      // call the ordinary `widestOf` way is correct for `map`/`set` -- pure
      // structural equality never asks about pointers -- but for the weak
      // families it can join two or more UNRELATED class keys into a `T1 | T2`
      // union, or widen a nullable receiver into `T | null`: both are still
      // perfectly good TypeScript types, and both lower to a carrier
      // (`tagged-union`, `optional(...)`) with no single pointer to compare,
      // which the checker in `collections.ts` then refuses outright -- turning
      // a WORKING (boxed, dynamically-keyed) WeakMap into a hard `unresolved`
      // refusal. `WeakMap<object, V>`'s own DEFAULT (bound to nothing) already
      // compiles today via `dynamic`'s admitted reference identity
      // (`hasReferenceIdentity`'s own comment) -- this module must not narrow
      // that into something WORSE than what it is replacing. `isUnion()` is the
      // cheap, correct proxy at this layer for "does not reduce to one
      // reference-bearing shape": every case this census has actually observed
      // failing downstream (a tagged union of classes, an `optional(T, null)`)
      // is a TS union, and a single class/interface/object type -- the only
      // shape this runtime's weak families can pointer-compare -- never is one.
      if ((entry.family === 'weak-map' || entry.family === 'weak-set') && joined.isUnion()) {
        ownerRefusal.set(owner, 'weak-key-not-reference')
        censusRefusals.push(
          censusRefusal(
            'collection',
            'weak-key-not-reference',
            `the joined key type \`${checker.typeToString(joined)}\` does not reduce to one reference-bearing shape, but a \`${entry.family}\` key must stay an object (ECMA-262 24.3/24.4)`,
            describeOwner(owner)
          )
        )
        return null
      }
      return joined
    })()
    if (key) boundKey.set(owner, key)

    if (entry.family !== 'map' && entry.family !== 'weak-map') continue
    if (valueArgs.length === 0) {
      valueRefusal.set(owner, 'no-value-uses')
      censusRefusals.push(
        censusRefusal(
          'collection',
          'no-value-uses',
          'no `.set` call with a value argument was observed reaching this collection (or any of its aliases)',
          describeOwner(owner)
        )
      )
      continue
    }
    const valueTypes: ts.Type[] = []
    let everyValue = true
    for (const arg of valueArgs) {
      const argOwner = ts.isExpression(arg) ? ownerDeclOfExpr(arg) : null
      if (argOwner && argOwner !== owner && byOwner.has(argOwner)) {
        everyValue = false
        break
      }
      const type = argumentType(arg)
      if (!type) {
        everyValue = false
        break
      }
      valueTypes.push(type)
    }
    if (!everyValue) {
      valueRefusal.set(owner, 'value-unresolved')
      // The one refusal a later layer can lift -- see `valueEvidence`. The
      // expressions are published whole rather than the ones that failed,
      // because the resolver downstream must agree about ALL of them or
      // answer nothing: a value slot half-derived from this census and half
      // from the checker would be a second authority over one storage.
      unresolvedValueArgs.set(owner, valueArgs)
      censusRefusals.push(
        censusRefusal(
          'collection',
          'value-unresolved',
          "at least one `.set` value argument on this collection could not be typed (the checker's own answer was unusable and the composed parameter census had nothing to add) -- left open for structural-array-element.ts's bag resolution",
          describeOwner(owner)
        )
      )
      continue
    }
    const value = widestOf(checker, valueTypes)
    if (!value) {
      valueRefusal.set(owner, 'values-disagree')
      censusRefusals.push(
        censusRefusal(
          'collection',
          'values-disagree',
          `the \`.set\` value arguments observed do not join to one type: ${valueTypes.map((type) => checker.typeToString(type)).join(', ')}`,
          describeOwner(owner)
        )
      )
      continue
    }
    boundValue.set(owner, value)
  }

  // --- Array element census -------------------------------------------
  //
  // An empty array literal with no contextual type is `never[]` -- TypeScript
  // states nothing about what it will hold, correctly, because nothing in
  // the literal itself says. For a plain `let`/`const` binding
  // (`structural-layout-type.ts`'s `settleEvolving`/`boundSymbolOf`), the
  // checker's OWN flow analysis settles this by re-asking at the binding's
  // last reachable reference in the same file -- `let arr = []; ...
  // arr.push(x); return arr` answers `number[]` there, and that is a BETTER
  // answer than anything this module could derive, because it is
  // flow-sensitive within the function. This module must not fight that: a
  // candidate whose parent is exactly that shape (a `VariableDeclaration`
  // with a plain identifier name, initialized directly by the literal) is
  // left alone entirely, uncounted, so as never to second-guess an answer
  // TypeScript already gets right.
  //
  // What TypeScript's evolving-array machinery does NOT reach is a literal
  // that is not itself a variable's own initializer -- most concretely, a
  // property of an object literal (`const state = { probe: [] }`). A
  // property has no flow node of its own; `state.probe` is a
  // `PropertyAccessExpression` at every read, never the plain identifier
  // reference evolving-array settling requires, so the checker reports
  // `never[]` at `state.probe.push(...)` forever, even though the property
  // holds real class instances by the time any of that code runs.
  // That mismatched `never` is not inert: a downstream rule reasoning about
  // reachability from a `never`-typed operand can and did treat code that
  // runs every frame as dead (see the module-level history this fix
  // responds to). Removing the false `never` at its source is the only fix
  // that cannot be undone by some future consumer trusting the certificate.
  //
  // The tracking problem is harder than the `Map`/`Set` case above: a
  // property is not held by one persistent variable `ownerSymbolOf` can
  // resolve identically at every reference. Empirically (verified against
  // this exact `{ probe: [] }` shape before writing this), `checker.
  // getSymbolAtLocation` on a property name returns a DIFFERENT `ts.Symbol`
  // object at the declaration than at each later `.prop` access -- late-bound
  // per lookup, not one persistent identity the way a variable's symbol is.
  // What IS stable across all of them is the symbol's OWN declaration node:
  // `sym.getDeclarations()?.[0]` returns the same `PropertyAssignment` AST
  // node (`probe: []` itself) every time, at the declaration and at every
  // later `.probe` access. So ownership here is tracked by DECLARATION NODE,
  // not by symbol object identity -- a strictly more general key that would
  // also work for the variable case, but the variable case already has its
  // own proven-working, declaration-keyed tracking above (`declNodeOf`/
  // `ownerDeclOfExpr`, defined once, near the top of this function, and
  // reused here) and is left untouched.
  const isUnstatedEmptyArrayLiteral = (node: ts.Node): node is ts.ArrayLiteralExpression => {
    if (!ts.isArrayLiteralExpression(node) || node.elements.length > 0) return false
    const type = checker.getTypeAtLocation(node)
    if (!checker.isArrayType(type)) return false
    const [element] = checker.getTypeArguments(type as ts.TypeReference)
    if (element === undefined || (element.flags & (ts.TypeFlags.Never | ts.TypeFlags.Any)) === 0) return false
    // A contextual array type is a statement made by the surrounding
    // annotation/signature. In particular, an explicit `any[]` remains a
    // genuine dynamic boundary; only the checker-created never/any fallback
    // of an uncontextualized `[]` is evidence-free storage this census may
    // replace from its writes.
    const contextual = checker.getContextualType(node)
    if (contextual === undefined) return true
    // An inferred owner can provide a contextual any or a nullish seed.
    // Neither states an element type for the array being installed.
    const parent = node.parent
    if (!ts.isBinaryExpression(parent) || parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken || parent.right !== node) return false
    const owner = ownerDeclOfExpr(parent.left)
    if (!owner) return false
    if (ts.isPropertyAccessExpression(parent.left))
      return (contextual.flags & (ts.TypeFlags.Any | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0 && isUnstatedFieldOwner(owner)
    if (!ts.isIdentifier(parent.left) || !ts.isVariableDeclaration(owner) || owner.type || ts.getJSDocType(owner)) return false
    if ((contextual.flags & ts.TypeFlags.Any) !== 0) return true
    // A reset of an evolving `let queue = []` can inherit the checker's
    // inferred `any[]` from the cell. Its original allocation stated no
    // element type, so the reset belongs to that same storage family.
    const seed = owner.initializer
    const contextualElement = checker.isArrayType(contextual) ? checker.getIndexTypeOfType(contextual, ts.IndexKind.Number) : undefined
    return (
      contextualElement !== undefined &&
      (contextualElement.flags & (ts.TypeFlags.Any | ts.TypeFlags.Never)) !== 0 &&
      seed !== undefined &&
      ts.isArrayLiteralExpression(seed) &&
      seed.elements.length === 0 &&
      checker.getContextualType(seed) === undefined
    )
  }

  /**
   * The owning declaration node for a candidate empty array literal, or `null`
   * when it is not trackable at all.
   *
   * A plain variable's own initializer USED to be excluded here and left
   * entirely to `settleEvolving` -- TypeScript's own flow-sensitive narrowing
   * of an unannotated `let`/`const arr = []`. That measurement (binds 130 more
   * arrays, boxed count unchanged) was taken against a gate that only counted
   * a TOP-LEVEL `dynamic` carrier: `array-object{element: dynamic}` was
   * invisible to it, so "unchanged" meant nothing about whether the element
   * type was actually right.
   *
   * It is not always right. `settleEvolving`'s narrowing is flow-sensitive
   * WITHIN one function; when the only pushes/writes to the array happen
   * inside a NESTED function that closes over the binding (a constructor
   * that builds `const vertexBuffer = []` and fills it only from a sibling
   * nested `function subdivide(...)` it calls), the checker cannot narrow
   * across that boundary and every outer
   * read widens to `any[]` -- worse than `never[]`, because
   * `structural-array-element.ts`'s own read guard used to only fire for a
   * `never` element, so an `any[]`-widened read fell straight through to the
   * `dynamic` element this whole census exists to avoid.
   *
   * Admission is based on the allocation stating no element type. Once its
   * complete write set is known, every alias must use that storage element,
   * including an earlier checker read narrowed before publication elsewhere.
   */
  const arrayOwnerDeclOf = (node: ts.ArrayLiteralExpression): ts.Node | null => {
    const parent = node.parent
    if (ts.isVariableDeclaration(parent) && parent.initializer === node && ts.isIdentifier(parent.name)) {
      return declNodeOf(checker.getSymbolAtLocation(parent.name))
    }
    if (ts.isPropertyAssignment(parent) && parent.initializer === node && ts.isIdentifier(parent.name)) {
      return declNodeOf(checker.getSymbolAtLocation(parent.name))
    }
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node) {
      return ownerDeclOfExpr(parent.left)
    }
    return null
  }

  // Pass 3: every candidate empty array literal, grouped by owning declaration node.
  const arraysByOwner = new Map<ts.Node, ts.ArrayLiteralExpression[]>()
  const arrayNodeOwner = new Map<ts.ArrayLiteralExpression, ts.Node>()
  const arrayNodeRefusal = new Map<ts.ArrayLiteralExpression, string>()
  const computedReads: ts.ElementAccessExpression[] = []
  const isUnstatedInlineArray = (node: ts.Node): node is ts.ArrayLiteralExpression => {
    if (
      !ts.isArrayLiteralExpression(node) ||
      (node.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      node.elements.some((element) => ts.isSpreadElement(element) || ts.isOmittedExpression(element)) ||
      !ts.isCallExpression(node.parent) ||
      !node.parent.arguments.some((argument) => argument === node)
    )
      return false
    const context = checker.getContextualType(node)
    return !context || (context.flags & ts.TypeFlags.Any) !== 0
  }
  const watchedArraySlot = process.env.GEA_DEBUG_COLLECTION_ARRAY_SLOT
  const arraySlotReporter = (literal: ts.ArrayLiteralExpression, consumer: string): ((stage: string) => void) | undefined => {
    if (watchedArraySlot === undefined || literal.getText() !== watchedArraySlot) return undefined
    const file = literal.getSourceFile()
    const { line } = file.getLineAndCharacterOfPosition(literal.getStart(file))
    return (stage) => process.stderr.write(`[COLLECTION-ARRAY-SLOT] ${file.fileName}:${line + 1} ${consumer}: ${stage}\n`)
  }
  const watchedArrayFormal = process.env.GEA_DEBUG_INLINE_ARRAY_FORMAL
  const inlineArrayReporter = (literal: ts.ArrayLiteralExpression): ((stage: string) => void) | undefined => {
    const report = arraySlotReporter(literal, 'inline family')
    if (report || !watchedArrayFormal || !ts.isCallExpression(literal.parent)) return report
    const call = literal.parent
    const ordinal = call.arguments.indexOf(literal)
    if (ordinal < 0 || checker.getResolvedSignature(call)?.getParameters()[ordinal]?.name !== watchedArrayFormal) return undefined
    const file = literal.getSourceFile()
    const line = file.getLineAndCharacterOfPosition(literal.getStart(file)).line + 1
    return (stage) =>
      process.stderr.write(`[INLINE-ARRAY-FAMILY] ${file.fileName}:${line} ${literal.getText(file).slice(0, 100)}: ${stage}\n`)
  }
  const unstatedInlineArrays: ts.ArrayLiteralExpression[] = []
  const unstatedFieldArrays: ts.ArrayLiteralExpression[] = []
  const inlineEmptyAssignmentArrays: ts.ArrayLiteralExpression[] = []
  const initializedArrays = new Map<ts.ArrayLiteralExpression, ts.VariableDeclaration>()
  const watchedAssignedArray = process.env.GEA_DEBUG_ASSIGNED_ARRAY_FIELD
  const assignedArrayReporter = (literal: ts.ArrayLiteralExpression, target: ts.Expression) => {
    if (!watchedAssignedArray || !ts.isPropertyAccessExpression(target) || target.name.text !== watchedAssignedArray) return undefined
    const file = literal.getSourceFile()
    const { line } = file.getLineAndCharacterOfPosition(literal.getStart(file))
    return (stage: string, site?: ts.Node) => {
      const source = site && (site.flags & ts.NodeFlags.Synthesized) === 0 ? site.getSourceFile() : undefined
      const location =
        site && source
          ? ` at ${source.fileName}:${source.getLineAndCharacterOfPosition(site.getStart(source)).line + 1} ${site.getText(source).replace(/\s+/g, ' ').slice(0, 100)}`
          : ''
      process.stderr.write(`[ASSIGNED-ARRAY] ${file.fileName}:${line + 1} ${target.getText(file)}: ${stage}${location}\n`)
    }
  }

  const collectArrayLiterals = (node: ts.Node): void => {
    // See the identical guard in `collectConstructions` above: this walk and
    // `flow`'s own must agree on what counts as live code, or a member
    // reachability has pruned as dead becomes a GUARANTEED `array:no-writes`
    // for every empty-array candidate inside it -- not because the array is
    // genuinely never written, but because the one place this census reads
    // writes from (`flow`) was never asked to look inside a body it had
    // already excluded. Pruned static factories and serializers (named by
    // symbol, never dispatched under that exact name anywhere reachable), or a
    // `clone` opened by key but not by the program's own call shapes, that
    // each push into a local array this way give several false `no-writes`
    // refusals from one missing exclusion, not several different defects.
    if (reachable.memberIsPruned(node)) return
    if (ts.isArrayLiteralExpression(node) && node.elements.length === 0 && (node.flags & ts.NodeFlags.JavaScriptFile) !== 0) {
      const store = node.parent
      if (
        ts.isBinaryExpression(store) &&
        store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        store.right === node &&
        ts.isPropertyAccessExpression(store.left)
      ) {
        const report = assignedArrayReporter(node, store.left)
        if (readsStatedDynamicValue(parameters.statedTypeAt, store.left)) report?.('stated dynamic target')
        else {
          const argument = outermostErasureOf(store)
          const contextual = checker.getContextualType(node)
          const owner = ownerDeclOfExpr(store.left)
          if (!ts.isCallExpression(argument.parent) || !argument.parent.arguments.some((actual) => actual === argument))
            report?.('assignment is not a direct argument')
          else if (owner && !isUnstatedFieldOwner(owner)) report?.('field owner has a stated element type')
          else if (contextual && (contextual.flags & (ts.TypeFlags.Any | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0)
            report?.(`contextual allocation type ${checker.typeToString(contextual)}`)
          else {
            report?.('nominated')
            inlineEmptyAssignmentArrays.push(node)
          }
        }
      }
    }
    if (isUnstatedEmptyArrayLiteral(node)) {
      const owner = arrayOwnerDeclOf(node)
      if (owner) {
        arrayNodeOwner.set(node, owner)
        const existing = arraysByOwner.get(owner)
        if (existing) existing.push(node)
        else arraysByOwner.set(owner, [node])
      }
      // No `else` refusal here for the `settleEvolving`-owned or genuinely
      // untrackable shapes: those are not this module's candidates at all,
      // the same way a `new WeakMap()` passed inline as a call argument
      // (rather than bound to a name) is invisible to the census above
      // rather than counted as a refusal.
    }
    if (ts.isArrayLiteralExpression(node) && node.elements.length > 0) {
      const report = watchedArraySlot || watchedArrayFormal ? inlineArrayReporter(node) : undefined
      if (isUnstatedInlineArray(node)) {
        const own = checker.getTypeAtLocation(node)
        const element = checker.isArrayType(own) ? checker.getIndexTypeOfType(own, ts.IndexKind.Number) : undefined
        const nominated = !!element && (element.flags & ts.TypeFlags.Any) !== 0
        report?.(`checker element=${element ? checker.typeToString(element) : 'unavailable'} nominated=${nominated}`)
        if (nominated) unstatedInlineArrays.push(node)
      } else report?.('literal has contextual storage or is not a direct JavaScript argument')
    }
    if (
      ts.isArrayLiteralExpression(node) &&
      (node.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      node.elements.length > 0 &&
      !node.elements.some((element) => ts.isSpreadElement(element) || ts.isOmittedExpression(element)) &&
      ts.isBinaryExpression(node.parent) &&
      node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      node.parent.right === node &&
      ts.isPropertyAccessExpression(node.parent.left) &&
      !ts.isPropertyAccessChain(node.parent.left)
    ) {
      const owner = ownerDeclOfExpr(node.parent.left)
      const contextual = checker.getContextualType(node)
      const own = checker.getTypeAtLocation(node)
      const element = checker.isArrayType(own) ? checker.getIndexTypeOfType(own, ts.IndexKind.Number) : undefined
      if (
        element &&
        (element.flags & ts.TypeFlags.Any) !== 0 &&
        (!contextual || (contextual.flags & (ts.TypeFlags.Any | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0) &&
        (!owner || isUnstatedFieldOwner(owner))
      )
        unstatedFieldArrays.push(node)
    }
    if (
      ts.isArrayLiteralExpression(node) &&
      (node.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      node.elements.length === 1 &&
      ts.isIdentifier(node.elements[0]!)
    ) {
      const owner = arrayOwnerDeclOf(node)
      const contextual = checker.getContextualType(node)
      if (
        owner &&
        ts.isVariableDeclaration(owner) &&
        owner.initializer?.kind === ts.SyntaxKind.NullKeyword &&
        !owner.type &&
        !ts.getJSDocType(owner) &&
        (!contextual || (contextual.flags & ts.TypeFlags.Any) !== 0)
      )
        initializedArrays.set(node, owner)
    }
    if (ts.isElementAccessExpression(node) && literalMemberNameOf(node) === null) computedReads.push(node)
    ts.forEachChild(node, collectArrayLiterals)
  }
  for (const file of files) forEachReachableStatement(reachable, file, collectArrayLiterals)

  // An object literal's `[]` member reaches code no edge names once a computed
  // read hands it out as `any`: under `noImplicitAny: false`,
  // `this.koto[k.layer].push(k)` is invisible to the checker and to `flow`, so
  // the member is filled with values nothing typed.
  const untypedMemberReads = new Map<ts.Node, ts.ElementAccessExpression>()
  for (const read of computedReads) {
    if ((checker.getTypeAtLocation(read).flags & ts.TypeFlags.Any) === 0) continue
    const receiver = checker.getNonNullableType(checker.getTypeAtLocation(read.expression))
    for (const arm of receiver.isUnion() ? receiver.types : [receiver]) {
      for (const property of checker.getPropertiesOfType(arm)) {
        const declaration = property.declarations?.[0]
        if (declaration && ts.isPropertyAssignment(declaration) && arraysByOwner.has(declaration) && !untypedMemberReads.has(declaration))
          untypedMemberReads.set(declaration, read)
      }
    }
  }

  // Pass 4: every `.push`/`.unshift`/`.fill` call and every genuine INDEX
  // (non-literal-key) assignment reaching one of the tracked array literals
  // above OR any cell in its alias closure -- read from `flow`'s
  // `array-append`/`array-fill`/`index-assignment` edges rather than
  // re-walked. This is what closes the alias case for arrays: `const helper
  // = []; fill(helper)` where `fill`'s own body does `arr.push(x)` on its
  // PARAMETER now composes, because `aliasClosureOf` follows the
  // `call-argument` edge from `helper`'s declaration to that parameter's,
  // and `flow` already recorded the parameter's own `array-append` writes.
  // All three edge kinds feed the SAME join: this module does not prefer one
  // kind of evidence over another, it requires every observed element value
  // to agree, exactly as the key-argument census above does for
  // `Map`/`Set`/`WeakMap`/`WeakSet`.
  const boundElement = new Map<ts.Node, ts.Type>()
  const recordArrayWriters = new Map<ts.Node, readonly ts.ObjectLiteralExpression[]>()
  const ownerArrayRefusal = new Map<ts.Node, string>()

  // Two allocations that reach the same held reference slot also share its
  // physical element ABI. Join their whole alias component, rather than
  // publishing incompatible answers according to which owner was visited last.
  const arrayRoots = new Map<ts.Node, ts.Node>()
  const rootOf = (node: ts.Node): ts.Node => {
    const parent = arrayRoots.get(node)
    if (!parent || parent === node) return node
    const root = rootOf(parent)
    arrayRoots.set(node, root)
    return root
  }
  for (const owner of arraysByOwner.keys()) {
    for (const alias of aliasClosureOf(owner)) {
      const ownerRoot = rootOf(owner)
      arrayRoots.set(rootOf(alias), ownerRoot)
      if (!arrayRoots.has(ownerRoot)) arrayRoots.set(ownerRoot, ownerRoot)
    }
  }
  const arrayComponents = new Map<ts.Node, Set<ts.Node>>()
  for (const alias of arrayRoots.keys()) {
    const root = rootOf(alias)
    const component = arrayComponents.get(root) ?? new Set<ts.Node>()
    component.add(alias)
    arrayComponents.set(root, component)
  }

  reportPhase('collection and Array candidate inventory')
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  const initializedArrayElements = new Map<ts.ArrayLiteralExpression, ts.Type>()
  const initializedArrayBindings = new Map<ts.Node, InferredInitializedArrayStorage>()
  const initializedArrayRequirements: IntrinsicProtocolRequirement[] = []
  if (ledger && initializedArrays.size > 1 && !deferInitializedArrayProofs) {
    // Two literal arrays can feed one inferred binding. The ordinary alias
    // graph supplies candidates. The joint source slots still owe exact
    // storage and appends (including authenticated apply transfers).
    const aliasSeeds = new Map<ts.VariableDeclaration, Set<ts.ArrayLiteralExpression>>()
    for (const [seed, owner] of initializedArrays) {
      for (const alias of aliasClosureOf(owner)) {
        if (!ts.isVariableDeclaration(alias) || alias.type || ts.getJSDocType(alias)) continue
        let seeds = aliasSeeds.get(alias)
        if (!seeds) aliasSeeds.set(alias, (seeds = new Set()))
        seeds.add(seed)
      }
    }
    const session = sourceValueSessionOf(checker, flow)
    const dynamicLookups = new WeakMap<ts.SourceFile, boolean>()
    const hasDynamicLookup = (file: ts.SourceFile): boolean => {
      const known = dynamicLookups.get(file)
      if (known !== undefined) return known
      const visit = (node: ts.Node): boolean =>
        ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval') || ts.forEachChild(node, visit) === true
      const found = visit(file)
      dynamicLookups.set(file, found)
      return found
    }
    const literalArrayAliasDependenciesOf = (value: ts.Expression): readonly ts.Expression[] | null => {
      if (ts.isBinaryExpression(value)) {
        const result = forwardedBinaryResultOf(value)
        if (result !== null) return [result]
      }
      if (!ts.isIdentifier(value)) return null
      const binding = flow.targetOf(value)?.declaration
      if (!binding || binding.getSourceFile() !== value.getSourceFile() || hasDynamicLookup(value.getSourceFile())) return null
      if (ts.isParameter(binding)) {
        if (
          binding.initializer ||
          binding.dotDotDotToken ||
          !ts.isIdentifier(binding.name) ||
          flow.writesToDeclaration(binding).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
        )
          return null
        return privateDirectArgumentsOf(checker, flow, binding) ?? session.closedBoundPrefixArgumentSourcesOf(binding)
      }
      if (!ts.isVariableDeclaration(binding)) return null
      const stored = sequencedBindingValueOf(flow, value, binding) ?? dominatingBindingValueOf(flow, value, binding)
      if (stored !== null) return [stored]
      if (!binding.initializer || !variableInitializationPrecedesRead(checker, flow, binding, value)) return null
      return sourceBindingValuesOf(checker, flow, binding, undefined, value)
    }
    const closedLiteralArraySourcesOf = (values: readonly ts.Expression[], seeds: ReadonlySet<ts.ArrayLiteralExpression>) => {
      const roots = new Set<ts.ArrayLiteralExpression>()
      const absences = new Set<ts.Type>()
      const leaf = { seed: true, admitted: true, dependencies: [] }
      const unknown = { seed: false, admitted: false, dependencies: [] }
      let remaining = 96
      const solve = seededOriginSolver<ts.Expression>((source) => {
        if (--remaining < 0) return unknown
        const value = unwrapErasedExpression(source)
        if (value !== source) return { seed: false, admitted: true, dependencies: [value] }
        if (value.kind === ts.SyntaxKind.NullKeyword) {
          absences.add(checker.getNullType())
          return leaf
        }
        if (ts.isVoidExpression(value)) {
          absences.add(checker.getUndefinedType())
          return leaf
        }
        if (ts.isArrayLiteralExpression(value) && seeds.has(value)) {
          roots.add(value)
          return leaf
        }
        const incoming = literalArrayAliasDependenciesOf(value)
        return incoming?.length ? { seed: false, admitted: true, dependencies: incoming } : unknown
      }, true)
      return values.every((value) => solve(value) !== 'refused') ? { roots, absences: [...absences] } : null
    }
    const mayReadOtherArray = (source: ts.Expression, seeds: ReadonlySet<ts.ArrayLiteralExpression>): boolean => {
      const pending = new Set([unwrapErasedExpression(source)])
      let remaining = 32
      for (const value of pending) {
        if (--remaining < 0) break
        if (ts.isArrayLiteralExpression(value) && !seeds.has(value)) return true
        for (const dependency of literalArrayAliasDependenciesOf(value) ?? []) pending.add(unwrapErasedExpression(dependency))
      }
      return false
    }
    const sourcesOf = (values: readonly ts.Expression[] | null, seeds: ReadonlySet<ts.ArrayLiteralExpression>) => {
      if (!values?.length) return null
      // Check all immediate values before opening the first alias. A literal
      // primitive is a certain normal result and cannot be an Array seed.
      if (
        values.some((value) => {
          const source = unwrapErasedExpression(value)
          return (
            ts.isNumericLiteral(source) ||
            ts.isStringLiteralLike(source) ||
            ts.isBigIntLiteral(source) ||
            source.kind === ts.SyntaxKind.TrueKeyword ||
            source.kind === ts.SyntaxKind.FalseKeyword
          )
        })
      )
        return null
      const literal = ledger.capture(() => closedLiteralArraySourcesOf(values, seeds), ledger.sealedQueryAcceptance())
      if (literal.value && literal.requirements.every(ledger.accepts) && ledger.include(literal.requirements)) return literal.value
      const firstOther = ledger.capture(
        () => values.slice(0, 16).find((value) => mayReadOtherArray(value, seeds)),
        ledger.sealedQueryAcceptance()
      ).value
      const prior = firstOther && ledger.capture(() => session.valuesOf(firstOther), ledger.sealedQueryAcceptance())
      const knownOther = prior?.value && prior.requirements.every(ledger.accepts) ? prior.value : null
      if (
        knownOther?.some(
          (origin) =>
            origin.kind !== ts.SyntaxKind.NullKeyword &&
            !ts.isVoidExpression(origin) &&
            !(ts.isArrayLiteralExpression(origin) && seeds.has(origin))
        )
      )
        return null
      const roots = new Set<ts.ArrayLiteralExpression>()
      const absences = new Set<ts.Type>()
      for (const value of values) {
        // The lookahead only chooses query order. Successful values and
        // their obligations are assembled in the original reaching order.
        const known =
          value === firstOther && knownOther && prior && ledger.include(prior.requirements) ? knownOther : session.valuesOf(value)
        if (known === null) return null
        for (const origin of known) {
          if (origin.kind === ts.SyntaxKind.NullKeyword) absences.add(checker.getNullType())
          else if (ts.isVoidExpression(origin)) absences.add(checker.getUndefinedType())
          else if (ts.isArrayLiteralExpression(origin) && seeds.has(origin)) roots.add(origin)
          else return null
        }
      }
      return { roots, absences: [...absences] }
    }
    for (const [owner, seeds] of aliasSeeds) {
      const watched = ts.isIdentifier(owner.name) && owner.name.text === process.env.GEA_DEBUG_ARRAY_STORAGE_BINDING
      const report = (stage: string): void => {
        if (watched) process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] ${owner.name.getText()}: ${stage}\n`)
      }
      const describe = (node: ts.Node): string => {
        const file = node.getSourceFile()
        if (!file || (node.flags & ts.NodeFlags.Synthesized) !== 0) return ts.SyntaxKind[node.kind]
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
        return `${line}:${node.getText(file).replace(/\s+/g, ' ').slice(0, 100)}`
      }
      if (watched) report(`nominated seeds ${[...seeds].map(describe).join(', ')}`)
      if (seeds.size < 2) continue
      const proof = ledger.capture(() => {
        const bindings = sourceBindingValuesOf(checker, flow, owner)
        if (watched) report(`owner stores ${bindings?.map(describe).join(', ') ?? 'open'}`)
        const source = sourcesOf(bindings, seeds)
        if (!source || source.roots.size < 2) {
          if (watched) report(`owner source declined (${source?.roots.size ?? 'open'})`)
          return null
        }
        const { roots, absences } = source
        const writerTypes = (witness: Iterable<ts.Node>): ts.Type | null => {
          // A copied hole in an array-like argument supplies undefined. Keep
          // it in the layout even if no exact direct writer mentions one.
          const elementTypes: ts.Type[] = [checker.getUndefinedType()]
          for (const origin of witness) {
            if (ts.isVoidExpression(origin)) continue
            if (!ts.isObjectLiteralExpression(origin)) return null
            const type = argumentType(origin)
            if (!type || isUnusableEvidence(type)) return null
            elementTypes.push(type)
          }
          return elementTypes.length < 2 ? null : (indexedStorageUnionOf(checker, elementTypes) ?? checkerUnionOf(checker, elementTypes))
        }
        const projectWriters = (mode: 'may-initialize' | 'exact') =>
          ledger.guard(
            () => {
              const seeds = [...roots]
              if (
                !recordFactoryWriterOriginsOf(
                  checker,
                  flow,
                  seeds.flatMap((seed) => [...seed.elements])
                )
              ) {
                if (watched) report(`seed factory declined: ${seeds.map(describe).join(', ')}`)
                return null
              }
              let witness: ReadonlySet<ts.ObjectLiteralExpression> | undefined
              for (const root of seeds) {
                if (watched) report(`querying ${mode} writer transport: ${describe(root)}`)
                const reportSlot = arraySlotReporter(root, `writer transport (${mode}), owner ${owner.name.getText()}`)
                reportSlot?.('begin')
                const writers = timeSourceQuery(
                  root,
                  mode === 'may-initialize' ? 'possible writer transport' : 'exact writer transport',
                  () => session.arrayStoredWriterSourcesOf(root, mode, watched ? report : reportSlot)
                )
                reportSlot?.(writers ? `accepted ${writers.length} writer expressions` : 'declined')
                if (!writers) {
                  if (watched) report(`writer transport declined: ${describe(root)}`)
                  return null
                }
                const origins = recordFactoryWriterOriginsOf(checker, flow, writers)
                if (!origins) {
                  if (watched) report(`record projection declined: ${describe(root)} <- ${writers.map(describe).join(', ')}`)
                  return null
                }
                if (witness && (origins.length !== witness.size || origins.some((origin) => !witness!.has(origin)))) {
                  if (watched)
                    report(`writer origin sets disagree: ${[...witness].map(describe).join(', ')} vs ${origins.map(describe).join(', ')}`)
                  return null
                }
                witness ??= new Set(origins)
              }
              const type = witness ? writerTypes(witness) : null
              if (watched && !type) report('writer record typing declined')
              return type
            },
            (answer) => answer !== null
          )
        const projected =
          (process.env.GEA_ARRAY_WRITER_INITIALIZER_BOUND_OFF === undefined ? projectWriters('may-initialize') : null) ??
          projectWriters('exact')
        if (projected !== null) {
          if (ts.isIdentifier(owner.name) && owner.name.text === process.env.GEA_DEBUG_ARRAY_STORAGE_BINDING)
            process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] writer projection: ${owner.name.text}\n`)
          return { roots, element: projected, absences }
        }
        let witness: ReadonlySet<ts.Node> | undefined
        for (const root of roots) {
          arraySlotReporter(root, 'allocation alternatives')?.('begin')
          const stored = timeSourceQuery(root, 'allocation alternatives', () => session.arrayStoredValueOriginsOf(root))
          if (!stored?.length || (witness && (stored.length !== witness.size || stored.some((value) => !witness!.has(value))))) return null
          witness ??= new Set(stored)
        }
        const element = witness ? writerTypes(witness) : null
        return element === null ? null : { roots, element, absences }
      })
      if (!proof.value) continue
      const { roots, element, absences } = proof.value
      if ([...roots].some((root) => initializedArrayElements.has(root) && initializedArrayElements.get(root) !== element)) continue
      for (const root of roots) initializedArrayElements.set(root, element)
      initializedArrayBindings.set(owner, { element, absences })
      initializedArrayRequirements.push(...proof.requirements)
    }
    for (const [owner, seeds] of aliasSeeds) {
      if (initializedArrayBindings.has(owner) || ![...seeds].some((seed) => initializedArrayElements.has(seed))) continue
      const proof = ledger.capture(() => {
        const source = sourcesOf(sourceBindingValuesOf(checker, flow, owner), seeds)
        const elements = source ? [...source.roots].map((root) => initializedArrayElements.get(root)) : []
        const element = elements[0]
        return element !== undefined && elements.every((candidate) => candidate === element) && source
          ? { element, absences: source.absences }
          : null
      })
      if (!proof.value) continue
      initializedArrayBindings.set(owner, proof.value)
      initializedArrayRequirements.push(...proof.requirements)
    }
    // Forward aliases nominate formals. Complete entry frames independently
    // account for every actual, including captured arguments of a bound call.
    const settledSeeds = new Set(initializedArrayElements.keys())
    const inferredFormals = new Set<ts.ParameterDeclaration>()
    for (const owner of initializedArrayBindings.keys()) {
      for (const alias of aliasClosureOf(owner)) {
        if (ts.isParameter(alias) && !alias.type && !ts.getJSDocType(alias) && ts.getJSDocParameterTags(alias).length === 0)
          inferredFormals.add(alias)
      }
    }
    for (const formal of inferredFormals) {
      const proof = ledger.capture(() => {
        const values = session.closedParameterEntrySourcesOf(formal)
        const source = sourcesOf(values, settledSeeds)
        if (!source) return null
        const elements = [...source.roots].map((root) => initializedArrayElements.get(root))
        const element = elements[0]
        return element && elements.every((candidate) => candidate === element) ? { element, absences: source.absences } : null
      })
      if (!proof.value) continue
      initializedArrayBindings.set(formal, proof.value)
      initializedArrayRequirements.push(...proof.requirements)
    }
  }
  ledger?.replace('initialized-array-storage', initializedArrayRequirements)
  // The syntax inventory cannot classify an erased receiver. Recover these
  // potential writes from the actual array allocations reaching the use,
  // rather than from every value the parameter holds over its lifetime.
  const untypedArrayWrites = new Map<ts.ParameterDeclaration, { receiver: ts.Identifier; values: readonly ts.Expression[] }[]>()
  const erasedSeedAppends = new Map<ts.VariableDeclaration, { call: ts.CallExpression; receiver: ts.Identifier }[]>()
  reportPhase('initialized Array alternatives')
  if (ledger && arrayComponents.size > 0) {
    for (const { call } of flow.calls) {
      if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) continue
      const { name, expression: receiver } = call.expression
      const kind = arrayElementMethodWriteKindOf(name.text)
      if (!ts.isIdentifier(receiver) || kind === null) continue
      const parameter = flow.targetOf(receiver)?.declaration
      if (
        parameter &&
        ts.isVariableDeclaration(parameter) &&
        !parameter.type &&
        !ts.getJSDocType(parameter) &&
        arraysByOwner.has(parameter) &&
        name.text === 'push' &&
        call.arguments.length > 0 &&
        !call.arguments.some(ts.isSpreadElement) &&
        !flow.writesAtSite(call).some((write) => write.edge === 'array-append')
      ) {
        let sites = erasedSeedAppends.get(parameter)
        if (!sites) erasedSeedAppends.set(parameter, (sites = []))
        sites.push({ call, receiver })
      }

      if (
        !parameter ||
        !ts.isParameter(parameter) ||
        !arrayRoots.has(parameter) ||
        parameter.type ||
        ts.getJSDocType(parameter) ||
        ts.getJSDocParameterTags(parameter).length > 0 ||
        flow.writesAtSite(call).some((write) => write.edge === 'array-append' || write.edge === 'array-fill')
      )
        continue
      const values = kind === 'array-fill' ? call.arguments.slice(0, 1) : call.arguments
      if (!values.length || values.some(ts.isSpreadElement)) continue
      const writes = untypedArrayWrites.get(parameter) ?? []
      writes.push({ receiver, values })
      untypedArrayWrites.set(parameter, writes)
    }
  }
  const neverStoredRequirements: IntrinsicProtocolRequirement[] = []
  const restoredMemberRequirements: IntrinsicProtocolRequirement[] = []
  const restoredMemberReads = new Map<ts.Node, Map<string, ts.ElementAccessExpression[]>>()
  for (const write of flow.allWrites) {
    const access = write.propertyAccess
    const value = write.value
    if (!access || !value || !ts.isElementAccessExpression(value) || !ts.isIdentifier(value.expression)) continue
    const owner = flow.targetOf(value.expression)?.declaration
    if (!owner || !arrayRoots.has(owner)) continue
    const key = ts.isPropertyAccessExpression(access) ? access.name.text : literalMemberNameOf(access)
    if (key === null) continue
    if ((checker.getTypeAtLocation(value.argumentExpression).flags & ts.TypeFlags.NumberLike) === 0) continue
    let keys = restoredMemberReads.get(owner)
    if (!keys) restoredMemberReads.set(owner, (keys = new Map()))
    const reads = keys.get(key)
    if (reads) reads.push(value)
    else keys.set(key, [value])
  }
  // Saving a field to a stack and then replacing it through the same
  // formal can expose the replacement on a later save. When the exact
  // restore inventory is open, a propagated initializer alone cannot
  // bound the array. Include the replacement argument's own carrier.
  const savedFieldReplacements = (expression: ts.Expression, aliases: ReadonlySet<ts.Node>): ts.Type[] => {
    if (
      !ts.isPropertyAccessExpression(expression) ||
      !ts.isIdentifier(expression.expression) ||
      (expression.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      ![...aliases].some((alias) => restoredMemberReads.get(alias)?.has(expression.name.text))
    )
      return []
    const binding = flow.targetOf(expression.expression)?.declaration
    if (!binding || !ts.isParameter(binding) || binding.type || ts.getJSDocType(binding) || ts.getJSDocParameterTags(binding).length)
      return []
    const types: ts.Type[] = []
    for (const reference of flow.referencesToDeclaration(binding)) {
      const field = reference.parent
      if (!ts.isPropertyAccessExpression(field) || field.expression !== reference || field.name.text !== expression.name.text) continue
      const write = field.parent
      if (
        !ts.isBinaryExpression(write) ||
        write.left !== field ||
        write.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(write.right) ||
        ts.findAncestor(write, ts.isFunctionLike) !== binding.parent
      )
        continue
      const payload = flow.targetOf(write.right)?.declaration
      if (payload && ts.isParameter(payload) && payload.parent === binding.parent)
        types.push(argumentType(write.right) ?? checker.getTypeAtLocation(write.right))
    }
    return types
  }
  const restoredMemberTypes = (expression: ts.Expression, aliases: ReadonlySet<ts.Node>) => {
    if (
      !ledger ||
      !ts.isPropertyAccessExpression(expression) ||
      !/\.[cm]?jsx?$/i.test(expression.getSourceFile().fileName) ||
      !ts.isIdentifier(expression.expression)
    )
      return null
    const receiver = expression.expression
    const binding = flow.targetOf(receiver)?.declaration
    if (!binding || !ts.isParameter(binding)) return null
    const key = expression.name.text
    let hasRestore = false
    for (const alias of aliases) {
      const reads = restoredMemberReads.get(alias)?.get(key)
      // A proof must find at least one restore whose numeric index is
      // unaffected by either prototype. Replay can reject that prerequisite
      // before querying the parameter's object origins.
      if (
        !reads?.some(
          (location) =>
            ledger.accepts({ intrinsic: 'Array', prototypeKeys: { numeric: true }, location }) &&
            ledger.accepts({ intrinsic: 'Object', prototypeKeys: { numeric: true }, location })
        )
      )
        continue
      hasRestore = true
      break
    }
    if (!hasRestore) return null
    const proof = ledger.capture(() => {
      const source = sourceValueSessionOf(checker, flow)
      const roots = source.literalMemberReceiverOriginsOf(receiver)
      if (!roots?.length) return null
      const types: ts.Type[] = []
      let feedsBack = false
      for (const root of roots) {
        if (!ts.isObjectLiteralExpression(root)) return null
        const writes = source.literalMemberWritesOf(root, key)
        if (!writes) return null
        const member = checker.getPropertyOfType(checker.getTypeAtLocation(root), key)
        if (!member) return null
        types.push(checker.getTypeOfSymbolAtLocation(member, root))
        for (const write of writes) {
          if (ts.isElementAccessExpression(write) && ts.isIdentifier(write.expression)) {
            const owner = flow.targetOf(write.expression)?.declaration
            if (
              owner &&
              aliases.has(owner) &&
              (checker.getTypeAtLocation(write.argumentExpression).flags & ts.TypeFlags.NumberLike) !== 0
            ) {
              if (
                !ledger.requirePrototypeKeys('Array', { numeric: true }, write) ||
                !ledger.requirePrototypeKeys('Object', { numeric: true }, write)
              )
                return null
              // A restore from this array contributes no new payload. A
              // missing index can still write undefined into the field.
              types.push(checker.getUndefinedType())
              feedsBack = true
              continue
            }
          }
          const type = argumentType(write)
          if (!type || isUnusableEvidence(type)) return null
          types.push(type)
        }
      }
      return feedsBack ? types : null
    })
    return proof.value ? { types: proof.value, requirements: proof.requirements } : null
  }
  const provenNeverStored = (aliases: ReadonlySet<ts.Node>, checkUnenteredStores = false): boolean => {
    if (!ledger) return false
    const literals = [...aliases].flatMap((alias) => arraysByOwner.get(alias) ?? [])
    if (literals.length === 0) return false
    const proof = ledger.capture(() =>
      literals.every((literal) => {
        if (ledger.guard(() => closedArrayIsProvenEmpty(checker, flow, literal), Boolean)) return true
        if (!checkUnenteredStores) return false
        // A syntactic store is still in the closed array inventory when
        // its value never completes. Check the entire family before using
        // an empty layout so an opaque alias or another writer can veto it.
        const stores = closedArrayStoredValuesOf(checker, flow, literal)
        return stores?.every((store) => sourceValueSessionOf(checker, flow).valuesOf(store)?.length === 0) === true
      })
    )
    if (!proof.value) return false
    neverStoredRequirements.push(...proof.requirements)
    return true
  }
  const recoverUndefinedArrayBindings = (aliases: ReadonlySet<ts.Node>, evidence: readonly ts.Expression[]): boolean => {
    if (!ledger || ![...aliases].some(ts.isParameter)) return false
    const literals = [...aliases].flatMap((alias) => arraysByOwner.get(alias) ?? [])
    if (literals.length !== 1 || (literals[0]!.flags & ts.NodeFlags.JavaScriptFile) === 0) return false
    const literal = literals[0]!
    const proof = ledger.capture(() => {
      // This supplemental layout requires one allocation. When a closed
      // direct formal combines a literal/absence path with a field-backed
      // path, leave the layout to ordinary inference. The field might relay
      // this same array or never be read. Declining recovery can forgo an
      // inference in those cases, but does not assert a second live origin.
      for (const alias of aliases) {
        if (!ts.isParameter(alias)) continue
        const sources = privateDirectArgumentSourcesOf(checker, flow, alias)?.map(unwrapErasedExpression)
        if (
          sources?.some((source) => source === literal || source.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(source)) &&
          sources.some((source) => ts.isPropertyAccessExpression(source) || ts.isElementAccessExpression(source))
        )
          return null
      }
      const family = closedArrayStorageFamilyOf(checker, flow, literal, 'single-allocation')
      if (
        family?.allocations.length !== 1 ||
        family.allocations[0] !== literal ||
        !family.values.length ||
        !evidence.every((write) => family.values.includes(write))
      )
        return null
      const source = sourceValueSessionOf(checker, flow)
      arraySlotReporter(literal, 'undefined storage recovery')?.('begin')
      const elements = timeSourceQuery(literal, 'undefined storage recovery', () => source.arrayStoredValueOriginsOf(literal))
      if (!elements?.length || !elements.every(ts.isVoidExpression)) return null
      const layouts = new Map<ts.Node, InferredInitializedArrayStorage>()
      const element = checker.getUndefinedType()
      for (const alias of aliases) {
        if ((!ts.isParameter(alias) && !ts.isVariableDeclaration(alias)) || alias.type || ts.getJSDocType(alias)) return null
        const origins = new Set<ts.Node>()
        const include = (values: readonly ts.Node[] | null): boolean => {
          if (values === null) return false
          for (const value of values) origins.add(value)
          return true
        }
        if (ts.isParameter(alias)) {
          if (alias.initializer || alias.dotDotDotToken || ts.getJSDocParameterTags(alias).length) return null
          const actuals = source.closedParameterEntrySourcesOf(alias)
          if (!actuals?.length || !include(source.parameterValuesOf(alias)) || !actuals.every((actual) => include(source.valuesOf(actual))))
            return null
          for (const reference of flow.referencesToDeclaration(alias)) {
            if (reference !== alias.name && ts.isExpression(reference) && !include(source.valuesOf(reference))) return null
          }
        } else {
          const writes = sourceBindingValuesOf(checker, flow, alias)
          if (!writes?.length || !writes.every((write) => include(source.valuesOf(write)))) return null
        }
        const absences = new Set<ts.Type>()
        let includesArray = false
        for (const origin of origins) {
          if (origin === literal) includesArray = true
          else if (origin.kind === ts.SyntaxKind.NullKeyword) absences.add(checker.getNullType())
          else if (ts.isVoidExpression(origin)) absences.add(element)
          else return null
        }
        if (!includesArray) return null
        layouts.set(alias, { element, absences: [...absences] })
      }
      return layouts
    })
    if (!proof.value) return false
    for (const [alias, layout] of proof.value) {
      initializedArrayBindings.set(alias, layout)
      boundElement.set(alias, layout.element)
      if (
        (ts.isParameter(alias) || ts.isVariableDeclaration(alias)) &&
        ts.isIdentifier(alias.name) &&
        alias.name.text === process.env.GEA_DEBUG_ARRAY_STORAGE_BINDING
      ) {
        const line = alias.getSourceFile().getLineAndCharacterOfPosition(alias.getStart()).line + 1
        process.stderr.write(
          `[ARRAY-STORAGE-ALTERNATIVES] recovered=${line} element=${checker.typeToString(layout.element)} absences=${layout.absences.map((type) => checker.typeToString(type)).join(',')}\n`
        )
      }
    }
    // An undefined element does not imply a hole or an empty array.
    restoredMemberRequirements.push(...proof.requirements)
    return true
  }
  const arrayReceiverUsesOnlyOwners = (origins: Iterable<ts.Expression>, aliases: ReadonlySet<ts.Node>): boolean => {
    let foundArray = false
    for (const origin of origins) {
      let actual = unwrapErasedExpression(origin)
      while (ts.isBinaryExpression(actual)) {
        const forwarded = forwardedBinaryResultOf(actual)
        if (forwarded === null) break
        actual = unwrapErasedExpression(forwarded)
      }
      if (actual.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(actual)) continue
      if (!ts.isArrayLiteralExpression(actual)) return false
      const owner = arrayNodeOwner.get(actual)
      if (owner === undefined || !aliases.has(owner)) return false
      foundArray = true
    }
    return foundArray
  }
  const arrayWriterTypes = (
    site: ts.Expression,
    projectArrayRead: (value: ts.Expression) => ts.Type | null | undefined
  ): readonly ts.Type[] | null => {
    const active = new Set<ts.Expression>()
    const visit = (expression: ts.Expression): readonly ts.Type[] | null => {
      const value = unwrapErasedExpression(expression)
      if (active.has(value)) return null
      active.add(value)
      try {
        return project(value)
      } finally {
        active.delete(value)
      }
    }
    const join = (sources: readonly ts.Expression[]): readonly ts.Type[] | null => {
      const types = new Set<ts.Type>()
      for (const source of sources) {
        const arms = visit(source)
        if (arms === null) return null
        for (const arm of arms) types.add(arm)
      }
      return [...types]
    }
    const project = (value: ts.Expression): readonly ts.Type[] | null => {
      const read = projectArrayRead(value)
      if (read !== undefined) return read === null ? null : [read]
      if (value.kind === ts.SyntaxKind.NullKeyword) return [checker.getNullType()]
      if (ts.isVoidExpression(value)) return [checker.getUndefinedType()]
      if (ts.isConditionalExpression(value)) return join([value.whenTrue, value.whenFalse])
      if (ts.isIdentifier(value)) {
        const binding = flow.targetOf(value)?.declaration
        if (binding && ts.isVariableDeclaration(binding) && ts.findAncestor(binding, ts.isFunctionLike)) {
          const sources = sourceBindingValuesOf(checker, flow, binding, undefined, value)
          if (sources?.length) return join(sources)
        } else if (binding && ts.isParameter(binding)) {
          const source = dominatingBindingValueOf(flow, value, binding)
          if (source !== null) return visit(source)
          const sources = privateDirectArgumentSourcesOf(checker, flow, binding, value)
          if (sources?.length) return join(sources)
        }
      }
      if (ts.isCallExpression(value) && !ts.isCallChain(value) && !value.arguments.some(ts.isSpreadElement)) {
        const target = sourceCallableObjectOf(checker, flow, unwrapErasedExpression(value.expression))
        const completions = target && callableCompletionValuesOf(flow, target)
        if (completions !== null) return join(completions)
      }
      const type = argumentType(value)
      return type && !isUnusableEvidence(type) && (type.flags & ts.TypeFlags.Unknown) === 0 ? [type] : null
    }
    return visit(site)
  }
  const confirmedArrayWriterTypes = (family: NonNullable<ReturnType<typeof closedArrayStorageFamilyOf>>, site: ts.Expression) =>
    ledger
      ? arrayWriterTypes(site, (value) => {
          if ((!ts.isElementAccessExpression(value) && !ts.isCallExpression(value)) || !family.elementReads.has(value)) return undefined
          const keys = ts.isElementAccessExpression(value) ? { numeric: true } : { arrayIndices: true }
          if (!ledger.requirePrototypeKeys('Array', keys, value) || !ledger.requirePrototypeKeys('Object', keys, value)) return null
          // A writeback adds no new present payload. A missing index may
          // still contribute undefined.
          return checker.getUndefinedType()
        })
      : null
  const earlierInitializerNeverCompletes = (owner: ts.Node): boolean => {
    if (!ledger || !ts.isVariableDeclaration(owner) || !ts.isVariableDeclarationList(owner.parent)) return false
    // The declaration list evaluates from left to right. A known abrupt
    // initializer prevents a later array allocation before any loop or
    // statement can store into it. Other writers still need a real layout.
    for (const before of owner.parent.declarations) {
      if (before === owner) break
      const initializer = before.initializer && unwrapErasedExpression(before.initializer)
      if (!initializer || !ts.isCallExpression(initializer) || ts.isCallChain(initializer)) continue
      const callee = unwrapErasedExpression(initializer.expression)
      if (!ts.isPropertyAccessExpression(callee) || !sourceNativeResultAbsenceKnown(flow, callee.name.text)) continue
      if (
        !functionLocalBindingWritesAreComplete(flow, owner) ||
        flow.writesToDeclaration(owner).some((write) => write.slot === 'whole' && write.site !== owner)
      )
        return false
      const proof = ledger.capture(() => sourceValueSessionOf(checker, flow).valuesOf(initializer))
      if (proof.value?.length !== 0) continue
      restoredMemberRequirements.push(...proof.requirements)
      return true
    }
    return false
  }
  const tracedArrayOwner = process.env.GEA_DEBUG_ARRAY_STORAGE_BINDING
  const point = (node: ts.Node): number => {
    const file = node.getSourceFile()
    return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  }
  reportPhase('Array writer and read inventory')
  for (const [owner, aliases] of arrayComponents) {
    const trace =
      tracedArrayOwner !== undefined &&
      [...aliases].some(
        (alias) =>
          (ts.isParameter(alias) || ts.isVariableDeclaration(alias)) && ts.isIdentifier(alias.name) && alias.name.text === tracedArrayOwner
      )
    if (aliases.size === 1 && earlierInitializerNeverCompletes(owner)) {
      boundElement.set(owner, checker.getUndefinedType())
      continue
    }
    const untypedRead = [...aliases].map((alias) => untypedMemberReads.get(alias)).find((read) => read !== undefined)
    if (untypedRead) {
      for (const alias of aliases) ownerArrayRefusal.set(alias, 'array:element-unresolved')
      const site = untypedRead.getSourceFile()
      censusRefusals.push(
        censusRefusal(
          'collection',
          'array-element-unresolved',
          `the computed read \`${untypedRead.getText(site)}\` (${site.fileName}:${site.getLineAndCharacterOfPosition(untypedRead.getStart(site)).line + 1}) ` +
            'hands this array out untyped, so no write through it can be typed',
          describeOwner(owner)
        )
      )
      continue
    }
    const evidence: ts.Expression[] = []
    const memberRequirements: IntrinsicProtocolRequirement[] = []
    for (const decl of aliases) {
      const erasedWrites = ts.isParameter(decl) ? [...(untypedArrayWrites.get(decl) ?? [])] : []
      for (const write of flow.writesToDeclaration(decl)) {
        if ((write.edge === 'array-append' || write.edge === 'array-fill') && write.value) evidence.push(write.value)
        else if (write.edge === 'index-assignment' && write.slot === 'element' && write.value) evidence.push(write.value)
        else if (
          ledger &&
          ts.isParameter(decl) &&
          !decl.type &&
          !ts.getJSDocType(decl) &&
          ts.getJSDocParameterTags(decl).length === 0 &&
          write.edge === 'index-assignment' &&
          write.slot === 'member' &&
          write.member !== null &&
          isArrayIndexKey(write.member) &&
          write.value &&
          write.propertyAccess &&
          ts.isElementAccessExpression(write.propertyAccess) &&
          ts.isIdentifier(write.propertyAccess.expression)
        ) {
          // Bracketed literal keys are named members in the general flow
          // index. They become element writes when this actual receiver is an array.
          erasedWrites.push({ receiver: write.propertyAccess.expression, values: [write.value] })
        }
      }
      if (!ledger || !ts.isParameter(decl)) continue
      for (const { receiver, values } of erasedWrites) {
        const proof = ledger.capture(() => {
          // A complete inventory of direct callers can establish the array
          // without executing the callee's unrelated paths after this use.
          if (
            ledger.guard(() => {
              const origins = privateDirectArgumentSourcesOf(checker, flow, decl, receiver)
              return origins !== null && arrayReceiverUsesOnlyOwners(origins, aliases)
            }, Boolean)
          )
            return true
          const origins = sourceValueSessionOf(checker, flow).valuesOf(receiver)
          return origins !== null && origins.every(ts.isExpression) && arrayReceiverUsesOnlyOwners(origins, aliases)
        })
        if (!proof.value) continue
        evidence.push(...values)
        memberRequirements.push(...proof.requirements)
      }
    }
    let copiedAbsence = false
    if (ledger && evidence.length === 0) {
      const appends = [...aliases].flatMap((alias) => (ts.isVariableDeclaration(alias) ? (erasedSeedAppends.get(alias) ?? []) : []))
      const reportAppend = trace
        ? (stage: string) => process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} erased-append ${stage}\n`)
        : undefined
      const originPoints = (origins: readonly ts.Node[] | null): string =>
        origins?.map((node) => ((node.flags & ts.NodeFlags.Synthesized) !== 0 ? ts.SyntaxKind[node.kind] : point(node))).join(',') ?? 'open'
      reportAppend?.(`candidates=${appends.length}`)
      if (appends.length > 0) {
        const proof = ledger.capture(() => {
          const session = sourceValueSessionOf(checker, flow)
          for (const { call, receiver } of appends) {
            reportAppend?.(`site=${point(call)} origin-start`)
            const owner = flow.targetOf(receiver)?.declaration
            const lexical = owner && ts.isVariableDeclaration(owner) ? lexicalNullableArrayRestoreRoots(checker, flow, receiver) : null
            const origins = lexical ?? session.valuesOf(receiver)
            const originOwner = origins !== null && origins.every(ts.isExpression) && arrayReceiverUsesOnlyOwners(origins, aliases)
            reportAppend?.(
              `site=${point(call)} lexical=${originPoints(lexical)} selected=${lexical ? 'lexical' : 'exact'} origins=${originPoints(origins)} owner-matches=${originOwner}`
            )
            if (!originOwner) return null
            reportAppend?.(`site=${point(call)} effect-start`)
            const effect = session.stockArrayOperationEffectOf(call)
            reportAppend?.(`site=${point(call)} effect=${effect}`)
            if (!effect) return null
          }
          // The erased sites only nominate this component. Other aliases
          // can publish payloads too, including writes the checker erased.
          const writers = new Set<ts.Expression>()
          let includesUndefined = false
          for (const alias of aliases) {
            for (const root of arraysByOwner.get(alias) ?? []) {
              reportAppend?.(`writer-start=${point(root)}`)
              const projected = session.restoredArrayStorageWriterSourcesOf(root)
              reportAppend?.(`writer=${point(root)} restored-custody=${projected?.length ?? 'open'}`)
              const sources =
                projected ??
                session.arrayStoredWriterSourcesOf(
                  root,
                  'exact',
                  reportAppend && ((refusal) => reportAppend(`writer-refusal=${point(root)} ${refusal}`))
                )
              reportAppend?.(`writer=${point(root)} sources=${sources?.length ?? 'open'}`)
              if (sources === null) return null
              for (const source of sources) {
                // A forwarded hole can become an explicit undefined in an
                // apply append. Retain it without inventing an authored site.
                if ((source.flags & ts.NodeFlags.Synthesized) !== 0) {
                  if (!ts.isVoidExpression(source)) return null
                  includesUndefined = true
                  continue
                }
                writers.add(source)
              }
            }
          }
          return { writers, includesUndefined }
        })
        if (proof.value?.writers.size) {
          evidence.push(...proof.value.writers)
          copiedAbsence = proof.value.includesUndefined
          memberRequirements.push(...proof.requirements)
        }
      }
    }
    if (trace) {
      process.stderr.write(
        `[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} aliases=${[...aliases].map(point).join(',')} element-evidence=${evidence.map(point).join(',')}\n`
      )
    }
    if (evidence.length === 0) {
      // No element write is observed. When the closed origin authority also
      // proves nothing is EVER stored -- every array that reaches these cells
      // enumerated, none holding a value -- each read is a hole and yields
      // `undefined`, which is then the element's honest type. A module that
      // keeps `let effects = []`, refills it only through a `setEffects`
      // nothing calls, and calls `effects[ i ].render( renderer )` is the case:
      // as `any` that call handed the renderer to unknown code.
      if (provenNeverStored(aliases)) {
        for (const alias of aliases) boundElement.set(alias, checker.getUndefinedType())
        if (trace) process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} never-stored\n`)
        continue
      }
      if (recoverUndefinedArrayBindings(aliases, evidence)) continue
      if (trace) process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} no-writes-open\n`)
      for (const alias of aliases) ownerArrayRefusal.set(alias, 'array:no-writes')
      censusRefusals.push(
        censusRefusal(
          'collection',
          'array-no-writes',
          'no `.push`/`.unshift`/`.fill` call or index-assignment was observed writing an element into this empty array literal (or any of its aliases)',
          describeOwner(owner)
        )
      )
      continue
    }
    const elementTypes: ts.Type[] = copiedAbsence ? [checker.getUndefinedType()] : []
    // The refusal below names the OFFENDING WRITE, the same way the
    // key-argument refusal above names its argument. A refusal that says only
    // "at least one element" sends the reader back to re-derive which one of
    // dozens of `array.push(...)` sites it was -- and a key builder can have
    // that many, spread across several functions and reached through an
    // alias closure, so the owner line alone does not locate it.
    let unresolved: ts.Expression | null = null
    let closedWritebackFamily: ReturnType<typeof closedArrayStorageFamilyOf> | undefined
    let writebackFamilyRequirements: readonly IntrinsicProtocolRequirement[] = []
    for (const expr of evidence) {
      const restored = restoredMemberTypes(expr, aliases)
      if (restored) {
        elementTypes.push(...restored.types)
        memberRequirements.push(...restored.requirements)
        continue
      }
      elementTypes.push(...savedFieldReplacements(expr, aliases))
      const type = argumentType(expr)
      if (!type || isUnusableEvidence(type)) {
        if (ledger) {
          if (
            (ts.isIdentifier(expr) || ts.isElementAccessExpression(expr) || ts.isCallExpression(expr)) &&
            // If treating every possible element read as a writeback still
            // leaves an open payload, even the complete family cannot help.
            ledger.capture(() =>
              arrayWriterTypes(expr, (value) => (isArrayElementReadCandidate(value) ? checker.getUndefinedType() : undefined))
            ).value !== null
          ) {
            if (closedWritebackFamily === undefined) {
              const seed = [...aliases].flatMap((alias) => arraysByOwner.get(alias) ?? [])[0]
              const proof = seed && ledger.capture(() => closedArrayStorageFamilyOf(checker, flow, seed))
              closedWritebackFamily = proof?.value ?? null
              writebackFamilyRequirements = proof?.requirements ?? []
            }
            const family = closedWritebackFamily
            if (family && family.values.includes(expr)) {
              const proof = ledger.capture(() => confirmedArrayWriterTypes(family, expr))
              if (proof.value !== null) {
                elementTypes.push(...proof.value)
                memberRequirements.push(...writebackFamilyRequirements, ...proof.requirements)
                continue
              }
            }
          }
          // The receiver and the payload have independent reaching values.
          // Keep the original payload types when every actual source is known.
          const proof = ledger.capture(() => {
            const source = sourceValueSessionOf(checker, flow)
            const guarded = ledger.guard(() => {
              if (readsStatedDynamicValue(parameters.statedTypeAt, expr)) return null
              let read = unwrapErasedExpression(expr)
              if (ts.isIdentifier(read)) {
                const binding = flow.targetOf(read)?.declaration
                if (
                  !binding ||
                  !ts.isVariableDeclaration(binding) ||
                  binding.type ||
                  ts.getJSDocType(binding) ||
                  !binding.initializer ||
                  (sequencedBindingValueOf(flow, read, binding) ?? dominatingBindingValueOf(flow, read, binding)) !== binding.initializer
                )
                  return null
                read = unwrapErasedExpression(binding.initializer)
              }
              if (!ts.isPropertyAccessExpression(read) || ts.isPropertyAccessChain(read)) return null
              const report = trace
                ? (stage: string) =>
                    process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} payload=${point(expr)} ${stage}\n`)
                : undefined
              const writers =
                source.guardedConstructorWriterSourcesOf(read, 'may-origins', report) ??
                source.guardedConstructorWriterSourcesOf(read, 'all-origins', report)
              if (!writers?.length) return null
              const types = new Set<ts.Type>()
              let present = false
              for (const writer of writers) {
                if (readsStatedDynamicValue(parameters.statedTypeAt, writer)) return null
                const origins = source.valuesOf(writer)
                if (origins === null) return null
                for (const origin of origins) {
                  const type = arrayPayloadOriginType(origin, source.authenticatedNativeStorageSourceTypeOf)
                  if (type === null) return null
                  present ||= (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0
                  types.add(type)
                }
              }
              return present ? [...types] : null
            }, Boolean)
            if (guarded !== null) {
              if (trace) process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} guarded-payload=${point(expr)}\n`)
              return guarded
            }
            const statedDynamic = readsStatedDynamicValue(parameters.statedTypeAt, expr)
            const origins = statedDynamic ? null : source.valuesOf(expr)
            // A closed empty result means evaluating the argument cannot
            // reach the store. Only an open result has unknown element type.
            if (origins === null) {
              if (trace) process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} open-payload-origins=${point(expr)}\n`)
              return null
            }
            const types: ts.Type[] = []
            for (const origin of origins) {
              const actual = arrayPayloadOriginType(origin, source.authenticatedNativeStorageSourceTypeOf)
              if (!actual) {
                if (trace) {
                  const at = (origin.flags & ts.NodeFlags.Synthesized) === 0 ? point(origin) : ts.SyntaxKind[origin.kind]
                  process.stderr.write(
                    `[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} open-payload-layout=${point(expr)} origin=${at}\n`
                  )
                }
                return null
              }
              types.push(actual)
            }
            return types
          })
          if (proof.value) {
            elementTypes.push(...proof.value)
            memberRequirements.push(...proof.requirements)
            continue
          }
        }
        if (!type) {
          unresolved = expr
          break
        }
      }
      elementTypes.push(type)
    }
    // A detected append can still have no normal payload. Reuse the same
    // whole-family storage proof when the ordinary type join has no seed.
    if ((unresolved || elementTypes.length === 0) && recoverUndefinedArrayBindings(aliases, evidence)) continue
    if (unresolved) {
      if (trace) process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} unresolved-write=${point(unresolved)}\n`)
      for (const alias of aliases) ownerArrayRefusal.set(alias, 'array:element-unresolved')
      const site = unresolved.getSourceFile()
      censusRefusals.push(
        censusRefusal(
          'collection',
          'array-element-unresolved',
          `the element write \`${unresolved.getText(site)}\` (${site.fileName}:${site.getLineAndCharacterOfPosition(unresolved.getStart(site)).line + 1}) ` +
            "could not be typed (the checker's own answer was unusable and the composed parameter census had nothing to add)",
          describeOwner(owner)
        )
      )
      continue
    }
    // `joinOfWrites`, not bare `widestOf`: THE SAME WRITE-SET JOIN a cell's
    // writes get, and for the same reason. `normals.push( 0, 0, 1 )` states
    // three LITERAL types, none of which covers another, so `widestOf` alone
    // refused `array:elements-disagree` -- while the array's READS were
    // typed `number[]` by TypeScript's own evolving-array widening. Two
    // authorities over one storage, surfacing as an unsatisfiable
    // `binding-read-conversion:array-object(undefined)->array-object(scalar(
    // number))` at every read. A literal argument's type is a fact about the
    // CALL, not about the storage it lands in -- the same rule
    // `parameter-bindings.ts` states at its own call sites and
    // `local-bindings.ts`/`field-bindings.ts` get from this very function.
    //
    // And when no single type covers the writes, the SAME second question
    // every sibling census asks: is the disagreement itself the answer?
    // `var xs = []; xs.push(1); xs.push('a')` holds a `string | number`, and
    // the checker's own evolving-array widening says so at every reference it
    // can settle -- while this census alone refused `array:elements-disagree`,
    // which sent the storage AND every `push` slot to the box for a program
    // that declared nothing dynamic. `disjointUnionTypeOf` is that question
    // answered as the `ts.Type` this census's contract carries, built to be
    // the checker's own settled union object (see its comment for why the
    // two must be identical rather than merely alike).
    const hasIndexedLayout = [...aliases].some((alias) =>
      arraysByOwner.get(alias)?.some((literal) => stridedArrayOf(flow, literal) !== null)
    )
    const joined = joinOfWrites(checker, elementTypes)
    const differingStorage =
      ledger !== undefined &&
      (joined !== null
        ? elementTypes.some((type) => differingMutableArrayMemberStorage(checker, anchor, joined, type))
        : elementTypes.some((left) => elementTypes.some((right) => differingMutableArrayMemberStorage(checker, anchor, left, right))))
    const masksChildArray =
      ledger !== undefined &&
      joined !== null &&
      elementTypes.some(
        (type) => masksMutableArrayMember(checker, anchor, joined, type) || masksMutableArrayMember(checker, anchor, type, joined)
      ) &&
      [...aliases].every(
        (alias) =>
          (ts.isVariableDeclaration(alias) || ts.isParameter(alias)) &&
          !alias.type &&
          ts.getJSDocType(alias) === undefined &&
          (!ts.isParameter(alias) || ts.getJSDocParameterTags(alias).length === 0)
      )
    if (trace) {
      const typeText = (type: ts.Type): string => checker.typeToString(type).slice(0, 360)
      process.stderr.write(
        `[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} aliases=${[...aliases].slice(0, 40).map(point).join(',')} differing=${differingStorage} masked=${masksChildArray} joined=${joined ? typeText(joined) : 'none'} evidence=${JSON.stringify(
          evidence.slice(0, 30).map((value) => [point(value), value.getText().slice(0, 90)])
        )} types=${JSON.stringify(elementTypes.slice(0, 30).map(typeText))}\n`
      )
    }
    let storageAlternatives: ts.Type | null = null
    let hasRecordArrayWriters = false
    if (ledger && (differingStorage || masksChildArray)) {
      const seed = [...aliases].flatMap((alias) => arraysByOwner.get(alias) ?? [])[0]
      if (seed) {
        const observed = new Set(evidence)
        const proof = ledger.capture(() => {
          const family = closedArrayStorageFamilyOf(checker, flow, seed)
          if (trace)
            process.stderr.write(
              `[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} family=${family ? family.allocations.map(point).join(',') : 'open'} unseen-writes=${
                family?.values
                  .filter((value) => !observed.has(value))
                  .map(point)
                  .join(',') ?? 'unknown'
              }\n`
            )
          if (
            !family ||
            !family.values.every((value) => observed.has(value)) ||
            !family.allocations.every((allocation) => {
              if (!ts.isArrayLiteralExpression(allocation)) return false
              const origin = arrayNodeOwner.get(allocation)
              return origin !== undefined && aliases.has(origin)
            })
          )
            return null
          const records =
            masksChildArray && family.values.length > 1 && family.values.every(ts.isObjectLiteralExpression) ? family.values : null
          if (trace)
            process.stderr.write(
              `[ARRAY-STORAGE-ALTERNATIVES] owner=${point(owner)} records=${records?.length ?? 'none'} family-kinds=${family.values.map((value) => ts.SyntaxKind[value.kind]).join(',')}\n`
            )
          return { records, alternatives: differingStorage ? indexedStorageUnionOf(checker, elementTypes) : null }
        })
        if (proof.value?.alternatives || proof.value?.records) {
          storageAlternatives = proof.value.alternatives
          if (proof.value.records) {
            hasRecordArrayWriters = true
            for (const alias of aliases) recordArrayWriters.set(alias, proof.value.records)
          }
          memberRequirements.push(...proof.requirements)
        }
      }
    }
    const element =
      (elementTypes.length === 0 && provenNeverStored(aliases, true) ? checker.getUndefinedType() : null) ??
      (hasIndexedLayout ? indexedStorageUnionOf(checker, elementTypes) : null) ??
      storageAlternatives ??
      (masksChildArray && !hasRecordArrayWriters ? null : joined) ??
      disjointUnionTypeOf(checker, elementTypes)
    if (!element) {
      for (const alias of aliases) ownerArrayRefusal.set(alias, 'array:elements-disagree')
      censusRefusals.push(
        censusRefusal(
          'collection',
          'array-elements-disagree',
          `the element values written to this array do not join to one type and are not a sound disjoint union: ${elementTypes.map((type) => checker.typeToString(type)).join(', ')}`,
          describeOwner(owner)
        )
      )
      continue
    }
    restoredMemberRequirements.push(...memberRequirements)
    for (const alias of aliases) boundElement.set(alias, element)
  }

  const inlineElements = new Map<ts.ArrayLiteralExpression, ts.Type>()
  const inlineRequirements: IntrinsicProtocolRequirement[] = []
  const arrayParameterElements = new Map<ts.ParameterDeclaration, ts.Type>()
  const arrayParameterRequirements: IntrinsicProtocolRequirement[] = []
  const traceRelayPublication = (parameter: ts.ParameterDeclaration, stage: string): void => {
    if (tracedArrayOwner !== undefined && ts.isIdentifier(parameter.name) && parameter.name.text === tracedArrayOwner)
      process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] relay-formal=${point(parameter)} ${stage}\n`)
  }
  const inlineStoredType = (value: ts.Expression): ts.Type | null => {
    const type =
      ts.isStringLiteralLike(value) && (value.flags & ts.NodeFlags.Synthesized) !== 0 ? checker.getStringType() : argumentType(value)
    return type && !isUnusableEvidence(type) && (type.flags & ts.TypeFlags.Unknown) === 0 ? type : null
  }
  const inferredInlineStringType = (value: ts.Expression, report?: (stage: string) => void): ts.Type | null => {
    const read = unwrapErasedExpression(value)
    if (!ts.isIdentifier(read) || readsStatedDynamicValue(parameters.statedTypeAt, read)) return null
    const formal = flow.targetOf(read)?.declaration
    if (
      !formal ||
      !ts.isParameter(formal) ||
      (formal.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      formal.type ||
      ts.getJSDocType(formal) ||
      ts.getJSDocParameterTags(formal).length
    )
      return null
    const actuals = privateDirectArgumentsOf(checker, flow, formal, read)
    if (!actuals?.length) {
      report?.(`private direct arguments unavailable for ${read.text}`)
      return null
    }
    // Use the completion receipt that admitted the reaching values, including
    // stock String calls. An opaque writer or absence still prevents a
    // String layout for the shared array.
    if (sourceValueSessionOf(checker, flow).stringCompletionAt(read)) return checker.getStringType()
    report?.(`normal String completion refused for ${read.text} across ${actuals.length} direct arguments`)
    return null
  }
  reportPhase('Array component layouts')
  if (ledger && unstatedFieldArrays.length > 0) {
    const source = sourceValueSessionOf(checker, flow)
    for (const literal of unstatedFieldArrays) {
      const proof = ledger.capture(() => {
        const family = closedArrayStorageFamilyOf(checker, flow, literal, 'single-allocation')
        if (family?.allocations.length !== 1 || family.allocations[0] !== literal || !family.values.length) return null
        arraySlotReporter(literal, 'inferred field storage')?.('begin')
        const roots = timeSourceQuery(literal, 'inferred field storage', () => source.arrayStoredValueOriginsOf(literal))
        if (!roots?.length) return null
        const types: ts.Type[] = []
        for (const value of roots) {
          if (ts.isVoidExpression(value)) {
            types.push(checker.getUndefinedType())
            continue
          }
          if (!ts.isExpression(value)) return null
          const type = inlineStoredType(value)
          if (!type) return null
          types.push(type)
        }
        return indexedStorageUnionOf(checker, types) ?? checkerUnionOf(checker, types)
      })
      if (proof.value === null) continue
      inlineElements.set(literal, proof.value)
      inlineRequirements.push(...proof.requirements)
    }
  }
  reportPhase('Array field layouts')
  if (ledger && unstatedInlineArrays.length > 0) {
    for (const literal of unstatedInlineArrays) {
      if (inlineElements.has(literal)) continue
      const report = inlineArrayReporter(literal)
      const denied = (reason: string, value?: ts.Expression): null => {
        if (report) report(value?.parent ? `${reason} ${value.getText().slice(0, 100)}` : reason)
        return null
      }
      // A native array carrier belongs to the entire alias family. Every
      // allocation that can reach its formals must receive the same layout.
      const proof = ledger.capture(() => {
        let usedSourceElements = false
        const storedType = (value: ts.Expression): ts.Type | null => {
          const known = inlineStoredType(value)
          if (known) return known
          const source = inferredInlineStringType(value, report)
          if (source) usedSourceElements = true
          return source
        }
        // Each literal element is a mandatory witness in the full family.
        // Reject an unusable witness before tracing the shared storage.
        for (const element of literal.elements) {
          if (!ts.isSpreadElement(element) && !ts.isOmittedExpression(element) && !storedType(element))
            return denied('unresolved inline element', element)
        }
        const family = closedArrayStorageFamilyOf(
          checker,
          flow,
          literal,
          'all',
          report &&
            ((reason, site) => {
              const file = site && (site.flags & ts.NodeFlags.Synthesized) === 0 ? site.getSourceFile() : undefined
              const location =
                file && site ? ` at ${file.fileName}:${file.getLineAndCharacterOfPosition(site.getStart(file)).line + 1}` : ''
              report(`${reason}${location}`)
            })
        )
        if (!family) return denied('storage family refused')
        report?.(
          `closed family allocations=${family.allocations.length} formals=${family.parameters.length} writers=${family.values.length}`
        )
        if (!family.values.length) return denied('complete family has no writers')
        if (!family.onlyUnstatedParameterCells) return denied('family requires a stated formal or non-formal cell')
        const allocations = family.allocations.filter(isUnstatedInlineArray)
        const types: ts.Type[] = []
        for (const value of family.values) {
          const type = storedType(value)
          if (!type) return denied('unresolved family element', value)
          types.push(type)
        }
        const element = joinOfWrites(checker, types) ?? disjointUnionTypeOf(checker, types)
        if (!element) return denied('element carriers disagree')
        let preservesIntrinsicStorage = true
        for (const allocation of family.allocations) {
          if (isUnstatedInlineArray(allocation)) continue
          if (!family.intrinsicAllocations.has(allocation)) return denied('unmodelled allocation', allocation)
          const type = checker.getTypeAtLocation(allocation)
          const stored = checker.isArrayType(type) ? checker.getIndexTypeOfType(type, ts.IndexKind.Number) : undefined
          if (!stored || !checker.isTypeAssignableTo(stored, element)) return denied('intrinsic result carrier does not fit')
          if (stored !== element) {
            report?.(`intrinsic element differs: ${checker.typeToString(stored)} versus ${checker.typeToString(element)}`)
            preservesIntrinsicStorage = false
          }
          // Rebuild a fresh intrinsic result at its first consumer if the
          // family's carrier differs from the operation's result carrier.
          if (
            stored !== element &&
            (!ts.isCallExpression(allocation.parent) || !allocation.parent.arguments.some((argument) => argument === allocation))
          )
            return denied('different intrinsic carrier has no direct consumer')
        }
        if (usedSourceElements && !preservesIntrinsicStorage) return denied('source element requires identical intrinsic storage')
        // A later census round can independently establish an element type
        // that this round had to read from source. Keep publishing the
        // formal layout when the same complete family and carriers fit.
        return { element, allocations, formals: preservesIntrinsicStorage ? family.parameters : [] }
      })
      if (!proof.value) continue
      report?.(`published ${checker.typeToString(proof.value.element)} for ${proof.value.formals.length} formals`)
      for (const allocation of proof.value.allocations) inlineElements.set(allocation, proof.value.element)
      inlineRequirements.push(...proof.requirements)
      for (const parameter of proof.value.formals) {
        arrayParameterElements.set(parameter, proof.value.element)
        traceRelayPublication(parameter, 'inline-family-element')
      }
    }
  }
  ledger?.replace('collection-inline-array-elements', inlineRequirements)

  ledger?.replace('collection-never-stored-arrays', neverStoredRequirements)
  ledger?.replace('collection-restored-member-arrays', restoredMemberRequirements)

  const assignmentElements = new Map<ts.ArrayLiteralExpression, ts.Type>()
  const arrayAllocationElement = (allocation: ts.ArrayLiteralExpression): ts.Type | null => {
    const owner = arrayNodeOwner.get(allocation)
    return (
      initializedArrayElements.get(allocation) ??
      assignmentElements.get(allocation) ??
      (owner ? boundElement.get(owner) : inlineElements.get(allocation)) ??
      null
    )
  }
  const publishCallbackRelay = (
    parameter: ts.ParameterDeclaration,
    element: ts.Type,
    absences: ReadonlySet<'null' | 'undefined'>,
    writers: readonly ts.ObjectLiteralExpression[] | undefined
  ): void => {
    arrayParameterElements.set(parameter, element)
    initializedArrayBindings.set(parameter, {
      element,
      absences: [...absences].map((absence) => (absence === 'null' ? checker.getNullType() : checker.getUndefinedType()))
    })
    if (writers) recordArrayWriters.set(parameter, writers)
  }
  if (ledger) {
    const candidates = new Set(inlineEmptyAssignmentArrays)
    const statesParameterType = (parameter: ts.ParameterDeclaration): boolean =>
      !!parameter.type || !!ts.getJSDocType(parameter) || ts.getJSDocParameterTags(parameter).length > 0
    for (const literal of candidates) {
      if (assignmentElements.has(literal)) continue
      const store = literal.parent
      const report = ts.isBinaryExpression(store) ? assignedArrayReporter(literal, store.left) : undefined
      const proof = ledger.capture(() => {
        // The call consumes the same allocation that the assignment stored.
        // Size the fresh array and all participating formals from one closed
        // write set, before any of them picks an incompatible element ABI.
        const family = closedArrayStorageFamilyOf(checker, flow, literal, 'all', report)
        if (!family) {
          report?.('storage family open')
          return null
        }
        report?.(
          `storage family parameters=${family.parameters.length} allocations=${family.allocations.length} writers=${family.values.length}`
        )
        if (!family.onlyParameterCells || !family.parameters.length) {
          report?.('storage family requires a non-parameter cell or has no formal')
          return null
        }
        if (family.allocations.some((allocation) => !ts.isArrayLiteralExpression(allocation) || !candidates.has(allocation))) {
          report?.('storage family has an allocation outside the nominated assignments')
          return null
        }
        const types: ts.Type[] = []
        for (const value of family.values) {
          const type = inlineStoredType(value)
          if (!type) {
            if (report) {
              const file = (value.flags & ts.NodeFlags.Synthesized) === 0 ? value.getSourceFile() : undefined
              const line = file?.getLineAndCharacterOfPosition(value.getStart(file)).line
              report(
                file && line !== undefined
                  ? `unresolved writer ${file.fileName}:${line + 1} ${value.getText(file).replace(/\s+/g, ' ').slice(0, 100)}`
                  : `unresolved writer ${ts.SyntaxKind[value.kind]}`
              )
            }
            return null
          }
          types.push(type)
        }
        let statedElement: ts.Type | undefined
        // A stated formal supplies the shared carrier only if every other
        // stated formal agrees and every observed write fits that element.
        for (const parameter of family.parameters.filter(statesParameterType)) {
          const present = checker.getNonNullableType(checker.getTypeAtLocation(parameter))
          const item = checker.isArrayType(present) ? checker.getIndexTypeOfType(present, ts.IndexKind.Number) : undefined
          if (
            !item ||
            isUnusableEvidence(item) ||
            (item.flags & (ts.TypeFlags.Unknown | ts.TypeFlags.TypeVariable | ts.TypeFlags.Conditional)) !== 0 ||
            (statedElement && statedElement !== item)
          ) {
            report?.('stated formal element is open or disagrees')
            return null
          }
          statedElement = item
        }
        if (statedElement && !types.every((type) => checker.isTypeAssignableTo(type, statedElement))) {
          report?.('writer is incompatible with the stated formal element')
          return null
        }
        const element =
          statedElement ??
          (types.length ? (joinOfWrites(checker, types) ?? disjointUnionTypeOf(checker, types)) : checker.getUndefinedType())
        report?.(element ? `selected element ${checker.typeToString(element)}` : 'writer element types do not join')
        return element && { family, element }
      })
      if (!proof.value) {
        report?.('no element published')
        continue
      }
      report?.(`publishing assignment element with ${proof.requirements.length} requirements`)
      const { family, element } = proof.value
      for (const allocation of family.allocations) if (ts.isArrayLiteralExpression(allocation)) assignmentElements.set(allocation, element)
      for (const parameter of family.parameters) {
        if (statesParameterType(parameter)) continue
        arrayParameterElements.set(parameter, element)
        traceRelayPublication(parameter, 'inline-assignment-family-element')
      }
      arrayParameterRequirements.push(...proof.requirements)
    }
  }
  for (const parameter of arrayRoots.keys()) {
    const watch = process.env.GEA_DEBUG_ARRAY_STORAGE_BINDING
    const traceRelay = watch && ts.isParameter(parameter) && ts.isIdentifier(parameter.name) && parameter.name.text === watch
    if (ts.isParameter(parameter) && arrayParameterElements.has(parameter)) {
      if (traceRelay) traceRelayPublication(parameter, `prepublished initialized=${initializedArrayBindings.has(parameter)}`)
      continue
    }
    if (
      !ledger ||
      !ts.isParameter(parameter) ||
      !ts.isIdentifier(parameter.name) ||
      parameter.type ||
      parameter.dotDotDotToken ||
      parameter.initializer ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length > 0
    )
      continue
    // Share the carrier of an open family only after proving that every
    // array reaching the formal is allocated in that same family. Only
    // inspect open families when a settled nullable formal still describes
    // that allocation as an empty array.
    const openElement = ownerArrayRefusal.get(parameter) === 'array:element-unresolved'
    const current = parameters.typeAt(parameter) ?? checker.getTypeAtLocation(parameter)
    const present = checker.getNonNullableType(current)
    if (openElement) {
      if (!current.isUnion() || !current.types.some((arm) => (arm.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0)) continue
      const item = checker.isArrayType(present) ? checker.getIndexTypeOfType(present, ts.IndexKind.Number) : undefined
      if (!item || (item.flags & (ts.TypeFlags.Never | ts.TypeFlags.Undefined)) === 0) continue
    }
    const element = boundElement.get(parameter) ?? (openElement ? checker.getAnyType() : null)
    if (!element) {
      if (traceRelay) process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] relay-formal=${point(parameter)} no-element\n`)
      continue
    }
    const root = rootOf(parameter)
    const name = parameter.name
    const traceFormal = name.text === process.env.GEA_DEBUG_ARRAY_STORAGE_BINDING
    const proof = ledger.capture(() => {
      // The forward alias graph nominates potentially shared placements.
      // An inferred formal can get its only array through another formal or
      // a closed callback. A literal in the nominated family justifies
      // opening the proof; the family must still close every actual below.
      const currentArms = present.isUnion() ? present.types : [present]
      if (!currentArms.some((arm) => checker.isArrayType(arm))) {
        const owners = arrayComponents.get(root)
        if (!owners || ![...owners].some((owner) => arraysByOwner.get(owner)?.length)) return null
      }
      const family = closedArrayStorageFamilyOf(checker, flow, name)
      if (traceFormal) {
        const foreign = family?.allocations.filter((allocation) => {
          if (!ts.isArrayLiteralExpression(allocation)) return true
          const owner = arrayNodeOwner.get(allocation)
          return owner === undefined || rootOf(owner) !== root
        })
        const incompatible = family?.values.filter((value) => {
          const type = argumentType(value)
          return type === null ? !openElement : !checker.isTypeAssignableTo(type, element)
        })
        process.stderr.write(
          `[ARRAY-STORAGE-ALTERNATIVES] formal=${point(parameter)} allocations=${family?.allocations.map(point).join(',') ?? 'open'} foreign=${foreign?.map(point).join(',') ?? ''} incompatible=${incompatible?.map(point).join(',') ?? ''}\n`
        )
      }
      if (!family?.allocations.length) return null
      const closed =
        family.allocations.every((allocation) => {
          if (!ts.isArrayLiteralExpression(allocation)) return false
          const owner = arrayNodeOwner.get(allocation)
          return owner !== undefined && rootOf(owner) === root
        }) &&
        family.values.every((value) => {
          const type = argumentType(value)
          return (
            (type === null ? openElement : checker.isTypeAssignableTo(type, element)) ||
            confirmedArrayWriterTypes(family, value)?.every((arm) => checker.isTypeAssignableTo(arm, element)) === true
          )
        })
      return closed ? family : null
    })
    if (traceRelay)
      process.stderr.write(
        `[ARRAY-STORAGE-ALTERNATIVES] relay-formal=${point(parameter)} checked=${proof.value !== null} open=${openElement}\n`
      )
    if (!proof.value) continue
    arrayParameterElements.set(parameter, element)
    arrayParameterRequirements.push(...proof.requirements)
    if (openElement) continue
    for (const [relay, absences] of proof.value.unchangedCallbackRelays) {
      const known = arrayParameterElements.get(relay)
      if (initializedArrayBindings.has(relay) || (known && known !== element && !isUnusableEvidence(known))) continue
      publishCallbackRelay(relay, element, absences, recordArrayWriters.get(parameter))
      traceRelayPublication(relay, 'shared-component-relay')
    }
  }
  if (ledger) {
    for (const parameter of arrayRoots.keys()) {
      if (!ts.isParameter(parameter) || !ts.isIdentifier(parameter.name) || initializedArrayBindings.has(parameter)) continue
      const name = parameter.name
      const owner = parameter.parent
      if (!ts.isFunctionDeclaration(owner) || !owner.body) continue
      // The forward component only nominates a relay. Check the actual
      // callback frame before asking for the full storage family.
      const reference = flow.referencesToDeclaration(parameter).find((use) => {
        const position = outermostErasureOf(use)
        const call = position.parent
        return (
          ts.isCallExpression(call) &&
          ts.isExpression(position) &&
          call.arguments.includes(position) &&
          ts.isIdentifier(call.expression) &&
          owner.parameters.some((formal) => formal === flow.targetOf(call.expression)?.declaration)
        )
      })
      if (!reference) continue
      const proof = ledger.capture(() => {
        const position = outermostErasureOf(reference)
        const call = position.parent
        if (
          !ts.isCallExpression(call) ||
          !ts.isExpression(position) ||
          !pairedCallbackArgumentTargetsOf(checker, flow, call, position)?.length
        )
          return null
        const family = closedArrayStorageFamilyOf(checker, flow, name)
        const absences = family?.unchangedCallbackRelays.get(parameter)
        if (!family || !absences || !family.allocations.length) return null
        let element: ts.Type | undefined
        let writers: readonly ts.ObjectLiteralExpression[] | undefined
        for (const allocation of family.allocations) {
          if (!ts.isArrayLiteralExpression(allocation)) return null
          const allocationOwner = arrayNodeOwner.get(allocation)
          const selected = arrayAllocationElement(allocation)
          if (!selected || isUnusableEvidence(selected) || (selected.flags & ts.TypeFlags.Unknown) !== 0) return null
          const projected = allocationOwner ? recordArrayWriters.get(allocationOwner) : undefined
          if (
            element &&
            (selected !== element ||
              (projected?.length ?? 0) !== (writers?.length ?? 0) ||
              projected?.some((writer, index) => writer !== writers?.[index]))
          )
            return null
          element = selected
          writers = projected
        }
        if (!element) return null
        const carrier = element
        const known = arrayParameterElements.get(parameter)
        if (known && known !== carrier && !isUnusableEvidence(known)) return null
        if (
          !family.values.every((value) => {
            const type = argumentType(value)
            return (
              (!!type &&
                !isUnusableEvidence(type) &&
                (type.flags & ts.TypeFlags.Unknown) === 0 &&
                checker.isTypeAssignableTo(type, carrier)) ||
              confirmedArrayWriterTypes(family, value)?.every((arm) => checker.isTypeAssignableTo(arm, carrier)) === true
            )
          })
        )
          return null
        return { element: carrier, writers, absences }
      })
      if (!proof.value) continue
      const { element, writers, absences } = proof.value
      publishCallbackRelay(parameter, element, absences, writers)
      traceRelayPublication(parameter, 'settled-allocation-relay')
      arrayParameterRequirements.push(...proof.requirements)
    }
  }
  ledger?.replace('collection-array-parameters', arrayParameterRequirements)

  reportPhase('inline Array layouts and formal relays')
  const arrayReadTypes = new Map<ts.ElementAccessExpression, ts.Type>()
  const arrayReadRequirements: IntrinsicProtocolRequirement[] = []
  if (ledger) {
    for (const [literal, owner] of arrayNodeOwner) {
      const element = boundElement.get(owner)
      if (!element || (literal.flags & ts.NodeFlags.JavaScriptFile) === 0) continue
      const positions = stridedArrayOf(flow, literal)
      for (const read of positions?.reads ?? []) {
        if (readsStatedDynamicValue(parameters.statedTypeAt, read)) continue
        const proof = ledger.capture(() => computedSourceReadTypeOf(checker, flow, read, element))
        if (!proof.value) continue
        arrayReadTypes.set(read, proof.value)
        arrayReadRequirements.push(...proof.requirements)
      }
    }
    ledger.replace('collection-array-index-reads', arrayReadRequirements)
  }

  for (const [node, owner] of arrayNodeOwner) {
    const reason = ownerArrayRefusal.get(owner)
    if (reason) arrayNodeRefusal.set(node, reason)
  }

  // --- Parameters every map argument agrees for ------------------------
  //
  // A parameter a bound map is passed into is an alias of it, and its writes
  // are already that map's evidence -- but the parameter's own cell still
  // carried the checker's `Map<any, any>`, so a `serialize(object:
  // OpenRecord)` took a caller's typed `Map<string, OpenRecord | string>` as
  // a box and unboxed it as a map of boxes. Following the call graph states the
  // parameter's map arm exactly: when EVERY map argument any caller hands it
  // is a collection this census bound, and they all bound the same K and V,
  // the arm is that map and nothing else. One unbound or disagreeing map
  // argument leaves the checker's answer: the arm is then genuinely two
  // storages, and no single native map holds both.
  const parameterArguments = new Map<ts.Node, CollectionTypeArguments>()
  const argumentsOfOwner = (owner: ts.Node): CollectionTypeArguments | null => {
    const key = boundKey.get(owner)
    const value = boundValue.get(owner)
    if (key !== undefined && value !== undefined) return { key, value, valueEvidence: [] }
    return parameterArguments.get(owner) ?? null
  }
  const mapArgumentsIntoParameter = (parameter: ts.ParameterDeclaration): CollectionTypeArguments | null => {
    let agreed: CollectionTypeArguments | null = null
    for (const write of flow.writesToDeclaration(parameter)) {
      if (write.slot !== 'whole') continue
      if (write.edge !== 'call-argument') return null
      const argument = write.value
      if (!argument) return null
      const passed = checker.getTypeAtLocation(argument)
      if ((passed.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) continue
      const members = passed.isUnion() ? passed.types : [passed]
      if (!members.some((member) => isStandardInterfaceType(checker, argument, 'Map', member))) continue
      let unwrapped: ts.Expression = argument
      while (ts.isParenthesizedExpression(unwrapped)) unwrapped = unwrapped.expression
      const owner = receiverOwnerOfChain(unwrapped) ?? ownerDeclOfExpr(unwrapped)
      const bound = owner ? argumentsOfOwner(owner) : null
      if (!bound || bound.key === null || bound.value === null) return null
      if (agreed !== null && (agreed.key !== bound.key || agreed.value !== bound.value)) return null
      agreed = bound
    }
    return agreed
  }
  const parameterCandidates = new Set<ts.ParameterDeclaration>()
  for (const [owner, entry] of byOwner) {
    if (entry.family !== 'map' || !boundKey.has(owner) || !boundValue.has(owner)) continue
    for (const alias of aliasClosureOf(owner)) if (ts.isParameter(alias)) parameterCandidates.add(alias)
  }
  // A parameter forwarded into another parameter is answered once its own
  // callers are; the candidate set is finite, so this settles.
  for (let changed = true; changed;) {
    changed = false
    for (const parameter of parameterCandidates) {
      if (parameterArguments.has(parameter)) continue
      const bound = mapArgumentsIntoParameter(parameter)
      if (bound === null) continue
      parameterArguments.set(parameter, bound)
      changed = true
    }
  }

  /**
   * One owner's answer, or `null` when this census learned nothing about it.
   *
   * Shared by all three accessors so they cannot drift: an owner whose KEY was
   * refused but whose VALUE resolved is still an answer, and it was three
   * separate `if (!key) return null`s that made it look like nothing.
   */
  const boundArgumentsFor = (owner: ts.Node): CollectionTypeArguments | null => {
    const key = boundKey.get(owner) ?? null
    const value = boundValue.get(owner) ?? null
    const valueEvidence = unresolvedValueArgs.get(owner) ?? []
    if (key === null && value === null && valueEvidence.length === 0) return null
    return { key, value, valueEvidence }
  }
  const nativeSidecarArgumentsFor = (owner: ts.PropertyAccessExpression | undefined): CollectionTypeArguments | null => {
    const key = owner && nativeSidecarSetElements.get(owner)
    return key ? { key, value: null, valueEvidence: [] } : null
  }

  return {
    typeArgumentsAt: (node) => {
      const sidecar = nativeSidecarArgumentsFor(nativeSidecarAllocationOwners.get(node))
      if (sidecar) return sidecar
      const owner = nodeOwner.get(node)
      if (!owner) return null
      return boundArgumentsFor(owner)
    },
    stockSetCallbackKeyAt: (node) => {
      const owner = nodeOwner.get(node)
      return owner ? (boundKey.get(owner) ?? null) : null
    },
    ...(deferNativeSidecarSets && { completeNativeSidecarSets }),
    get boundCount() {
      return boundKey.size + nativeSidecarSetElements.size
    },
    refusals: censusRefusals,
    refusalOf: (node) => {
      const direct = nodeRefusal.get(node)
      if (direct) return direct
      const owner = nodeOwner.get(node)
      return owner ? (ownerRefusal.get(owner) ?? null) : null
    },
    arrayElementAt: arrayAllocationElement,
    initializedArrayStorageForBinding: (declaration) => initializedArrayBindings.get(declaration) ?? null,
    arrayReadTypeAt: (node) => arrayReadTypes.get(node) ?? null,
    arrayRefusalOf: (node) => arrayNodeRefusal.get(node) ?? null,
    arrayHoldsUnjoinedWrites: (node) => {
      const reason = arrayNodeRefusal.get(node)
      return reason === 'array:element-unresolved' || reason === 'array:elements-disagree'
    },
    arrayElementForRead: (expression) => {
      const owner = ownerDeclOfExpr(expression)
      return owner ? (initializedArrayBindings.get(owner)?.element ?? boundElement.get(owner) ?? null) : null
    },
    arrayElementForOwner: (declaration) => initializedArrayBindings.get(declaration)?.element ?? boundElement.get(declaration) ?? null,
    arrayParameterElementAt: (node) => {
      const owner = ts.isParameter(node) ? node : ownerDeclOfExpr(node)
      return owner && ts.isParameter(owner) ? (arrayParameterElements.get(owner) ?? null) : null
    },
    recordArrayWritersAt: (node) => {
      if (recordArrayWriters.size === 0) return null
      const owner = ts.isArrayLiteralExpression(node)
        ? arrayNodeOwner.get(node)
        : ts.isVariableDeclaration(node) || ts.isParameter(node)
          ? node
          : ts.isIdentifier(node)
            ? ownerDeclOfExpr(node)
            : null
      if (!owner) return null
      if (ts.isParameter(owner) && !arrayParameterElements.has(owner)) {
        if (recordArrayWriters.has(owner) && ts.isIdentifier(owner.name) && owner.name.text === process.env.GEA_DEBUG_ARRAY_STORAGE_BINDING)
          process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] formal=${owner.name.text} has-writers=true has-element=false\n`)
        return null
      }
      return recordArrayWriters.get(owner) ?? null
    },
    arrayRefusalForOwner: (declaration) => ownerArrayRefusal.get(declaration) ?? null,
    arrayRefusalForRead: (expression) => {
      const owner = ownerDeclOfExpr(expression)
      return owner ? (ownerArrayRefusal.get(owner) ?? null) : null
    },
    typeArgumentsForOwner: (declaration) => {
      if (ts.isPropertyAccessExpression(declaration)) {
        const sidecar = nativeSidecarArgumentsFor(declaration)
        if (sidecar) return sidecar
      }
      return boundArgumentsFor(declaration) ?? parameterArguments.get(declaration) ?? null
    },
    nativeSidecarSetOwnerOf: (access) => nativeSidecarCollectionOwners.get(access) ?? null,
    typeArgumentsForRead: (expression) => {
      if (ts.isPropertyAccessExpression(expression)) {
        const sidecar = nativeSidecarArgumentsFor(nativeSidecarCollectionOwners.get(expression))
        if (sidecar) return sidecar
      }
      const owner = ownerDeclOfExpr(expression)
      if (!owner) return null
      return boundArgumentsFor(owner) ?? parameterArguments.get(owner) ?? null
    }
  }
}
