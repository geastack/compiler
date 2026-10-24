import { isRealCallableDeclaration, isModuleExportedDeclaration, isTypePositionReference, runtimeParametersOf } from './flow/targets.js'
import { inProgramImportReferencesOf } from './flow/export-importers.js'
import ts from '#typescript'
import { isStrictContext } from './producers/shared.js'
import { stockLiteralStringSplitOf } from './stock-array-operation.js'
import { checkerUnionOf } from '../checker-union.js'
import {
  sourceNativeOrdinaryResultPropertyKnown,
  sourceNativeCallbackRegistrationKnown,
  sourceNativeOwningSingletonResultPropertyKnown,
  sourceNativeResultPropertyKnown
} from '../host-declaration-provenance.js'
import { implicitArgumentsSlotOf } from './implicit-arguments.js'
import { constructsOnlyThroughOpenSlots } from './open-construct-slot.js'
import {
  implicitArgumentsReadTypeAt,
  inferImplicitArgumentsTuple,
  type ImplicitArgumentsInference,
  type ImplicitArgumentsTuple
} from './implicit-arguments-tuple.js'
import { censusArgumentsObjects, type ArgumentsObjectCensus } from './arguments-objects.js'
import { censusRefusal, type CensusRefusal } from './census-refusal.js'
import type { ExplicitThisCallFrame, FlowInvocationOperands, ValueFlowIndex } from './flow/model.js'
import { classFamilyMemberReadTypeOf } from './flow/class-family-member-read.js'
import { exactSourceConstructionOf, exactSourceNominalValueTypeOf } from './flow/member-call-forwarding.js'
import {
  dominatingBindingValueOf,
  functionLocalBindingWritesAreComplete,
  localBranchOverwriteBefore,
  sequencedBindingValueOf,
  sourceNumericLoopIndex
} from './flow/value-provenance.js'
import { sourceValueCannotBeNominalInstance, sourceValueSessionOf } from './flow/source-value-session.js'
import { sourceGlobalCallableBindingIsClosed } from './flow/source-global-binding.js'
import { sourceExecutionGuardsOf } from './flow/private-initial-condition.js'
import {
  commonJsDirectArgumentsOf,
  commonJsDirectCallSitesOf,
  privateDirectArgumentSourcesOf,
  privateDirectArgumentsOf,
  sealedDirectCallSitesOf
} from './property-key-domain.js'
import { assertsJsDocType, assertsType, outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { interfaceFlowImplementorsOf } from '../interface-implementors.js'
import { omissionStatedTypeOf, statedParameterWithOmission } from './omitted-stated-parameter.js'
import { implementationOfOverload, indexValueFlow } from './flow/value-flow.js'
import { closedArrayCalleeAuthorityOf, closedArrayLengthComparisonIsFalse, hasClosedMemberCallableUses } from './flow/callable-reach.js'
import type { CallableArrayOriginAuthority } from './flow/callable-array-origins.js'
import {
  deferredIntrinsicProtocolLedgerOf,
  type DeferredIntrinsicProtocolLedger,
  type IntrinsicProtocolRequirement,
  captureAnswer
} from './deferred-intrinsic-protocols.js'
import {
  callbackContractParameterType,
  inlineJsxCallbackParameterType,
  callbackParameterContractsFor,
  type CallbackParameterContract
} from './callback-parameter-contracts.js'
import {
  declaredClosedTupleRestElementsOf,
  impliedPatternElementOfArms,
  impliedPatternPositionPresentEverywhere
} from './parameter-slot.js'
import { iteratorYieldTypesOf } from './producers/iteration-yield.js'
import { flowsIntoUndefinedHome, holdsUndefined } from './producers/nullish.js'
import {
  type AliasEvidence,
  annotationStatesNothing,
  exactEmptyObjectLiteralType,
  isNullishType,
  containsUnstatedPosition,
  derivedExpressionType,
  indexAliasEvidence,
  indexedTypeOf,
  explicitThisCallReturnType,
  overloadInvariantReturnTypeAt,
  arrayFromCopyTypeAt,
  arrayTypeWithElement,
  indexNamedCallables,
  isStandardInterfaceType,
  isBindingOnlyReference,
  isCalleeOf,
  isTrackedCallable,
  isUnusableEvidence as statesNoStorage,
  carriesNoEvidence,
  disjointUnionMembersOf,
  disjointUnionTypeOf,
  joinOfWrites,
  jsDocTypeStatesNothing,
  literalMemberNameOf,
  narrowsOnlyUnstatedPositions,
  isStructuralConstructorType,
  narrowsStructuralConstructorToClasses,
  narrowsArrayBufferViewToViews,
  statesAnArrayBufferView,
  isLibArrayBufferViewType,
  withoutUndefinedMember,
  memberTypeOf,
  objectAssignTargetType,
  nameOfCallable,
  synthesizedUnionArmsAt,
  readsWholeSynthesizedCell,
  widestOf,
  impliedPatternElementRootOf,
  impliedPatternParameterOf,
  isStandardGlobalValue
} from './derived-expression-type.js'
import { readsStatedDynamicValue } from './stated-dynamic-value.js'
import { isUnreducedTypeForm } from './unreduced-type-form.js'
import { noHostProvidedNames, valueSymbolAt } from './unresolvable-names.js'
import { isHomelessRecordArm, recordArmUnionStatementOf, recordHomeArmsAtRead } from './record-home-arms.js'
import { classInstanceArmsPassed, concreteMethodReceiverFieldOf, plainRecordStatementOf } from './class-instance-record-statement.js'
import { overrideFieldArmsOf, overrideRecordStatementOf } from './override-field-arms.js'
import type { SpecializationCensus } from './specialization.js'
import { forEachReachableStatement, type ProgramReachability } from './reachability.js'
import { KeySet, NullableMemo } from './nullable-memo.js'
import { createListTableSharing, createTableSharing } from './round-tables.js'

/**
 * Whether a frame is a static class member. Only a method, an accessor or a
 * property can be: those are tested first, so the modifier flags are asked of
 * a member alone -- asked of any function-like frame, a native build converts
 * it to a `Declaration` union that holds no function expression.
 */
const isStaticClassMember = (node: ts.Node): boolean =>
  (ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isPropertyDeclaration(node)) &&
  (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Static) !== 0

/**
 * The type a parameter the program never annotated is actually called with.
 *
 * An unannotated parameter in a JavaScript file is typed `any` by the checker.
 * That answer describes where TypeScript looked, not what the program says:
 * TypeScript infers a parameter's type from its annotation and from nothing
 * else, and never from the arguments a call passes it. A factory `function
 * Textures( gl, extensions, state, ... )` called exactly once in a program,
 * from `Renderer`, with seven arguments whose types are all known -- the
 * types exist, they are simply not written down anywhere the checker consults.
 *
 * This is the same shape of question `structural-layout-type.ts` already
 * answers for an evolving array, one level up: the checker HAS the answer, and
 * this asks it at the location where the checker has one. It is emphatically
 * not the compiler inventing a type. Every type this module produces came out
 * of the checker -- either as an argument's own type at a call site, or as the
 * checker's answer about a member of one. What the module contributes is the
 * connection between the two, which is the part TypeScript does not make.
 *
 * ## Why this is not the boxed carrier's business
 *
 * `representation/model.ts` admits the dynamic carrier for exactly four
 * reasons, one of which is "the program itself declared `any`/`unknown` and
 * never narrowed it". A parameter with no annotation declared NOTHING. Filing
 * it under that reason reads the absence of a statement as a statement, which
 * is how a few hundred unannotated parameters in an untyped JavaScript library
 * came to cascade tens of thousands of boxed carriers through a program whose
 * types are all knowable.
 *
 * A parameter the program DID annotate `: any` is untouched here, and must be:
 * that one is a statement, and honoring it is the rule working.
 *
 * ## What it refuses
 *
 * Every refusal below leaves the parameter exactly as it is today -- `any`,
 * boxed -- because a wrong type is far worse than a boxed one:
 *
 * - a function whose name escapes to any position other than the callee of a
 *   call this census resolved back to it. A function held as a value can be
 *   called from somewhere this enumeration cannot see, and a parameter bound
 *   from a partial view of its callers is bound from a guess.
 * - a parameter assigned anywhere in its own body. Its value is then not the
 *   argument's, and the argument's type is not its type.
 * - call sites that disagree. Agreement is never tested by spelling. Two sites
 *   passing the same interned checker type describe one value shape; sites
 *   passing different types agree only when one of those types provably holds
 *   all the others, which the checker itself decides. Anything else is refused
 *   rather than merged into a union nobody wrote -- see `widestOf`.
 * - a rest parameter, a destructured parameter, and any argument whose own type
 *   is still `any` -- propagating `any` is what this exists to stop.
 */
/**
 * How many `statedTypeAt` calls up the stack are a later round asking its
 * `upstream` for an inherited answer. Each round's published view memoizes
 * its answers, and a later round's question used to land in every earlier
 * round's memo on its way down the chain: on a 48K-line app the three rounds
 * alive at the end held three equal maps of ~7 MB. The asking round memoizes
 * the answer itself, so an earlier round keeps only what it was asked
 * directly. A memo is a cache of a settled answer, so where it is kept changes
 * no answer.
 */
const inheritedStatedLookups = { depth: 0 }

export interface ParameterBindingCensus {
  /** Settled native receiver storage owned by a closed private relay. */
  readonly nativeTraversalRelayParameterAt?: (parameter: ts.ParameterDeclaration) => ts.Type | null
  /** A settled source caller omits this parameter and the body has no default. */
  readonly omissionWritesUndefinedAt?: (parameter: ts.ParameterDeclaration) => boolean
  /** Known executable destinations, including aliases and overrides. Positive evidence, not a proof that no opaque target exists. */
  readonly callTargetsAt?: (call: ts.CallExpression | ts.NewExpression) => readonly ts.SignatureDeclaration[] | null
  /** The settled static call attribution, before alias/override argument fan-out. This is not an effect or escape proof. */
  readonly callDeclarationAt?: (call: ts.CallExpression | ts.NewExpression) => ts.SignatureDeclaration | ts.JSDocSignature | null
  /**
   * A `.call`/`.apply` reading proven sound for a call whose receiver's
   * checker type gave `unwrapExplicitThisCall` nothing to unwrap statically --
   * feeds `indexValueFlow`'s `censusExplicitThisAt` so the NEXT round's whole
   * flow index (not just this census's own target attribution) is built from
   * the corrected operand frame. `null` is the normal case: most `.call`/
   * `.apply` sites resolve statically and never reach this proof at all.
   */
  readonly explicitThisAt?: (call: ts.CallExpression) => ExplicitThisCallFrame | null
  /** The complete read-only arguments frame, per position, owned by a source signature. */
  readonly implicitArgumentsTupleAt?: (owner: ts.Node) => ImplicitArgumentsTuple | null
  /**
   * The type this node holds once unannotated parameters carry what their
   * callers pass, or `null` when nothing here improves on the checker's answer.
   *
   * `null` is the normal case and the safe one: it means "the checker's answer
   * stands", so a program with no unannotated parameters is untouched.
   */
  readonly typeAt: (node: ts.Node) => ts.Type | null
  /** The source-proved native values of a named Get, independent of its receiver's lifetime type. */
  readonly guardedNativeFieldTypeAt?: (access: ts.PropertyAccessExpression) => ts.Type | null
  /** Single non-generic class proven by all stores to a structural contract. */
  readonly interfaceClassByContract?: ReadonlyMap<ts.Symbol, ts.Type>
  /** Source truth used to exclude a store when determining a parameter carrier. */
  readonly guardedParameterStoreTruthAt?: (expression: ts.Expression) => boolean | null
  /**
   * What an ARRAY-PATTERN element READS out of its source before its default
   * runs -- `T | undefined` off an array, the position's own type off a
   * tuple -- as against `typeAt(element)`, the type the NAME is bound to
   * once the default has resolved the absence. The destructuring producer
   * types the extraction step with this and the binding with the other; see
   * `producers/destructuring.ts`'s `extractedArrayTypeOf`.
   */
  readonly patternReadTypeAt?: (element: ts.BindingElement) => ts.Type | null
  /** A construction proof that is intentionally stronger than a usable checker answer. */
  readonly preferredTypeAt?: (node: ts.Node) => ts.Type | null
  /**
   * The narrowing a STATED parameter's annotation left room for -- see
   * `statedUpperBound` and `narrowsOnlyUnstatedPositions`. `null` everywhere
   * else, which is every node in a program whose annotations constrain every
   * position they mention.
   *
   * Separate from `typeAt` because the two are read by different authorities
   * under different guards. `typeAt` is consulted only where the checker had
   * NOTHING (`structural-layout-type.ts`'s `any`/vacuous guard), which is the
   * right rule for a parameter that stated no type and the wrong one here:
   * the checker has a perfectly good answer for `matchResult: Result<[unknown,
   * Route]>` and it is the answer that has to be overridden. Answered
   * for the declaration AND for every identifier that reads it, because a
   * parameter and its reads are one storage cell, and a cell whose slot
   * narrowed while its reads did not is the two-authority split this exists
   * to avoid (measured directly: 3 lowering blockers reading "parameter 0 is
   * bound as X but the ABI declares Y").
   */
  readonly statedTypeAt: (node: ts.Node) => ts.Type | null
  readonly ownedConstructorFieldArmsAt?: (declaration: ts.Node) => readonly ts.Type[] | null
  readonly monomorphicNativeConstructorFields?: ReadonlyMap<string, ReadonlyMap<ts.Node, ts.Type>>
  /**
   * What a STATED parameter of a generic body holds in ONE COPY of that body,
   * where the declaration-wide answer (`typeAt`/`statedTypeAt`) refused because
   * the copies' callers disagree with each other while each copy's own callers
   * agree. Answered for the parameter declaration (its slot, absence included)
   * and for every identifier that reads it (the body's binding), `null` for
   * anything else or for a copy this census did not bind.
   *
   * `ordinalOf` names the copy asking: which ordinal of a generic owner the
   * asking view is inside, or `null` for none. A census answer keyed on the
   * node alone cannot say this -- the node is shared by every copy -- which is
   * why this is not folded into `statedTypeAt`. `parameterCensusForCopy` is the
   * one reader: it scopes the whole census to a copy for the structural mapper
   * of that copy, so the ABI slot (`structural-parts.ts`'s `parameterOf`) and
   * every body read of the parameter ask the same question and get the same
   * answer.
   */
  readonly copyTypeAt?: (node: ts.Node, ordinalOf: (owner: ts.Declaration) => number | null) => ts.Type | null
  /**
   * The member list for a SYNTHESIZED disjoint-union carrier at this node, or
   * `null` wherever `typeAt` already answers or no union applies. Answers
   * what `typeAt` structurally cannot: `ts.TypeChecker.getUnionType` is not
   * public, so `derived-expression-type.ts`'s `disjointUnionMembersOf` hands
   * back the member list for `structural.ts` to `table.intern` directly.
   */
  readonly unionArmsAt: (node: ts.Node) => readonly ts.Type[] | null
  /**
   * The argument EXPRESSIONS whose types `typeAt`/`unionArmsAt` folded for a
   * parameter. The census speaks in checker types, and a checker type is not
   * always the whole answer: `Date.prototype` types as a Date instance while
   * the structural layer carries it as the prototype object itself
   * (`prototypeObjectTypeAt`). Exposing the nodes lets that layer re-ask its
   * own question of what was passed instead of trusting the checker's image.
   */
  readonly argumentsAt?: (parameter: ts.ParameterDeclaration) => readonly ts.Expression[] | null
  /**
   * The array ELEMENT an UNANNOTATED rest parameter is called with, joined
   * across every reachable call site's variable-width TAIL -- `null` when
   * there is no such join (no call sites, an unresolved or spread argument
   * anywhere in the tail, or a genuine disagreement `joinOfWrites` cannot
   * settle). `structural-parts.ts`'s `parameterOf` (the ABI's rest slot) and
   * `structural.ts`'s `rest-parameter-array-element` rule (every body-side
   * reference to the same parameter) both read this, so the signature and
   * the body it wraps publish the identical element and can never disagree
   * about it -- see `parameter-slot.ts`'s `restParameterArrayTypeOf` header
   * for why that agreement is the whole point.
   *
   * Deliberately its own field rather than a `typeAt`/`unionArmsAt` answer:
   * both of those publish the WHOLE value a node holds, unwrapped, and a
   * rest parameter's element is not that -- it still needs wrapping in the
   * `array` shape the language always constructs it as, exactly as
   * `restParameterArrayTypeOf`'s own already-widened element does.
   */
  readonly restElementTypeAt?: (parameter: ts.ParameterDeclaration) => ts.Type | null
  /** How many parameters this census bound, for measurement. */
  readonly boundCount: number
  /**
   * Why each parameter this census could not bind was refused, one entry per
   * refused parameter, carrying that parameter as `owner`.
   *
   * A refusal here is not a defect -- every one of them leaves the checker's
   * answer standing, which is the behaviour before this module existed. It
   * used to be a `ReadonlyMap<string, number>`, a count per prose reason with
   * no owner: a count says a cell went untyped but not WHICH cell, so nothing
   * downstream could act on one. `censusRefusalCounts` derives the old shape
   * for a caller that only ever wanted the tally.
   */
  readonly refusals: readonly CensusRefusal[]
  /** Why this particular parameter was not bound, for attributing one declaration rather than a total. */
  readonly refusalOf: (parameter: ts.ParameterDeclaration) => string | null
  /** Every refused parameter with its reason, one per line -- `GEA_BINDING_DEBUG` only. */
  readonly debugReport?: () => string
}

/** A census that binds nothing, for callers that state no program. */
export const emptyParameterBindingCensus: ParameterBindingCensus = {
  typeAt: () => null,
  statedTypeAt: () => null,
  unionArmsAt: () => null,
  boundCount: 0,
  refusals: [],
  refusalOf: () => null
}

const isAnyType = (type: ts.Type): boolean => (type.flags & ts.TypeFlags.Any) !== 0

/** A stable empty set, so alias attribution can return "nothing" without allocating one each time. */
const EMPTY_DECLARATIONS: ReadonlySet<ts.SignatureDeclaration> = new Set()

/**
 * Whether a type is bare `Function` -- a type with NO calling convention at
 * all. TypeScript's checker lets any callable be assigned to `Function` as an
 * error-tolerance rule, but the type itself declares zero call signatures and
 * zero construct signatures, so it says nothing about arity or return either.
 * Signature count is the real question and is checked first; the symbol name
 * is a second, narrower gate so a user type that happens to declare no
 * signatures of its own (an empty interface, `Record<string, never>`) is not
 * swept in beside it -- only the library's own `Function` is.
 */
const isBareFunctionType = (type: ts.Type): boolean => {
  if (type.getCallSignatures().length > 0) return false
  if (type.getConstructSignatures().length > 0) return false
  return type.getSymbol()?.getName() === 'Function'
}

/**
 * Whether a type says nothing about STORAGE, and so is not evidence.
 *
 * Four of the checker's answers are not carriers, and a census that admits
 * them binds a parameter to a fact about something other than the value it
 * holds:
 *
 * - `any` is the absence this module exists to fill, and propagating it is what
 *   it exists to stop.
 * - `void` is a statement about a RESULT nobody may read. It and `undefined`
 *   are one runtime value and two facts, so a call passing the result of a void
 *   function binds `void` into a cell whose ABI correctly says `undefined` --
 *   measured, as an ABI disagreement.
 * - `never` is REACHABILITY, not storage. `const v = [];` before any write is
 *   `never[]`, so `v[ i ][ k + 1 ]` reads `never` -- and `pushVertex( v[ i ][ k
 *   + 1 ] )` is a call that plainly does happen. Binding its parameter to
 *   "no value ever arrives" describes the empty literal, not the argument.
 * - bare `Function` is `isUnannotated`'s own exception admitted as a
 *   CANDIDATE, and it must stay non-evidence everywhere else in this module
 *   for the same reason: `Node.traverse( callback ) { callback( this );
 *   children[i].traverse( callback ); }` passes `callback` to a recursive
 *   call of `traverse` itself, and if the declared `Function` type were
 *   usable evidence, `known()` would read it straight off the checker at that
 *   self-reference (before this round's own binding exists) and hand it to
 *   `agreedArgumentType` as one of the call sites' passed types. Bare
 *   `Function` is assignable-to by nearly every real function type, so
 *   `widestOf` would then pick it as the "widest" answer over every genuine
 *   callback type the OTHER call sites pass -- collapsing a real function
 *   value back down to the one type that carries no calling convention,
 *   silently. Measured: admitting it produced exactly that, surfacing as a
 *   `native-record-ref` binding a `function-value-dispatch` ABI disagreed
 *   with. Excluding it here instead means a self-reference like this one is
 *   refused (`argument-states-no-storage`) rather than answered wrong, and
 *   the parameter binds only once every OTHER call site's real evidence
 *   agrees.
 *
 * Refused rather than rewritten: every type this module produces comes out of
 * the checker, and substituting `undefined` for a `void` here would be the
 * compiler stating a type instead of reading one. A parameter whose only
 * evidence is one of these keeps the checker's own answer, which is the
 * behaviour before this module existed.
 */
const isUnusableEvidence = (type: ts.Type): boolean => statesNoStorage(type) || isBareFunctionType(type) || isGenericCallableType(type)

/**
 * Whether a type is a GENERIC callable -- `typeof emit` for `function emit<T
 * extends Node>(node: T)`, passed uninstantiated to a parameter typed by a
 * generic function type (`emitNodeList(emit, ...)` over `EmitFunction`).
 *
 * Not evidence for the same reason `Function` is not: the spelling says which
 * function, not which frame. The frame the cell holds is the copy the
 * specialization census mints for that very reference (`fromValueUse`), over
 * the instantiation the PARAMETER's own type has in this program -- and the
 * declared parameter type resolves to exactly that, while this argument type
 * resolved in the callee's copy would read the function's own `T` with
 * nothing binding it. Measured: `emitFn(child)` refused
 * `function-value-dispatch((record(Node)) -> void) ->
 * function-value-dispatch((native-record-ref(Stmt)) -> void)`, the cell
 * typed from the argument and the read from the declaration.
 */
const isGenericCallableType = (type: ts.Type): boolean =>
  [...type.getCallSignatures(), ...type.getConstructSignatures()].some((signature) => (signature.getTypeParameters()?.length ?? 0) > 0)

/**
 * Whether this parameter is one the program never typed -- for the one
 * question this census answers: what can a callable value here be called
 * with.
 *
 * A type annotation, a JSDoc `@param`/`@type` tag, and a default initializer
 * are all the program stating the type; only the total absence of all three
 * (or a bare `Function` annotation, immediately below) leaves the checker
 * with nothing to read. The `any` test comes last and is what makes this
 * honest for a parameter TypeScript typed contextually -- a callback's
 * parameter in `arr.map(x => x)` has no annotation and is not `any`, and
 * rebinding it from a call site would overwrite a real inference.
 *
 * Bare `Function` -- `@param {Function} callback`, or `: Function` -- is the
 * one exception to "an annotation settles it". Calling a `Function`-typed
 * value is permitted only by the checker's own error tolerance; the type
 * declares no call signature and no construct signature, so for THIS
 * question -- what does a call here actually pass -- it is exactly as
 * uninformative as no annotation at all. A `Node.traverse`'s `callback`
 * parameter declared this way and the body calls `callback( this )`: one
 * argument, where the annotation states none, is the case. A type that DOES declare a call
 * signature -- `(x: T) => U`, a JSDoc `@callback` typedef -- is real evidence
 * and keeps stopping the census exactly as before; only the signature-free
 * case is let through.
 *
 * A real annotation that RESOLVES TO A NON-STATEMENT -- `options: {}`, `x:
 * object`, `v: Object` -- is the second exception, and it is the JSDoc rule
 * three lines of this function already apply, asked of the other spelling.
 * `jsDocTypeStatesNothing` stopped a vague `@param {Object}` tag from
 * outranking the census; a parameter written `: object` in TypeScript states
 * exactly as little, and there is no reason the census should defer to one
 * spelling of "nothing" and not the other. See `annotationStatesNothing`
 * (`derived-expression-type.js`) for what is deliberately NOT in it --
 * `unknown`, a named empty type, an explicit `: any`.
 */
/**
 * JavaScript does not check arity: a call that leaves a trailing formal out
 * binds it to `undefined`, and the checker accepts it for a JS signature that
 * states nothing (its untyped-JS-signature relaxation) without calling the
 * formal optional. memory-pager's `Pager(pageSize, opts)`, reached only as
 * `pager(pageSize)`, was refused `call-passes-no-argument`, so `opts` -- and
 * through `this.deduplicate`, the `set` reassignment and `truncate` --
 * `Page.buffer` were all boxed. A JSDoc `@param` or a type makes the
 * signature typed, and then `isOptionalParameter` is the authority.
 */
export const omissionIsUntypedJavaScript = (parameter: ts.ParameterDeclaration): boolean =>
  (parameter.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
  parameter.type === undefined &&
  !parameter.dotDotDotToken &&
  ts.isIdentifier(parameter.name) &&
  ts.getJSDocParameterTags(parameter).length === 0 &&
  ts.getJSDocType(parameter) === undefined

const isUnannotated = (checker: ts.TypeChecker, parameter: ts.ParameterDeclaration): boolean => {
  if (parameter.dotDotDotToken) return false
  if (!ts.isIdentifier(parameter.name)) {
    // A DESTRUCTURING PATTERN as the parameter's name -- `function f([x, y])`,
    // `function g({ a, b })` -- with no annotation. TypeScript synthesizes the
    // parameter's type from the pattern's own SHAPE (`[any, any]`, `{ a: any;
    // b: any }`): a statement about the syntax of the binding, not about any
    // value a caller passes, and the `[any, any]` tuple is actively wrong for
    // the language, which binds the pattern off ANY iterable of any length
    // (`f([])` is legal and binds both names to `undefined`). So the site
    // type is no evidence at all, exactly as a bare `any` parameter's is, and
    // the census binds the slot from the call sites; the pattern's leaves then
    // read out of THAT bound value (`resolve`'s `BindingElement` branch).
    // A JSDoc tag or a real annotation on the pattern is a statement and
    // keeps the parameter out, as it does for a named one.
    return impliedPatternParameterOf(checker, parameter) !== null
  }
  if (parameter.type) {
    // Read at the TYPE NODE, never at the parameter. `checker.getTypeAtLocation`
    // on an OPTIONAL parameter answers for the site -- `object | undefined`,
    // `{} | undefined` -- and the trailing `isAnyType` test at the bottom of
    // this function is written for a site type that really is bare `any`. That
    // exact confusion is what silently re-excluded the empty-object JSDoc tags
    // this rule's own sibling had just admitted (see the comment below), so
    // this branch asks the annotation itself and RETURNS immediately either
    // way rather than falling through to a test that answers a different
    // question.
    return annotationStatesNothing(checker, parameter.type, checker.getTypeFromTypeNode(parameter.type))
  }
  const jsDocParamTags = ts.getJSDocParameterTags(parameter)
  const jsDocType = ts.getJSDocType(parameter) ?? jsDocParamTags[0]?.typeExpression?.type
  // A tag with no `{type}` -- `@param [opts]`, which `declarationOverlayTransform`
  // writes for memory-pager's `opts` because `@types/memory-pager` declares
  // only `pageSize` -- states optionality and a description, never a type, so
  // the parameter is as unannotated as one with no tag and falls through to
  // the site-type test below.
  if (jsDocType) {
    // HELD, not landed: candidacy itself is sound (see the doc above), but
    // admitting it before `.call`/`.apply` attribution exists (see
    // `unwrapExplicitThisCall`) measurably regressed an event emitter's
    // `addEventListener( type, listener )` -- `callsByDeclaration` only ever saw
    // the 2 direct-call sites in the whole corpus, both coincidentally
    // zero-arg, so the join correctly found no disagreement among evidence
    // that was itself an incomplete sample and bound `() => void`, while
    // `dispatchEvent` really calls every listener with one argument via
    // `array[i].call( this, event )`. Re-enable
    // (`isBareFunctionType(checker.getTypeAtLocation(parameter))`) once that
    // attribution gap is closed and re-measured.
    //
    // NARROWED, not repealed: the exclusion above still stands whenever the
    // JSDoc type resolves to something the checker can actually read -- that
    // is real evidence, exactly as informative as a TS annotation, and stays
    // out of this census for the same reason a typed parameter always has.
    // It is lifted for unusable JSDoc evidence or the same broad object bound
    // `annotationStatesNothing` admits for a TypeScript parameter. This also
    // covers the real lib Object interface, whose inherited methods state no
    // configuration fields. Parameter refinement does not discard that tag on
    // return cells. At that point the program has stated nothing this
    // compiler can read, so refusing the parameter is refusing it for a fact
    // that isn't there. Measured: the large majority of obligations in this
    // bucket resolve to nothing and are exactly the unimported
    // cross-module-name pattern documented on `jsDocTypeIsUninformative`; the
    // remainder resolve to a real type (`number | Point`, ...) and keep being
    // excluded here, same as before this change.
    if (!(
      jsDocTypeStatesNothing(checker, jsDocType) || annotationStatesNothing(checker, jsDocType, checker.getTypeFromTypeNode(jsDocType))
    ))
      return false
    // Admit it HERE, rather than falling through to the `isAnyType(checker.
    // getTypeAtLocation(parameter))` test below -- that test is written for
    // the OTHER path into this function, the parameter with no annotation of
    // any kind, where the checker's site type really is bare `any`. A tagged
    // parameter's site type is not: it is the checker's answer for the TAG,
    // and a `[name]`-bracketed (optional) tag makes that a real UNION with
    // `undefined` for any resolved type except `any` itself -- TypeScript's
    // own union normalization absorbs `any | undefined` back down to `any`,
    // which is the ONLY reason the `any`/`unknown` half of `jsDocTypeStates
    // Nothing` ever reached this point undetected before. `{} | undefined`
    // does not absorb the same way, so an empty-object tag marked optional
    // -- a `clone( [data] )` method whose declaration states `data?:
    // {}` -- hit the `isAnyType` test below, found a `Union`, and was
    // silently re-excluded even though the line above had already judged the
    // tag to state nothing. Measured: this was the entire reason widening
    // `jsDocTypeStatesNothing` alone moved zero boxes.
    return true
  }
  // A DEFAULT VALUE is not a type. `constructor( parameters = {} )` states what
  // the parameter holds when a caller omits it, and TypeScript widens that into
  // `{}` -- a type with no members, which every real call site contradicts.
  // A class whose whole configuration arrives through this parameter has
  // `{}` as the wall its entire typing stands behind.
  //
  // Binding it is sound only when the default is UNREACHABLE, and that is a
  // condition this census already tests for its own reasons: every call site
  // must pass an argument at this position (`call-passes-no-argument`) and the
  // function must not escape to a caller it cannot see. A default that can
  // still run is a second value the agreed type does not describe.
  if (parameter.initializer) return true
  return isAnyType(checker.getTypeAtLocation(parameter))
}

/**
 * Whether a type still carries a piece of an UNSUBSTITUTED generic -- a bare
 * type parameter, an indexed access whose object type is one (`E['Bindings']`),
 * a conditional or a substitution.
 *
 * Such a type is not a carrier and never becomes one: the representation
 * deriver has nothing to resolve `E['Bindings']` against and publishes
 * `unresolved(...)`, which fails preflight as an unmet obligation rather than
 * as a refusal anyone can read. A class `App<E>` generic in `E` has every
 * copy of it sharing one parameter node, so a census answer taken from a call
 * site INSIDE the generic carries `E` out with it -- 10 unmet obligations
 * reading "an indexed access whose object type is still a type parameter has
 * no member set to resolve", measured the first time this admission ran
 * without the guard.
 */
export const carriesUnsubstitutedGeneric = (checker: ts.TypeChecker, type: ts.Type, depth = 0): boolean => {
  if (depth > 8) return false
  const open = ts.TypeFlags.TypeParameter | ts.TypeFlags.IndexedAccess | ts.TypeFlags.Conditional | ts.TypeFlags.Substitution
  if ((type.flags & open) !== 0) return true
  if (type.isUnion() || type.isIntersection()) {
    return type.types.some((part) => carriesUnsubstitutedGeneric(checker, part, depth + 1))
  }
  if ((type.flags & ts.TypeFlags.Object) === 0) return false
  const reference = type as ts.TypeReference
  if (reference.target === undefined) return false
  return checker.getTypeArguments(reference).some((part) => carriesUnsubstitutedGeneric(checker, part, depth + 1))
}

/** Whether every value of `type` is an object -- so ToBoolean answers `true` for it. */
const isAlwaysTruthyType = (type: ts.Type): boolean =>
  type.isUnion()
    ? type.types.every(isAlwaysTruthyType)
    : (type.flags & (ts.TypeFlags.Object | ts.TypeFlags.NonPrimitive)) !== 0 &&
      (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0

/**
 * Whether `value` is the right-hand side of `p = value` written as the whole
 * consequent of `if (!p)`, for the parameter `symbol` -- a write that runs only
 * while the parameter holds a falsy value.
 */
const isFalsyGuardedWriteOf = (checker: ts.TypeChecker, value: ts.Expression, symbol: ts.Symbol): boolean => {
  const unwrap = (node: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node)
  const namesParameter = (node: ts.Expression): boolean => {
    const bare = unwrap(node)
    return ts.isIdentifier(bare) && checker.getSymbolAtLocation(bare) === symbol
  }
  let assignment: ts.Node = value
  while (ts.isParenthesizedExpression(assignment.parent)) assignment = assignment.parent
  const binary = assignment.parent
  if (!ts.isBinaryExpression(binary) || binary.operatorToken.kind !== ts.SyntaxKind.EqualsToken || binary.right !== assignment) return false
  if (!namesParameter(binary.left) || !ts.isExpressionStatement(binary.parent)) return false
  let consequent: ts.Statement = binary.parent
  if (ts.isBlock(consequent.parent) && consequent.parent.statements.length === 1) consequent = consequent.parent
  const guard = consequent.parent
  if (!ts.isIfStatement(guard) || guard.thenStatement !== consequent) return false
  const condition = unwrap(guard.expression)
  return ts.isPrefixUnaryExpression(condition) && condition.operator === ts.SyntaxKind.ExclamationToken && namesParameter(condition.operand)
}

/**
 * A parameter the program DID type, whose statement is still only an UPPER
 * BOUND -- one with an `any`/`unknown`/bare-`Function` position somewhere
 * inside it. Returns that stated type, for `narrowsOnlyUnstatedPositions` to
 * test the agreed argument type against; `null` for every parameter whose
 * annotation constrains every position it mentions, which is nearly all of
 * them and which this census must not touch.
 *
 * A constructor `Request( ..., matchResult: Result<[unknown, Route]> )` and a
 * `compose( middleware: [[Function, unknown], unknown][] | [[Function]][] )`
 * are the two measured shapes: both state a full structure and leave exactly
 * the handler slot unstated, and both are handed a fully concrete value by the
 * program's only caller. See `narrowsOnlyUnstatedPositions` for why reading
 * such an annotation as the last word forces an unrenderable aggregate rebuild.
 *
 * The same three structural exclusions `isUnannotated` applies hold here --
 * a rest parameter, a destructured one, and a type that is itself no evidence.
 */
const statedUpperBound = (checker: ts.TypeChecker, parameter: ts.ParameterDeclaration): ts.Type | null => {
  if (parameter.dotDotDotToken) return null
  if (!ts.isIdentifier(parameter.name)) return null
  if (!parameter.type) return null
  const declared = checker.getTypeFromTypeNode(parameter.type)
  // Already `isUnannotated`'s own business, and admitted there.
  if (annotationStatesNothing(checker, parameter.type, declared)) return null
  if (isUnusableEvidence(declared)) return null
  if (
    !containsUnstatedPosition(checker, parameter.type, declared) &&
    !statesOnlyAConstructionConvention(declared) &&
    !statesAnArrayBufferView(declared)
  )
    return null
  // A DEFAULTED or OPTIONAL parameter's statement is `T | undefined` to its
  // callers, whatever its annotation spells: the absence is what the default
  // exists to answer. Testing the agreed argument type against the bare `T`
  // refuses every such parameter whose caller passes a possibly-absent value
  // -- `new Request( ..., this.#matchResult )` passing a `Result<
  // [H, Route]> | undefined` into `matchResult: Result<[unknown,
  // Route]> = [[]]` is the measured case, and it is ordinary
  // TypeScript. `contributeDefaultedParameter` (`producers/bindings.ts`)
  // already splits this answer back into the raw slot (with the absence) and
  // the body's own binding (without it), so handing it the union is what
  // makes both halves agree.
  const absent = parameter.initializer !== undefined || parameter.questionToken !== undefined
  return absent ? checker.getNullableType(declared, ts.TypeFlags.Undefined) : declared
}

/**
 * A stated structural constructor type, alone or beside absence: the class it
 * constructs is the one position it leaves open -- see
 * `narrowsStructuralConstructorToClasses`.
 */
const statesOnlyAConstructionConvention = (declared: ts.Type): boolean => {
  const present = (declared.isUnion() ? declared.types : [declared]).filter(
    (part) => (part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0
  )
  return present.length === 1 && present[0] !== undefined && isStructuralConstructorType(present[0])
}

/**
 * Whether `actual` differs from the statement only where it said nothing: the
 * shared `narrowsOnlyUnstatedPositions` test, or a closed set of classes
 * standing in for a structural constructor type's open class identity.
 */
const narrowsStatement = (checker: ts.TypeChecker, anchor: ts.Node, stated: ts.Type, actual: ts.Type): boolean =>
  narrowsOnlyUnstatedPositions(checker, anchor, stated, actual) ||
  narrowsStructuralConstructorToClasses(checker, stated, actual) ||
  narrowsArrayBufferViewToViews(checker, stated, actual)

/**
 * A pure open object dictionary whose values the program explicitly leaves
 * dynamic.
 *
 * A `Document` type declared exactly `{ [key: string]: any }` is the case. TypeScript permits a
 * value with that annotation to be flow-narrowed to Array, Map or a named
 * record by `Array.isArray`, `instanceof` and user predicates. Those narrowed
 * values do not become dictionaries at runtime; the annotation is an upper
 * bound on property reads, while the flow facts still state their physical
 * identities. This predicate is deliberately limited to a memberless string
 * index with an explicit `any` value so an ordinary typed record is never
 * widened by the mechanism below.
 */
const openDynamicObjectUpperBound = (checker: ts.TypeChecker, parameter: ts.ParameterDeclaration): ts.Type | null => {
  if (!parameter.type || !ts.isIdentifier(parameter.name) || parameter.dotDotDotToken) return null
  const declared = checker.getTypeFromTypeNode(parameter.type)
  if (isOpenDynamicObject(checker, declared)) return declared
  // A `decorate(value: Document & {
  // [kDecoratedKeys]?: Array<string> })`: the open document beside members
  // keyed only by program symbols, all optional. No caller's string key can
  // name one, so the document is exactly as open as it is alone -- and the
  // function recurses with `value[k]`, an `any` that is a string or a
  // number as often as an object, which the body's own `typeof` guard is for.
  if (declared.isIntersection()) {
    const open = declared.types.filter((member) => isOpenDynamicObject(checker, member))
    const symbolKeyedOnly = (member: ts.Type): boolean =>
      (member.flags & ts.TypeFlags.Object) !== 0 &&
      member.getCallSignatures().length === 0 &&
      member.getConstructSignatures().length === 0 &&
      checker.getIndexInfosOfType(member).length === 0 &&
      checker
        .getPropertiesOfType(member)
        .every((property) => (property.flags & ts.SymbolFlags.Optional) !== 0 && String(property.escapedName).startsWith('__@'))
    return open.length === 1 && declared.types.every((member) => open.includes(member) || symbolKeyedOnly(member)) ? declared : null
  }
  // A `fits(key, value: Record<string, any> | string)`: the
  // open dictionary is one arm of a union whose other arms are primitives.
  // Those primitives state their whole carrier and have no container a
  // caller's Map could be mistaken for, so the dictionary arm is exactly as
  // open as it is alone and the union is the same upper bound.
  if (!declared.isUnion()) return null
  const primitive =
    ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.Undefined | ts.TypeFlags.Null
  const open = declared.types.filter((member) => isOpenDynamicObject(checker, member))
  const rest = declared.types.filter((member) => !open.includes(member))
  return open.length === 1 && rest.every((member) => (member.flags & primitive) !== 0) ? declared : null
}

const isOpenDynamicObject = (checker: ts.TypeChecker, declared: ts.Type): boolean => {
  if ((declared.flags & ts.TypeFlags.Object) === 0) return false
  if (checker.getPropertiesOfType(declared).length !== 0) return false
  return checker
    .getIndexInfosOfType(declared)
    .some((index) => (index.keyType.flags & ts.TypeFlags.String) !== 0 && (index.type.flags & ts.TypeFlags.Any) !== 0)
}

/**
 * A flow narrowing that changes the value's physical container identity.
 *
 * An open `[string]: any` annotation admits both exotic containers and named
 * structural records. Only the former need a distinct storage arm: Array and
 * the keyed collections have layouts a dictionary cannot impersonate. A user
 * predicate narrowing the same value to a record interface merely gives typed
 * names to dictionary properties; treating that view as a second allocation
 * kind loses negative narrowing when control leaves the predicate branch.
 */
/** `{ [key: string]: any }` -- an open `Document` type, the one object type that can view an Array or a Map. */
const isOpenDocumentBound = (checker: ts.TypeChecker, type: ts.Type): boolean => {
  if ((type.flags & ts.TypeFlags.Object) === 0 || checker.isArrayType(type) || checker.isTupleType(type)) return false
  const index = checker.getIndexInfoOfType(type, ts.IndexKind.String)
  return index !== undefined && (index.type.flags & ts.TypeFlags.Any) !== 0 && type.getCallSignatures().length === 0
}

const isFlowContainerType = (checker: ts.TypeChecker, anchor: ts.Node, type: ts.Type): boolean =>
  checker.isArrayType(type) || ['Map', 'Set', 'WeakMap', 'WeakSet'].some((name) => isStandardInterfaceType(checker, anchor, name, type))

/**
 * An UNANNOTATED rest parameter this census considers for its own,
 * element-wise join -- see `restElementTypeAt`. Kept separate from
 * `ParameterCandidate`: a rest parameter's physical slot is never one
 * argument's type (what the ordinary sweep below binds), it is the ARRAY
 * the language always constructs, and its element is a join over every
 * call's variable-width TAIL rather than one fixed ordinal.
 */
interface RestParameterCandidate {
  readonly declaration: ts.SignatureDeclaration
  readonly parameter: ts.ParameterDeclaration
  /** The rest parameter's own ordinal -- where its variable-width tail starts at every call site. */
  readonly index: number
}

/** One parameter this census is considering, and the annotation it may only narrow WITHIN -- see `statedUpperBound`. */
interface ParameterCandidate {
  readonly declaration: ts.SignatureDeclaration
  readonly parameter: ts.ParameterDeclaration
  readonly index: number
  /** `null` for an unannotated parameter. */
  readonly stated: ts.Type | null
  /** The open dynamic object boundary whose flow-narrowed physical arms must remain distinct. */
  readonly flowCarrierUpperBound: ts.Type | null
}

/**
 * The program-wide evidence `censusParameterBindings` reads and never rewrites.
 *
 * Every entry here is a fact about the program's syntax and the checker's own
 * answers, so it is the same in every round: which symbol each identifier
 * resolves to, which declaration the checker attributes each call to, which
 * symbols are assigned and with what, which parameters are candidates at all.
 * None of it can improve as bindings accumulate -- that is what the fixpoint
 * inside the census is for, and what `callsByDeclaration` (rewritten every
 * round by `attributeCalls`) is deliberately NOT part of.
 *
 * It is hoisted out because the census does not run once. `frontend.ts`
 * composes it against its own settled output until `boundCount` stops moving,
 * which can be several rounds on a large program, and each round used to rebuild all
 * of this from scratch: a `getSymbolAtLocation` for every identifier in the
 * program, a `getResolvedSignature` for every call, `isUnannotated` and
 * `statedUpperBound` for every parameter, and the whole alias index. Built
 * once and passed in, the checker answers each of those questions a fifth as
 * often.
 *
 * Passed as an argument rather than memoized in module state, for the reason
 * `CLAUDE.md` gives: this module is functions plus factory-created state, and
 * a cache living in the module would be shared across programs -- every entry
 * here is keyed by nodes and symbols belonging to ONE checker.
 */
/**
 * One write an assignment makes into a parameter's own cell.
 *
 * `operatorTyped` marks the writes whose type the OPERATOR fixes rather than
 * the operands: `r *= a` yields a number whatever `r` and `a` held, `s += 'a'`
 * a string, `n++` a number. For those the flow layer deliberately records no
 * value expression (`ValueWrite.value` is `null`, because there is no
 * sub-expression holding the written value), and the honest evidence is the
 * type of the whole assignment expression -- which is `site`.
 */
export interface AssignedWrite {
  readonly expression: ts.Expression
  readonly operatorTyped: boolean
}

export interface ParameterBindingProgramIndex {
  readonly implicitArgumentsUses: ReadonlyMap<ts.SignatureDeclaration, readonly ts.Identifier[]>
  readonly valueFlow: ValueFlowIndex
  readonly jsxCallbackParameters: ReadonlyMap<ts.ParameterDeclaration, ts.Type>
  readonly candidates: readonly ParameterCandidate[]
  /** Every UNANNOTATED rest parameter this census may join an element type for -- see `restElementTypeAt`. */
  readonly restParameterCandidates: readonly RestParameterCandidate[]
  /** `candidates` minus the ones a reassignment already refuses. */
  readonly notReassigned: readonly ParameterCandidate[]
  /** The candidates a reassignment refuses, kept (not just counted) so the refusal can name which parameter. */
  readonly reassigned: readonly ParameterCandidate[]
  /** Stated JS parameters outside inference that a caller may still leave out -- see `omitted-stated-parameter.ts`. */
  readonly omissionSites: readonly {
    readonly declaration: ts.SignatureDeclaration
    readonly parameter: ts.ParameterDeclaration
    readonly index: number
    readonly stated: ts.Type
  }[]
  /** Stated record-union parameters a caller's record may have no single home in -- see `recordArmUnionStatementOf`. */
  readonly recordHomeSites: readonly {
    readonly declaration: ts.SignatureDeclaration
    readonly parameter: ts.ParameterDeclaration
    readonly index: number
    readonly stated: ts.Type
  }[]
  /** Stated data-record parameters a caller may hand a class instance -- see `class-instance-record-statement.ts`. */
  readonly classInstanceSites: readonly {
    readonly declaration: ts.SignatureDeclaration
    readonly parameter: ts.ParameterDeclaration
    readonly index: number
    readonly stated: ts.Type
  }[]
  /** Stated record constructor parameters a subclass may hand its redeclared field's record -- see `override-field-arms.ts`. */
  readonly overrideRecordSites: readonly {
    readonly declaration: ts.SignatureDeclaration
    readonly parameter: ts.ParameterDeclaration
    readonly index: number
    readonly stated: ts.Type
  }[]
  readonly assigned: ReadonlySet<ts.Symbol>
  /**
   * What each in-body assignment writes into a reassigned parameter's own
   * cell, keyed by the parameter's symbol -- `null` once any such write states
   * only that a write HAPPENED, since a join cannot be taken over evidence
   * that was never produced.
   */
  readonly assignedEvidence: ReadonlyMap<ts.Symbol, readonly AssignedWrite[] | null>
  readonly allCalls: readonly (ts.CallExpression | ts.NewExpression)[]
  readonly checkerAttribution: ReadonlyMap<ts.CallExpression | ts.NewExpression, ts.Declaration | null>
  readonly invocationOperands: ReadonlyMap<ts.CallExpression | ts.NewExpression, FlowInvocationOperands>
  readonly aliasEvidence: AliasEvidence
  /** Which methods override each base method, so a virtual call's evidence reaches every override. */
  readonly overridesOfBaseMethod: ReadonlyMap<ts.Declaration, readonly ts.MethodDeclaration[]>
  /**
   * Every OTHER body that publishes the same member symbol as a given
   * callable: a class's own declared method alongside every `receiver.<name>
   * = function ( ... ) { ... }` instance override of the identical key, keyed
   * by symbol identity (never by name spelling alone).
   */
  readonly siblingMemberDeclarations: ReadonlyMap<ts.Declaration, readonly ts.SignatureDeclaration[]>
  /** Bodies carried by closed structural interface slots; their callers share the physical method frame. */
  readonly interfaceMemberBodies: ReadonlyMap<ts.Declaration, readonly ts.SignatureDeclaration[]>
  readonly interfaceClassByContract: ReadonlyMap<ts.Symbol, ts.Type>
}

export const indexParameterBindingProgram = (
  checker: ts.TypeChecker,
  files: readonly ts.SourceFile[],
  reachable: ProgramReachability,
  valueFlow: ValueFlowIndex = indexValueFlow(checker, files, reachable),
  argumentsObjects: ArgumentsObjectCensus = censusArgumentsObjects(checker, files)
): ParameterBindingProgramIndex => {
  // `GEA_INDEX_TIMING=1` prints what one build of this index costs. It is the
  // only honest way to price the hoist on a shared machine: across two runs
  // the load swings by a factor of two and `dist/` is rebuilt underneath
  // them, but WITHIN one run the count of builds is the whole difference --
  // five without the hoist, one with it.
  const startedAt = process.env['GEA_INDEX_TIMING'] ? performance.now() : 0
  const candidates: ParameterCandidate[] = []
  const jsxCallbackParameters = new Map<ts.ParameterDeclaration, ts.Type>()
  const restParameterCandidates: RestParameterCandidate[] = []
  const omissionSites: { declaration: ts.SignatureDeclaration; parameter: ts.ParameterDeclaration; index: number; stated: ts.Type }[] = []
  const recordHomeSites: { declaration: ts.SignatureDeclaration; parameter: ts.ParameterDeclaration; index: number; stated: ts.Type }[] = []
  const classInstanceSites: { declaration: ts.SignatureDeclaration; parameter: ts.ParameterDeclaration; index: number; stated: ts.Type }[] =
    []
  const overrideRecordSites: {
    declaration: ts.SignatureDeclaration
    parameter: ts.ParameterDeclaration
    index: number
    stated: ts.Type
  }[] = []
  const assigned = new Set<ts.Symbol>()
  // An update, logical assignment, destructuring assignment, or loop binding
  // also replaces a parameter. Sharing the write inventory prevents the
  // argument census from retaining an argument-only carrier after such a write.
  const assignedEvidence = new Map<ts.Symbol, AssignedWrite[] | null>()
  for (const write of valueFlow.allWrites) {
    if (write.slot !== 'whole' || !write.target.symbol) continue
    const declaration = write.target.declaration
    if (
      declaration &&
      ts.isParameter(declaration) &&
      write.edge !== 'call-argument' &&
      write.edge !== 'super-argument' &&
      write.edge !== 'default-parameter'
    ) {
      assigned.add(write.target.symbol)
      // A compound assignment or update names no sub-expression holding the
      // written value, so the flow layer records none. The checker can state
      // its result at the whole expression; operand-sensitive cases may need
      // the complete incoming frame before that result can be recovered. Every other write hands over its value expression, and
      // a write that hands over neither leaves this parameter with a gap no
      // join can close.
      const evidence: AssignedWrite | null =
        write.edge === 'compound-assignment' &&
        (ts.isBinaryExpression(write.site) || ts.isPostfixUnaryExpression(write.site) || ts.isPrefixUnaryExpression(write.site))
          ? { expression: write.site, operatorTyped: true }
          : write.value !== null
            ? { expression: write.value, operatorTyped: false }
            : null
      const seen = assignedEvidence.get(write.target.symbol)
      if (seen === null) continue
      if (evidence === null) assignedEvidence.set(write.target.symbol, null)
      else if (seen) seen.push(evidence)
      else assignedEvidence.set(write.target.symbol, [evidence])
    }
  }
  const allCalls = valueFlow.calls.map((site) => site.call)
  const checkerAttribution = new Map(valueFlow.calls.map((site) => [site.call, site.checkerDeclaration]))
  const invocationOperands = new Map(valueFlow.calls.map((site) => [site.call, site.operands]))

  for (const file of files) {
    // The same boundary `flow/value-flow.ts` has always walked, and the fourth
    // census to need it (`local-bindings.ts` and `collection-bindings.ts` were
    // the other two corrected). `forEachReachableStatement` filters TOP-LEVEL
    // statements only; a method inside a reachable class that whole-program DCE
    // has pruned is still descended into by the bare `ts.forEachChild` below.
    // Its parameters were therefore gathered as candidates, `agreedArgumentType`
    // asked `calls` a question about a body that never runs, and the correct
    // answer -- no call sites, no counted references -- was published as a
    // refusal. Pruned methods of a library class, and whole pruned helper
    // sets, are refusals of exactly this kind: evidence that was never
    // going to exist for code that is never emitted.
    const visit = (node: ts.Node): void => {
      if (reachable.memberIsPruned(node)) return
      if (isTrackedCallable(node) || ts.isMethodSignature(node)) {
        runtimeParametersOf(node).forEach((parameter, index) => {
          const contextual = inlineJsxCallbackParameterType(checker, parameter)
          if (contextual !== null) jsxCallbackParameters.set(parameter, contextual)
          // An UNANNOTATED rest parameter is a candidate for its OWN
          // element-wise join (`restElementTypeAt`), never for the ordinary
          // fixed-position sweep below -- `isUnannotated` returns `false` for
          // every rest parameter precisely because a rest parameter's slot is
          // not one argument's type. A real annotation (`...args: string[]`,
          // even the widening `...args: any`) is the program stating a real
          // element already, and is left to the checker exactly as before.
          if (parameter.dotDotDotToken !== undefined && parameter.type === undefined) {
            restParameterCandidates.push({ declaration: node, parameter, index })
          }
          if (isUnannotated(checker, parameter))
            candidates.push({ declaration: node, parameter, index, stated: null, flowCarrierUpperBound: null })
          else {
            const stated = statedUpperBound(checker, parameter)
            const flowCarrierUpperBound = openDynamicObjectUpperBound(checker, parameter)
            if (stated || flowCarrierUpperBound)
              candidates.push({
                declaration: node,
                parameter,
                index,
                stated: stated ?? flowCarrierUpperBound,
                flowCarrierUpperBound
              })
            else {
              // Not inferred -- but a caller may still leave it out.
              const omissionStated = omissionStatedTypeOf(checker, parameter)
              if (omissionStated) omissionSites.push({ declaration: node, parameter, index, stated: omissionStated })
              const recordUnion = recordArmUnionStatementOf(checker, node, parameter)
              if (recordUnion) recordHomeSites.push({ declaration: node, parameter, index, stated: recordUnion })
              const recordStatement = plainRecordStatementOf(checker, parameter)
              if (recordStatement) classInstanceSites.push({ declaration: node, parameter, index, stated: recordStatement })
              const overrideStatement = overrideRecordStatementOf(checker, node, parameter)
              if (overrideStatement) overrideRecordSites.push({ declaration: node, parameter, index, stated: overrideStatement })
            }
          }
        })
      }
      ts.forEachChild(node, visit)
    }
    forEachReachableStatement(reachable, file, visit)
  }

  /**
   * VALUE-FLOW evidence for the two alias shapes `isBindingOnlyReference`
   * treats as non-escapes: which functions are published under a member
   * symbol, and which are bare-returned from a selector. Built once --
   * see `AliasEvidence`'s own doc for why this does not need the round loop.
   */
  const aliasEvidence: AliasEvidence = indexAliasEvidence(checker, files, reachable, indexNamedCallables(checker, files, reachable))
  // A reassignment makes a parameter's value differ from the argument's -- but
  // not, on its own, its TYPE. `function f(r, a) { r *= a; }` called as
  // `f(1, 2)` holds a number on entry and a number after the write, and
  // refusing it outright bound neither: a
  // `setClear( r, g, b, a, premultipliedAlpha )` lost all five parameters
  // because three of them are scaled in the body. An assignment is a WRITE to
  // the parameter's cell, exactly as a `let`'s later assignment is a write to
  // its cell, and `writeSetTypeOf` already answers that shape by joining every
  // write. So the assigned values join the call-site arguments and face the
  // same agreement test -- `x = 'text'` against `f(1)` still refuses, as a
  // disagreement rather than as a category.
  //
  // What survives as a category is a reassignment whose written value this
  // layer never produced (a destructuring or iteration binding it does not
  // open). There the cell holds something unstated, and no join can close it.
  // That test is a fact about the program, asked here once rather than once
  // per round, and the refusal keeps naming the parameter.
  const notReassigned: ParameterCandidate[] = []
  const reassigned: ParameterCandidate[] = []
  for (const candidate of candidates) {
    const symbol = checker.getSymbolAtLocation(candidate.parameter.name)
    if (symbol && assigned.has(symbol) && assignedEvidence.get(symbol) == null) reassigned.push(candidate)
    else notReassigned.push(candidate)
  }

  /**
   * Every method declaration that OVERRIDES a given base-class method, keyed
   * by the base's own declaration.
   *
   * A call is written against the declaration the checker resolves it to,
   * which for `this.interpolate_( i1, t0, t, t1 )` inside a base class is
   * the base's own declaration -- never a subclass's override,
   * even though that override is what actually runs. The override therefore
   * looks callerless (`no-call-site`) and its parameters stay `any`, which is
   * how a whole class hierarchy stays dynamic: methods defined once with
   * real callers on the base and re-declared with none on every subclass.
   *
   * Inheriting the base's calls is sound because it states LESS than the
   * program does, not more: a virtual call may dispatch into ANY override, so
   * every override's parameter storage must already accept what that call
   * passes. Evidence is only ever ADDED -- the override's own direct calls are
   * still collected, both sets feed the same `widestOf` join, and a genuine
   * disagreement between them refuses with `call-sites-disagree` rather than
   * picking a side. An override with more parameters than the base is passed
   * fewer arguments than it declares, which `call-passes-no-argument` already
   * refuses; that is a refusal replacing a refusal, never a binding.
   *
   * Built once, outside the fixpoint: class inheritance is a fact about the
   * program's syntax, so unlike call attribution it cannot improve as
   * bindings accumulate.
   */
  const overridesOfBaseMethod = ((): ReadonlyMap<ts.Declaration, readonly ts.MethodDeclaration[]> => {
    const overrides = new Map<ts.Declaration, ts.MethodDeclaration[]>()
    const record = (base: ts.Declaration, override: ts.MethodDeclaration): void => {
      const existing = overrides.get(base)
      if (existing) existing.push(override)
      else overrides.set(base, [override])
    }
    const link = (method: ts.MethodDeclaration): void => {
      const owner = method.parent
      if (!ts.isClassDeclaration(owner) && !ts.isClassExpression(owner)) return
      if (!ts.isIdentifier(method.name)) return
      const name = method.name.text
      const seen = new Set<ts.Type>()
      // `getBaseTypes` READS `resolvedBaseTypes` and is defined only for a
      // class-or-interface type. Handing it any other object type -- or the
      // STATIC side of a class, which `getTypeAtLocation(classDeclaration)`
      // returns -- throws rather than answering, so both are tested here.
      const classOrInterface = (type: ts.Type | undefined): type is ts.InterfaceType =>
        type !== undefined &&
        (type.flags & ts.TypeFlags.Object) !== 0 &&
        ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.ClassOrInterface) !== 0
      const climb = (type: ts.InterfaceType, depth: number): void => {
        if (depth > 8) return
        for (const base of checker.getBaseTypes(type) ?? []) {
          if (!base || seen.has(base)) continue
          seen.add(base)
          for (const declaration of checker.getPropertyOfType(base, name)?.declarations ?? []) {
            if (ts.isMethodDeclaration(declaration) && declaration !== method) record(declaration, method)
          }
          if (classOrInterface(base)) climb(base, depth + 1)
        }
      }
      const ownSymbol = owner.name ? checker.getSymbolAtLocation(owner.name) : checker.getTypeAtLocation(owner).getSymbol()
      const ownType = ownSymbol ? checker.getDeclaredTypeOfSymbol(ownSymbol) : undefined
      if (classOrInterface(ownType)) climb(ownType, 0)
    }
    const walk = (node: ts.Node): void => {
      if (ts.isMethodDeclaration(node)) link(node)
      ts.forEachChild(node, walk)
    }
    for (const file of files) forEachReachableStatement(reachable, file, walk)
    return overrides
  })()

  /**
   * `overridesOfBaseMethod` links a SUBCLASS method to the base it overrides
   * through `extends`. This links the OTHER way one symbol gets more than one
   * body: a class's own declared shape of a key alongside a `receiver.<name>
   * = function ( ... ) { ... }` write that overrides it on ONE instance,
   * never through inheritance. `node.onUpdate = function (
   * renderer, object ) { ... }` next to a `Node` class's declared (empty)
   * `onUpdate(){}` is exactly this: `object.onUpdate( this,
   * object )` resolves, through the checker, to the STATED stub -- TypeScript
   * has no flow model of "this one instance was later given its own property"
   * -- so every call through a `Node`-typed receiver is attributed there
   * and never to the override that actually runs and reads its parameters.
   * `nameOfCallable` already draws the member name out of both shapes;
   * grouping by the SYMBOL the checker resolves that name to (never by
   * spelling) is what keeps this sound against an unrelated look-alike: an
   * object literal's own `onUpdate(){}` gets its OWN anonymous-type
   * property symbol, never `Node`'s, so it is never grouped with the
   * class's declaration and never receives its calls.
   *
   * No separate "is this slot closed" gate is needed here: attributing a call
   * between siblings only ever ADDS evidence, exactly as `overridesOfBaseMethod`
   * argues above, and `escapeReason`'s own member-closure obligation --
   * asked of the SAME symbol, over EVERY write to it -- already refuses
   * whenever some other write into the slot cannot be named. This can only
   * widen a join or trigger that existing refusal; it cannot narrow one.
   */
  const siblingMemberDeclarations = ((): ReadonlyMap<ts.Declaration, readonly ts.SignatureDeclaration[]> => {
    const bySymbol = new Map<ts.Symbol, ts.SignatureDeclaration[]>()
    const record = (declaration: ts.SignatureDeclaration): void => {
      const name = nameOfCallable(declaration)
      const symbol = name && checker.getSymbolAtLocation(name)
      if (!symbol) return
      const existing = bySymbol.get(symbol)
      if (existing) existing.push(declaration)
      else bySymbol.set(symbol, [declaration])
    }
    const walk = (node: ts.Node): void => {
      if (
        (ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node)) &&
        'body' in node &&
        node.body !== undefined
      )
        record(node)
      ts.forEachChild(node, walk)
    }
    for (const file of files) forEachReachableStatement(reachable, file, walk)
    const result = new Map<ts.Declaration, ts.SignatureDeclaration[]>()
    for (const declarations of bySymbol.values()) {
      if (declarations.length < 2) continue
      for (const declaration of declarations)
        result.set(
          declaration,
          declarations.filter((other) => other !== declaration)
        )
    }
    return result
  })()

  const interfaceMemberBodies = new Map<ts.Declaration, readonly ts.SignatureDeclaration[]>()
  const interfaceClassByContract = new Map<ts.Symbol, ts.Type>()
  // The interface carrier census already proves that every store into these
  // contracts holds one of these classes. Its physical methods must receive
  // the contract's call-site evidence even when receiver escape analysis cannot
  // independently close the whole object graph. This adds evidence only; the
  // method's existing escape obligation still decides whether narrowing is safe.
  for (const [contract, implementations] of interfaceFlowImplementorsOf(checker, files)) {
    const single = implementations.length === 1 ? implementations[0] : undefined
    const symbol = checker.getSymbolAtLocation(contract.name)
    if (symbol && single && !single.typeParameters) interfaceClassByContract.set(symbol, checker.getTypeAtLocation(single))
    for (const member of contract.members) {
      if (!ts.isMethodSignature(member)) continue
      const symbol = checker.getSymbolAtLocation(member.name)
      if (!symbol) continue
      const bodies = implementations.flatMap((implementation) =>
        (checker.getPropertyOfType(checker.getTypeAtLocation(implementation), symbol.getName())?.declarations ?? []).filter(
          (declaration): declaration is ts.MethodDeclaration => ts.isMethodDeclaration(declaration) && declaration.body !== undefined
        )
      )
      if (bodies.length > 0) interfaceMemberBodies.set(member, [...new Set(bodies)])
    }
  }

  if (process.env['GEA_INDEX_TIMING']) {
    process.stderr.write(`[INDEX] parameter-binding program index built in ${(performance.now() - startedAt).toFixed(0)}ms\n`)
  }

  return Object.freeze({
    implicitArgumentsUses: argumentsObjects.usesByOwner,
    valueFlow,
    candidates,
    jsxCallbackParameters,
    restParameterCandidates,
    notReassigned,
    reassigned,
    omissionSites,
    recordHomeSites,
    classInstanceSites,
    overrideRecordSites,
    assigned,
    assignedEvidence,
    allCalls,
    checkerAttribution,
    invocationOperands,
    aliasEvidence,
    overridesOfBaseMethod,
    siblingMemberDeclarations,
    interfaceMemberBodies,
    interfaceClassByContract
  })
}

/**
 * The declared tuple element a call's LAST argument, a spread of a closed-tuple
 * rest parameter, supplies at argument position `index`, or `null` when the
 * call has no such spread or `index` lies before it or past its arity. Only a
 * final spread: a written argument after a spread would land at a position
 * only the spread's runtime length knows.
 */
const declaredTupleSpreadPositionAt = (checker: ts.TypeChecker, args: readonly ts.Expression[], index: number): ts.Type | null => {
  const spreadAt = args.findIndex(ts.isSpreadElement)
  if (spreadAt === -1 || spreadAt !== args.length - 1 || index < spreadAt) return null
  const spread = args[spreadAt]
  if (!spread || !ts.isSpreadElement(spread) || !ts.isIdentifier(spread.expression)) return null
  const declaration = checker.getSymbolAtLocation(spread.expression)?.valueDeclaration
  if (!declaration || !ts.isParameter(declaration)) return null
  return declaredClosedTupleRestElementsOf(checker, declaration)?.[index - spreadAt] ?? null
}

/**
 * `ts.findAncestor` with a type-guard test, walked here: the facade's
 * overloaded generic `findAncestor` is one function value, and reading it
 * at each call site converts it to that site's instantiation.
 */
const ancestorWhere = <T extends ts.Node>(node: ts.Node, test: (node: ts.Node) => node is T): T | undefined => {
  for (let current: ts.Node | undefined = node; current; current = current.parent) if (test(current)) return current
  return undefined
}

/**
 * `ledger.capture(work)`, with `work`'s answer kept in a list of its own
 * type: the ledger's `capture` is one generic function value whose `value`
 * field merges every caller's answer type, so this census reads only the
 * requirements back from it. `capture` runs `work` exactly once.
 */
const capturedBy = <T>(
  ledger: DeferredIntrinsicProtocolLedger | null,
  work: () => T
): { readonly value: T; readonly requirements: readonly IntrinsicProtocolRequirement[] } => {
  if (!ledger) return { value: work(), requirements: [] }
  const answers: T[] = []
  const requirements = captureAnswer(ledger, () => {
    answers.push(work())
  }).requirements
  return { value: answers[0]!, requirements }
}

/** Every round's parameter census stays alive as the next one's upstream; see `createRoundTableSharing`. */
const shareCallsByDeclaration = createListTableSharing<ts.Declaration, ts.CallExpression | ts.NewExpression>()
const shareCallTargets = createListTableSharing<ts.CallExpression | ts.NewExpression, ts.SignatureDeclaration>()
const shareResolvedCallDeclarations = createTableSharing<
  ts.CallExpression | ts.NewExpression,
  ts.SignatureDeclaration | ts.JSDocSignature
>()

export const censusParameterBindings = (
  checker: ts.TypeChecker,
  files: readonly ts.SourceFile[],
  reachable: ProgramReachability,
  /**
   * A previously composed census this round may read from, the same way
   * `withReturnBindings` and `withLocalBindings` already take one.
   *
   * `censusParameterBindings` used to be the one census with no upstream at
   * all: `return-bindings.ts` and `local-bindings.ts` both compose OVER its
   * output, but nothing ever composed back INTO it, so it answered every
   * question -- including "what does this call site's argument hold" -- with
   * only the checker's own evidence and its own internal fixpoint. That is
   * why parameters like `texture`, `attribute` and `geometry` stayed `any` even
   * after the other two censuses learned their receivers: those parameters'
   * call sites pass expressions -- `state.buffers`, `const me = m.elements`
   * one step removed -- whose types only exist once a LATER census has run,
   * and by the time it runs this one has already finished.
   *
   * Feeding a prior round's composed census in here as `upstream` closes that
   * gap for a second round: `known()` below consults it exactly where it
   * already falls back from "the checker has no answer" to "keep looking",
   * ahead of this census's own machinery reconstructing one from scratch.
   * `emptyParameterBindingCensus` (round one, and every other caller) makes
   * this identical to the unparameterized behaviour before -- `?? null` never
   * changes an answer this module already had.
   *
   * ⛔ This is also the reason `binding-fixpoint.ts` carrying only
   * `.parameters` across the round boundary (never `.facts.valueFlow`) does
   * NOT stop a finished round's `ValueFlowIndex` from staying reachable.
   * `known()` and `computeStatedTypeAt()` below close over BOTH `valueFlow`
   * (this round's own) and `upstream` (this round's WHOLE argument, not a
   * snapshot of it) so they can answer a node neither has seen yet. The
   * object this function returns is exactly `upstream` for the NEXT round --
   * so round N+1's `typeAt` closes over round N's `typeAt`, which closes over
   * round N-1's, back to round one. `sourceValueSessionOf`
   * (`flow/source-value-session.ts`) memoizes a ~1 GB dependency-solver
   * session in a WeakMap keyed on the `ValueFlowIndex` object identity, so
   * every round on this chain that was ever asked a call-target/receiver
   * question keeps its whole session alive for as long as `settled.parameters`
   * (`frontend.ts`) is reachable -- which is the rest of the compile. Measured:
   * N rounds leave N live `[SOLVER]` sessions at exit, not 1.
   *
   * Not cut here. Forcing `known()`/`computeStatedTypeAt()` to resolve eagerly
   * instead of lazily falling through to `upstream` would answer a node
   * before the round that can actually answer it has run -- the exact
   * pending-read-as-decided collapse `SEMANTIC-AUTHORITY.md` §2(b) names.
   * Truncating the chain (answering from this round's own evidence only,
   * dropping `upstream` once this round stops being the fixpoint's active
   * `previousCensus`) is answer-preserving only if no node reachable after
   * that point was going to need a fact this round's own machinery never
   * independently derived -- true for the RECORDED node set the convergence
   * check in `binding-fixpoint.ts` verifies, unproven for the unbounded set of
   * nodes `frontend.ts` and every downstream producer query afterward, and
   * unverifiable here since the emitted-set gate is off-limits mid-measurement.
   * A real fix has `typeAt`/`statedTypeAt`/`patternReadTypeAt` take the
   * requesting round's own `ValueFlowIndex` as a call-time argument instead of
   * a captured one, which is a migration of the shared `ParameterBindingCensus`
   * surface (`return-bindings.ts`, `local-bindings.ts`, `field-bindings.ts`,
   * `structural.ts`, every producer that calls `typeAt`), not a change
   * confined to this file.
   */
  upstream: ParameterBindingCensus = emptyParameterBindingCensus,
  /**
   * The program index every round shares. Defaulted so a caller that runs the
   * census once needs no change; `frontend.ts`, which runs it up to eight
   * times, builds it once and passes it.
   */
  index: ParameterBindingProgramIndex = indexParameterBindingProgram(checker, files, reachable),
  /**
   * The current round's value-flow facts. The reusable program index owns
   * syntax discovery, not the evolving call attribution and collection edges.
   * A one-shot census can use its index's flow; a composed census must receive
   * the same round snapshot as the field, local, return and collection censuses.
   */
  valueFlow: ValueFlowIndex = index.valueFlow,
  /**
   * Which copy of a generic body each call reaches -- see `copyTypeAt`. Absent
   * for a caller that states no generics, which then binds per declaration
   * exactly as before.
   */
  specializations?: SpecializationCensus,
  /** `UnresolvableNameCensus.hostProvidedNames`, so a name this census resolves resolves as the reference producer does. */
  hostProvided: ReadonlySet<string> = noHostProvidedNames,
  inlineArrayElementAt?: (literal: ts.ArrayLiteralExpression) => ts.Type | null,
  stockSetKeyAt?: (allocation: ts.NewExpression) => ts.Type | null,
  deferUnresolvedEntryProofs = false,
  lexicalEntryPhase = false
): ParameterBindingCensus => {
  /** Every call this program makes, grouped by the declaration its signature resolved to. */
  let callsByDeclaration = new Map<ts.Declaration, (ts.CallExpression | ts.NewExpression)[]>()
  let callTargets = new Map<ts.CallExpression | ts.NewExpression, ts.SignatureDeclaration[]>()
  let resolvedCallDeclarations = new Map<ts.CallExpression | ts.NewExpression, ts.SignatureDeclaration | ts.JSDocSignature>()
  /**
   * A `.call`/`.apply` wrapper whose receiver's checker type gave
   * `unwrapExplicitThisCall` no call signature to unwrap statically (an
   * untyped JS array element, `array[ i ].call( this, event )`), authenticated
   * here instead by the SAME closed-array proof `aliasDeclarationsFor` already
   * asks for TYPE attribution just below -- see its own comment. Feeds
   * `indexValueFlow`'s `censusExplicitThisAt` on the NEXT round, so the
   * operand frame this round proved sound becomes the one the whole flow
   * index (argument-to-parameter binding included, not just target
   * resolution) is built from, rather than staying a second reading nobody
   * downstream of `site.operands` would ever see.
   */
  const pendingExplicitThisReadings = new Map<ts.CallExpression, ExplicitThisCallFrame>()
  /**
   * Built once by `indexParameterBindingProgram` and shared by every round --
   * see its doc. `callsByDeclaration` above is the one index that is NOT
   * shared: `attributeCalls` rewrites it as bindings improve.
   */
  const {
    allCalls,
    checkerAttribution,
    invocationOperands,
    aliasEvidence,
    overridesOfBaseMethod,
    siblingMemberDeclarations,
    interfaceMemberBodies,
    assignedEvidence
  } = index
  const protocolLedger = deferredIntrinsicProtocolLedgerOf(valueFlow)
  const guardedParameterStoreTruths = new WeakMap<
    ts.Expression,
    { readonly value: boolean | null; readonly requirements: readonly IntrinsicProtocolRequirement[] }
  >()
  const protocolRequirements = new Map<ts.Node, readonly IntrinsicProtocolRequirement[]>()
  // Later sweeps can resolve a callee from bindings inferred with an earlier
  // snapshot. Keep the receipt even when that sweep no longer asks for it.
  const snapshotAttributionRequirements = new Set<IntrinsicProtocolRequirement>()
  const upstreamProtocolRequirements = protocolLedger?.requirements() ?? []

  /** What each bound parameter declaration now holds. */
  const bindings = new Map<ts.ParameterDeclaration, ts.Type>()
  for (const [parameter, type] of index.jsxCallbackParameters) {
    const symbol = checker.getSymbolAtLocation(parameter.name)
    if (symbol && !index.assigned.has(symbol)) bindings.set(parameter, type)
  }
  /** Synthesized union arms for a disjointly-disagreeing parameter -- see `agreedArgumentType`. */
  const unionArms = new Map<ts.ParameterDeclaration, readonly ts.Type[]>()
  // A synthesized parameter union is also a value read by sibling parameter
  // inference. Publishing only unionArmsAt lets structural layout see it while
  // a forwarding call sees no type at all. Materialize the same admitted arms
  // through the shared checker union helper, without adding new alternatives.
  const unionTypes = new Map<ts.ParameterDeclaration, ts.Type | null>()
  const parameterTypeOf = (parameter: ts.ParameterDeclaration): ts.Type | null => {
    const bound = bindings.get(parameter)
    if (bound) return bound
    const arms = unionArms.get(parameter)
    if (!arms) return null
    if (!unionTypes.has(parameter)) unionTypes.set(parameter, disjointUnionTypeOf(checker, arms))
    return unionTypes.get(parameter) ?? null
  }
  /**
   * The STATED parameters `statedUnionArmsRefusal` admitted a synthesized
   * union for. Their cell holds different arms at different points of the
   * body -- `isSuperset`'s `set` is the caller's `string[]` until
   * `set = Array.isArray(set) ? new Set(set) : set` rebinds it -- and the
   * checker's control flow says which one a read sees. A read the flow
   * narrowed to exactly one arm is typed as that arm (`flowArmOf`), and its
   * binding read projects the arm out of the cell with the runtime-checked
   * exact-arm projection (`narrowedBindingRead`, the operand's `asserted`).
   */
  const statedUnionParameters = new Set<ts.ParameterDeclaration>()
  const flowArmOf = (node: ts.Identifier, parameter: ts.ParameterDeclaration): ts.Type | null => {
    const held = unionArms.get(parameter)
    if (held && sourceNumericLoopIndex(valueFlow, node)) {
      const numeric = held.filter((arm) => (arm.flags & ts.TypeFlags.NumberLike) !== 0)
      if (numeric.length === 1) return numeric[0]!
    }
    if (flowCarrierArms.has(parameter)) {
      const carried = flowCarrierArmsOf(node, parameter)
      return carried?.length === 1 ? carried[0]! : null
    }
    const stored = held ? null : bindings.get(parameter)
    const callableArms = held ?? (stored?.isUnion() ? stored.types : null)
    if (
      callableArms &&
      callableArms.length > 1 &&
      protocolLedger &&
      callableArms.some((arm) => arm.getCallSignatures().length > 0 || arm.getConstructSignatures().length > 0) &&
      ts.findAncestor(node, ts.isFunctionLike) !== parameter.parent
    ) {
      const selected = protocolLedger.guard(
        () => {
          const values = sourceValueSessionOf(checker, valueFlow).guardedParameterValuesOf(parameter, node)
          if (!values?.length || values.some((value) => (value.flags & ts.NodeFlags.Synthesized) !== 0)) return null
          const type = checker.getTypeAtLocation(values[0]!)
          return callableArms.includes(type) && values.every((value) => checker.getTypeAtLocation(value) === type) ? type : null
        },
        (selected) => selected !== null
      )
      if (selected) return selected
    }
    if (!statedUnionParameters.has(parameter)) return null
    const arms = unionArms.get(parameter)
    if (!arms) return null
    const flow = checker.getTypeAtLocation(node)
    const matching = arms.filter((arm) => arm === flow || (checker.isTypeAssignableTo(arm, flow) && checker.isTypeAssignableTo(flow, arm)))
    return matching.length === 1 ? matching[0]! : null
  }
  /**
   * The arms a READ of a union-armed parameter holds, or `null` where the
   * checker's own type for the read stands. The one answer both `typeAt`
   * (as `parameterTypeOf`'s union) and `unionArmsAt` (as the arm list
   * `structural.ts` interns) publish for the read: answering it twice let the
   * two drift, and a read typed as the cell by one and as the checker's flow
   * type by the other is a conversion between two unions that each authority
   * believes is the same value.
   *
   * A read the flow narrowed to exactly one arm is that arm. Otherwise a
   * STATED union's read is the whole cell: its checker type is the statement,
   * or a narrowing of it (`ArrayBuffer.isView` narrowing `BufferSource` to
   * `ArrayBufferView`) that names no arm of the cell exactly, and the cell's
   * arms are the only physical values it can hold. A SYNTHESIZED union's
   * declaration states nothing (`any`, `object`, `{}`), so a read the checker
   * types as anything other than `any` or that declared type was narrowed by
   * `instanceof`/`typeof` and keeps the narrowed type -- see
   * `readsWholeSynthesizedCell`.
   */
  const unionReadArmsOf = (node: ts.Identifier, parameter: ts.ParameterDeclaration): readonly ts.Type[] | null => {
    const flowArm = flowArmOf(node, parameter)
    if (flowArm !== null) return [flowArm]
    const arms = unionArms.get(parameter)
    if (!arms) return null
    if (statedUnionParameters.has(parameter)) return arms
    return readsWholeSynthesizedCell(checker, node, parameter) ? arms : null
  }
  /** What each array-pattern element reads before its default -- see `patternReadTypeAt`. */
  const patternReadTypes = new Map<ts.BindingElement, ts.Type>()
  /** Physical object arms proven by flow narrowing of an open dynamic-object upper bound. */
  const flowCarrierArms = new Map<ts.ParameterDeclaration, readonly ts.Type[]>()
  const flowCarrierBounds = new Map<ts.ParameterDeclaration, ts.Type>()
  /** A stated record union's declared arms plus the callers' records it had no single home for -- see `record-home-arms.ts`. */
  const recordHomeArms = new Map<ts.ParameterDeclaration, readonly ts.Type[]>()
  /**
   * The one physical arm a read of an open-document cell holds where the
   * checker's flow narrowed it to a container: a `makeFrame(source:
   * Document)` reads `source` as `any[]` under `Array.isArray`. The cell
   * is the arm union, and typing that read as the whole cell let the store
   * into a `Document` slot select the dictionary arm out of an array --
   * certified, and reading the array's bytes as a dictionary. A read at the
   * upper bound itself is the whole cell (`null`, `unionArmsAt` answers it).
   * `any[]` matches every array arm -- a caller's `number[]` beside the
   * body's own `any[]` -- and `Array.isArray` is true of each, so such a read
   * is the sub-union of those arms, never one picked from among them.
   */
  const flowCarrierArmsOf = (node: ts.Identifier, parameter: ts.ParameterDeclaration): readonly ts.Type[] | null => {
    const arms = flowCarrierArms.get(parameter)
    const upper = flowCarrierBounds.get(parameter)
    if (!arms || !upper) return null
    const flow = checker.getNonNullableType(checker.getTypeAtLocation(node))
    if (!isFlowContainerType(checker, node, flow)) return null
    // The open document itself stays an arm of an Array or Map read: it may
    // VIEW one (`gea::dictionary::aliasOf`) -- a caller's `Document` that
    // holds a Map passes `instanceof Map` exactly as the Map arm does.
    const viewable = checker.isArrayType(flow) || isStandardInterfaceType(checker, node, 'Map', flow)
    const bounds = upper.isUnion() ? upper.types : [upper]
    const matching = arms.filter(
      (arm) =>
        arm === flow ||
        (checker.isTypeAssignableTo(arm, flow) && checker.isTypeAssignableTo(flow, arm)) ||
        (viewable && bounds.includes(arm) && !isFlowContainerType(checker, node, arm) && isOpenDocumentBound(checker, arm))
    )
    return matching.length === 0 ? null : matching
  }

  /**
   * Whether every reference to this function's name is a call this census
   * counted. A function nothing holds as a value has exactly the callers this
   * enumeration found, which is what makes binding from them sound.
   */

  /**
   * A returned record is a real callable flow edge, not an unknown escape,
   * when its property declaration and complete value-flow inventory show only
   * attributed calls. This is the same negative proof as the direct-name
   * check below, applied one level farther out: accepting the object literal
   * merely because it *looks* like a return would let an unobserved
   * `record[key]()` call narrow an implicit-arguments frame from a partial
   * sample.
   */
  /**
   * Whether every value a cell can hold was ALLOCATED here -- following a
   * write that merely FORWARDS another cell's value into it.
   *
   * A factory result reaches its reader by being PASSED. A program that builds
   * `state` once in `Renderer` and hands it to a `Textures` factory makes the
   * cell this proof actually examines `Textures`'s own `state` parameter, whose
   * only write is the argument edge naming `state` -- a bare identifier.
   * Refusing that outright refused the ordinary way a record travels, which
   * is the very case the caller's own comment describes, and it proved
   * nothing: an identifier names a cell whose writes this same index holds,
   * so the question is answerable one hop out rather than unanswerable. A
   * factory's `arguments` shims all died here.
   *
   * A forward is followed only to a cell whose OWN writes satisfy the same
   * test, so nothing is admitted that an allocation does not ultimately back.
   * A cycle answers `true` because some other write in it must still be an
   * allocation for the cell to hold anything at all; every other value kind
   * stays the refusal it was.
   */
  const cellHoldsOnlyAllocations = (symbol: ts.Symbol, seen: Set<ts.Symbol>): boolean => {
    if (seen.has(symbol)) return true
    seen.add(symbol)
    // A PARAMETER's write inventory is its argument edges, so it is complete
    // only while every call site is counted -- the same obligation the
    // factory itself is already held to a few lines above.
    const declaration = symbol.valueDeclaration
    if (declaration && ts.isParameter(declaration)) {
      const owner = ancestorWhere(declaration, isTrackedCallable)
      if (!owner || escapeReason(owner, true) !== null) return false
    }
    for (const write of valueFlow.writesToSymbol(symbol)) {
      if (write.slot !== 'whole' || write.value === null) continue
      const value = write.value
      if (ts.isCallExpression(value) || ts.isNewExpression(value) || ts.isObjectLiteralExpression(value)) continue
      if (ts.isIdentifier(value)) {
        const forwarded = valueFlow.targetOf(value)?.symbol
        if (forwarded && cellHoldsOnlyAllocations(forwarded, seen)) continue
      }
      return false
    }
    return true
  }

  /** Why the published-member proof gave up, for `GEA_ESCAPE_DEBUG`; always `false`, so it reads as the refusal it replaces. */
  const escapeTrace = (member: ts.Symbol, reason: string): false => {
    if (process.env['GEA_ESCAPE_DEBUG']) console.error(`[ESCAPE-PUBLISHED] ${member.name} ${reason}`)
    return false
  }

  const publishedMemberUsesAreCounted = (member: ts.Symbol, counted: ReadonlySet<ts.Node>): boolean => {
    // Property symbols are late-bound by the checker: two lookups of the
    // same inferred member commonly produce distinct Symbol objects.  The
    // declaration node is the stable identity shared by value-flow and the
    // alias index, so use it for the completeness proof.
    const declarations = member.declarations ?? []
    const accesses = declarations.flatMap((declaration) => valueFlow.referencesToDeclaration(declaration))
    // An empty set is not a proof. It means this property's value-flow index
    // could not connect the publication to a use, so retaining the dynamic
    // checker frame is safer than inferring from no calls.
    if (accesses.length === 0) return escapeTrace(member, 'no-accesses')
    const publication = declarations[0]
    const factory = publication && ancestorWhere(publication, isTrackedCallable)
    const objectLiteral = publication?.parent
    const directReturn =
      objectLiteral &&
      ts.isObjectLiteralExpression(objectLiteral) &&
      ts.isReturnStatement(objectLiteral.parent) &&
      objectLiteral.parent.expression === objectLiteral
    if (!directReturn) return escapeTrace(member, 'not-a-direct-return')
    // Every factory result is an ownership instance. If the factory has more
    // than one call site, a result that never exposes this member can still
    // escape through an unknown API. A single attributed call is the smallest
    // closed publication set this proof can establish without inventing a
    // result-to-receiver correspondence.
    if (!factory) return escapeTrace(member, 'no-factory')
    if ((callsByDeclaration.get(factory)?.length ?? 0) !== 1)
      return escapeTrace(member, `factory-call-sites=${callsByDeclaration.get(factory)?.length ?? 0}`)
    const factoryEscape = escapeReason(factory, true)
    if (factoryEscape !== null) return escapeTrace(member, `factory-escapes:${factoryEscape}`)
    const receivers = new Set<ts.Symbol>()
    for (const reference of accesses) {
      if (ts.isElementAccessExpression(reference)) return false
      if (ts.isPropertyAccessExpression(reference)) {
        if (!counted.has(reference)) return false
        // A receiver with no named cell (`factory().method()` or
        // `{ api: factory() }.api.method()`) has no complete use inventory.
        // Refuse it rather than treating the one visible call as the whole
        // factory-result flow.
        if (!ts.isIdentifier(reference.expression)) return escapeTrace(member, 'receiver-not-a-named-cell')
        const receiver = valueFlow.targetOf(reference.expression)
        if (receiver?.symbol) receivers.add(receiver.symbol)
        continue
      }
      if (ts.isIdentifier(reference)) {
        const parent = reference.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === reference && counted.has(parent)) continue
        if (ts.isPropertyAssignment(parent) && (parent.name === reference || parent.initializer === reference)) continue
        if (ts.isShorthandPropertyAssignment(parent) && parent.name === reference) continue
        return escapeTrace(member, `identifier-use:${ts.SyntaxKind[parent.kind]}`)
      }
      return escapeTrace(member, `reference-kind:${ts.SyntaxKind[reference.kind]}`)
    }
    // A factory result can be safely kept as a record while its members are
    // read, but passing the record itself through another cell/API is an
    // escape the member census cannot enumerate.  Check the shared reference
    // inventory for every named receiver discovered above; a property read
    // is a closed use, every other use is a leak (including object spread,
    // assignment, and an unknown call argument).
    if (receivers.size === 0) return escapeTrace(member, 'no-named-receivers')
    for (const receiver of receivers) {
      if (!cellHoldsOnlyAllocations(receiver, new Set())) return escapeTrace(member, 'receiver-holds-more-than-allocations')
      const references = valueFlow.referencesToSymbol(receiver)
      if (references.length === 0) return escapeTrace(member, 'receiver-has-no-references')
      for (const reference of references) {
        if (!ts.isIdentifier(reference)) continue
        const type = checker.getTypeAtLocation(reference)
        if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return escapeTrace(member, `receiver-${receiver.name}-is-any`)
        const parent = reference.parent
        if (ts.isVariableDeclaration(parent) && parent.name === reference) continue
        if (ts.isBindingElement(parent) && parent.name === reference) continue
        // A parameter's own name declares the cell; it is no more a use of the
        // record than a variable declaration's name is. Omitting it refused
        // every receiver that arrives as a parameter, which is every receiver
        // a factory result is passed to.
        if (ts.isParameter(parent) && parent.name === reference) continue
        if (ts.isPropertyAccessExpression(parent) && parent.expression === reference) continue
        return escapeTrace(member, `receiver-use:${ts.SyntaxKind[parent.kind]}`)
      }
    }
    return true
  }

  /** The member symbol published by an object-literal property value. */
  const publishedMemberOf = (reference: ts.Expression): ts.Symbol | null => {
    const parent = reference.parent
    if (ts.isPropertyAssignment(parent) && parent.initializer === reference) {
      const name = parent.name
      if (!ts.isIdentifier(name) && !ts.isStringLiteralLike(name) && !ts.isNumericLiteral(name)) return null
      return checker.getTypeAtLocation(parent.parent).getProperty(name.text) ?? null
    }
    if (ts.isShorthandPropertyAssignment(parent) && parent.name === reference) {
      return checker.getTypeAtLocation(parent.parent).getProperty(parent.name.text) ?? null
    }
    return null
  }

  const isDirectReturnedPublication = (reference: ts.Expression): boolean => {
    const parent = reference.parent
    if (!ts.isPropertyAssignment(parent) && !ts.isShorthandPropertyAssignment(parent)) return false
    const objectLiteral = parent.parent
    return (
      ts.isObjectLiteralExpression(objectLiteral) &&
      ts.isReturnStatement(objectLiteral.parent) &&
      objectLiteral.parent.expression === objectLiteral
    )
  }

  /** Match an inferred member through its stable declaration, not Symbol identity. */
  // `publishedUnderMember` is complete before any round asks it, so which
  // published members share a declaration is indexed once, by declaration,
  // instead of scanned in full on every miss. A member's answer still joins
  // the matching members in the map's own order: the ordinals sort it back.
  let publishedByDeclaration: Map<ts.Declaration, number[]> | null = null
  let publishedValues: ReadonlySet<ts.SignatureDeclaration>[] = []
  const publishedDeclarationIndex = (): Map<ts.Declaration, number[]> => {
    if (publishedByDeclaration !== null) return publishedByDeclaration
    const byDeclaration = new Map<ts.Declaration, number[]>()
    const values: ReadonlySet<ts.SignatureDeclaration>[] = []
    for (const [candidate, published] of aliasEvidence.publishedUnderMember) {
      const ordinal = values.length
      values.push(published)
      for (const declaration of candidate.declarations ?? []) {
        const ordinals = byDeclaration.get(declaration)
        if (ordinals === undefined) byDeclaration.set(declaration, [ordinal])
        else if (ordinals[ordinals.length - 1] !== ordinal) ordinals.push(ordinal)
      }
    }
    publishedValues = values
    publishedByDeclaration = byDeclaration
    return byDeclaration
  }
  const publishedDeclarationsFor = (member: ts.Symbol): ReadonlySet<ts.SignatureDeclaration> | undefined => {
    const direct = aliasEvidence.publishedUnderMember.get(member)
    if (direct) return direct
    const declarations = member.declarations ?? []
    if (declarations.length === 0) return undefined
    const index = publishedDeclarationIndex()
    let matched: number[] | null = null
    for (const declaration of declarations) {
      const ordinals = index.get(declaration)
      if (ordinals === undefined) continue
      if (matched === null) matched = []
      for (const ordinal of ordinals) if (!matched.includes(ordinal)) matched.push(ordinal)
    }
    if (matched === null) return undefined
    matched.sort((a, b) => a - b)
    const result = new Set<ts.SignatureDeclaration>()
    for (const ordinal of matched) for (const value of publishedValues[ordinal]!) result.add(value)
    return result
  }

  const callbackContracts = new Map<ts.SignatureDeclaration, readonly CallbackParameterContract[] | null>()
  const memberOpenUses = new Map<ts.SignatureDeclaration, { readonly reference: ts.Expression; readonly kind: string }[]>()
  const contractsFor = (declaration: ts.SignatureDeclaration): readonly CallbackParameterContract[] | null => {
    const cached = callbackContracts.get(declaration)
    if (cached !== undefined) return cached
    let result = callbackParameterContractsFor(checker, valueFlow, declaration, new Set(callsByDeclaration.get(declaration) ?? []))
    if (!result && stockSetKeyAt && protocolLedger && (ts.isFunctionExpression(declaration) || ts.isArrowFunction(declaration))) {
      const proof = protocolLedger.capture(() => {
        const owner = sourceValueSessionOf(checker, valueFlow).stockSetCallbackAllocationsOf(declaration)
        if (!owner?.length) return null
        const key = stockSetKeyAt(owner[0]!)
        return key && !isUnusableEvidence(key) && owner.every((allocation) => stockSetKeyAt(allocation) === key) ? key : null
      })
      if (proof.value !== null) result = [{ stockSetKey: proof.value, requirements: proof.requirements }]
    }
    callbackContracts.set(declaration, result)
    return result
  }
  const escapeReason = (declaration: ts.SignatureDeclaration, requireCountedReferences = false): string | null => {
    memberOpenUses.delete(declaration)
    if (ts.isMethodSignature(declaration)) {
      // An interface has no executable body to escape. Its physical call
      // frame can follow the caller census only when the joint value graph
      // closes every receiver and implementation used through this signature.
      const calls = callsByDeclaration.get(declaration) ?? []
      const sourceValues = sourceValueSessionOf(checker, valueFlow)
      return calls.length > 0 &&
        calls.every(
          (call) =>
            ts.isCallExpression(call) && sourceValues.ownsInvocation(call) && (sourceValues.invocationTargetsOf(call)?.length ?? 0) > 0
        )
        ? null
        : 'function-escapes:uncounted-member-reference'
    }
    const name = nameOfCallable(declaration)
    if (!name)
      return !requireCountedReferences && contractsFor(declaration) !== null
        ? null
        : `function-escapes:unnamed:${declaration.parent ? ts.SyntaxKind[declaration.parent.kind] : 'root'}`
    const symbol = checker.getSymbolAtLocation(name)
    if (!symbol) return 'function-escapes:no-symbol'
    const calls = callsByDeclaration.get(declaration) ?? []
    // The receiving formal publishes a complete callback input contract only
    // when every use of this function is accounted for by the shared flow.
    // This is parameter evidence, not the stricter single-publication proof
    // used by factory/receiver analyses elsewhere in this census.
    const memberClosed = (member: ts.Symbol): boolean =>
      hasClosedMemberCallableUses(
        checker,
        valueFlow,
        member,
        new Set(calls),
        memberClosureReceiverTypeAt,
        implicitArgumentsUsesAt,
        (reference, kind) => {
          const path = memberOpenUses.get(declaration) ?? []
          if (!path.some((entry) => entry.reference === reference && entry.kind === kind)) path.push({ reference, kind })
          memberOpenUses.set(declaration, path)
        }
      )
    // A method is carried by every instance of its class family, and one that
    // never names `.m` still hands unknown code a way to call it: after
    // `globalThis.unknownConsumer( new A() )` that code can run `m` with any
    // argument, or replace it on the shared prototype. The member-name
    // inventory below sees only the mentions; the member proof also walks
    // every construction of the family -- the obligation a function-valued
    // slot already owes just below.
    // ⛔ UNSOUND MEASUREMENT ARM (`GEA_MEMBER_ESCAPE_FORCE=<member>[,<member>]|*`):
    // prices what the member-closure obligation alone is holding open, for one
    // named method or for all of them. Never set it for a build whose output is
    // kept -- it admits a method the program can replace, or call with
    // arguments no site here counted.
    const escapeForce = process.env['GEA_MEMBER_ESCAPE_FORCE']
    const forced = escapeForce !== undefined && (escapeForce === '*' || escapeForce.split(',').includes(symbol.getName()))
    if (ts.isMethodDeclaration(declaration) && !forced && !memberClosed(symbol)) return 'function-escapes:uncounted-member-reference'
    // An export is a mention no expression spells. Code outside the stated
    // module set can call it -- `inProgramImportReferencesOf` answers null
    // then -- and every in-program importer's mention must be a counted call,
    // exactly as the declaring module's own mentions are below.
    if (ts.isFunctionDeclaration(declaration) && isModuleExportedDeclaration(checker, declaration, symbol)) {
      const imported = inProgramImportReferencesOf(checker, valueFlow, declaration)
      if (imported === null) return 'function-escapes:exported'
      const callees = new Set<ts.Node>(
        calls.map((call) => (ts.isCallExpression(call) || ts.isNewExpression(call) ? call.expression : call))
      )
      if (!imported.every((mention) => callees.has(mention))) return 'function-escapes:uncounted-import'
    }
    if (!requireCountedReferences && contractsFor(declaration) !== null) return null
    const publication = declaration.parent
    const inlineMemberPublication =
      (ts.isPropertyAssignment(publication) && publication.initializer === declaration) ||
      (ts.isBinaryExpression(publication) &&
        publication.right === declaration &&
        publication.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        (ts.isPropertyAccessExpression(publication.left) || ts.isElementAccessExpression(publication.left)))
    const publishedMember = ts.isPropertyAssignment(publication)
      ? checker.getSymbolAtLocation(publication.name)
      : ts.isBinaryExpression(publication) && ts.isPropertyAccessExpression(publication.left)
        ? checker.getSymbolAtLocation(publication.left.name)
        : ts.isBinaryExpression(publication) && ts.isElementAccessExpression(publication.left)
          ? checker.getSymbolAtLocation(publication.left)
          : undefined
    if ((ts.isArrowFunction(declaration) || ts.isFunctionExpression(declaration)) && inlineMemberPublication && !publishedMember)
      return 'function-escapes:unresolved-published-member'
    if ((ts.isArrowFunction(declaration) || ts.isFunctionExpression(declaration)) && inlineMemberPublication && publishedMember) {
      const wrapperCalls =
        ts.isFunctionExpression(declaration) && !declaration.name ? commonJsDirectCallSitesOf(checker, valueFlow, declaration) : null
      // The assignment's exports receiver is synthetic. Its source module
      // already proves every reader and direct activation of this exact slot.
      if (wrapperCalls?.length && wrapperCalls.every((call) => calls.includes(call))) return null
      if (!memberClosed(publishedMember)) return 'function-escapes:uncounted-member-reference'
    }
    const counted = new Set<ts.Node>(calls.map((call) => (ts.isCallExpression(call) || ts.isNewExpression(call) ? call.expression : call)))
    // Ordinary inference keeps its member-name inventory. The strict path
    // needs full declaration-keyed expression references to prove publication
    // closure, including shorthand values and receiver aliases.
    const references = requireCountedReferences
      ? (symbol.declarations ?? []).flatMap((declaration) => valueFlow.referencesToDeclaration(declaration))
      : valueFlow.memberReferencesToSymbol(symbol)
    for (const reference of references) {
      if (counted.has(reference)) continue
      if (requireCountedReferences) {
        if (reference === name || isTypePositionReference(reference)) continue
        const access = reference.parent
        // `export { f }`, `export { f as g } from`, `import { f }`: the binding,
        // not a use. It is closed when nothing outside the stated module set
        // can reach it and every importer mention it leads to is counted.
        if (ts.isExportSpecifier(access) || ts.isImportSpecifier(access) || ts.isImportClause(access) || ts.isNamespaceImport(access)) {
          const exposure = inProgramImportReferencesOf(checker, valueFlow, ts.isExportSpecifier(access) ? access : declaration)
          if (exposure !== null && exposure.every((mention) => counted.has(mention))) continue
          return 'function-escapes:uncounted-import'
        }
        if ((ts.isCallExpression(access) || ts.isNewExpression(access)) && isCalleeOf(reference, access) && counted.has(access.expression))
          continue
        if (ts.isPropertyAccessExpression(access) && access.name === reference && counted.has(access)) continue
        const publishedMember = publishedMemberOf(reference)
        const publicationOwner = publishedMember?.declarations?.[0] && ancestorWhere(publishedMember.declarations[0], isTrackedCallable)
        if (publishedMember && publicationOwner === declaration && isDirectReturnedPublication(reference)) continue
        // The record's uses reach past one cell -- a factory's `State` record
        // handed to a `Textures` factory and kept on `renderer.state` -- and the
        // shared member proof is the one that walks call arguments and
        // fields: every mention of the slot a counted call, every receiver of
        // the record closed.
        if (
          publishedMember &&
          publishedDeclarationsFor(publishedMember)?.has(declaration) === true &&
          (publishedMemberUsesAreCounted(publishedMember, counted) || memberClosed(publishedMember))
        )
          continue
        // WHICH half of the published-member proof failed is the only thing a
        // reader needs here, and the refusal string cannot carry it: all four
        // ways to miss spell the same word. A factory's `arguments`
        // shims were refused here and nothing said which.
        if (process.env['GEA_ESCAPE_DEBUG']) {
          const site = reference.getSourceFile()
          console.error(
            `[ESCAPE] ${nameOfCallable(declaration)?.getText() ?? '<anonymous>'} uncounted at ` +
              `${site.fileName.split('/').pop()}:${site.getLineAndCharacterOfPosition(reference.getStart()).line + 1} ` +
              `"${reference.parent?.getText().replace(/\s+/g, ' ').slice(0, 60) ?? ''}" ` +
              `published=${publishedMember ? publishedMember.name : 'none'} ` +
              `owns=${publishedMember ? String(publishedDeclarationsFor(publishedMember)?.has(declaration) === true) : '-'} ` +
              `usesCounted=${publishedMember ? String(publishedMemberUsesAreCounted(publishedMember, counted)) : '-'} ` +
              `memberClosed=${publishedMember ? String(memberClosed(publishedMember)) : '-'}`
          )
        }
        return 'function-escapes:uncounted-reference'
      }
      if ((ts.isIdentifier(reference) || ts.isPrivateIdentifier(reference)) && isBindingOnlyReference(reference)) continue
      if (isTypePositionReference(reference)) continue
      const parent = reference.parent
      if (parent && (ts.isCallExpression(parent) || ts.isNewExpression(parent)) && isCalleeOf(reference, parent)) continue
      return `function-escapes:${parent ? ts.SyntaxKind[parent.kind] : 'root'}`
    }
    return null
  }

  /**
   * A resolver, in one of the two strengths this census needs.
   *
   * `lateAssignment` is the difference, and it is a soundness boundary rather
   * than a tuning knob. `let extensions;` filled later by `extensions = new
   * Extensions( gl )` tells you exactly what the CALL passes -- the call
   * is downstream of the assignment -- so binding a parameter from it is right.
   * It does not tell you what the variable's own CELL holds, because that cell
   * begins empty. Publishing the assignment's type for the cell asks the
   * compiler to convert `null` into a `class-ref`, which is what preflight
   * reported the moment this was tried both ways: twelve new
   * `binding-read-conversion:null->...` obligations, one per late-filled
   * binding.
   *
   * So the strong resolver propagates and the weak one publishes. A variable
   * the weak resolver will not answer for stays exactly as it is today --
   * boxed -- and the unboxing happens at the call boundary, where the value
   * really has arrived.
   */
  /**
   * `this`, read at its own keyword inside an ordinary (non-static) class
   * method, checks as the POLYMORPHIC self type -- `typeToString` spells it
   * literally `this` -- because the checker is answering for every possible
   * subclass, not this one. That is the right answer for the METHOD's own
   * signature, but wrong the moment `this` is READ as a plain value and
   * handed somewhere else: `object.onUpdate( this, object )` passes
   * the calling `Renderer`, not an unspellable self-type, and a parameter
   * bound from it must carry the concrete class the same way any other
   * argument's checker type does.
   *
   * Mirrors `structural-receiver.ts`'s `implicitReceiverOf`, which resolves
   * the identical instance case to `checker.getDeclaredTypeOfSymbol` on the
   * owning class for the ABI's receiver frame; this is the same fact, read
   * for a value use rather than a calling convention. Deliberately narrow:
   * only the plain instance-method shape is resolved here, and everything
   * else -- static methods, object-literal methods, a `this` the checker
   * cannot place at all -- falls through to the checker's own answer
   * unchanged.
   */
  // Memoized because it is a pure function of the node and this census's own
  // checker, and `known` -- which asks it for every `this` it meets -- runs
  // thousands of times per sweep. Each miss walks the AST to the enclosing
  // non-arrow function, which for a `this` deep inside a method body is the
  // whole chain of enclosing nodes, re-walked per mention.
  const concreteThisTypes = new WeakMap<ts.Node, ts.Type | null>()
  const concreteThisTypeOf = (keyword: ts.Node): ts.Type | null => {
    const known = concreteThisTypes.get(keyword)
    if (known !== undefined) return known
    if (concreteThisTypes.has(keyword)) return null
    const answer = concreteThisTypeUncached(keyword)
    concreteThisTypes.set(keyword, answer)
    return answer
  }
  const concreteThisTypeUncached = (keyword: ts.Node): ts.Type | null => {
    const frame = ancestorWhere(keyword, (node): node is ts.SignatureDeclaration => ts.isFunctionLike(node) && !ts.isArrowFunction(node))
    if (frame === undefined || !ts.isFunctionLike(frame)) return null
    if (isStaticClassMember(frame)) return null
    const holder = frame.parent
    if (!ts.isClassDeclaration(holder) && !ts.isClassExpression(holder)) return null
    if (!holder.name) return null
    const symbol = checker.getSymbolAtLocation(holder.name)
    return symbol ? checker.getDeclaredTypeOfSymbol(symbol) : null
  }
  /** `GEA_KNOWN_DEBUG=<identifier>` reports, for every mention of that name,
   * what the checker answers, whether the vacuous-evidence guard fires, and
   * what the upstream round already knew -- which is the one place a fact that
   * exists in the settled census but not in a proof shows itself. Read once:
   * `known` runs thousands of times per sweep. */
  const watchedBinding = process.env['GEA_KNOWN_DEBUG']
  const guardedNativeFieldTypes = new WeakMap<
    ts.PropertyAccessExpression,
    { readonly value: ts.Type | null; readonly requirements: readonly IntrinsicProtocolRequirement[] }
  >()
  const guardedNativeFieldTypeAt = (access: ts.PropertyAccessExpression): ts.Type | null => {
    if (
      !protocolLedger ||
      (checker.getTypeAtLocation(access).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 ||
      ts.isPropertyAccessChain(access) ||
      (!ts.isIdentifier(access.expression) && !ts.isPropertyAccessExpression(access.expression))
    )
      return null
    let proof = guardedNativeFieldTypes.get(access)
    if (!proof) {
      proof = protocolLedger.capture(() => {
        const session = sourceValueSessionOf(checker, valueFlow)
        const receiver = access.expression
        if (sourceNativeOrdinaryResultPropertyKnown(valueFlow, access.name.text)) {
          const native = session.authenticatedNativeValueTypeOf(access)
          if (native && !isUnusableEvidence(native)) return native
        }
        // A named Get through an already-selected field may complete with a
        // native value even when the intermediate object has no checker type.
        // Query the actual nested Get, including its access effects, before
        // supplying the normal result's type.
        const values = ts.isPropertyAccessExpression(receiver)
          ? session.guardedFieldReadValuesOf(receiver) && session.valuesOf(access)
          : session.guardedFieldReadValuesOf(access)
        if (!values?.every(ts.isExpression)) return null
        let native = false
        const types: ts.Type[] = []
        for (const value of values) {
          if (value.kind === ts.SyntaxKind.NullKeyword) types.push(checker.getNullType())
          else if (ts.isVoidExpression(value)) types.push(checker.getUndefinedType())
          else {
            let type = checker.getTypeAtLocation(value)
            if (isUnusableEvidence(type)) {
              const recovered = session.authenticatedNativeValueTypeOf(value)
              if (!recovered) return null
              type = recovered
            } else if (
              !((ts.isCallExpression(value) || ts.isNewExpression(value)) && session.nativeFactoryAllocationOf(value)) &&
              !session.nativeOrdinaryPropertyRead(value)
            )
              return null
            if (isUnusableEvidence(type) || annotationStatesNothing(checker, value, type) || isUnreducedTypeForm(type)) return null
            native = true
            types.push(type)
          }
        }
        return native ? checkerUnionOf(checker, types) : null
      })
      guardedNativeFieldTypes.set(access, proof)
    }
    return proof.value !== null && protocolLedger.include(proof.requirements) ? proof.value : null
  }
  const createResolver = (lateAssignment: boolean) => {
    // Memoized per round: a binding learned this round changes what a later
    // question answers, so a memo that outlived the round would answer with the
    // previous round's smaller view.
    let memo = new NullableMemo<ts.Node, ts.Type>()
    const resolving = new Set<ts.Node>()

    /**
     * The type this node holds, following a bound parameter through the
     * expressions computed from it.
     *
     * Every step delegates to the checker: a member is `getTypeOfPropertyOfType`,
     * a call is the return type of a signature the checker resolved. The walk
     * bottoms out ONLY at a bound parameter -- a node whose chain does not reach
     * one answers `null` and keeps the checker's own answer -- which is what
     * keeps a genuinely dynamic value dynamic.
     */
    const resolve = (node: ts.Node): ts.Type | null => {
      const cached = memo.get(node)
      if (cached !== undefined) return cached
      if (resolving.has(node)) return null
      if (readsStatedDynamicValue(upstream.statedTypeAt, node)) {
        memo.set(node, null)
        return null
      }
      resolving.add(node)
      const answer = compute(node)
      resolving.delete(node)
      memo.set(node, answer)
      return answer
    }

    /**
     * The checker's answer when it is a real one, so a resolved chain stops as
     * soon as a type is known -- or, when the checker has nothing, the
     * upstream census's answer for this exact node. `upstream` is a settled
     * prior round (or `emptyParameterBindingCensus`, which always answers
     * `null` and changes nothing): consulting it here, ahead of this
     * resolver's own machinery, is what lets a second round see a fact only
     * `return-bindings.ts`/`local-bindings.ts` derived -- without this
     * resolver having to reconstruct that fact itself.
     */
    const known = (node: ts.Node): ts.Type | null => {
      if (watchedBinding !== undefined && ts.isIdentifier(node) && node.text === watchedBinding) {
        const held = checker.getTypeAtLocation(node)
        const file = node.getSourceFile()
        process.stderr.write(
          `[KNOWN] ${file.fileName.split('/').pop()}#${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ` +
            `checker=${checker.typeToString(held).slice(0, 30)} unusable=${isUnusableEvidence(held)} ` +
            `vacuous=${annotationStatesNothing(checker, node, held)} upstream=${(() => {
              const answer = upstream.typeAt(node)
              return answer ? checker.typeToString(answer).slice(0, 40) : 'null'
            })()}\n`
        )
      }
      const argument = implicitArgumentsReadTypeAt(checker, node, (owner) => upstream.implicitArgumentsTupleAt?.(owner) ?? null)
      if (argument) return argument
      // A read of a field the prior round widened to `any` (and of anything
      // read off it) is typed by the checker from the field's narrow inference;
      // it carries whatever the field holds, exactly as an `any` read does.
      if (readsStatedDynamicValue(upstream.statedTypeAt, node)) return null
      const type =
        (node.kind === ts.SyntaxKind.ThisKeyword ? concreteThisTypeOf(node) : null) ??
        objectAssignTargetType(checker, node) ??
        checker.getTypeAtLocation(node)
      // `annotationStatesNothing` beside `isUnusableEvidence`, both halves of
      // the one shared rule: a vacuous type (`Object`, `{}`, bare `object`)
      // is not merely non-evidence -- handed to a `widestOf` join it
      // DOMINATES, because every type is assignable to it, so one vacuous
      // call site out-votes every real one. The layout resolver and the two
      // write-set censuses already ask both halves; this asking one was
      // drift. See `field-bindings.ts`'s `known` for the measured case.
      if (isUnusableEvidence(type) || annotationStatesNothing(checker, node, type)) return upstream.typeAt(node)
      // A bound parameter's DECLARED type can be one TypeScript widened from a
      // default value -- `constructor( parameters = {} )` declares `{}`, a type
      // with no members, so every `parameters.canvas` reading through it finds
      // nothing. When the checker is reporting that declared type UNCHANGED at
      // this site, the census knows better and should answer.
      //
      // The equality test is what keeps flow narrowing intact: a site where the
      // checker narrowed the value reports a DIFFERENT type than the
      // declaration, and there the checker is right and this defers to it. A
      // census that always won would silently discard every narrowing in the
      // program.
      if (ts.isIdentifier(node)) {
        const declaration = declarationOf(node)
        if (declaration && ts.isParameter(declaration) && bindings.has(declaration)) {
          if (checker.getTypeAtLocation(declaration) === type) return null
        }
        // A name bound by a parameter's implied pattern is typed by the
        // checker from the pattern's SHAPE (`any`, `any[]` for a rest
        // element), which is the silhouette `impliedPatternParameterOf`
        // exists to see through; the pattern's own read is the answer.
        if (declaration && ts.isBindingElement(declaration) && impliedPatternElementRootOf(checker, declaration) !== null) return null
      }
      if (ts.isArrayLiteralExpression(node)) {
        const element = inlineArrayElementAt?.(node)
        if (element) return arrayTypeWithElement(checker, element) ?? type
      }
      // The checker's `any[]` for an `Array.from` it instantiated over an
      // `any` source is not what the census knows the source holds: the
      // resolver's own answer (`arrayFromCopyTypeAt`) is.
      if (ts.isCallExpression(node) && arrayFromCopyTypeAt(checker, node, (operand) => known(operand) ?? resolve(operand)) !== null)
        return null
      return type
    }

    const declarationOf = (node: ts.Identifier): ts.Declaration | null => {
      // `{ x }` reads the binding `x` exactly as `{ x: x }` does; the name's
      // own symbol is the literal's property, which holds no cell.
      const symbol = valueSymbolAt(checker, node, hostProvided)
      const declarations = symbol?.declarations
      return declarations && declarations.length === 1 ? (declarations[0] ?? null) : null
    }

    /**
     * The type of one member of a resolved receiver.
     *
     * `getPropertyOfType` answers with the symbol and `getTypeOfSymbolAtLocation`
     * types it at the site that reads it, which is the pair the checker exposes
     * for exactly this question -- the same answer it computed to check the
     * access, read back rather than recomputed.
     */
    /**
     * The expression a literal member was written with -- `{ color: cb }`, or
     * shorthand `{ cb }` -- or `null` for any other declaration form.
     * `field-bindings.ts` states the same shape for the same reason.
     */
    const literalMemberInitializerOf = (member: ts.Symbol | undefined): ts.Expression | null => {
      const declaration = member?.valueDeclaration
      if (!declaration) return null
      if (ts.isPropertyAssignment(declaration)) return declaration.initializer
      if (ts.isShorthandPropertyAssignment(declaration)) return declaration.name
      return null
    }
    const resolvingLiteralMembers = new Set<ts.Node>()
    /**
     * A member read, answered by the checker -- and, where the checker has no
     * answer, by what the literal actually PUT there.
     *
     * The checker widens an object literal's member to `any` as soon as its
     * initializer is untyped, and in JavaScript a factory's product is exactly
     * that: `function ColorBuffer() { return { setClear: function (...) {} } }`
     * called with `new` has no construct signature, so `cb` is `any` to the
     * checker and so is `{ color: cb }.color`. This census has ALREADY resolved
     * `cb` to the literal it holds -- that is what it exists to do -- and
     * throwing that away at the property assignment is what made
     * `state.buffers.color.setClear(...)` unattributable, leaving every method
     * on such factory-built literals with no call sites and all their
     * parameters dynamic.
     *
     * Asked only where the checker's own answer is unusable, so nothing that
     * already had a type changes; the recursion guard is for a literal whose
     * member initializer reads back through the same member.
     */
    const propertyTypeOf = (receiver: ts.Type, name: string, at: ts.Node): ts.Type | null => {
      const answer = memberTypeOf(checker, receiver, name, at, valueFlow, upstream)
      if (answer !== null && !isUnusableEvidence(answer)) return answer
      // A member only some classes of the receiver's closed family declare:
      // `shape.version` read through a base-class `Shape`. See
      // `flow/class-family-member-read.ts`.
      const family = answer === null ? classFamilyMemberReadTypeOf(checker, valueFlow, receiver, name, upstream) : null
      if (family !== null) return family
      const written = literalMemberInitializerOf(checker.getPropertyOfType(checker.getApparentType(receiver), name))
      if (written === null || resolvingLiteralMembers.has(written)) return answer
      resolvingLiteralMembers.add(written)
      try {
        const resolved = known(written) ?? resolve(written)
        return resolved !== null && !isUnusableEvidence(resolved) ? resolved : answer
      } finally {
        resolvingLiteralMembers.delete(written)
      }
    }

    /**

     * What a function actually returns, when its declared return type is `any`.

     *

     * Only the `return` statements of THIS function: a nested function's returns

     * belong to it, and walking into one would attribute its answer to the wrong

     * frame. Agreement is required for the same reason it is required of a

     * parameter's call sites -- two different types are two answers, and picking

     * one is guessing. A bare `return;` among them is a refusal rather than an

     * agreement: it means the function also returns `undefined`, which the

     * agreed type does not describe.

     */

    const resolvedReturnTypeOf = (declaration: ts.SignatureDeclaration): ts.Type | null => {
      const body = 'body' in declaration ? (declaration.body as ts.Block | ts.Expression | undefined) : undefined

      if (!body) return null

      if (!ts.isBlock(body)) return known(body) ?? resolve(body)

      const returnedTypes: ts.Type[] = []

      let sawReturn = false

      let refused = false

      const walk = (node: ts.Node): void => {
        if (refused) return

        if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node))
          return

        if (ts.isReturnStatement(node)) {
          sawReturn = true

          if (!node.expression) {
            refused = true

            return
          }

          const returned = known(node.expression) ?? resolve(node.expression)

          if (!returned || isUnusableEvidence(returned)) refused = true
          else returnedTypes.push(returned)

          return
        }

        ts.forEachChild(node, walk)
      }

      ts.forEachChild(body, walk)

      return refused || !sawReturn ? null : widestOf(checker, returnedTypes)
    }

    /**
     * What a `var`/`let`/`const` cell holds, read from EVERY write to it.
     *
     * Its initializer is one write; so is every later assignment. `let gl =
     * context; ... gl = getContext( contextName, contextAttributes );`
     * writes twice, and reading only the initializer would
     * describe a value the program does not have -- the second write is how a
     * context that arrived as `null` gets created, and the cell has to hold
     * both. The writes settling on one carrier is the answer (`widestOf`);
     * anything else is refused.
     *
     * Both the declaration node and every identifier that reads the binding
     * route through here, because they are one cell and one carrier. Answering
     * the declaration from its initializer while answering references from the
     * whole write set is two authorities on one storage location, which is how
     * a cell gets a non-optional carrier and a `null` written into it.
     *
     * `let extensions, capabilities, state, info;` filled later inside
     * `initGLContext()` is the same rule with no initializer among the writes,
     * and it is the hop every chain into a factory's sub-modules passes through --
     * which is exactly why only the propagating resolver may use it. See
     * `createResolver`.
     */
    const writeSetTypeOf = (declaration: ts.VariableDeclaration): ts.Type | null => {
      if (declaration.type) return null
      if (!declaration.initializer && !lateAssignment) return null
      const edges = valueFlow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
      if (edges.some((write) => write.value === null)) return null
      const writes = edges.flatMap((write) => (write.value === null ? [] : [write.value]))
      if (writes.length === 0) return null
      const writtenTypes: ts.Type[] = []
      for (const write of writes) {
        const written = known(write) ?? resolve(write)
        if (!written || isUnusableEvidence(written)) return null
        writtenTypes.push(written)
      }
      return widestOf(checker, writtenTypes)
    }

    /**
     * The value a whole binding pattern reads out of: a parameter's own bound
     * slot, an outer element's resolved type for a nested pattern, or a
     * declaration's initializer. The pattern node itself resolves to this so
     * a producer asking `typeAt(pattern)` for the base of its steps gets the
     * census's answer rather than the checker's implied-shape type.
     */
    const patternHoldersOf = (pattern: ts.BindingPattern): readonly ts.Type[] | null => {
      const root = pattern.parent
      if (ts.isParameter(root)) {
        // A disagreement the census settled as SYNTHESIZED arms has no single
        // `ts.Type` (`unionArms`), so the pattern reads out of every arm and
        // joins what it finds -- `f([1, 2])` next to `f([])` is that shape.
        const bound = bindings.get(root)
        if (bound) return [bound]
        const arms = unionArms.get(root)
        if (arms) return arms
        // A declared or contextual array parameter already has a type, so
        // it needs no call-site inference. Its positions still need the same
        // absence proof as a local pattern: in rows.reduce((acc, [a, b]) =>
        // f(acc, a, b), ...), a short row must pass undefined to f's default.
        // A fixed tuple or a pattern's implied tuple is not such an array.
        const stated = checker.getNonNullableType(checker.getTypeAtLocation(root))
        return checker.isArrayType(stated) ? [stated] : null
      }
      const holder = ts.isBindingElement(root)
        ? (known(root) ?? resolve(root))
        : ts.isVariableDeclaration(root) && root.initializer
          ? (exactEmptyObjectLiteralType(checker, root.initializer) ?? known(root.initializer) ?? resolve(root.initializer))
          : null
      return holder ? [holder] : null
    }
    const patternHolderOf = (pattern: ts.BindingPattern): ts.Type | null => {
      const holders = patternHoldersOf(pattern)
      return holders && holders.length === 1 ? (holders[0] ?? null) : null
    }

    /**
     * An object pattern's NUMERIC key over a plain array -- `[...{ 0: v, 3: y,
     * length: z }] = [7, 8, 9]` -- reads the array's element WITH `undefined`:
     * position 3 of a three-element array is `undefined` to the language, and
     * a read typed bare aborted at runtime ("read of array hole or out-of-range
     * index"). A tuple holder states its positions, so a stated one answers
     * bare and an unstated one `undefined`; every other key (`length`) is an
     * ordinary member read. Published as the element's READ (`patternReadTypes`)
     * so the layout's outranking rule can lift the checker's bare binding.
     */
    const arrayIndexPatternReadOf = (holder: ts.Type, key: string, element: ts.BindingElement): ts.Type | null => {
      if (!/^(0|[1-9][0-9]*)$/.test(key)) return null
      const nonNull = checker.getNonNullableType(holder)
      let read: ts.Type | null = null
      if (checker.isTupleType(nonNull)) {
        const stated = checker.getTypeArguments(nonNull as ts.TupleTypeReference)[Number(key)]
        read = stated === undefined ? checker.getUndefinedType() : checker.getBaseTypeOfLiteralType(stated)
      } else {
        const indexed = checker.getIndexTypeOfType(nonNull, ts.IndexKind.Number)
        if (!indexed || isUnusableEvidence(indexed) || checker.getIndexTypeOfType(nonNull, ts.IndexKind.String)) return null
        read = checker.getNullableType(indexed, ts.TypeFlags.Undefined)
      }
      patternReadTypes.set(element, read)
      if (!element.initializer) return read
      const fallback = defaultWriteOf(element.initializer)
      return fallback ? (joinOfWrites(checker, [withoutUndefinedMember(checker, read), fallback]) ?? read) : read
    }

    /**
     * A key the holder's closed object type declares no member for reads
     * `undefined` -- ECMA-262 `KeyedBindingInitialization` reads through
     * `GetV` and finds nothing, so `const { fn = function () {} } = {}` binds
     * the default. The checker binds the name `any` in a JavaScript file (an
     * error in TypeScript), which was enough to box the default's own
     * function type and every `.name`/call on it. Only a single object type
     * with no member of that name and no index signature of either kind
     * answers; a union, a primitive, or an open dictionary keeps the ordinary
     * member read. `getPropertyOfType` sees the apparent members too, so a
     * `{ toString }` pattern over `{}` still reads `Object.prototype`'s.
     */
    const absentKeyPatternReadOf = (holder: ts.Type, key: string, element: ts.BindingElement): ts.Type | null => {
      const nonNull = checker.getNonNullableType(holder)
      if (isUnusableEvidence(nonNull) || (nonNull.flags & ts.TypeFlags.Object) === 0) return null
      if (
        checker.getPropertyOfType(nonNull, key) ||
        checker.getIndexTypeOfType(nonNull, ts.IndexKind.String) ||
        checker.getIndexTypeOfType(nonNull, ts.IndexKind.Number)
      )
        return null
      const read = checker.getUndefinedType()
      patternReadTypes.set(element, read)
      if (!element.initializer) return read
      return defaultWriteOf(element.initializer) ?? read
    }

    /**
     * One array-pattern element's own type, read out of `holder` the way the
     * language reads it (ECMA-262 IteratorBindingInitialization): a tuple
     * source answers by position; any other array answers its element type
     * WITH `undefined`, because the pattern may run past the array's length
     * and the language binds the name to `undefined` there rather than
     * faulting. A default resolves that absence to the default's own type
     * (`joinOfWrites`, the same nullish-is-absence join a defaulted object
     * element uses in `local-bindings.ts`). A rest element takes the holder's
     * remaining elements, which for a plain array is the same array type.
     */
    const arrayPatternElementTypeOf = (
      holders: readonly ts.Type[],
      element: ts.BindingElement,
      pattern: ts.ArrayBindingPattern
    ): ts.Type | null => {
      const position = pattern.elements.indexOf(element)
      // A parameter's implied pattern reads out of the ARRAY the value is
      // stored as (`impliedPatternElementOfArms`, the same answer the slot
      // takes), not out of the tuple one call site happened to write: the
      // position holds the stored element or nothing, whatever the arms said.
      if (ts.isParameter(pattern.parent) && impliedPatternParameterOf(checker, pattern.parent) !== null && !element.dotDotDotToken) {
        const stored = impliedPatternElementOfArms(checker, holders, pattern)
        if (stored && !isUnusableEvidence(stored)) {
          const own = impliedPatternPositionPresentEverywhere(checker, holders, position)
            ? stored
            : checker.getNullableType(stored, ts.TypeFlags.Undefined)
          patternReadTypes.set(element, own)
          if (!element.initializer) return own
          // The NAME holds the read with its absence replaced by the default
          // (`bodyBindingOf`'s rule for a parameter, one level down): the
          // read is `own`, published above for the pattern step to test,
          // and only a default that itself evaluates to `undefined` can put
          // the absence back. `[[,] = g()]` binding `Generator | undefined`
          // sent the nested pattern reading an optional cursor.
          const fallback = defaultWriteOf(element.initializer)
          return fallback ? (joinOfWrites(checker, [withoutUndefinedMember(checker, own), fallback]) ?? own) : own
        }
      }
      const ownOf = (holder: ts.Type): ts.Type | null => {
        const nonNull = checker.getNonNullableType(holder)
        if (checker.isTupleType(nonNull)) {
          if (element.dotDotDotToken) return null
          const stated = checker.getTypeArguments(nonNull as ts.TupleTypeReference)[position]
          return stated === undefined ? checker.getUndefinedType() : checker.getBaseTypeOfLiteralType(stated)
        }
        const indexed = checker.getIndexTypeOfType(nonNull, ts.IndexKind.Number)
        if (!indexed) {
          // A non-array iterable holder (a generator, a Set, a Map) has no
          // numeric index; a position reads what the holder YIELDS, with
          // `undefined` for a cursor exhausted before it -- the checker binds
          // the name bare, and `var [a, b] = g()` over a one-yield generator
          // then read `0` for `b`. A rest element would need an array of the
          // yield, which no checker API mints, so it stays unanswered.
          if (element.dotDotDotToken) return null
          const yielded = iteratorYieldTypesOf(checker, nonNull, pattern)
          const only = yielded?.length === 1 ? yielded[0] : undefined
          return only && !isUnusableEvidence(only) ? checker.getNullableType(only, ts.TypeFlags.Undefined) : null
        }
        if (isUnusableEvidence(indexed)) return null
        if (element.dotDotDotToken) return nonNull
        return checker.getNullableType(indexed, ts.TypeFlags.Undefined)
      }
      const owns = holders.map(ownOf)
      if (owns.some((type) => type === null)) return null
      // Every arm's position, joined: a position one arm states and another
      // runs past is `T | undefined`, which is what `joinOfWrites` makes of
      // `[T, undefined]` -- the same nullish-is-absence join a default uses.
      const own = owns.length === 1 ? owns[0] : joinOfWrites(checker, owns as ts.Type[])
      if (!own) return null
      patternReadTypes.set(element, own)
      if (!element.initializer) return own
      const fallback = defaultWriteOf(element.initializer)
      return fallback ? (joinOfWrites(checker, [own, fallback]) ?? own) : own
    }

    /** What a default initializer WRITES: a `void` call's value is `undefined`, the language's own answer for it. */
    const defaultWriteOf = (initializer: ts.Expression): ts.Type | null => {
      if ((checker.getTypeAtLocation(initializer).flags & ts.TypeFlags.Void) !== 0) return checker.getUndefinedType()
      return known(initializer) ?? resolve(initializer)
    }

    const compute = (node: ts.Node): ts.Type | null => {
      if (ts.isArrayLiteralExpression(node)) {
        const element = inlineArrayElementAt?.(node)
        return element ? arrayTypeWithElement(checker, element) : null
      }
      if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) {
        return known(node.expression) ?? resolve(node.expression)
      }
      if (ts.isIdentifier(node)) {
        const declaration = declarationOf(node)
        if (!declaration) return null
        if (ts.isElementAccessExpression(node.parent) && node.parent.argumentExpression === node && sourceNumericLoopIndex(valueFlow, node))
          return checker.getNumberType()
        if (ts.isParameter(declaration)) {
          const flowArm = flowArmOf(node, declaration)
          if (flowArm !== null) return flowArm
          if (unionArms.has(declaration) && unionReadArmsOf(node, declaration) === null) return null
          return parameterTypeOf(declaration)
        }
        // A binding holds what is written into it, and EVERY write counts. Its
        // initializer is one; so is every later assignment -- `let gl = context;
        // ... gl = getContext( contextName, contextAttributes );`
        // writes twice, and reading only the initializer would
        // describe a value the program does not have. All the writes agreeing is
        // one answer; anything else is refused rather than merged, because the
        // union that would describe two is not a type this can build without
        // inventing one, and the honest answer to "which of these two" is neither.
        //
        // `let extensions, capabilities, state, info;` filled later inside
        // `initGLContext()` is the same rule with no initializer among the
        // writes, and it is the hop every chain into a factory's sub-modules passes
        // through -- which is exactly why only the propagating resolver may use
        // it. See `createResolver`.
        // A reference to a destructured name is a read of the SAME storage the
        // pattern bound, so it answers with the pattern's own answer. Without
        // this hop the chain stops one step short of everything it was built
        // for: `const { canvas, context } = parameters` binds both names, and
        // then `canvas.getContext( ... )` -- an ordinary reference, three lines
        // down -- resolves to nothing. A later assignment to the name is the
        // same disqualification it is for a `let`: the binding then holds
        // something the pattern's member type does not describe.
        if (ts.isBindingElement(declaration)) {
          const symbol = checker.getSymbolAtLocation(declaration.name)
          // The pattern's own binding and its own default (`[w = c()]`) are
          // recorded at the element's site; the pattern's answer already
          // joins them. Only a write from somewhere ELSE disqualifies.
          if (symbol && valueFlow.writesToSymbol(symbol).some((write) => write.slot === 'whole' && write.site !== declaration)) return null
          return resolve(declaration)
        }
        if (ts.isVariableDeclaration(declaration)) return writeSetTypeOf(declaration)
        return null
      }
      if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) return patternHolderOf(node)
      if (ts.isBindingElement(node)) {
        // `const { canvas, context, antialias } = parameters` binds three names to
        // three members of one value. The member is the answer, and the value is
        // whatever this resolver can make of the pattern's own root.
        const pattern = node.parent
        if (ts.isObjectBindingPattern(pattern)) {
          const holder = patternHolderOf(pattern)
          const key = node.propertyName ?? node.name
          if (!holder || !(ts.isIdentifier(key) || ts.isStringLiteral(key) || ts.isNumericLiteral(key))) return null
          const indexedRead = arrayIndexPatternReadOf(holder, key.text, node)
          if (indexedRead) return indexedRead
          const absentRead = absentKeyPatternReadOf(holder, key.text, node)
          if (absentRead) return absentRead
          return propertyTypeOf(holder, key.text, node)
        }
        const holders = patternHoldersOf(pattern)
        return holders ? arrayPatternElementTypeOf(holders, node, pattern) : null
      }
      if (ts.isPropertyAccessExpression(node)) {
        const receiver = known(node.expression) ?? resolve(node.expression)
        const member = receiver ? propertyTypeOf(receiver, node.name.text, node) : null
        return member === null || isUnusableEvidence(member) ? (guardedNativeFieldTypeAt(node) ?? member) : member
      }
      if (ts.isElementAccessExpression(node) && node.argumentExpression) {
        const receiver = known(node.expression) ?? resolve(node.expression)
        if (!receiver) return null
        // A literal key is a named member spelled with brackets; any other key
        // here is answered by the receiver's index signature.
        const name = literalMemberNameOf(node)
        if (name !== null) return propertyTypeOf(receiver, name, node)
        const key = known(node.argumentExpression) ?? resolve(node.argumentExpression)
        return key ? indexedTypeOf(checker, receiver, key, node, valueFlow, upstream) : null
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const invariant = overloadInvariantReturnTypeAt(checker, node, (operand) => known(operand) ?? resolve(operand))
        // An OPEN invariant is not one: every overload agreeing on the same
        // unreduced type EXPRESSION says nothing about the type. Falls through
        // rather than returning null, so the ordinary path below still gets its
        // turn -- and refuses the same form for the same reason.
        if (invariant && !isUnreducedTypeForm(invariant)) return invariant
        const callee = known(node.expression) ?? resolve(node.expression)
        if (!callee) return null
        // A JavaScript factory called with `new` that returns an object is typed
        // by what it returns, which is why the call signature is consulted for a
        // `new` whose callee declares no construct signature -- `new
        // Extensions( gl )` is `function Extensions( gl ) { ...;
        // return { has, init, get }; }`, and the record it returns is the whole
        // of what the expression holds.
        const constructed = ts.isNewExpression(node) ? callee.getConstructSignatures() : []
        const signatures = constructed.length > 0 ? constructed : callee.getCallSignatures()
        if (signatures.length !== 1) return null
        const signature = signatures[0] as ts.Signature
        const operands = ts.isCallExpression(node) ? invocationOperands.get(node) : undefined
        if (ts.isCallExpression(node) && !operands) return null
        const returned = explicitThisCallReturnType(
          signature,
          operands?.explicitThis ? (known(operands.callee) ?? resolve(operands.callee)) : null
        )
        // `void` and `never` are refused here for the reason `isUnusableEvidence`
        // states, and `any` falls through to the return-expression walk below
        // rather than being refused -- the three answers are not one answer.
        if ((returned.flags & (ts.TypeFlags.Void | ts.TypeFlags.Never)) !== 0) return null
        // A GENERIC signature's declared return is an OPEN FORM, and reading it
        // off the signature publishes the type expression rather than the type.
        // `Reflect.get(pattern, 'route')` is the case: one call signature,
        // `P extends keyof T ? T[P] : any`, and nothing on this walk binds `T`
        // or `P` -- so the census answered a conditional that no later stage
        // can reduce, `structural.ts` refused it as "an anonymous conditional
        // type is still gated on a type parameter", and a program whose call
        // the CHECKER had already reduced to `any` lost its certificate.
        //
        // Refused rather than instantiated: instantiating is what the checker
        // did at the call site, and its answer is the one `layoutTypeAt` falls
        // back to the moment this census declines. Doing it a second time here
        // would be a second authority on the same reduction.
        //
        // Asked of the ANSWER, not of the signature. The signature reached here
        // came off a census-derived callee type, and its `getTypeParameters()`
        // is empty even where its return type is still open -- so gating on the
        // signature being generic left this exact case through.
        if (isUnreducedTypeForm(returned)) return null
        // A stated return type that says NOTHING falls through with `any`, for
        // the same reason and by the same rule. `function makesBag(): object {
        // return { a: 1, b: 2 } }` answered `object` here, and because this
        // census's answer is the FIRST half of the composed view
        // (`composeReturnBindings`), that shadowed the return census's own,
        // already-derived record for the same call -- two authorities on one
        // invocation, which `model/selected-signature.ts` catches fail-closed
        // and pays for by withholding the call AND every binding it feeds.
        if (!isAnyType(returned)) return returned
        // The return type was not written down either. A function's `return`
        // expressions are the same kind of evidence a call's arguments are,
        // and asking them is the same question one frame down: `getContext`
        // returns `canvas.getContext( ... )`, and once `canvas` is known so is
        // this.
        const declared = signature.declaration
        return declared && ts.isFunctionLike(declared) ? resolvedReturnTypeOf(declared) : null
      }
      if (ts.isVariableDeclaration(node)) return writeSetTypeOf(node)
      // Last, and through the SHARED resolver rather than a local reading of
      // these node kinds. `return-bindings.ts` asks the identical question of
      // the identical expressions, and two censuses answering it two ways is
      // the defect class this compiler keeps rediscovering -- so the rule lives
      // in one module and both callers hand it their own operand resolver.
      if (ts.isConditionalExpression(node) || ts.isBinaryExpression(node) || ts.isTemplateExpression(node)) {
        return derivedExpressionType(checker, node, (operand) => known(operand) ?? resolve(operand))
      }
      return null
    }

    return {
      resolve,
      known,
      reset: (): void => {
        memo = new NullableMemo<ts.Node, ts.Type>()
      }
    }
  }

  const propagating = createResolver(true)
  // One pair of key functions per index: the member-closure memo keys on
  // their identity, and a closure minted per proof launch defeats it.
  const propagatingTypeAt = (expression: ts.Expression): ts.Type | null => propagating.known(expression) ?? propagating.resolve(expression)
  const implicitArgumentsUsesAt = (owner: ts.SignatureDeclaration): readonly ts.Identifier[] | undefined =>
    index.implicitArgumentsUses.get(owner)
  // `hasClosedMemberCallableUses`'s memo is keyed in part on THIS function's
  // identity, which is exactly right for a single whole-program authority --
  // but `bindingSweep` below re-derives `propagatingTypeAt`'s answers every
  // round from a GROWING `bindings` map behind the SAME stable reference, so
  // a member whose closure needs a later round's binding got refused once
  // and served that stale refusal forever after, with no further proof
  // activity to show for it. Reassigned once per round (not per proof
  // launch, which would defeat in-round reuse the comment above protects) so
  // each round's improved evidence gets its own cache generation.
  let memberClosureReceiverTypeAt: (expression: ts.Expression) => ts.Type | null = propagatingTypeAt
  const publishing = createResolver(false)

  /**
   * Whether `call` is a recursive call: attributed to `declaration` (true of
   * every call in `callsByDeclaration.get(declaration)` by construction) AND
   * lexically inside `declaration`'s OWN body -- so this is `declaration`
   * calling itself, directly or through a different receiver of the same
   * method (`children[i].traverse( callback )` inside `Node.traverse`'s
   * own body is the same declaration, called again, from within itself).
   *
   * Direct self-reference only, deliberately: mutual recursion (`a` calling
   * `b` calling `a`) needs walking the call graph rather than one
   * containment check, and is worth the extra machinery only once this
   * narrower, measured, cheaply-checked case has proven the shape is worth
   * having at all.
   */
  const isRecursiveCallWithin = (call: ts.CallExpression | ts.NewExpression, declaration: ts.SignatureDeclaration): boolean => {
    const body = 'body' in declaration ? declaration.body : undefined
    if (!body) return false
    for (let current: ts.Node | undefined = call.parent; current; current = current.parent) {
      if (current === body) return true
    }
    return false
  }

  /** Whether `expression` (parens aside) is a bare reference to exactly `parameter`'s own declaration. */
  const referencesParameter = (expression: ts.Expression, parameter: ts.ParameterDeclaration): boolean => {
    let current: ts.Expression = expression
    while (ts.isParenthesizedExpression(current)) current = current.expression
    if (!ts.isIdentifier(current)) return false
    const symbol = checker.getSymbolAtLocation(current)
    const declarations = symbol?.declarations
    return declarations !== undefined && declarations.length === 1 && declarations[0] === parameter
  }

  /**
   * Whether a recursive argument's type depends on `parameter`, through only
   * reference-preserving reads this census can replay after the parameter has
   * a provisional binding. Unlike a bare self-reference, a member/element
   * read is not automatically the same type as its receiver: it may name a
   * different field entirely. This predicate therefore only chooses what to
   * DEFER; `validateDeferredRecursiveArguments` below re-resolves the full
   * expression and proves its resulting type fits before publication.
   */
  const isDerivedFromParameter = (expression: ts.Expression, parameter: ts.ParameterDeclaration): boolean => {
    const seen = new Set<ts.Node>()
    const visit = (node: ts.Expression): boolean => {
      let current = node
      while (
        ts.isParenthesizedExpression(current) ||
        ts.isAsExpression(current) ||
        ts.isTypeAssertionExpression(current) ||
        ts.isNonNullExpression(current) ||
        ts.isSatisfiesExpression(current)
      )
        current = current.expression
      if (seen.has(current)) return false
      seen.add(current)
      if (referencesParameter(current, parameter)) return true
      if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) return visit(current.expression)
      if (!ts.isIdentifier(current)) return false
      const declarations = checker.getSymbolAtLocation(current)?.declarations
      if (!declarations || declarations.length !== 1) return false
      const declaration = declarations[0]
      if (!declaration || (!ts.isVariableDeclaration(declaration) && !ts.isBindingElement(declaration))) return false
      return valueFlow
        .writesToDeclaration(declaration)
        .some((write) => write.slot === 'whole' && write.value !== null && visit(write.value))
    }
    return visit(expression) && !referencesParameter(expression, parameter)
  }

  /**
   * One pass over every call attributed to `declaration`, resolving the
   * argument at `index`. `excludeBackEdges` chooses which of the two
   * readings `agreedArgumentType` (below) is asking for: skipping a back
   * edge -- see the module comment above `isRecursiveCallWithin` -- is the
   * sound, information-ADDING reading, and resolving it like any other
   * argument is the fallback for when a back edge is all the evidence
   * there is. `sawBackEdge` tells the caller whether skipping happened at
   * all, so it can tell "every call was a back edge" (this comes back with
   * an empty `passed` AND `sawBackEdge`) apart from "there were simply no
   * calls" (empty `passed`, no back edge) without re-walking `calls`.
   * `skipSilentSites` is the second such choice; see `EVIDENCE EXHAUSTED`.
   */
  const argumentsByParameter = new Map<ts.ParameterDeclaration, Set<ts.Expression>>()
  const omittedArguments = new Set<ts.ParameterDeclaration>()
  /**
   * A silent site is one the census has no evidence for YET. A site whose
   * argument is a runtime-keyed read (`obj[name]`) or an ambient member the
   * library declares `any` (`desc.value` on lib's PropertyDescriptor) has no
   * evidence to come: the value is dynamic in every authority. Skipping it
   * and binding the parameter from the other sites would unbox the value at
   * this call -- a harness's `isSameValue(desc.value, obj[name])` bound `b` to
   * `string` from `newValue` and aborted on the first numeric `length`.
   */
  const isSuppliedDynamic = (argument: ts.Expression): boolean => {
    let expression: ts.Expression = argument
    while (ts.isParenthesizedExpression(expression)) expression = expression.expression
    const type = checker.getTypeAtLocation(expression)
    if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return false
    if (ts.isElementAccessExpression(expression)) {
      return !ts.isStringLiteralLike(expression.argumentExpression) && !ts.isNumericLiteral(expression.argumentExpression)
    }
    if (ts.isPropertyAccessExpression(expression)) {
      const declaration = checker.getSymbolAtLocation(expression.name)?.valueDeclaration
      return declaration !== undefined && declaration.getSourceFile().isDeclarationFile
    }
    return false
  }
  /**
   * `argument` without its parentheses -- or, when it names a local declared
   * without a type from an index read (`const value = dict[key]; f(value)`),
   * that read. The local-binding census widens such a local for this very use
   * (`registerObservedIndexedAbsence`), so the argument carries the read's
   * absence just as `f(dict[key])` does.
   */
  const indexReadBehind = (argument: ts.Expression): ts.Expression => {
    let expression: ts.Expression = argument
    while (ts.isParenthesizedExpression(expression)) expression = expression.expression
    if (!ts.isIdentifier(expression)) return expression
    const declaration = checker.getSymbolAtLocation(expression)?.valueDeclaration
    if (
      declaration === undefined ||
      !ts.isVariableDeclaration(declaration) ||
      declaration.type !== undefined ||
      ts.getJSDocType(declaration) !== undefined ||
      declaration.initializer === undefined
    )
      return expression
    let initializer: ts.Expression = declaration.initializer
    while (ts.isParenthesizedExpression(initializer)) initializer = initializer.expression
    return initializer
  }
  /**
   * An index-signature read handed to a parameter whose contextual type has a
   * home for `undefined` (`unknown`, `any`, or an explicit `undefined`). The
   * read's producer publishes it as `T | undefined` there
   * (`properties.ts`'s `observablyAbsentElementTypeOf`), because a missing key
   * is `undefined`, not `T`; the parameter must hold that absence too.
   */
  const passesAbsentIndexRead = (argument: ts.Expression, resolved: ts.Type): boolean => {
    const read = indexReadBehind(argument)
    if (!ts.isElementAccessExpression(read) && !ts.isPropertyAccessExpression(read)) return false
    if (holdsUndefined(resolved)) return false
    if (!flowsIntoUndefinedHome(checker, argument)) return false
    const receiver = checker.getTypeAtLocation(read.expression)
    if (checker.isArrayType(receiver) || checker.isTupleType(receiver)) return false
    if (checker.getIndexInfosOfType(receiver).length === 0) return false
    const key = ts.isPropertyAccessExpression(read)
      ? read.name.text
      : ts.isStringLiteralLike(read.argumentExpression) || ts.isNumericLiteral(read.argumentExpression)
        ? read.argumentExpression.text
        : null
    return key === null || checker.getPropertyOfType(receiver, key) === undefined
  }

  const nativeValueTypesOf = (
    values: ReturnType<ReturnType<typeof sourceValueSessionOf>['valuesOf']>,
    forStorage = false
  ): readonly ts.Type[] | null => {
    if (!values?.length) return null
    const session = sourceValueSessionOf(checker, valueFlow)
    const types: ts.Type[] = []
    const holdsNull = (type: ts.Type): boolean => (type.isUnion() ? type.types.some(holdsNull) : (type.flags & ts.TypeFlags.Null) !== 0)
    let hasNative = false
    for (const value of values) {
      if (value.kind === ts.SyntaxKind.NullKeyword) types.push(checker.getNullType())
      else if (ts.isVoidExpression(value)) types.push(checker.getUndefinedType())
      else {
        if (!ts.isExpression(value)) return null
        const stated = checker.getTypeAtLocation(value)
        const authenticated = forStorage
          ? session.authenticatedNativeStorageSourceTypeOf(value)
          : session.authenticatedNativeValueTypeOf(value)
        const type = authenticated ?? (session.nativeOrdinaryPropertyRead(value) ? stated : null)
        if (!type || isUnusableEvidence(type)) return null
        types.push(
          !isUnusableEvidence(stated) &&
            checker.isTypeAssignableTo(stated, type) &&
            holdsUndefined(stated) === holdsUndefined(type) &&
            holdsNull(stated) === holdsNull(type)
            ? stated
            : type
        )
        hasNative = true
      }
    }
    return hasNative ? types : null
  }
  const nativeArgumentTypesOf = (argument: ts.Expression): readonly ts.Type[] | null =>
    nativeValueTypesOf(sourceValueSessionOf(checker, valueFlow).valuesOf(unwrapErasedExpression(argument)))

  const isInferredSourceParameter = (parameter: ts.ParameterDeclaration): boolean => {
    return (
      ts.isIdentifier(parameter.name) &&
      !parameter.initializer &&
      !parameter.dotDotDotToken &&
      !parameter.type &&
      !ts.getJSDocType(parameter) &&
      ts.getJSDocParameterTags(parameter).length === 0
    )
  }
  const hasParameterWrites = (parameter: ts.ParameterDeclaration): boolean =>
    valueFlow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
  const ownSlotPayloadStoreOf = (parameter: ts.ParameterDeclaration): ts.PropertyAccessExpression | null => {
    if (!isInferredSourceParameter(parameter) || hasParameterWrites(parameter)) return null
    const uses = valueFlow.referencesToDeclaration(parameter).filter((reference) => reference !== parameter.name)
    if (uses.length !== 1) return null
    const use = uses[0]!
    const store = use.parent
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      store.right !== use ||
      !ts.isPropertyAccessExpression(store.left) ||
      !ts.isIdentifier(store.left.expression) ||
      ancestorWhere(store, isTrackedCallable) !== parameter.parent
    )
      return null
    const receiver = store.left.expression
    const receiverParameter = valueFlow.targetOf(receiver)?.declaration
    if (!receiverParameter || !ts.isParameter(receiverParameter) || receiverParameter.parent !== parameter.parent) return null
    return store.left
  }
  const deferredExactEntry = 'exact-entry-proof-pending'
  const closedOwnSlotPayloadOf = (parameter: ts.ParameterDeclaration, allowExactEntrySolve: boolean) => {
    const store = ownSlotPayloadStoreOf(parameter)
    if (!store) return null
    if (!allowExactEntrySolve) return deferredExactEntry
    const key = store.name.text
    const session = sourceValueSessionOf(checker, valueFlow)
    const allocations = session.valuesOf(store.expression)
    if (!allocations?.length) return null
    for (const allocation of allocations) {
      if (!ts.isObjectLiteralExpression(allocation)) return null
      const property = checker.getPropertyOfType(checker.getTypeAtLocation(allocation), key)?.valueDeclaration
      if (!property || !ts.isPropertyAssignment(property) || property.parent !== allocation) return null
      if (!session.memberValuesOf(allocation, key)?.length) return null
    }

    // The slot establishes the storage demand. The ABI still needs every
    // actual at entry, including calls that never execute this particular Set.
    const records = directRecordEntrySourcesOf(parameter)
    if (records) {
      const actuals = privateDirectArgumentsOf(checker, valueFlow, parameter)
      if (actuals?.length && !actuals.some((actual) => readsStatedDynamicValue(upstream.statedTypeAt, actual))) {
        const type = modeledSlotPayloadTypeOf(records)
        if (type) return { type, actuals }
      }
    }
    const actuals = session.closedParameterEntrySourcesOf(parameter)
    if (!actuals?.length) return null
    const origins = new Set<ts.Node>()
    for (const actual of actuals) {
      const values = session.valuesOf(actual)
      if (values === null) return null
      for (const value of values) origins.add(value)
    }
    const type = modeledSlotPayloadTypeOf(origins)
    return type && { type, actuals }
  }

  const modeledSlotPayloadTypeOf = (origins: Iterable<ts.Node>): ts.Type | null => {
    const session = sourceValueSessionOf(checker, valueFlow)
    const types = new Set<ts.Type>()
    for (const origin of origins) {
      if (!ts.isExpression(origin)) return null
      if (origin.kind === ts.SyntaxKind.NullKeyword) {
        types.add(checker.getNullType())
        continue
      }
      if (ts.isVoidExpression(origin)) {
        types.add(checker.getUndefinedType())
        continue
      }
      if ((origin.flags & ts.NodeFlags.Synthesized) !== 0) {
        if (!ts.isStringLiteralLike(origin)) return null
        types.add(checker.getStringType())
        continue
      }
      const offered = checker.getTypeAtLocation(origin)
      const type = isUnusableEvidence(offered)
        ? ((ts.isPropertyAccessExpression(origin) ? session.nativeStringReadTypeOf(origin) : null) ??
          session.authenticatedNativeStorageSourceTypeOf(origin))
        : offered
      if (!type || isUnusableEvidence(type)) return null
      types.add(type)
    }
    return types.size > 0 ? checkerUnionOf(checker, [...types]) : null
  }

  const nominalSlotPayloadTypeOf = (values: readonly ts.Node[]): ts.Type | null => exactSourceNominalValueTypeOf(checker, valueFlow, values)
  const nonnominalReturnedSlot = Symbol('closed nonnominal entries')
  const projectNominalEntryKinds = process.env.GEA_NOMINAL_ENTRY_KIND_PROJECTION === '1'
  const deferExactArgumentAbi = process.env.GEA_DEFER_EXACT_ARGUMENT_ABI === '1'
  let postponeExactAbiEntries = false
  const closedReturnedOwnSlotPayloadOf = (parameter: ts.ParameterDeclaration, allowExactEntrySolve: boolean) => {
    if (!isInferredSourceParameter(parameter) || hasParameterWrites(parameter)) return null
    const uses = valueFlow.referencesToDeclaration(parameter).filter((reference) => reference !== parameter.name)
    if (uses.length !== 1) return null
    const use = uses[0]!
    const member = use.parent
    if (!ts.isPropertyAssignment(member) || member.initializer !== use || !ts.isObjectLiteralExpression(member.parent)) return null
    const allocation = member.parent
    if (checker.getContextualType(allocation) || ts.getJSDocType(member)) return null
    const names = new Set<string>()
    for (const field of allocation.properties) {
      if (!ts.isPropertyAssignment(field) || (!ts.isIdentifier(field.name) && !ts.isStringLiteralLike(field.name))) return null
      if (field.name.text === '__proto__' || names.has(field.name.text)) return null
      names.add(field.name.text)
    }
    const returned = outermostErasureOf(allocation)
    if (
      !ts.isReturnStatement(returned.parent) ||
      returned.parent.expression !== returned ||
      ancestorWhere(returned, isTrackedCallable) !== parameter.parent
    )
      return null
    const session = sourceValueSessionOf(checker, valueFlow)
    if (projectNominalEntryKinds && session.excludesNominalParameterEntries(parameter)) return null
    const upperBound = directEntryTypeUpperBound(
      parameter,
      (origins) => {
        // A complete set of ordinary scalar/record inputs cannot benefit
        // from caller pruning. Unknown, empty and nominal candidates keep
        // the existing fallback.
        if (
          projectNominalEntryKinds &&
          origins.length !== 0 &&
          origins.every((origin) => ts.isExpression(origin) && sourceValueCannotBeNominalInstance(valueFlow, origin))
        )
          return nonnominalReturnedSlot
        return nominalSlotPayloadTypeOf(origins)
      },
      !allowExactEntrySolve
    )
    if (upperBound)
      return upperBound.type === nonnominalReturnedSlot ? nonnominalReturnedSlot : { type: upperBound.type, actuals: upperBound.actuals }
    if (!allowExactEntrySolve) return deferredExactEntry
    const actuals = session.closedParameterEntrySourcesOf(parameter)
    const values = actuals?.length ? session.parameterValuesOf(parameter) : null
    const type = values?.length ? nominalSlotPayloadTypeOf(values) : null
    return type && actuals && { type, actuals }
  }

  const closedOwnSlotPayloadRelayOf = (parameter: ts.ParameterDeclaration, allowExactEntrySolve: boolean) => {
    if (!isInferredSourceParameter(parameter)) return null
    const reassigned = hasParameterWrites(parameter)
    const target = valueFlow.referencesToDeclaration(parameter).find((use) => {
      const call = use.parent
      if (!ts.isCallExpression(call) || ts.isCallChain(call) || !ts.isIdentifier(call.expression)) return false
      if (ancestorWhere(call, isTrackedCallable) !== parameter.parent) return false
      const index = call.arguments.indexOf(use)
      if (index < 0 || call.arguments.some(ts.isSpreadElement)) return false
      const callee = valueFlow.targetOf(call.expression)?.declaration
      if (!callee || !ts.isFunctionDeclaration(callee) || callee === parameter.parent) return false
      const payload = runtimeParametersOf(callee)[index]
      return !!payload && ownSlotPayloadStoreOf(payload) !== null
    })
    if (!target || !ts.isIdentifier(target)) return null
    const session = sourceValueSessionOf(checker, valueFlow)
    if (!reassigned && projectNominalEntryKinds) {
      if (session.excludesNominalParameterEntries(parameter)) return null
      if (allowExactEntrySolve) {
        const upperBound = directEntryTypeUpperBound(parameter, nominalSlotPayloadTypeOf)
        if (upperBound) return upperBound
      }
    }
    if (!allowExactEntrySolve) return deferredExactEntry
    // The slot relay only nominates demand. The incoming parameter is sized
    // from its complete executable values, not from its consumer's wider ABI.
    const actuals = session.closedParameterEntrySourcesOf(parameter, reassigned ? target : undefined)
    const values = actuals?.length ? session.parameterValuesOf(parameter) : null
    if (!actuals?.length || !values?.length) return null
    // At a rebound formal the exact early relay authenticates its entry
    // expressions. The storage still includes every subsequent writer.
    if (reassigned) {
      const type = modeledSlotPayloadTypeOf(values)
      return type && { type, actuals }
    }
    const type = nominalSlotPayloadTypeOf(values)
    return type && { type, actuals }
  }

  const nativeArgumentPoints = new WeakMap<
    ts.Expression,
    { readonly value: ts.Type | 'abrupt' | null; readonly requirements: readonly IntrinsicProtocolRequirement[] }
  >()
  const nativeArgumentCompletionAt = (argument: ts.Expression, observeAbrupt = false): ts.Type | 'abrupt' | null => {
    if (!protocolLedger) return null
    let proof = nativeArgumentPoints.get(argument)
    if (!proof) {
      proof = protocolLedger.capture(() => {
        const origins = sourceValueSessionOf(checker, valueFlow).valuesOf(unwrapErasedExpression(argument))
        if (origins?.length === 0) return 'abrupt' as const
        const types = nativeValueTypesOf(origins)
        return types ? checkerUnionOf(checker, types) : null
      })
      nativeArgumentPoints.set(argument, proof)
    }
    if (proof.value === 'abrupt' && !observeAbrupt) return null
    return proof.value !== null && proof.requirements.every(protocolLedger.accepts) && protocolLedger.include(proof.requirements)
      ? proof.value
      : null
  }
  const nativeOwnerObservations = new WeakMap<ts.ParameterDeclaration, boolean>()
  const observesNativeOwningSingleton = (parameter: ts.ParameterDeclaration): boolean => {
    const known = nativeOwnerObservations.get(parameter)
    if (known !== undefined) return known
    const observed =
      !parameter.type &&
      !parameter.initializer &&
      !ts.getJSDocType(parameter) &&
      ts.getJSDocParameterTags(parameter).length === 0 &&
      valueFlow.referencesToDeclaration(parameter).some((reference) => {
        if (!ts.isIdentifier(reference) || reference === parameter.name) return false
        const use = outermostErasureOf(reference)
        const member = use.parent
        return (
          ts.isPropertyAccessExpression(member) &&
          !ts.isPropertyAccessChain(member) &&
          member.expression === use &&
          sourceNativeOwningSingletonResultPropertyKnown(valueFlow, member.name.text)
        )
      })
    nativeOwnerObservations.set(parameter, observed)
    return observed
  }
  const nativeTraversalRelays = new WeakMap<ts.ParameterDeclaration, boolean>()
  const nativeTraversalRelayTypes = new Map<ts.ParameterDeclaration, ts.Type>()
  const nativeScalarPredicates = new WeakMap<ts.ParameterDeclaration, boolean>()
  const nativeCallbackReceivers = new WeakMap<ts.ParameterDeclaration, boolean>()
  const observesNativeCallbackRegistration = (parameter: ts.ParameterDeclaration): boolean => {
    const cached = nativeCallbackReceivers.get(parameter)
    if (cached !== undefined) return cached
    const pending = new Map([[parameter, 0]])
    for (const [formal, depth] of pending) {
      if (!isInferredSourceParameter(formal) || hasParameterWrites(formal)) continue
      for (const reference of valueFlow.referencesToDeclaration(formal)) {
        if (!ts.isIdentifier(reference) || ts.findAncestor(reference, ts.isFunctionLike) !== formal.parent) continue
        const read = outermostErasureOf(reference)
        const use = read.parent
        if (
          ts.isPropertyAccessExpression(use) &&
          !ts.isPropertyAccessChain(use) &&
          use.expression === read &&
          sourceNativeCallbackRegistrationKnown(valueFlow, use.name.text)
        ) {
          const expression = outermostErasureOf(use)
          const call = expression.parent
          if (
            ts.isCallExpression(call) &&
            !ts.isCallChain(call) &&
            call.expression === expression &&
            !call.arguments.some(ts.isSpreadElement)
          ) {
            nativeCallbackReceivers.set(parameter, true)
            return true
          }
        }
        if (depth >= 3 || !ts.isCallExpression(use) || ts.isCallChain(use) || use.arguments.some(ts.isSpreadElement)) continue
        const callee = unwrapErasedExpression(use.expression)
        const target = ts.isIdentifier(callee) ? valueFlow.targetOf(callee)?.declaration : undefined
        if (!target || !ts.isFunctionDeclaration(target)) continue
        const next = runtimeParametersOf(target)[use.arguments.findIndex((argument) => argument === read)]
        if (next && !pending.has(next)) pending.set(next, depth + 1)
      }
    }
    nativeCallbackReceivers.set(parameter, false)
    return false
  }
  const observesNativeScalarPredicate = (parameter: ts.ParameterDeclaration): boolean => {
    const known = nativeScalarPredicates.get(parameter)
    if (known !== undefined) return known
    const owner = parameter.parent
    const body = ts.isFunctionDeclaration(owner) ? owner.body : undefined
    const only = body?.statements.length === 1 ? body.statements[0] : undefined
    let observed = false
    const candidate =
      !!only &&
      ts.isReturnStatement(only) &&
      !!only.expression &&
      !hasParameterWrites(parameter) &&
      valueFlow.referencesToDeclaration(parameter).every((reference) => {
        if (reference === parameter.name) return true
        if (!ts.isIdentifier(reference) || ts.findAncestor(reference, ts.isFunctionLike) !== owner) return false
        const use = outermostErasureOf(reference)
        const member = use.parent
        if (ts.isPrefixUnaryExpression(member) && member.operator === ts.SyntaxKind.ExclamationToken) return true
        if (
          !ts.isPropertyAccessExpression(member) ||
          ts.isPropertyAccessChain(member) ||
          member.expression !== use ||
          !sourceNativeResultPropertyKnown(valueFlow, member.name.text)
        )
          return false
        const read = outermostErasureOf(member)
        const comparison = read.parent
        if (
          !ts.isBinaryExpression(comparison) ||
          (comparison.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            comparison.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
        )
          return false
        const literal = unwrapErasedExpression(comparison.left === read ? comparison.right : comparison.left)
        if (
          !ts.isNumericLiteral(literal) &&
          !ts.isStringLiteralLike(literal) &&
          literal.kind !== ts.SyntaxKind.TrueKeyword &&
          literal.kind !== ts.SyntaxKind.FalseKeyword
        )
          return false
        observed = true
        return true
      }) &&
      observed
    nativeScalarPredicates.set(parameter, candidate)
    return candidate
  }
  const relaysNativeTraversal = (parameter: ts.ParameterDeclaration): boolean => {
    const known = nativeTraversalRelays.get(parameter)
    if (known !== undefined) return known
    // These local forwarding edges only nominate a source query. They do
    // not establish call entry or the value held by any formal.
    const pending = new Map([[parameter, 0]])
    for (const [formal, depth] of pending) {
      if (!isInferredSourceParameter(formal) || hasParameterWrites(formal)) continue
      let observesTraversal = false
      let writesReceiver = false
      for (const reference of valueFlow.referencesToDeclaration(formal)) {
        if (!ts.isIdentifier(reference) || reference === formal.name) continue
        const use = outermostErasureOf(reference)
        const parent = use.parent
        if (ts.isPropertyAccessExpression(parent) && !ts.isPropertyAccessChain(parent) && parent.expression === use) {
          const access = outermostErasureOf(parent)
          const store = access.parent
          if (ts.isBinaryExpression(store) && store.left === access && store.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
            writesReceiver = true
          } else if (sourceNativeOrdinaryResultPropertyKnown(valueFlow, parent.name.text)) {
            observesTraversal = true
          }
          if (observesTraversal && writesReceiver) {
            nativeTraversalRelays.set(parameter, true)
            return true
          }
        }
        if (depth >= 3) continue
        if (!ts.isCallExpression(parent) || ts.isCallChain(parent) || parent.arguments.some(ts.isSpreadElement)) continue
        const callee = unwrapErasedExpression(parent.expression)
        const target = ts.isIdentifier(callee) ? valueFlow.targetOf(callee)?.declaration : undefined
        if (!target || !ts.isFunctionDeclaration(target)) continue
        const next = runtimeParametersOf(target)[parent.arguments.findIndex((argument) => argument === use)]
        if (next && !pending.has(next)) pending.set(next, depth + 1)
      }
    }
    nativeTraversalRelays.set(parameter, false)
    return false
  }
  const isLinkedNativeArgumentRelay = (
    argument: ts.Identifier,
    declaration: ts.VariableDeclaration,
    writes: ReturnType<ValueFlowIndex['writesToDeclaration']>
  ): boolean => {
    const call = argument.parent
    if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return false
    const relay = valueFlow.targetOf(call.expression)?.declaration
    if (!relay || !ts.isFunctionDeclaration(relay) || !relay.body) return false
    const sameRelay = (expression: ts.Expression): boolean =>
      ts.isCallExpression(expression) &&
      !ts.isCallChain(expression) &&
      ts.isIdentifier(expression.expression) &&
      valueFlow.targetOf(expression.expression)?.declaration === relay
    const initializer = declaration.initializer
    if (!initializer || !sameRelay(unwrapErasedExpression(initializer))) return false

    // A linked cursor may have separate stores for sibling, parent, exhaustion
    // and a repeated call into the same private traversal. Admit the source
    // query for that bounded shape even when the ordinary write count is too
    // high. Its closed value proof must still authenticate every actual.
    return writes.every(({ slot, value }) => {
      if (slot !== 'whole' || value === null) return false
      if (value === initializer) return true
      const expression = unwrapErasedExpression(value)
      if (expression === call || expression.kind === ts.SyntaxKind.NullKeyword) return true
      if (ts.isVoidExpression(expression) && ts.isNumericLiteral(expression.expression)) return true
      return (
        ts.isPropertyAccessExpression(expression) &&
        !ts.isPropertyAccessChain(expression) &&
        ts.isIdentifier(expression.expression) &&
        valueFlow.targetOf(expression.expression)?.declaration === declaration &&
        sourceNativeOrdinaryResultPropertyKnown(valueFlow, expression.name.text)
      )
    })
  }
  const nativeArgumentTypeAtLocalRead = (argument: ts.Expression, recursiveSeed = false): ts.Type | null => {
    if (!protocolLedger || !ts.isIdentifier(argument)) return null
    const declaration = valueFlow.targetOf(argument)?.declaration
    if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.type || !declaration.initializer) return null
    const writes = valueFlow.writesToDeclaration(declaration)
    // This budget bounds changes of the binding's value. Member writes
    // remain visible to the source solver when it authenticates that value.
    const bindingWrites = writes.filter((write) => write.slot === 'whole')
    const immutableSeed =
      recursiveSeed &&
      bindingWrites.length === 1 &&
      !ts.getJSDocType(declaration) &&
      ts.isPropertyAccessExpression(declaration.initializer) &&
      !ts.isPropertyAccessChain(declaration.initializer) &&
      functionLocalBindingWritesAreComplete(valueFlow, declaration) &&
      dominatingBindingValueOf(valueFlow, argument, declaration) === declaration.initializer
    if (
      !immutableSeed &&
      (bindingWrites.length < 2 ||
        (bindingWrites.length > 4 && (bindingWrites.length > 8 || !isLinkedNativeArgumentRelay(argument, declaration, writes))) ||
        !bindingWrites.some(
          ({ value }) =>
            value !== null &&
            value !== declaration.initializer &&
            ts.isPropertyAccessExpression(value) &&
            !ts.isPropertyAccessChain(value) &&
            (ts.isPropertyAccessExpression(value.expression) || sourceNativeOrdinaryResultPropertyKnown(valueFlow, value.name.text))
        ))
    )
      return null
    const completion = nativeArgumentCompletionAt(argument)
    return completion === 'abrupt' ? null : completion
  }

  const sourceGuardExcludesCaller = (call: ts.CallExpression | ts.NewExpression, argument: ts.Expression): boolean => {
    if (!protocolLedger || !ts.isCallExpression(call)) return false
    const argumentBinding = ts.isIdentifier(argument) ? valueFlow.targetOf(argument)?.declaration : undefined
    const absentPropertyChoices = (expression: ts.Expression): readonly ts.PropertyAccessExpression[] | null => {
      const current = unwrapErasedExpression(expression)
      if (ts.isPropertyAccessExpression(current) && !ts.isPropertyAccessChain(current)) return [current]
      if (!ts.isBinaryExpression(current) || current.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return null
      const left = absentPropertyChoices(current.left)
      const right = absentPropertyChoices(current.right)
      return left && right ? [...left, ...right] : null
    }
    const nullishGuardInput = (guard: ts.Expression): ts.Expression | null => {
      if (!ts.isBinaryExpression(guard) || guard.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsToken) return null
      const left = unwrapErasedExpression(guard.left)
      const right = unwrapErasedExpression(guard.right)
      return left.kind === ts.SyntaxKind.NullKeyword ? right : right.kind === ts.SyntaxKind.NullKeyword ? left : null
    }
    const completedGuardWrite = (guard: ts.Expression, requireArgument: boolean): ts.Expression | null => {
      const assignment = ts.isBinaryExpression(guard) && guard.operatorToken.kind === ts.SyntaxKind.EqualsToken ? guard : null
      const target = assignment ? unwrapErasedExpression(assignment.left) : guard
      if (!ts.isIdentifier(target)) return null
      const binding = valueFlow.targetOf(target)?.declaration
      if (!binding || (!ts.isVariableDeclaration(binding) && !ts.isParameter(binding)) || (requireArgument && binding !== argumentBinding))
        return null
      if (assignment) return assignment.right
      return (
        sequencedBindingValueOf(valueFlow, target, binding) ??
        (ts.isVariableDeclaration(binding) && functionLocalBindingWritesAreComplete(valueFlow, binding)
          ? dominatingBindingValueOf(valueFlow, target, binding, true)
          : null)
      )
    }
    const selectsNativeOwner = (property: ts.PropertyAccessExpression): boolean => {
      const choice = unwrapErasedExpression(property.expression)
      if (!ts.isBinaryExpression(choice) || choice.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return false
      const owner = unwrapErasedExpression(choice.left)
      return (
        ts.isPropertyAccessExpression(owner) &&
        !ts.isPropertyAccessChain(owner) &&
        sourceNativeOwningSingletonResultPropertyKnown(valueFlow, owner.name.text)
      )
    }
    for (let child: ts.Node = call; child.parent && !ts.isFunctionLike(child.parent); child = child.parent) {
      const parent = child.parent
      const selector =
        ts.isIfStatement(parent) && parent.thenStatement === child
          ? parent.expression
          : ts.isForStatement(parent) && parent.statement === child
            ? parent.condition
            : ts.isWhileStatement(parent) && parent.statement === child
              ? parent.expression
              : ts.isConditionalExpression(parent) && parent.whenTrue === child
                ? parent.condition
                : ts.isBinaryExpression(parent) &&
                    parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
                    parent.right === child
                  ? parent.left
                  : null
      if (!selector) continue
      if (protocolLedger.guard(() => closedArrayLengthComparisonIsFalse(checker, valueFlow, selector), Boolean)) return true
      const guard = unwrapErasedExpression(selector)
      const nullishInput = nullishGuardInput(guard)
      const source = completedGuardWrite(nullishInput ?? guard, nullishInput === null)
      const accesses = source && absentPropertyChoices(source)
      if (!accesses) continue
      if (nullishInput) {
        if (accesses.length !== 1 || !selectsNativeOwner(accesses[0]!)) continue
      } else {
        if (accesses.length < 2) continue
        const receiver = unwrapErasedExpression(accesses[0]!.expression)
        const owner = ts.isIdentifier(receiver) && valueFlow.targetOf(receiver)?.declaration
        if (!owner || accesses.some((access) => valueFlow.targetOf(unwrapErasedExpression(access.expression))?.declaration !== owner))
          continue
      }
      // This excludes only entry into the selected arm. The producer still
      // evaluates the guard's Gets and preserves abrupt completion.
      if (
        protocolLedger.guard(() => {
          const session = sourceValueSessionOf(checker, valueFlow)
          return accesses.every(session.nativeAbsentPropertyRead)
        }, Boolean)
      )
        return true
    }
    return false
  }
  const nativeLinkObservations = new WeakMap<ts.ParameterDeclaration, boolean>()
  const observesNativeLink = (parameter: ts.ParameterDeclaration): boolean => {
    const known = nativeLinkObservations.get(parameter)
    if (known !== undefined) return known
    const observed = valueFlow.referencesToDeclaration(parameter).some((reference) => {
      const access = reference.parent
      return (
        ts.isPropertyAccessExpression(access) &&
        !ts.isPropertyAccessChain(access) &&
        access.expression === reference &&
        sourceNativeOrdinaryResultPropertyKnown(valueFlow, access.name.text)
      )
    })
    nativeLinkObservations.set(parameter, observed)
    return observed
  }
  const privateOwnerProofs = () =>
    new WeakMap<ts.FunctionDeclaration, { readonly value: boolean; readonly requirements: readonly IntrinsicProtocolRequirement[] }>()
  const guardedPrivateOwners = privateOwnerProofs()
  const methodRelayOwners = privateOwnerProofs()
  const unenteredPrivateOwnerExcludesCaller = (
    call: ts.CallExpression | ts.NewExpression,
    argument: ts.Expression,
    parameter: ts.ParameterDeclaration
  ): boolean => {
    if (!protocolLedger || !ts.isCallExpression(call)) return false
    const body = ts.findAncestor(call, ts.isFunctionLike)
    if (!body) return false
    const callback = ts.isArrowFunction(body) || ts.isFunctionExpression(body)
    const source = unwrapErasedExpression(argument)
    const binding = ts.isIdentifier(source) && valueFlow.targetOf(source)?.declaration
    const relay = !!binding && ts.isParameter(binding) && binding.parent === body && !callback && observesNativeLink(parameter)
    if (!callback && !relay && !ts.isPropertyAccessExpression(source)) return false
    const enclosing = callback ? ts.findAncestor(body.parent, ts.isFunctionLike) : body
    if (!enclosing || !ts.isFunctionDeclaration(enclosing)) return false
    const cache = relay ? methodRelayOwners : guardedPrivateOwners
    let proof = cache.get(enclosing)
    if (!proof) {
      proof = captureAnswer(protocolLedger, () => {
        const callers = sealedDirectCallSitesOf(checker, valueFlow, enclosing)
        if (!callers?.length || callers.length > 4) return false
        const remaining = callers.filter((entry) => {
          const actual = entry.arguments[0]
          return !actual || ts.isSpreadElement(actual) || !sourceGuardExcludesCaller(entry, actual)
        })
        if (remaining.length === callers.length && (!relay || callers.length !== 1)) return false
        // A nested callback can only be created when its owner runs. The
        // owner's other callers may be class bodies with no possible entry.
        const session = sourceValueSessionOf(checker, valueFlow)
        return remaining.every((entry) => {
          const method = ts.findAncestor(entry, ts.isFunctionLike)
          return (
            !!method &&
            ts.isMethodDeclaration(method) &&
            ts.isClassDeclaration(method.parent) &&
            session.callerSitesOf(method)?.length === 0
          )
        })
      })
      cache.set(enclosing, proof)
    }
    return proof.value && protocolLedger.include(proof.requirements)
  }
  const collectPassedArguments = (
    calls: readonly (ts.CallExpression | ts.NewExpression)[],
    declaration: ts.SignatureDeclaration,
    parameter: ts.ParameterDeclaration,
    index: number,
    excludeBackEdges: boolean,
    skipSilentSites: boolean,
    canOpenEntryProof: boolean
  ):
    | {
        readonly passed: readonly ts.Type[]
        readonly sawBackEdge: boolean
        readonly sawOmitted: boolean
        readonly sawSilentSite: boolean
        readonly deferredRecursiveArguments: readonly ts.Expression[]
      }
    | { readonly refused: string } => {
    const passed: ts.Type[] = []
    const deferredRecursiveArguments: ts.Expression[] = []
    let sawBackEdge = false
    let sawOmitted = false
    let sawSilentSite = false
    let hasNativeBackEdge: boolean | undefined
    const record = (argument: ts.Expression): void => {
      const known = argumentsByParameter.get(parameter)
      if (known === undefined) argumentsByParameter.set(parameter, new Set([argument]))
      else known.add(argument)
    }
    for (const call of calls) {
      const effectiveArguments = invocationOperands.get(call)!.args
      // `describe( ...args )` where `args` is a rest parameter DECLARED as a
      // closed tuple hands this position exactly the tuple's element there.
      // `producers/tuple-spread.ts` expands that spread into constant-index
      // reads typed by the same declaration; read the same fact here, or the
      // operands say `number` while this formal's storage is refused
      // `argument-unresolved` on the spread node and boxed -- which is how
      // `x * y` in a forwarding callee became a dynamic multiplication with
      // no C++ spelling (test/runtime/tuple-typed-rest-spread.runtime.js).
      // A position past the tuple's arity is a genuinely omitted argument,
      // and falls through to the omission rule below like any other.
      const forwarded = declaredTupleSpreadPositionAt(checker, effectiveArguments, index)
      if (forwarded !== null) {
        passed.push(forwarded.isLiteral() ? checker.getBaseTypeOfLiteralType(forwarded) : forwarded)
        continue
      }
      const argument = effectiveArguments[index]
      // The checker also authenticates JSDoc's `[name]` as optional. Looking
      // only for a question token rejected legal JS constructor omissions and
      // discarded all their supplied configuration evidence. Absence is a
      // real incoming value, including when every caller omits the argument;
      // only a default replaces it before the body observes the binding.
      const declaredOptional = !argument && checker.isOptionalParameter(parameter)
      if (!argument && (declaredOptional || omissionIsUntypedJavaScript(parameter))) {
        sawOmitted = true
        if (parameter.initializer === undefined) {
          passed.push(checker.getUndefinedType())
          if (!declaredOptional) omittedArguments.add(parameter)
        }
        continue
      }
      if (!argument) return { refused: 'call-passes-no-argument' }
      if (sourceGuardExcludesCaller(call, argument)) continue
      // A BACK EDGE, not a second opinion. `visit( children[ i ],
      // context, groupOrder, sortObjects )`, called from inside `visit`
      // itself, hands `groupOrder` its OWN value right back unchanged --
      // carrying no information about what the parameter holds until the
      // parameter is already bound. Joining it as if it were a disagreeing
      // call site is a category error: it is the recursion's own back edge.
      //
      // Excluding it is sound because it is VERIFIED, not assumed: the
      // structural test below (`referencesParameter`) is the same test that
      // finds it, and it proves the excluded argument literally IS
      // `parameter` -- so whatever `parameter` ends up bound to from the
      // OTHER call sites, this call site passes exactly that value BY
      // CONSTRUCTION. There is no type this argument could independently
      // hold that would disagree; a bare re-read of the same storage cannot
      // diverge from what that storage is bound to. That is a stronger
      // guarantee than re-resolving the argument after binding would give,
      // and it is available now, in the same round, without reopening the
      // fixpoint.
      const recursiveWithin = isRecursiveCallWithin(call, declaration)
      const isIdentityBackEdge = recursiveWithin && referencesParameter(argument, parameter)
      const isDerivedBackEdge = recursiveWithin && !isIdentityBackEdge && isDerivedFromParameter(argument, parameter)
      const isBackEdge = isIdentityBackEdge || isDerivedBackEdge
      if (isBackEdge) sawBackEdge = true
      if (isDerivedBackEdge) deferredRecursiveArguments.push(argument)
      if (excludeBackEdges && isBackEdge) continue
      // The completed source write can supply a native carrier where the
      // resolver sees the reused cell's original record or no type at all.
      let resolved =
        (!isBackEdge ? nativeArgumentTypeAtLocalRead(argument) : null) ?? propagating.known(argument) ?? propagating.resolve(argument)
      if (
        !isBackEdge &&
        (!resolved ||
          isUnusableEvidence(resolved) ||
          (resolved.isUnion() ? resolved.types.every(isNullishType) : isNullishType(resolved))) &&
        (ts.isIdentifier(argument) || (ts.isPropertyAccessExpression(argument) && !ts.isPropertyAccessChain(argument))) &&
        observesNativeOwningSingleton(parameter)
      ) {
        const binding = ts.isIdentifier(argument) ? valueFlow.targetOf(argument)?.declaration : undefined
        const sequenced =
          ts.isIdentifier(argument) &&
          binding &&
          ts.isVariableDeclaration(binding) &&
          !binding.type &&
          !ts.getJSDocType(binding) &&
          !readsStatedDynamicValue(upstream.statedTypeAt, argument)
            ? sequencedBindingValueOf(valueFlow, argument, binding)
            : null
        // A later operand can store the consumer's result back into this
        // cell. Consult only the completed producer for this argument.
        const reaching = sequenced && propagatingTypeAt(sequenced)
        const reachingUsable =
          reaching && !isUnusableEvidence(reaching) && !(reaching.isUnion() ? reaching.types.every(isNullishType) : isNullishType(reaching))
        if (reachingUsable) resolved = reaching
        else if (sequenced && !canOpenEntryProof) return { refused: deferredExactEntry }
        const completion = reachingUsable ? null : nativeArgumentCompletionAt(argument, true)
        // A declared dynamic carrier describes values that reach the entry.
        // A closed abrupt actual contributes no carrier; its evaluation and
        // exception still belong to the invocation's original source site.
        if (completion === 'abrupt') continue
        if (completion && !readsStatedDynamicValue(upstream.statedTypeAt, argument)) resolved = completion
      }
      if (
        !isBackEdge &&
        (!resolved || isUnusableEvidence(resolved)) &&
        ts.isIdentifier(argument) &&
        !parameter.type &&
        ts.getJSDocParameterTags(parameter).length === 0 &&
        !readsStatedDynamicValue(upstream.statedTypeAt, argument)
      ) {
        hasNativeBackEdge ??= calls.some((candidate) => {
          const operand = invocationOperands.get(candidate)?.args[index]
          if (!operand || !ts.isExpression(operand)) return false
          const member = unwrapErasedExpression(operand)
          return (
            ts.isPropertyAccessExpression(member) &&
            !ts.isPropertyAccessChain(member) &&
            sourceNativeOrdinaryResultPropertyKnown(valueFlow, member.name.text) &&
            referencesParameter(member.expression, parameter) &&
            isRecursiveCallWithin(candidate, declaration)
          )
        })
        if (hasNativeBackEdge) resolved = nativeArgumentTypeAtLocalRead(argument, true) ?? resolved
      }
      if (!resolved || isUnusableEvidence(resolved)) {
        if (unenteredPrivateOwnerExcludesCaller(call, argument, parameter)) continue
        // A default is not an annotation. If this read still has the checker's
        // dynamic type, it is a possible supplied value, not an omitted call.
        // Publish that actual type beside the initializer so falling back to
        // the checker's default-only parameter type cannot erase the input.
        const supplied = checker.getTypeAtLocation(argument)
        if (parameter.initializer && (supplied.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
          passed.push(supplied)
          record(argument)
          continue
        }
        // A read of a field the prior round widened supplies whatever the
        // field holds, although the checker still types it from the field's
        // narrow inference.
        if (skipSilentSites && !resolved && readsStatedDynamicValue(upstream.statedTypeAt, argument)) {
          passed.push(checker.getAnyType())
          record(argument)
          continue
        }
        if (skipSilentSites && !resolved && isSuppliedDynamic(argument)) {
          passed.push(supplied)
          record(argument)
          continue
        }
        // An explicit unresolved argument is not an omitted argument. A
        // default describes only omission/undefined, so it cannot prove a
        // carrier for an unknown supplied value. Likewise void/never is a
        // real refusal, never evidence that the call did not happen.
        if (resolved || !skipSilentSites || parameter.initializer !== undefined) {
          return { refused: resolved ? 'argument-states-no-storage' : 'argument-unresolved' }
        }
        sawSilentSite = true
        continue
      }
      // `f(5)` does not mean the parameter holds only `5`. A literal argument's
      // type is a fact about the call, not about the storage it lands in, and a
      // second call site passing `6` would then read as a disagreement.
      passed.push(resolved.isLiteral() ? checker.getBaseTypeOfLiteralType(resolved) : resolved)
      if (passesAbsentIndexRead(argument, resolved)) passed.push(checker.getUndefinedType())
      record(argument)
    }
    return { passed, sawBackEdge, sawOmitted, sawSilentSite, deferredRecursiveArguments }
  }

  /**
   * The statement a GENERIC declaration makes at this parameter, as its
   * callers instantiate it.
   *
   * A `setDifference<T>(setA: Iterable<T>, setB: Iterable<T>)` states
   * `Iterable<T>`, and no concrete argument is assignable to an open `T` -- so
   * the upper-bound census refused a `Set<string>` and a `string[]` and the
   * parameters fell back to a record layout for the protocol view. What the
   * statement says to each caller is the signature the checker resolved there
   * (`Iterable<string>`); when every direct caller resolves the SAME closed
   * statement, that is the statement this parameter's storage answers to, and
   * holding the agreed argument to it is exactly the non-generic test. Callers
   * that disagree, a callback contract (no resolved call to read), or a
   * statement still open at a call site keep the refusal.
   */
  const instantiatedStatement = (
    declaration: ts.SignatureDeclaration,
    parameter: ts.ParameterDeclaration,
    parameterIndex: number,
    stated: ts.Type,
    calls: readonly (ts.CallExpression | ts.NewExpression)[] = callsByDeclaration.get(declaration) ?? []
  ): ts.Type | null => {
    if (!carriesUnsubstitutedGeneric(checker, stated)) return stated
    if ((contractsFor(declaration)?.length ?? 0) > 0) return null
    if (calls.length === 0) return null
    let agreed: ts.Type | null = null
    for (const call of calls) {
      const signature = checker.getResolvedSignature(call)
      const symbol = signature?.parameters[parameterIndex]
      if (!symbol) return null
      const instantiated = checker.getTypeOfSymbol(symbol)
      if (carriesUnsubstitutedGeneric(checker, instantiated)) return null
      if (agreed !== null && agreed !== instantiated) return null
      agreed = instantiated
    }
    if (agreed === null) return null
    const absent = parameter.initializer !== undefined || parameter.questionToken !== undefined
    return absent ? checker.getNullableType(agreed, ts.TypeFlags.Undefined) : agreed
  }

  /**
   * Whether a synthesized disjoint union of call-site types may stand for a
   * STATED parameter: held to the statement exactly as a single agreed type
   * is, with the arms read together as the one union they are. An
   * `isSuperset(set: Set<any> | any[], ...)` that is passed a `string[]` and
   * rebinds itself to `new Set(set)` is the case: the cell holds `string[] | Set<string>`,
   * each arm the statement's own member with only its `any` element refined.
   * `null` when admitted, otherwise the refusal to record.
   */
  const statedUnionArmsRefusal = (
    candidate: {
      readonly declaration: ts.SignatureDeclaration
      readonly parameter: ts.ParameterDeclaration
      readonly index: number
      readonly stated: ts.Type | null
    },
    arms: readonly ts.Type[],
    recursive: boolean
  ): string | null => {
    if (candidate.stated === null) return 'stated-parameter-synthesized-union'
    if (recursive) return 'recursive-derived-argument-synthesized-union'
    if (arms.some((arm) => carriesUnsubstitutedGeneric(checker, arm))) return 'stated-parameter-open-generic'
    const stated = instantiatedStatement(candidate.declaration, candidate.parameter, candidate.index, candidate.stated)
    if (stated === null || !arms.every((arm) => checker.isTypeAssignableTo(arm, stated))) return 'stated-parameter-argument-not-assignable'
    const union = checkerUnionOf(checker, arms)
    if (union === null) return 'stated-parameter-synthesized-union'
    if (!narrowsStatement(checker, candidate.parameter, stated, union)) return 'stated-parameter-narrows-a-stated-position'
    return null
  }

  const nominalStorageProofs = new WeakMap<
    ts.ParameterDeclaration,
    { readonly value: ts.Type | null; readonly requirements: readonly IntrinsicProtocolRequirement[] }
  >()
  const directRecordEntrySourcesOf = (parameter: ts.ParameterDeclaration): readonly ts.ObjectLiteralExpression[] | null => {
    if (hasParameterWrites(parameter)) return null
    const sources = privateDirectArgumentSourcesOf(checker, valueFlow, parameter)
    if (!sources?.length) return null
    const values = sources.map(unwrapErasedExpression)
    return values.every(ts.isObjectLiteralExpression) ? values : null
  }
  const nominalStorageTypeOf = (parameter: ts.ParameterDeclaration): ts.Type | null => {
    if (
      !protocolLedger ||
      parameter.type ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length !== 0 ||
      (parameter.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      !ts.isFunctionDeclaration(parameter.parent)
    )
      return null
    // The guarded Get already needs native storage on the receiving object.
    // Ask the source parameter cell before accepting a coarse argument join.
    const previous = nominalStorageProofs.get(parameter)
    if (previous !== undefined) return previous.value && protocolLedger.include(previous.requirements) ? previous.value : null
    // Complete ordinary record entries cannot nominate a source nominal
    // carrier. Their argument ABI is still checked by the usual census.
    if (directRecordEntrySourcesOf(parameter) !== null) {
      nominalStorageProofs.set(parameter, { value: null, requirements: [] })
      return null
    }
    const session = sourceValueSessionOf(checker, valueFlow)
    const observedField = (
      binding: ts.ParameterDeclaration | ts.VariableDeclaration,
      depth: number
    ): ts.PropertyAccessExpression | null => {
      const references = valueFlow.referencesToDeclaration(binding)
      const members = references.flatMap((reference) => {
        const use = reference.parent
        return ts.isPropertyAccessExpression(use) && use.expression === reference ? [use] : []
      })
      // The first binding sweep can precede the mapper's first ask for these
      // fields. A sealed Get inventory can demand a native nominal receiver
      // even when a separate projection cannot yet describe its result.
      if (new Set(members.map((use) => use.name.text)).size > 1) {
        const observed = members.find((use) => session.guardedFieldReadValuesOf(use) !== null)
        if (observed) return observed
      }
      for (const reference of references) {
        const use = reference.parent
        if (depth > 0 && ts.isVariableDeclaration(use) && use.initializer === reference && !use.type && !ts.getJSDocType(use)) {
          const field = observedField(use, depth - 1)
          if (field) return field
        }
      }
      return null
    }
    const frame = protocolLedger.capture(() => {
      const field = observedField(parameter, 2)
      if (!field) return null
      // The parameter query covers every entry and every later assignment,
      // including a recursive traversal's child and sibling stores.
      const roots = session.parameterValuesOf(parameter)
      const held = roots && exactSourceNominalValueTypeOf(checker, valueFlow, roots)
      return held && checker.getPropertyOfType(checker.getNonNullableType(held), field.name.text) ? held : null
    })
    nominalStorageProofs.set(parameter, frame)
    return frame.value && protocolLedger.include(frame.requirements) ? frame.value : null
  }
  const closedArrayNominalPayloadOf = (parameter: ts.ParameterDeclaration, allowExactEntrySolve: boolean) => {
    if (
      !inlineArrayElementAt ||
      !isInferredSourceParameter(parameter) ||
      hasParameterWrites(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      escapeReason(parameter.parent) !== null
    )
      return null
    for (const reference of valueFlow.referencesToDeclaration(parameter)) {
      const value = outermostErasureOf(reference)
      const array = value.parent
      if (!ts.isArrayLiteralExpression(array) || !ts.isExpression(value) || !array.elements.includes(value)) continue
      const element = inlineArrayElementAt(array)
      if (!element || isUnusableEvidence(element)) continue
      if (!allowExactEntrySolve) return deferredExactEntry
      // The collection proof nominates the formal. Its ABI still needs
      // every source caller and every genuine nullish alternative.
      const session = sourceValueSessionOf(checker, valueFlow)
      const actuals = session.closedParameterEntrySourcesOf(parameter)
      if (!actuals?.length || actuals.some((actual) => readsStatedDynamicValue(upstream.statedTypeAt, actual))) return null
      const roots = session.parameterValuesOf(parameter)
      const type = roots && exactSourceNominalValueTypeOf(checker, valueFlow, roots)
      if (type && checker.isTypeAssignableTo(type, element)) return { type, actuals }
    }
    return null
  }

  type EntryOrigins = NonNullable<ReturnType<ReturnType<typeof sourceValueSessionOf>['valuesOf']>>
  const directEntryTypeUpperBound = <T>(
    parameter: ts.ParameterDeclaration,
    classify: (origins: EntryOrigins) => T | null,
    deferApparentScalar = false
  ) =>
    protocolLedger?.guard(() => {
      const source = sourceValueSessionOf(checker, valueFlow)
      const actuals = privateDirectArgumentsOf(checker, valueFlow, parameter)
      if (!actuals?.length) return null
      if (deferApparentScalar) {
        const scalar =
          ts.TypeFlags.NumberLike | ts.TypeFlags.BigIntLike | ts.TypeFlags.StringLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.ESSymbolLike
        // Apparent types only schedule this nominal probe. A misleading
        // scalar hint cannot reject the final normal-origin proof.
        if (actuals.some((actual) => (checker.getTypeAtLocation(actual).flags & scalar) !== 0)) return null
      }
      // Every syntactic entry contributes, even when its surrounding
      // branch might not execute. This bounds the carrier without using
      // call occupancy as evidence of actual execution.
      const origins = new Set<EntryOrigins[number]>()
      for (const actual of actuals) {
        if (readsStatedDynamicValue(upstream.statedTypeAt, actual)) return null
        const values = source.valuesOf(unwrapErasedExpression(actual))
        if (values === null) return null
        for (const value of values) origins.add(value)
      }
      const type = classify([...origins])
      return type && { type, actuals }
    }, Boolean) ?? null

  const nativeStorageEntryTypeOf = (origins: EntryOrigins): ts.Type | null => {
    const types = nativeValueTypesOf(origins, true)
    return types && checkerUnionOf(checker, types)
  }

  /** The type every call site passes at this position, or the reason there is no single one. */
  const agreedArgumentType = (
    declaration: ts.SignatureDeclaration,
    parameter: ts.ParameterDeclaration,
    parameterIndex: number,
    skipSilentSites: boolean,
    allowExactEntrySolve = true,
    calls: readonly (ts.CallExpression | ts.NewExpression)[] = callsByDeclaration.get(declaration) ?? []
  ):
    | { readonly type: ts.Type; readonly sawSilentSite: boolean; readonly deferredRecursiveArguments: readonly ts.Expression[] }
    | {
        readonly unionArms: readonly ts.Type[]
        readonly sawSilentSite: boolean
        readonly deferredRecursiveArguments: readonly ts.Expression[]
      }
    | { readonly refused: string } => {
    const canOpenEntryProof = allowExactEntrySolve && !deferUnresolvedEntryProofs
    const contracts = contractsFor(declaration) ?? []
    const contractTypes: ts.Type[] = []
    for (const contract of contracts) {
      // An intrinsic Array frame holds only while the method and the indices
      // it reads are the intrinsic's. The obligation joins the answer being
      // published: inference asks under `protocolLedger.capture`, and the
      // seal below re-asks an answer that already carries it.
      if ('requirements' in contract) {
        if (!protocolLedger || !contract.requirements.every(protocolLedger.accepts))
          return { refused: 'callback-contract-intrinsic-protocol-unavailable' }
        protocolLedger.include(contract.requirements)
      }
      const type = callbackContractParameterType(checker, contract, parameterIndex, propagatingTypeAt)
      if (!type) return { refused: 'callback-contract-has-no-parameter' }
      contractTypes.push(type)
    }
    if (calls.length === 0 && contractTypes.length === 0) return { refused: 'no-call-site' }
    // A typed boundary must not turn a partially observed direct caller set
    // into a closed one. Unresolved direct inputs remain a refusal here.
    const allowSilentDirectSites = skipSilentSites && contracts.length === 0
    // A provider callback registration consumes the original native identity.
    // Close its incoming ABI before a coarse apparent argument type can
    // publish a different storage view for the same receiver.
    if (
      protocolLedger &&
      allowSilentDirectSites &&
      ts.isFunctionDeclaration(declaration) &&
      isInferredSourceParameter(parameter) &&
      observesNativeCallbackRegistration(parameter)
    ) {
      if (deferExactArgumentAbi) {
        const upperBound = directEntryTypeUpperBound(parameter, nativeStorageEntryTypeOf, !canOpenEntryProof)
        if (upperBound) {
          argumentsByParameter.set(parameter, new Set(upperBound.actuals))
          return { type: upperBound.type, sawSilentSite: false, deferredRecursiveArguments: [] }
        }
      }
      if (!canOpenEntryProof || postponeExactAbiEntries) return { refused: deferredExactEntry }
      const owner = protocolLedger.guard(() => {
        const source = sourceValueSessionOf(checker, valueFlow)
        const actuals = source.closedParameterEntrySourcesOf(parameter)
        if (!actuals?.length || source.callerSitesOf(declaration) === null) return null
        const types = nativeValueTypesOf(source.parameterValuesOf(parameter), true)
        const type = types && checkerUnionOf(checker, types)
        return type && { type, actuals }
      }, Boolean)
      if (owner) {
        argumentsByParameter.set(parameter, new Set(owner.actuals))
        return { type: owner.type, sawSilentSite: false, deferredRecursiveArguments: [] }
      }
    }
    const excluding = collectPassedArguments(calls, declaration, parameter, parameterIndex, true, allowSilentDirectSites, canOpenEntryProof)
    if ('refused' in excluding && excluding.refused === deferredExactEntry) return excluding
    if (
      protocolLedger &&
      allowSilentDirectSites &&
      ts.isFunctionDeclaration(declaration) &&
      !parameter.type &&
      !ts.getJSDocType(parameter) &&
      ts.getJSDocParameterTags(parameter).length === 0 &&
      (parameter.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      ('refused' in excluding || excluding.sawSilentSite || excluding.passed.some(isUnusableEvidence) || hasParameterWrites(parameter))
    ) {
      const allowPayloadEntrySolve = canOpenEntryProof && !postponeExactAbiEntries
      const selectedPayload =
        protocolLedger.guard(() => closedOwnSlotPayloadOf(parameter, allowPayloadEntrySolve), Boolean) ??
        protocolLedger.guard(() => closedOwnSlotPayloadRelayOf(parameter, allowPayloadEntrySolve), Boolean) ??
        protocolLedger.guard(() => closedReturnedOwnSlotPayloadOf(parameter, allowPayloadEntrySolve), Boolean)
      const payload =
        selectedPayload === null || selectedPayload === nonnominalReturnedSlot
          ? protocolLedger.guard(() => closedArrayNominalPayloadOf(parameter, allowPayloadEntrySolve), Boolean)
          : selectedPayload
      if (payload === deferredExactEntry) return { refused: deferredExactEntry }
      if (payload) {
        argumentsByParameter.set(parameter, new Set(payload.actuals))
        return { type: payload.type, sawSilentSite: false, deferredRecursiveArguments: [] }
      }
    }
    if (
      protocolLedger &&
      allowSilentDirectSites &&
      calls.length > 0 &&
      calls.length <= 8 &&
      ts.isFunctionDeclaration(declaration) &&
      !parameter.type &&
      !ts.getJSDocType(parameter) &&
      ts.getJSDocParameterTags(parameter).length === 0 &&
      (parameter.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      ('refused' in excluding || excluding.sawSilentSite || excluding.passed.some(isUnusableEvidence)) &&
      observesNativeOwningSingleton(parameter)
    ) {
      const upperBound = directEntryTypeUpperBound(parameter, nativeStorageEntryTypeOf)
      if (!upperBound && (!canOpenEntryProof || postponeExactAbiEntries)) return { refused: deferredExactEntry }
      const owner =
        upperBound ??
        protocolLedger.guard(() => {
          const session = sourceValueSessionOf(checker, valueFlow)
          if (
            process.env.GEA_NATIVE_SINGLETON_SKIP_PERMANENT_REFUSALS === '1' &&
            sourceGlobalCallableBindingIsClosed(checker, valueFlow, declaration)
          ) {
            const lexicalActuals = privateDirectArgumentsOf(checker, valueFlow, parameter)
            // Occupancy can exclude calls, but it cannot revive a value
            // the same solver has permanently refused. Keep the exact path
            // for any actual whose proof is merely unavailable or open.
            if (
              lexicalActuals?.length &&
              lexicalActuals.every((actual) => {
                session.valuesOf(actual)
                return session.valueAdmissionIsPermanentlyRefused(actual)
              })
            )
              return null
          }
          const actuals = session.closedParameterEntrySourcesOf(parameter)
          if (!actuals?.length) return null
          const roots: NonNullable<ReturnType<typeof session.valuesOf>>[number][] = []
          for (const actual of actuals) {
            const origins = session.valuesOf(actual)
            if (origins === null) return null
            roots.push(...origins)
          }
          const types = nativeValueTypesOf(roots, true)
          const type = types && checkerUnionOf(checker, types)
          return type && { type, actuals }
        }, Boolean)
      if (owner) {
        argumentsByParameter.set(parameter, new Set(owner.actuals))
        return { type: owner.type, sawSilentSite: false, deferredRecursiveArguments: [] }
      }
    }
    if (
      protocolLedger &&
      allowSilentDirectSites &&
      isInferredSourceParameter(parameter) &&
      ('refused' in excluding ||
        excluding.sawSilentSite ||
        excluding.passed.some(isUnusableEvidence) ||
        excluding.passed.every(isNullishType)) &&
      ts.isFunctionDeclaration(declaration) &&
      (relaysNativeTraversal(parameter) || observesNativeScalarPredicate(parameter))
    ) {
      const source = sourceValueSessionOf(checker, valueFlow)
      const upperBound = directEntryTypeUpperBound(parameter, nativeStorageEntryTypeOf)
      if (!upperBound && (!canOpenEntryProof || postponeExactAbiEntries)) return { refused: deferredExactEntry }
      // This is a supplemental ABI recovery. If every entry is a direct
      // lexical call but the complete argument bound supplies no native
      // carrier, leave the ordinary argument census in charge instead of
      // opening the surrounding bodies to try to exclude potential callers.
      const lexicalOnly =
        process.env.GEA_NATIVE_TRAVERSAL_LEXICAL_ENTRY_ONLY === '1' &&
        relaysNativeTraversal(parameter) &&
        privateDirectArgumentsOf(checker, valueFlow, parameter) !== null
      const owner =
        upperBound ??
        (lexicalOnly
          ? null
          : protocolLedger.guard(() => {
              const actuals = source.closedParameterEntrySourcesOf(parameter)
              if (!actuals?.length || source.callerSitesOf(declaration) === null) return null
              const types = nativeValueTypesOf(source.parameterValuesOf(parameter), true)
              const type = types && checkerUnionOf(checker, types)
              return type && { type, actuals }
            }, Boolean))
      if (owner) {
        if (relaysNativeTraversal(parameter)) nativeTraversalRelayTypes.set(parameter, owner.type)
        argumentsByParameter.set(parameter, new Set(owner.actuals))
        return { type: owner.type, sawSilentSite: false, deferredRecursiveArguments: [] }
      }
    }
    if ('refused' in excluding) return excluding
    // A back edge is worth excluding only where doing so buys something:
    // real, independent evidence survives once it is set aside. Where the
    // back edge IS the only evidence -- `excluding.passed` comes back empty
    // -- there is nothing left to improve on, and refusing here would make
    // a parameter the OLD, pre-exclusion join could still answer WORSE than
    // before this exclusion existed: measured, paying the exclusion
    // unconditionally cost about a fifth more boxed carriers for a handful
    // of resolved rows elsewhere, because most exclusions landed exactly here,
    // on parameters recursion-only in this program. Fall back to the
    // previous reading instead: join every call site, back edge included.
    // The same soundness argument above still covers it -- a bare re-read
    // of the parameter's own storage cannot disagree with whatever that
    // storage is bound to -- so including it here adds no unsound
    // information; it just declines to improve on the declaration the way
    // excluding it would have.
    const resolution =
      excluding.passed.length > 0 || !excluding.sawBackEdge
        ? excluding
        : collectPassedArguments(calls, declaration, parameter, parameterIndex, false, allowSilentDirectSites, canOpenEntryProof)
    if ('refused' in resolution) return resolution
    // Reachable for a second reason once silent sites are dropped: every site
    // was silent -- no evidence at all, named for what actually happened.
    // Named apart from the per-site refusal above for the same reason: this is
    // "every site was silent", the relaxed phase's own exhaustion, not one
    // site handing over an unusable type.
    // A call site that leaves a defaulted parameter out is a WRITE of the
    // initializer: it runs at that call, so its type joins the cell's writes
    // exactly as a passed argument would. `static #m([x] = [1])` reached only
    // as `C.method()` is the all-silent shape (refusing it left the pattern
    // reading a dynamic array); `f([3])` beside `f()` is the mixed one, where
    // dropping `[1]` from the join had the pattern read a position the
    // default never states.
    const defaulted =
      (resolution.passed.length === 0 || resolution.sawOmitted) && parameter.initializer
        ? (propagating.known(parameter.initializer) ?? propagating.resolve(parameter.initializer))
        : null
    // An evaluated `{}` default is the exact empty holder
    // (`exactEmptyObjectLiteralType`), not the vacuous annotation
    // `isUnusableEvidence` rightly drops: `function f({} = {})` reached only
    // as `f()` bound the parameter to `undefined` alone once its one real
    // write was filtered out. Taken only when no call site supplies a shape
    // of its own -- beside one, the join would let the empty literal (which
    // every object is assignable to) swallow the supplied shape, and the
    // pattern would read every key as absent.
    const emptyDefault =
      (resolution.passed.length === 0 || resolution.sawOmitted) &&
      parameter.initializer &&
      resolution.passed.every((type) => isNullishType(type))
        ? exactEmptyObjectLiteralType(checker, parameter.initializer)
        : null
    const directPassed =
      emptyDefault !== null
        ? [...resolution.passed, emptyDefault]
        : defaulted && !isUnusableEvidence(defaulted)
          ? [...resolution.passed, defaulted]
          : resolution.passed
    // Direct callers remain evidence even beside a typed higher-order slot.
    // In particular, an any input absorbs the typed contract rather than
    // letting the convenient boundary erase a real caller.
    // An assignment in the body writes this same cell, so its value joins the
    // incoming arguments before agreement is judged -- see the reassignment
    // note on `notReassigned`. An operator-typed write (`r *= a`) is read off
    // the assignment expression itself, where the operator states the result;
    // every other write is resolved like any other value expression.
    const parameterSymbol = ts.isIdentifier(parameter.name) ? checker.getSymbolAtLocation(parameter.name) : undefined
    const recordedWrites = (parameterSymbol && assignedEvidence.get(parameterSymbol)) || []
    const guardedWrite = recordedWrites.length === 1 ? recordedWrites[0] : undefined
    const guardExcludesWrite = ({ selector, truth }: { selector: ts.Expression; truth: boolean }): boolean => {
      if (!protocolLedger) return false
      let proof = guardedParameterStoreTruths.get(selector)
      if (!proof) {
        proof = protocolLedger.capture(() => {
          const session = sourceValueSessionOf(checker, valueFlow)
          // A self-reassignment inside Array.isArray can contribute a speculative
          // any[] from the checker's narrowing. Exclude it only when the source
          // flow proves every incoming value is an actual object literal.
          if (
            ts.isCallExpression(selector) &&
            !ts.isCallChain(selector) &&
            ts.isPropertyAccessExpression(selector.expression) &&
            selector.expression.name.text === 'isArray' &&
            selector.arguments.length === 1 &&
            isStandardGlobalValue(checker, selector.expression.expression, 'Array')
          ) {
            const roots = session.valuesOf(selector.arguments[0]!)
            if (
              roots?.length &&
              roots.every(ts.isObjectLiteralExpression) &&
              protocolLedger.requireMember('Array', 'isArray', selector.expression)
            )
              return false
          }
          return session.conditionTruthAt(selector)
        })
        guardedParameterStoreTruths.set(selector, proof)
      }
      return proof.value === !truth && proof.requirements.every(protocolLedger.accepts) && protocolLedger.include(proof.requirements)
    }
    const typeofWriteIsUnentered = (write: AssignedWrite): boolean => {
      if (!protocolLedger || write.operatorTyped || !parameterSymbol || directPassed.length === 0) return false
      for (const { selector, truth } of sourceExecutionGuardsOf(write.expression)) {
        const comparison = unwrapErasedExpression(selector)
        if (
          !ts.isBinaryExpression(comparison) ||
          (comparison.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            comparison.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
        )
          continue
        const testsFormal = (operand: ts.Expression, literal: ts.Expression): boolean => {
          const value = unwrapErasedExpression(operand)
          return ts.isTypeOfExpression(value) && referencesParameter(value.expression, parameter) && ts.isStringLiteralLike(literal)
        }
        if (
          (testsFormal(comparison.left, comparison.right) || testsFormal(comparison.right, comparison.left)) &&
          guardExcludesWrite({ selector: comparison, truth })
        )
          return true
      }
      return false
    }
    const writeIsUnentered = (write: AssignedWrite): boolean => {
      if (!protocolLedger || write.operatorTyped || !parameterSymbol) return false
      const value = unwrapErasedExpression(write.expression)
      if (!ts.isPropertyAccessExpression(value) || ts.isPropertyAccessChain(value) || !ts.isIdentifier(value.expression)) return false
      const receiver = valueFlow.targetOf(value.expression)?.declaration
      if (!receiver || receiver === parameter) return false
      for (const { selector, truth } of sourceExecutionGuardsOf(write.expression)) {
        const call = unwrapErasedExpression(selector)
        if (!ts.isCallExpression(call) || ts.isCallChain(call) || call.arguments.length !== 1 || !ts.isIdentifier(call.expression)) continue
        const actual = unwrapErasedExpression(call.arguments[0]!)
        if (
          !ts.isPropertyAccessExpression(actual) ||
          ts.isPropertyAccessChain(actual) ||
          !ts.isIdentifier(actual.expression) ||
          valueFlow.targetOf(actual.expression)?.declaration !== receiver
        )
          continue
        // Nominate a small scalar predicate before opening a source query.
        // Source execution resolves the actual callee and its inputs with
        // the complete original write inventory.
        const predicate = valueFlow.targetOf(call.expression)?.declaration
        if (
          !predicate ||
          !ts.isFunctionDeclaration(predicate) ||
          predicate.asteriskToken ||
          predicate.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword) ||
          predicate.parameters.length !== 1 ||
          predicate.body?.statements.length !== 1
        )
          continue
        const returned = predicate.body.statements[0]!
        if (!ts.isReturnStatement(returned) || !returned.expression) continue
        const comparison = unwrapErasedExpression(returned.expression)
        if (
          !ts.isBinaryExpression(comparison) ||
          (comparison.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            comparison.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
        )
          continue
        const comparesFormalToLiteral = (read: ts.Expression, literal: ts.Expression): boolean =>
          referencesParameter(read, predicate.parameters[0]!) &&
          (ts.isStringLiteralLike(literal) ||
            ts.isNumericLiteral(literal) ||
            literal.kind === ts.SyntaxKind.NullKeyword ||
            literal.kind === ts.SyntaxKind.TrueKeyword ||
            literal.kind === ts.SyntaxKind.FalseKeyword)
        if (!comparesFormalToLiteral(comparison.left, comparison.right) && !comparesFormalToLiteral(comparison.right, comparison.left))
          continue
        if (guardExcludesWrite({ selector: call, truth })) return true
      }
      return false
    }
    const guardedMemberWriteIsUnentered =
      guardedWrite &&
      directPassed.length > 0 &&
      directPassed.every((type) => !isUnusableEvidence(type) && (type.flags & ts.TypeFlags.Object) !== 0) &&
      resolution.sawBackEdge &&
      !resolution.sawOmitted &&
      !resolution.sawSilentSite &&
      contracts.length === 0 &&
      observesNativeOwningSingleton(parameter) &&
      writeIsUnentered(guardedWrite)
    const allWrites =
      guardedWrite && (guardedMemberWriteIsUnentered || typeofWriteIsUnentered(guardedWrite))
        ? []
        : recordedWrites.filter(
            (write) =>
              !sourceExecutionGuardsOf(write.expression).some(({ selector, truth }) => {
                const call = unwrapErasedExpression(selector)
                return (
                  ts.isCallExpression(call) &&
                  ts.isPropertyAccessExpression(call.expression) &&
                  call.expression.name.text === 'isArray' &&
                  call.arguments.length === 1 &&
                  referencesParameter(call.arguments[0]!, parameter) &&
                  guardExcludesWrite({ selector: call, truth })
                )
              })
          )
    const nominalRebindTypeOf = (member: ts.Expression): ts.Type | null => {
      if (
        !protocolLedger ||
        !ts.isFunctionDeclaration(declaration) ||
        parameter.type ||
        ts.getJSDocParameterTags(parameter).length > 0 ||
        parameter.initializer ||
        parameter.dotDotDotToken ||
        contracts.length > 0 ||
        resolution.sawOmitted ||
        resolution.sawSilentSite ||
        calls.length > 8 ||
        allWrites.length > 4 ||
        !ts.isPropertyAccessExpression(member) ||
        ts.isPropertyAccessChain(member)
      )
        return null
      const base = unwrapErasedExpression(member.expression)
      if (!ts.isIdentifier(base)) return null
      const alias = valueFlow.targetOf(base)?.declaration
      if (!alias || !ts.isVariableDeclaration(alias) || !alias.initializer || !functionLocalBindingWritesAreComplete(valueFlow, alias))
        return null
      const initial = unwrapErasedExpression(alias.initializer)
      if (!ts.isIdentifier(initial) || valueFlow.targetOf(initial)?.declaration !== parameter) return null
      const supplied = directPassed.flatMap((type) => (type.isUnion() ? type.types : [type])).filter((type) => !isNullishType(type))
      const seed = supplied[0]
      if (!seed || (seed.flags & ts.TypeFlags.Object) === 0 || !seed.getSymbol() || supplied.some((type) => type !== seed)) return null
      return protocolLedger.guard(() => {
        const direct = sealedDirectCallSitesOf(checker, valueFlow, declaration)
        if (!direct?.length || direct.length !== calls.length || direct.some((call) => !calls.includes(call))) return null
        const session = sourceValueSessionOf(checker, valueFlow)
        const completedTypes = (expression: ts.Expression): readonly ts.Type[] | null => {
          const roots = session.valuesOf(expression)
          if (!roots?.length) return null
          const types: ts.Type[] = []
          for (const root of roots) {
            if (root.kind === ts.SyntaxKind.NullKeyword) types.push(checker.getNullType())
            else if (ts.isVoidExpression(root)) types.push(checker.getUndefinedType())
            else if (
              ts.isNewExpression(root) &&
              checker.getTypeAtLocation(root) === seed &&
              exactSourceConstructionOf(checker, valueFlow, root)
            )
              types.push(seed)
            else return null
          }
          return types
        }
        let sawNominalEntry = false
        for (const call of direct) {
          const actual = call.arguments[parameterIndex]
          if (!actual || ts.isSpreadElement(actual)) return null
          const incoming = completedTypes(actual)
          if (!incoming) return null
          sawNominalEntry ||= incoming.includes(seed)
        }
        if (!sawNominalEntry) return null
        const written = completedTypes(member)
        return written && checkerUnionOf(checker, written)
      }, Boolean)
    }
    const allWrittenTypes = allWrites.map((write) => {
      if (write.operatorTyped) return checker.getTypeAtLocation(write.expression)
      const inferred = propagating.known(write.expression) ?? propagating.resolve(write.expression)
      if (inferred && !isUnusableEvidence(inferred)) return inferred
      const expression = unwrapErasedExpression(write.expression)
      if (!protocolLedger || !parameterSymbol || readsStatedDynamicValue(upstream.statedTypeAt, expression)) return inferred
      const nominal = nominalRebindTypeOf(expression)
      if (nominal) return nominal
      const nativeSelfRead = (candidate: ts.Expression): boolean =>
        ts.isPropertyAccessExpression(candidate) &&
        !ts.isPropertyAccessChain(candidate) &&
        ts.isIdentifier(candidate.expression) &&
        checker.getSymbolAtLocation(candidate.expression) === parameterSymbol &&
        sourceNativeOrdinaryResultPropertyKnown(valueFlow, candidate.name.text)
      const direct = nativeSelfRead(expression)
      const local = ts.isIdentifier(expression) ? valueFlow.targetOf(expression)?.declaration : undefined
      const initializer = local && ts.isVariableDeclaration(local) && !local.type && !ts.getJSDocType(local) ? local.initializer : undefined
      const localRelay = initializer && nativeSelfRead(unwrapErasedExpression(initializer))
      if (!direct && !localRelay) {
        if (!ts.isCallExpression(expression) || ts.isCallChain(expression) || expression.arguments.some(ts.isSpreadElement)) return inferred
        const callee = unwrapErasedExpression(expression.expression)
        const target = ts.isIdentifier(callee) ? valueFlow.targetOf(callee)?.declaration : undefined
        if (!target || !ts.isFunctionDeclaration(target) || !target.body) return inferred
        const formals = runtimeParametersOf(target)
        const traversal = expression.arguments.some((argument, position) => {
          const value = unwrapErasedExpression(argument)
          if (nativeSelfRead(value)) return true
          const formal = formals[position]
          if (!formal || !ts.isIdentifier(value) || checker.getSymbolAtLocation(value) !== parameterSymbol) return false
          return valueFlow.referencesToDeclaration(formal).some((reference) => {
            const access = reference.parent
            return (
              ts.isPropertyAccessExpression(access) &&
              !ts.isPropertyAccessChain(access) &&
              access.expression === reference &&
              sourceNativeOrdinaryResultPropertyKnown(valueFlow, access.name.text)
            )
          })
        })
        if (!traversal) return inferred
      }
      // The write can be the first edge needing the parameter's type.
      // The source value solver has already modeled the caller and every
      // loop rebind, so reuse its authenticated host result independently
      // of this type census's unsettled binding.
      const native = protocolLedger.guard(
        () => {
          const session = sourceValueSessionOf(checker, valueFlow)
          if (direct) return session.authenticatedNativeValueTypeOf(expression)
          const types = nativeValueTypesOf(session.valuesOf(expression))
          return types ? checkerUnionOf(checker, types) : null
        },
        (type) => type !== null && !isUnusableEvidence(type)
      )
      return native && !isUnusableEvidence(native) ? native : inferred
    })
    // `if (!opts) opts = {}` runs only when the cell holds a falsy value. When
    // every value that can reach the guard -- each supplied argument and every
    // OTHER write -- is an object, the guard cannot pass and the write never
    // executes, so it is not evidence about the cell (sparse-bitfield's
    // `Bitfield(opts)`, called only as `bitfield({ buffer })`). An omitted or
    // unresolved argument may be `undefined`, so either keeps every write.
    const falsyGuarded = allWrites.map(
      (write) => !write.operatorTyped && parameterSymbol !== undefined && isFalsyGuardedWriteOf(checker, write.expression, parameterSymbol)
    )
    const guardedWritesAreDead =
      falsyGuarded.some(Boolean) &&
      !resolution.sawOmitted &&
      !resolution.sawSilentSite &&
      resolution.passed.length > 0 &&
      [...resolution.passed, ...contractTypes, ...allWrittenTypes.filter((_, position) => !falsyGuarded[position])].every(
        (type) => type !== null && type !== undefined && isAlwaysTruthyType(type)
      )
    const writes = guardedWritesAreDead ? allWrites.filter((_, position) => !falsyGuarded[position]) : allWrites
    const writtenTypes = guardedWritesAreDead ? allWrittenTypes.filter((_, position) => !falsyGuarded[position]) : allWrittenTypes
    // A complete numeric incoming frame can seed a numeric storage invariant.
    // Test EVERY write under that hypothesis before publishing it. In
    // particular, += is operand-sensitive: its checker answer stays any for an
    // unannotated self-read, although a numeric input and numeric RHS preserve
    // number. A string/opaque write, omitted unknown default or incomplete
    // caller must never borrow this seed to hide another possible value.
    const numeric = (type: ts.Type | null | undefined): type is ts.Type =>
      type !== null && type !== undefined && (type.flags & ts.TypeFlags.NumberLike) !== 0
    const incoming = [...directPassed, ...contractTypes]
    const numericSeed =
      incoming.length > 0 &&
      incoming.every(numeric) &&
      !resolution.sawSilentSite &&
      !resolution.sawBackEdge &&
      (index.implicitArgumentsUses.get(declaration)?.length ?? 0) === 0 &&
      resolution.deferredRecursiveArguments.length === 0 &&
      (!resolution.sawOmitted || numeric(defaulted))
    let invariantTypes: readonly (ts.Type | null | undefined)[] | null = null
    if (numericSeed && writtenTypes.some((type) => !type || isUnusableEvidence(type))) {
      const tentative = writes.map((write, position) => {
        const expression = write.expression
        if (!write.operatorTyped || !ts.isBinaryExpression(expression) || expression.operatorToken.kind !== ts.SyntaxKind.PlusEqualsToken)
          return writtenTypes[position]
        return derivedExpressionType(checker, expression, (operand) =>
          ts.isIdentifier(operand) && checker.getSymbolAtLocation(operand) === parameterSymbol
            ? checker.getNumberType()
            : (propagating.known(operand) ?? propagating.resolve(operand))
        )
      })
      // A boolean callback, not the `numeric` predicate itself: narrowing the
      // array to `ts.Type[]` only to store it back into the wider list would
      // need a live narrowed view of the same array in a native build.
      if (tentative.every((type): boolean => numeric(type))) invariantTypes = tentative
    }
    const assignedTypes: ts.Type[] = []
    // Each list walked on its own: `invariantTypes ?? writtenTypes` merges two
    // arrays whose element carriers differ, which no native conversion joins.
    if (invariantTypes !== null) {
      for (const written of invariantTypes) {
        if (!written || isUnusableEvidence(written)) return { refused: 'parameter-reassigned' }
        assignedTypes.push(written)
      }
    } else {
      for (const written of writtenTypes) {
        if (!written || isUnusableEvidence(written)) return { refused: 'parameter-reassigned' }
        assignedTypes.push(written)
      }
    }
    const passed = [...directPassed, ...contractTypes, ...assignedTypes]
    if (passed.length === 0) return { refused: skipSilentSites ? 'every-call-site-silent' : 'no-call-site' }
    // Omission is a real write, but cannot seed a concrete carrier while
    // supplied arguments remain unresolved. Otherwise the relaxed sweep
    // seals an optional forwarding method to Undefined before its callers
    // settle, then inserts failing unboxes for their actual objects.
    if (resolution.sawSilentSite && passed.every(isNullishType)) return { refused: 'nullish-only-partial-evidence' }
    // A supplied dynamic value beside the default (`retain(); retain(JSON.
    // parse('{}'))`, `collectPassedArguments`'s own `supplied` arm) makes the
    // cell dynamic outright: `any` absorbs every other write, and asking
    // `joinOfWrites` to find a widest member among `[any, undefined]` only
    // refuses the site as a disagreement, erasing the input the arm kept.
    const dynamic = passed.find((type) => (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0)
    if (dynamic)
      return { type: dynamic, sawSilentSite: resolution.sawSilentSite, deferredRecursiveArguments: resolution.deferredRecursiveArguments }
    const joined = joinOfWrites(checker, passed) // same write-set join a cell's writes get
    if (joined)
      return { type: joined, sawSilentSite: resolution.sawSilentSite, deferredRecursiveArguments: resolution.deferredRecursiveArguments }
    // An incompatible array join must not erase the entire parameter to
    // any. Keep the actual open array as the ABI requirement so each
    // caller must certify its element storage without boxing the array.
    if (!resolution.sawSilentSite && passed.every((type) => checker.isArrayType(type))) {
      // A fresh split result has no aliases to observe the element conversion.
      // Keep mutable arrays invariant everywhere else.
      if (
        protocolLedger &&
        contracts.length === 0 &&
        !hasParameterWrites(parameter) &&
        isInferredSourceParameter(parameter) &&
        !parameter.initializer &&
        !parameter.dotDotDotToken
      ) {
        const candidate = passed.find(
          (type) =>
            checker.getIndexTypeOfType(type, ts.IndexKind.Number)?.isUnion() &&
            passed.every((other) => checker.isTypeAssignableTo(other, type))
        )
        const actuals = candidate && privateDirectArgumentsOf(checker, valueFlow, parameter)
        if (
          candidate &&
          actuals &&
          actuals.length === passed.length &&
          protocolLedger.guard(
            () =>
              actuals.every((site) => {
                const value = unwrapErasedExpression(site)
                if (ts.isArrayLiteralExpression(value))
                  return inlineArrayElementAt?.(value) === checker.getIndexTypeOfType(candidate, ts.IndexKind.Number)
                if (!ts.isCallExpression(value)) return false
                const split = stockLiteralStringSplitOf(checker, value, valueFlow)
                return !!split && protocolLedger.include(split.requirements)
              }),
            Boolean
          )
        )
          return { type: candidate, sawSilentSite: false, deferredRecursiveArguments: resolution.deferredRecursiveArguments }
      }
      const openArray = passed.find((type) => {
        const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number)
        return element && (element.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0
      })
      if (openArray) return { type: openArray, sawSilentSite: false, deferredRecursiveArguments: resolution.deferredRecursiveArguments }
    }
    // No single covering type -- is the disagreement itself sound? See `disjointUnionMembersOf`.
    const arms = disjointUnionMembersOf(checker, passed)
    if (
      !arms &&
      protocolLedger &&
      contracts.length === 0 &&
      allWrites.length > 0 &&
      !resolution.sawOmitted &&
      !resolution.sawSilentSite &&
      !parameter.type &&
      !ts.getJSDocType(parameter) &&
      !parameter.initializer &&
      !parameter.dotDotDotToken &&
      ts.isFunctionDeclaration(declaration)
    ) {
      if (observesNativeLink(parameter)) {
        const native = protocolLedger.guard(
          () => {
            const direct = sealedDirectCallSitesOf(checker, valueFlow, declaration)
            if (!direct?.length || direct.length !== calls.length || direct.some((call) => !calls.includes(call))) return null
            const sources: ts.Expression[] = []
            for (const call of direct) {
              const argument = call.arguments[parameterIndex]
              if (!argument) return null
              sources.push(argument)
            }
            for (const write of valueFlow.writesToDeclaration(parameter)) {
              if (write.slot !== 'whole' || write.edge === 'call-argument') continue
              if (write.edge !== 'identifier-assignment' || !write.value || ts.findAncestor(write.site, ts.isFunctionLike) !== declaration)
                return null
              sources.push(write.value)
            }
            const session = sourceValueSessionOf(checker, valueFlow)
            const values = new Set<ts.Expression>()
            for (const expression of sources) {
              if (readsStatedDynamicValue(upstream.statedTypeAt, expression)) return null
              const origins = session.valuesOf(unwrapErasedExpression(expression))
              if (!origins) return null
              for (const origin of origins) {
                if (!ts.isExpression(origin)) return null
                values.add(origin)
              }
            }
            const types = nativeValueTypesOf([...values], true)
            if (!types) return null
            const flattened = [...new Set(types.flatMap((type) => (type.isUnion() ? type.types : [type])))]
            const widest = flattened.filter(
              (type) =>
                !flattened.some(
                  (other) => type !== other && checker.isTypeAssignableTo(type, other) && !checker.isTypeAssignableTo(other, type)
                )
            )
            return disjointUnionMembersOf(checker, widest)
          },
          (answer) => answer !== null
        )
        if (native) return { unionArms: native, sawSilentSite: false, deferredRecursiveArguments: resolution.deferredRecursiveArguments }
      }
    }
    return arms
      ? { unionArms: arms, sawSilentSite: resolution.sawSilentSite, deferredRecursiveArguments: resolution.deferredRecursiveArguments }
      : { refused: 'call-sites-disagree' }
  }

  // A fixpoint, because an argument can itself be an unannotated parameter one
  // frame up: a `Renderer`'s own `context` is bound from the application
  // before a `Textures` factory's `gl` can be bound from `Renderer`. Rounds
  // stop when a pass adds nothing, which terminates because a binding is only
  // ever added and there are finitely many parameters.
  /**
   * Attribute every call to the declaration it reaches, using this round's
   * bindings where the checker had no answer.
   *
   * `getResolvedSignature` gives up on `extensions.has( ... )` while
   * `extensions` is `any`, and never revisits it -- so the functions JavaScript
   * factories return as members of a record have, from the checker's view, no
   * callers at all. They have exactly one each, and it becomes visible the
   * moment the record has a type. That is why attribution belongs INSIDE the
   * fixpoint: a round that binds `extensions` is what lets the next round see
   * who calls its members.
   */

  /** Records `call` as a site of `declaration`, once -- the same call can arrive from two different attribution passes below and must not double-count. */
  const pushCall = (declaration: ts.Declaration, call: ts.CallExpression | ts.NewExpression): void => {
    if (
      isRealCallableDeclaration(declaration) &&
      !declaration.getSourceFile().isDeclarationFile &&
      'body' in declaration &&
      declaration.body
    ) {
      const targets = callTargets.get(call)
      if (!targets) callTargets.set(call, [declaration])
      else if (!targets.includes(declaration)) targets.push(declaration)
    }
    const existing = callsByDeclaration.get(declaration)
    if (existing) {
      if (!existing.includes(call)) existing.push(call)
    } else callsByDeclaration.set(declaration, [call])
  }

  /**
   * The selector declarations that could have produced the value now held by
   * `identifier`'s own storage -- `const setter = getSingularSetter(type);`
   * -- so that a later `setter( gl, v )` can be attributed to whatever that
   * selector returns, the same way `getSingularSetter(type)( gl, v )` (no
   * intervening variable) already is.
   *
   * Every WRITE to the identifier's binding is considered, same as
   * `writeSetTypeOf` considers every write to a cell: a write that is not
   * itself a call, or a call the checker did not attribute to a known
   * selector, simply contributes nothing here -- it is not a disagreement,
   * because this is gathering CALL-SITE evidence for whichever function
   * actually runs, not a claim about every value the variable could ever
   * hold. A write from an unrelated source and a write from a selector can
   * coexist on the same variable; the call site's arguments are the same
   * fixed expressions in the source regardless of which one is live, so
   * crediting the selector's returned functions with this call's evidence is
   * sound even when the other write cannot be explained.
   */
  const selectorsFeedingVariable = (identifier: ts.Identifier): ReadonlySet<ts.SignatureDeclaration> => {
    const symbol = checker.getSymbolAtLocation(identifier)
    const declarations = symbol?.declarations
    const declaration = declarations && declarations.length === 1 ? declarations[0] : undefined
    if (!declaration || !ts.isVariableDeclaration(declaration)) return EMPTY_DECLARATIONS
    const writes = valueFlow
      .writesToDeclaration(declaration)
      .flatMap((write) => (write.slot === 'whole' && write.value !== null ? [write.value] : []))
    let result: Set<ts.SignatureDeclaration> | null = null
    for (const write of writes) {
      if (!ts.isCallExpression(write)) continue
      const selector = checkerAttribution.get(write)
      const returned = selector && aliasEvidence.returnedFrom.get(selector as ts.SignatureDeclaration)
      if (!returned) continue
      if (!result) result = new Set()
      for (const declaration of returned) result.add(declaration)
    }
    return result ?? EMPTY_DECLARATIONS
  }

  /**
   * Every declaration this ALIAS pass attributes `call` to, beyond whatever
   * the checker or the propagating resolver already found -- see
   * `AliasEvidence`. Both shapes are real, symbol-anchored evidence, not a
   * guess: a member call matches only when the checker resolves the SAME
   * member symbol something was published under, and a selector-result call
   * matches only when the checker (not this census) already attributed the
   * inner call producing that result. A dynamic receiver or an unresolved
   * intermediate resolves to no symbol at all, so neither branch fires and
   * the ordinary refusal stands, exactly as it did before this pass existed.
   */
  // Built on first use rather than up front: `closedArrayCalleeAuthorityOf`
  // composes three collection/protocol queries, and the vast majority of
  // programs never reach the element-callee branch that needs it at all.
  let heldArrayCalleeAuthority: CallableArrayOriginAuthority | null = null
  const arrayCalleeAuthority = (): CallableArrayOriginAuthority =>
    (heldArrayCalleeAuthority ??= closedArrayCalleeAuthorityOf(checker, valueFlow, propagatingTypeAt, implicitArgumentsUsesAt))

  const aliasDeclarationsFor = (call: ts.CallExpression): ReadonlySet<ts.SignatureDeclaration> => {
    let result: Set<ts.SignatureDeclaration> | null = null
    const add = (declarations: ReadonlySet<ts.SignatureDeclaration> | undefined): void => {
      if (!declarations || declarations.size === 0) return
      if (!result) result = new Set()
      for (const declaration of declarations) result.add(declaration)
    }
    const addBodies = (bodies: readonly (ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction)[]): void => {
      if (bodies.length === 0) return
      if (!result) result = new Set()
      for (const body of bodies) result.add(body)
    }
    const heldOperands = invocationOperands.get(call)!
    const heldCallee = heldOperands.callee
    // Once a `.call`/`.apply` reading is settled -- statically, by
    // `unwrapExplicitThisCall`, or by THIS round's own closed-array proof
    // below -- it must stay settled every later round. `heldOperands` already
    // carries the readback of whichever `censusExplicitThisAt` answer built
    // THIS round's flow index, but `aliasDeclarationsFor` only recognizes the
    // pending (still-`.call`-wrapped) SHAPE further down, not an already-
    // resolved one (`heldCallee` is `array[ i ]` itself by then, no `.call`
    // property access left to match) -- so without this, round N proves the
    // reading, round N+1's index carries it, round N+1's OWN alias pass finds
    // no pending shape left to re-derive it from, publishes no
    // `explicitThisAt` answer for this call, and round N+2 reverts to
    // unresolved. Republishing the settled reading here breaks that
    // oscillation.
    if (heldOperands.explicitThis)
      pendingExplicitThisReadings.set(call, { callee: heldOperands.callee, receiver: heldOperands.receiver, args: heldOperands.args })
    if (ts.isPropertyAccessExpression(heldCallee) || ts.isElementAccessExpression(heldCallee)) {
      const key = ts.isPropertyAccessExpression(heldCallee) ? heldCallee.name.text : literalMemberNameOf(heldCallee)
      const receiver = propagating.known(heldCallee.expression) ?? propagating.resolve(heldCallee.expression)
      const memberSymbol =
        checker.getSymbolAtLocation(ts.isPropertyAccessExpression(heldCallee) ? heldCallee.name : heldCallee) ??
        (receiver && key !== null ? checker.getPropertyOfType(checker.getApparentType(receiver), key) : undefined)
      add(memberSymbol ? publishedDeclarationsFor(memberSymbol) : undefined)
      // `array[ i ].call( this, event )` -- a computed element read with no
      // literal key names no symbol at all, so the lookup above finds nothing
      // and the call is attributed to no declaration. That is exactly how
      // an event emitter's `dispatchEvent` invokes EVERY listener, which
      // is why each `on*( event )` listener body sees an untyped `event` and
      // every object recovered from `event.target` boxes.
      //
      // `arrayCalleeAuthority().arrayElementTargetsOf` is the identical
      // closed-array proof that `flow/callable-reach.ts`'s own `.call`/
      // `.apply` branch already trusts for ESCAPE closure (`callableArray-
      // TargetsOf`, with a record/dictionary-storage fallback via
      // `arrayStoredValuesOf` for a plain-object listener map like an
      // emitter's `this._listeners[ type ]`); asked here for TYPE
      // ATTRIBUTION instead, so a listener's declaration receives this call
      // site as real parameter evidence the same way an override receives a
      // base's calls. It returns null unless the array's whole allocation
      // and use graph is closed, so it can only ever add complete evidence,
      // never a guess.
      //
      // Gated on the ordinary lookup having found nothing, so no attribution
      // that already worked can change.
      if (!memberSymbol && ts.isElementAccessExpression(heldCallee)) {
        const targets = arrayCalleeAuthority().arrayElementTargetsOf?.(heldCallee)
        if (targets) addBodies(targets)
      }
      // The actual `array[ i ].call( this, event )` spelling: `heldCallee` is
      // the WRAPPER property access (`.call`/`.apply` itself), not the array
      // element, because `unwrapExplicitThisCall` left it unresolved -- its
      // static gate needs the element's checker type to already carry a call
      // signature, and an untyped push (`listeners[ type ].push( listener )`
      // onto a field with no declared element type) never does. The same
      // closed-array proof above still answers "is every value this array
      // ever held a real function" without needing that type, so ask it of
      // the WRAPPED element (`heldCallee.expression`) instead of `heldCallee`
      // itself, and commit to the explicit-this reading -- `thisArg` and the
      // real arguments, not the array-element receiver and both raw operands
      // -- only once it holds. `pendingExplicitThisReadings` feeds NEXT
      // round's `indexValueFlow` (`censusExplicitThisAt`), so `site.operands`
      // itself carries the corrected frame everywhere it is read (argument
      // census, host-mutation census, target resolution alike) rather than
      // this proof living only here.
      if (
        !memberSymbol &&
        ts.isPropertyAccessExpression(heldCallee) &&
        (key === 'call' || key === 'apply') &&
        ts.isElementAccessExpression(heldCallee.expression)
      ) {
        const element = heldCallee.expression
        const targets = arrayCalleeAuthority().arrayElementTargetsOf?.(element)
        if (targets) {
          addBodies(targets)
          if (key === 'call') {
            pendingExplicitThisReadings.set(call, { callee: element, receiver: call.arguments[0] ?? null, args: call.arguments.slice(1) })
          } else if (call.arguments.length === 2) {
            const argumentsArray = call.arguments[1]
            if (
              argumentsArray &&
              ts.isArrayLiteralExpression(argumentsArray) &&
              argumentsArray.elements.every((e) => !ts.isSpreadElement(e))
            )
              pendingExplicitThisReadings.set(call, {
                callee: element,
                receiver: call.arguments[0] ?? null,
                args: argumentsArray.elements
              })
          }
        }
      }
    }
    const callee = call.expression
    if (ts.isCallExpression(callee)) {
      const selector = checkerAttribution.get(callee)
      add(selector ? aliasEvidence.returnedFrom.get(selector as ts.SignatureDeclaration) : undefined)
    } else if (ts.isIdentifier(callee)) {
      add(selectorsFeedingVariable(callee))
    }
    return result ?? EMPTY_DECLARATIONS
  }

  const attributeCalls = (): void => {
    callbackContracts.clear()
    callsByDeclaration.clear()
    callTargets.clear()
    resolvedCallDeclarations.clear()
    for (const call of allCalls) {
      let declaration = checkerAttribution.get(call) ?? null
      if (!declaration) {
        const calleeExpression = invocationOperands.get(call)!.callee
        const callee = propagating.known(calleeExpression) ?? propagating.resolve(calleeExpression)
        if (callee) {
          // The same rule the return-type walk above states: a JavaScript
          // factory called with `new` declares no construct signature, and its
          // call signature is what says which function is being entered. Asked
          // the other way here -- not "what does it return" but "whose
          // parameters do these arguments land in" -- and answering it the
          // narrow way silently withheld every argument written at a `new`
          // against a plain function, so those parameters saw no evidence at
          // all and stayed unannotated.
          const constructed = ts.isNewExpression(call) ? callee.getConstructSignatures() : []
          const signatures = constructed.length > 0 ? constructed : callee.getCallSignatures()
          if (signatures.length === 1) declaration = signatures[0]?.declaration ?? null
        }
      }
      if (declaration) {
        pushCall(declaration, call)
        if (ts.isFunctionLike(declaration)) resolvedCallDeclarations.set(call, declaration)
        // An overload signature is a compile-time view: the body that runs,
        // and whose parameters these arguments land in, is the one
        // implementation. A method called only through its overloads so its implementation saw no call
        // otherwise sees no call site at all, and every parameter of it stays
        // the annotation.
        const implementation = implementationOfOverload(checker, declaration)
        if (implementation !== null) pushCall(implementation, call)
      }
      // ALIAS value flow: a call through a resolved member/selector-result
      // whose VALUE is a known function is a real call site of that
      // function too, in addition to (never instead of) whatever the block
      // above already attributed. Only `CallExpression`s are asked -- `new`
      // has no equivalent idiom in either shape.
      if (ts.isCallExpression(call)) {
        for (const aliased of aliasDeclarationsFor(call)) pushCall(aliased, call)
        // A structural interface signature is not the body receiving the
        // arguments. Attribute its closed source targets too; otherwise one
        // direct call can narrow a method while its interface callers vanish.
        const sourceValues = sourceValueSessionOf(checker, valueFlow)
        const sourceOwned = sourceValues.ownsInvocation(call)
        const snapshot = !sourceOwned && declaration === null ? sourceValues.ordinaryRecordSnapshotTargetProofOf(call) : null
        if (snapshot) for (const requirement of snapshot.requirements) snapshotAttributionRequirements.add(requirement)
        const implementations = sourceOwned ? sourceValues.invocationTargetsOf(call) : (snapshot?.targets ?? null)
        if (implementations !== null) {
          for (const implementation of implementations) pushCall(implementation, call)
          if (implementations.length === 1) resolvedCallDeclarations.set(call, implementations[0]!)
        }
      }
    }
    // Close the declaration relation with a worklist. A single pass depends on
    // whether a base/override or sibling happened to be declared first, and can
    // omit transitive implementations from both parameter and effect edges.
    const pending = [...callsByDeclaration].flatMap(([declaration, calls]) => calls.map((call) => ({ declaration, call })))
    for (let cursor = 0; cursor < pending.length; cursor++) {
      const { declaration, call } = pending[cursor]!
      const destinations = [
        ...(overridesOfBaseMethod.get(declaration) ?? []),
        ...(siblingMemberDeclarations.get(declaration) ?? []),
        ...(interfaceMemberBodies.get(declaration) ?? [])
      ]
      for (const destination of destinations) {
        if (callsByDeclaration.get(destination)?.includes(call)) continue
        pushCall(destination, call)
        pending.push({ declaration: destination, call })
      }
    }
  }

  /**
   * A parameter as a refusal's `owner`: the enclosing callable's name (or its
   * syntax kind, for one `nameOfCallable` cannot name) beside the parameter's
   * own name and source position -- the same identifying triple
   * `debugReport` below already prints, so a refusal and the debug line name
   * the same parameter the same way.
   */
  const describeParameter = (parameter: ts.ParameterDeclaration): string => {
    const callableName = nameOfCallable(parameter.parent)?.getText()
    const parameterName = ts.isIdentifier(parameter.name) ? parameter.name.text : parameter.name.getText()
    const file = parameter.getSourceFile()
    const line = file.getLineAndCharacterOfPosition(parameter.getStart()).line + 1
    return `${callableName ?? `<${ts.SyntaxKind[parameter.parent.kind]}>`}(${parameterName}) @${file.fileName.split('/').pop()}:${line}`
  }

  /**
   * The stable cause behind a reason string, for the refusal's `key`.
   *
   * Every reason this census writes is already a fixed kebab-case string with
   * one exception: `escapeReason` appends the escaping reference's syntax
   * kind (`function-escapes:CallExpression`, `function-escapes:unnamed:Root`,
   * ...), which varies per site by construction. Collapsing that family to
   * one root is the same split every other reason already gets for free --
   * the kind stays in `reason`, where the prose is allowed to vary.
   */
  const rootOf = (reason: string): string => (reason.startsWith('function-escapes') ? 'function-escapes' : reason)

  const refusals: CensusRefusal[] = []
  const refuse = (reason: string, owner: string, detail = reason): void => {
    refusals.push(censusRefusal('parameter', rootOf(reason), detail, owner))
  }

  // The reassignment split is in the index: it asks the checker for a symbol
  // per candidate and the answer cannot change between rounds. Escape, by
  // contrast, IS re-tested every round -- it is stated against the calls
  // attributed so far, and those grow.
  const notReassigned = index.notReassigned
  for (const candidate of index.reassigned) refuse('parameter-reassigned', describeParameter(candidate.parameter))
  /** The subset of `bindings` that came from a STATED annotation -- see `statedTypeAt`. */
  const statedBindings = new Map<ts.ParameterDeclaration, ts.Type>()
  for (const parameter of index.jsxCallbackParameters.keys()) {
    const bound = bindings.get(parameter)
    if (bound) statedBindings.set(parameter, bound)
  }
  let lastRefusal = new Map<ts.ParameterDeclaration, string>()
  /**
   * An optional parameter with no default binds `T | undefined` in its body, whatever
   * the call sites agree on: the declaration says a caller may omit it, and the
   * body can observe that omission. `structural-parts.ts`'s `parameterOf`
   * publishes the SLOT of the same parameter with `optional: true` off the
   * same checker optionality fact (including JSDoc), so a binding published without the absence made the
   * two frames disagree ("parameter 2 is bound as `string` but the ABI
   * declares `optional(string,undefined)`") and the whole body refused to
   * project. A DEFAULTED parameter is deliberately left alone: its body binding
   * is the type with the default already applied, and
   * `producers/bindings.ts`'s `contributeDefaultedParameter` is the one place
   * that splits the raw slot (with the absence) from that binding.
   */
  const withDeclaredAbsence = (parameter: ts.ParameterDeclaration, type: ts.Type): ts.Type =>
    checker.isOptionalParameter(parameter) && parameter.initializer === undefined
      ? checker.getNullableType(type, ts.TypeFlags.Undefined)
      : type
  /**
   * The synthesized-union counterpart of `withDeclaredAbsence`.
   *
   * `agreedArgumentType` returns `unionArms` when call sites contribute
   * structurally distinct carriers that have no single checker `ts.Type`.
   * That path used to bypass declared optionality, so `p?: T` bound only the
   * present synthesized arms in the body while `parameterOf` independently
   * widened the callable slot to `present | undefined`. ABI projection then
   * correctly refused the two physical frames. Preserve the same declared
   * absence at the one root where the synthesized arms enter the census.
   */
  const withDeclaredAbsenceArms = (parameter: ts.ParameterDeclaration, arms: readonly ts.Type[]): readonly ts.Type[] => {
    if (!checker.isOptionalParameter(parameter) || parameter.initializer !== undefined) return arms
    const containsUndefined = (type: ts.Type): boolean =>
      (type.flags & ts.TypeFlags.Undefined) !== 0 || (type.isUnion() && type.types.some(containsUndefined))
    return arms.some(containsUndefined) ? arms : [...arms, checker.getUndefinedType()]
  }

  /**
   * Prove every derived recursive back edge against the type learned from
   * independent callers. The temporary binding is visible only to this
   * resolver invocation; it is removed before any other candidate can observe
   * it. A subtype is safe because the provisional parameter carrier already
   * admits every value of that subtype. Anything unresolved, dynamic, or wider
   * refuses the candidate instead of laundering a cycle into evidence.
   */
  const validateDeferredRecursiveArguments = (
    parameter: ts.ParameterDeclaration,
    provisional: ts.Type,
    argumentsToValidate: readonly ts.Expression[]
  ): string | null => {
    if (argumentsToValidate.length === 0) return null
    bindings.set(parameter, provisional)
    propagating.reset()
    try {
      for (const argument of argumentsToValidate) {
        const resolved = propagating.known(argument) ?? propagating.resolve(argument)
        if (!resolved) return 'recursive-derived-argument-unresolved'
        if (isUnusableEvidence(resolved)) return 'recursive-derived-argument-states-no-storage'
        const passed = resolved.isLiteral() ? checker.getBaseTypeOfLiteralType(resolved) : resolved
        if (!checker.isTypeAssignableTo(passed, provisional)) return 'recursive-derived-argument-disagrees'
      }
      return null
    } finally {
      bindings.delete(parameter)
      propagating.reset()
    }
  }

  const nativeRecursiveParameterType = (
    parameter: ts.ParameterDeclaration,
    provisional: ts.Type,
    backEdges: readonly ts.Expression[]
  ): ts.Type | null => {
    if (!protocolLedger) return null
    const seeds = argumentsByParameter.get(parameter)
    if (!seeds?.size) return null
    const resultTypes: ts.Type[] = []
    for (const argument of [...seeds, ...backEdges]) {
      const types = nativeArgumentTypesOf(argument)
      if (!types) return null
      resultTypes.push(...types)
    }
    // Choose a host-declared supertype. A checker union alone can disguise
    // a source record as a native object or introduce a new physical arm.
    const broader = resultTypes.find(
      (type) => checker.isTypeAssignableTo(provisional, type) && resultTypes.every((incoming) => checker.isTypeAssignableTo(incoming, type))
    )
    return broader && validateDeferredRecursiveArguments(parameter, broader, backEdges) === null ? broader : null
  }

  const boundCaptureParameters = new Set<ts.ParameterDeclaration>()
  let branchBoundFunctions: Set<ts.Node> | undefined
  const isBranchBoundFunction = (owner: ts.Node): boolean => {
    if (!branchBoundFunctions) {
      branchBoundFunctions = new Set()
      for (const access of valueFlow.propertyAccesses) {
        if (!ts.isPropertyAccessExpression(access) || access.name.text !== 'bind' || !ts.isCallExpression(access.parent)) continue
        const receiver = unwrapErasedExpression(access.expression)
        const binding = ts.isIdentifier(receiver) ? valueFlow.targetOf(receiver)?.declaration : undefined
        if (!binding || !ts.isVariableDeclaration(binding) || !ts.isIdentifier(receiver)) continue
        const values = localBranchOverwriteBefore(valueFlow, receiver, binding)?.values
        for (const value of values ?? []) {
          const operand = unwrapErasedExpression(value)
          const target = ts.isIdentifier(operand) ? valueFlow.targetOf(operand)?.declaration : undefined
          if (target && ts.isFunctionDeclaration(target)) branchBoundFunctions.add(target)
        }
      }
    }
    return branchBoundFunctions.has(owner)
  }
  const boundCaptureArgumentType = (
    parameter: ts.ParameterDeclaration,
    allowEntrySolve = true
  ): { type: ts.Type; exactRecords: boolean } | null => {
    if (
      !protocolLedger ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      (parameter.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      parameter.type ||
      ts.getJSDocParameterTags(parameter).length > 0
    )
      return null
    const watched = process.env.GEA_DEBUG_FIXED_BOUND_ABI
    const owner = watched === undefined ? undefined : parameter.parent.name?.text
    const report =
      watched !== undefined && owner !== undefined && watched.split('|').includes(owner)
        ? (stage: string) => console.error(`[BOUND-ABI] ${owner}.${parameter.name.getText()} ${stage}`)
        : undefined
    const session = sourceValueSessionOf(checker, valueFlow)
    const infer = (actuals: readonly ts.Expression[], resolver = propagating, allowSourceSolve = allowEntrySolve) => {
      const types: ts.Type[] = []
      let exactRecords = false
      for (const actual of actuals) {
        const known = resolver.known(actual) ?? resolver.resolve(actual)
        if (report)
          report(`actual ${actual.getText().replace(/\s+/g, ' ').slice(0, 100)} inferred=${known ? checker.typeToString(known) : 'open'}`)
        const source = unwrapErasedExpression(actual)
        const binding = ts.isIdentifier(source) ? valueFlow.targetOf(source)?.declaration : undefined
        const aliasRead =
          known &&
          isNullishType(known) &&
          binding &&
          ts.isVariableDeclaration(binding) &&
          !binding.type &&
          !ts.getJSDocType(binding) &&
          binding.initializer &&
          ts.isPropertyAccessExpression(binding.initializer) &&
          functionLocalBindingWritesAreComplete(valueFlow, binding) &&
          valueFlow.writesToDeclaration(binding).every((write) => write.slot !== 'whole' || write.value === binding.initializer)
            ? binding.initializer
            : null
        const read = ts.isPropertyAccessExpression(source) ? source : aliasRead
        if (
          known &&
          isNullishType(known) &&
          read &&
          !ts.isPropertyAccessChain(read) &&
          !assertsType(actual, checker) &&
          !assertsJsDocType(actual, checker) &&
          !readsStatedDynamicValue(upstream.statedTypeAt, read)
        ) {
          const member = checker.getSymbolAtLocation(read.name)
          const stated = member?.declarations?.some(
            (declaration) =>
              ts.getJSDocType(declaration) ||
              ((ts.isPropertyDeclaration(declaration) || ts.isPropertySignature(declaration)) && declaration.type)
          )
          // A Get off inferred storage may still carry the property's null
          // initializer after ordinary writes installed concrete records.
          // Keep the real absence arms and every complete record origin.
          if (!stated && !allowSourceSolve) return null
          const origins = !stated
            ? protocolLedger.guard(() => {
                const values = session.valuesOf(source)
                if (!values?.some(ts.isObjectLiteralExpression)) return null
                const recovered: ts.Type[] = []
                for (const value of values) {
                  if (value.kind === ts.SyntaxKind.NullKeyword) recovered.push(checker.getNullType())
                  else if (ts.isVoidExpression(value)) recovered.push(checker.getUndefinedType())
                  else if (ts.isObjectLiteralExpression(value)) {
                    const type = checker.getTypeAtLocation(value)
                    if (isUnusableEvidence(type)) return null
                    recovered.push(type)
                  } else return null
                }
                return recovered
              }, Boolean)
            : null
          if (origins !== null) {
            types.push(...origins)
            exactRecords = true
            continue
          }
        }
        if (known && !isUnusableEvidence(known) && !annotationStatesNothing(checker, actual, known)) {
          types.push(known)
          continue
        }
        if (!allowSourceSolve) return null
        const values = session.valuesOf(actual)
        if (report) report(`actual source origins=${values?.length ?? 'open'}`)
        if (report && values === null) {
          for (const failed of session.explainValue(actual, true).slice(0, 3)) {
            const reason = failed.kind === 'opaque' ? failed.cause.reason : failed.kind
            const path = failed.path.slice(-5).map(({ node, kind }) => {
              const detail = (node.flags & ts.NodeFlags.Synthesized) === 0 ? node.getText().replace(/\s+/g, ' ').slice(0, 80) : ''
              return `${kind} ${detail}`
            })
            report(`origin refusal ${reason} via ${path.join(' → ')}`)
          }
        }
        if (!values?.length) return null
        for (const value of values) {
          if (value.kind === ts.SyntaxKind.NullKeyword) types.push(checker.getNullType())
          else if (ts.isVoidExpression(value)) types.push(checker.getUndefinedType())
          else {
            const type =
              ts.isNewExpression(value) && exactSourceConstructionOf(checker, valueFlow, value)
                ? checker.getTypeAtLocation(value)
                : ts.isExpression(value)
                  ? session.authenticatedNativeValueTypeOf(value)
                  : null
            if (!type || isUnusableEvidence(type)) return null
            types.push(type)
          }
        }
      }
      // Checker assignability can subsume a mounted record under a
      // different allocation with an erased field. Both objects still
      // arrive with their original mutable storage.
      const type = exactRecords ? checkerUnionOf(checker, types) : joinOfWrites(checker, types)
      return type && { type, exactRecords }
    }
    let hasFixedSources = false
    const bounded = protocolLedger.guard(() => {
      const actuals = session.fixedBoundPrefixAbiSourcesOf(parameter)
      if (report) report(`fixed argument sources=${actuals?.length ?? 'open'}`)
      if (!actuals?.length) return null
      hasFixedSources = true
      const inferred = infer(actuals, createResolver(true), allowEntrySolve && !deferUnresolvedEntryProofs)
      return inferred && { actuals, inferred }
    }, Boolean)
    if (bounded) {
      argumentsByParameter.set(parameter, new Set(bounded.actuals))
      return bounded.inferred
    }
    if (!allowEntrySolve) return null
    if (hasFixedSources && process.env.GEA_FIXED_PREFIX_ABI_WITHOUT_OCCUPANCY === '1') return null
    // Let the first composed census publish local and return types before
    // asking whether wrapper occupancy can narrow these closed inputs.
    // The following census still runs the complete occupancy proof.
    if (deferUnresolvedEntryProofs) {
      // When this is a trailing slot of the same wrapper, wait for the
      // receiver and registrar types too. A closed first slot nominates the
      // wrapper without asserting which calls enter it or supply the tail.
      const hasClosedPrefix = () =>
        protocolLedger.capture(() =>
          parameter.parent.parameters.some((formal) => session.closedBoundPrefixArgumentSourcesOf(formal) !== null)
        ).value
      if (hasFixedSources || hasClosedPrefix()) {
        report?.('deferring occupancy until the next composed census')
        return null
      }
    }
    report?.('opening callable entry sources')
    const actuals = session.capturedBoundParameterSourcesOf(parameter)
    if (!actuals?.length) {
      const type = session.nativeDeferredParameterTypeOf(parameter)
      return type && { type, exactRecords: false }
    }
    const inferred = infer(actuals)
    if (inferred) argumentsByParameter.set(parameter, new Set(actuals))
    return inferred
  }

  /** One sweep over every still-unbound candidate, answering how many it bound. */
  const deferredEntrySolves = new Set<ts.ParameterDeclaration>()
  const bindingSweep = (skipSilentSites: boolean, allowExactEntrySolve: boolean): number => {
    propagating.reset()
    attributeCalls()
    // `hasClosedMemberCallableUses` (`flow/callable-reach.ts`) memoizes its
    // answer keyed in part by this RECEIVER-TYPE FUNCTION's own identity --
    // sound for a whole-program compile, where the authority never changes
    // mid-walk, but `bindingSweep` calls it up to 48 times against a GROWING
    // `bindings` map behind the SAME `propagatingTypeAt` closure. A member
    // whose closure needs another parameter's binding (`event` here) to
    // settle first got asked, refused, and cached BEFORE that binding
    // existed -- and the cache, keyed on an identity that never changes,
    // never asked again. `stored-listener-member-closure.test.ts`'s `draw`
    // parameter is the measured case: refused round 1 (before `event`
    // settled), then silently served that same stale refusal every round
    // after, with no new proof activity at all. A fresh function identity
    // each round costs nothing this proof does not already recompute WITHIN
    // a round (the cache still hits repeat asks inside one sweep) and makes
    // the next round's improved `bindings` visible instead of shadowed.
    memberClosureReceiverTypeAt = (expression: ts.Expression) => propagatingTypeAt(expression)
    lastRefusal = new Map<ts.ParameterDeclaration, string>()
    let added = 0
    for (const candidate of notReassigned) {
      if (bindings.has(candidate.parameter) || unionArms.has(candidate.parameter)) continue
      const inferCandidate = (): boolean => {
        const nominal = candidate.stated === null ? nominalStorageTypeOf(candidate.parameter) : null
        if (nominal) {
          bindings.set(candidate.parameter, withDeclaredAbsence(candidate.parameter, nominal))
          return true
        }
        const escaped = escapeReason(candidate.declaration)
        if (escaped) {
          if (
            candidate.stated === null &&
            (escaped === 'function-escapes:PropertyAccessExpression' ||
              ((escaped === 'function-escapes:BinaryExpression' || escaped === 'function-escapes:VariableDeclaration') &&
                isBranchBoundFunction(candidate.declaration)))
          ) {
            const captured = boundCaptureArgumentType(candidate.parameter, allowExactEntrySolve)
            if (captured) {
              bindings.set(candidate.parameter, withDeclaredAbsence(candidate.parameter, captured.type))
              boundCaptureParameters.add(candidate.parameter)
              deferredEntrySolves.delete(candidate.parameter)
              return true
            }
            if (!allowExactEntrySolve) deferredEntrySolves.add(candidate.parameter)
          }
          lastRefusal.set(candidate.parameter, escaped)
          return false
        }
        // Narrowing a declared upper bound needs complete call-site evidence.
        // Partial inference may discover an unannotated cycle, but cannot prove
        // that a declared unknown/union excludes its unresolved incoming values.
        const answer = agreedArgumentType(
          candidate.declaration,
          candidate.parameter,
          candidate.index,
          skipSilentSites && candidate.stated === null,
          allowExactEntrySolve
        )
        if ('refused' in answer && answer.refused === deferredExactEntry) {
          deferredEntrySolves.add(candidate.parameter)
          return false
        }
        // A STATED candidate is held to its statement. The agreed type has to be
        // assignable to it (the floor -- a callable value the annotation forbids
        // is not what this parameter holds, whatever the call sites say) AND to
        // differ from it only where the annotation said nothing. A synthesized
        // disjoint union is refused outright: those arms are a member LIST this
        // census builds for `table.intern`, never a `ts.Type` the statement can
        // be tested against, so there is nothing to hold it to.
        if (candidate.stated) {
          if ('unionArms' in answer) {
            const refusal = statedUnionArmsRefusal(candidate, answer.unionArms, answer.deferredRecursiveArguments.length > 0)
            if (refusal !== null) {
              lastRefusal.set(candidate.parameter, refusal)
              return false
            }
            unionArms.set(candidate.parameter, withDeclaredAbsenceArms(candidate.parameter, answer.unionArms))
            statedUnionParameters.add(candidate.parameter)
            return true
          }
          if (!('type' in answer)) {
            lastRefusal.set(candidate.parameter, answer.refused)
            return false
          }
          if (carriesUnsubstitutedGeneric(checker, answer.type)) {
            lastRefusal.set(candidate.parameter, 'stated-parameter-open-generic')
            return false
          }
          const stated = instantiatedStatement(candidate.declaration, candidate.parameter, candidate.index, candidate.stated)
          if (stated === null || !checker.isTypeAssignableTo(answer.type, stated)) {
            lastRefusal.set(candidate.parameter, 'stated-parameter-argument-not-assignable')
            return false
          }
          if (!narrowsStatement(checker, candidate.parameter, stated, answer.type)) {
            lastRefusal.set(candidate.parameter, 'stated-parameter-narrows-a-stated-position')
            return false
          }
          const narrowed = withDeclaredAbsence(candidate.parameter, answer.type)
          const recursiveRefusal = validateDeferredRecursiveArguments(candidate.parameter, narrowed, answer.deferredRecursiveArguments)
          if (recursiveRefusal) {
            lastRefusal.set(candidate.parameter, recursiveRefusal)
            return false
          }
          bindings.set(candidate.parameter, narrowed)
          statedBindings.set(candidate.parameter, narrowed)
          return true
        }
        if ('type' in answer) {
          let narrowed = withDeclaredAbsence(candidate.parameter, answer.type)
          const recursiveRefusal = validateDeferredRecursiveArguments(candidate.parameter, narrowed, answer.deferredRecursiveArguments)
          if (recursiveRefusal) {
            const broader =
              recursiveRefusal === 'recursive-derived-argument-disagrees' &&
              !answer.sawSilentSite &&
              nativeRecursiveParameterType(candidate.parameter, narrowed, answer.deferredRecursiveArguments)
            if (!broader) {
              lastRefusal.set(candidate.parameter, recursiveRefusal)
              return false
            }
            narrowed = broader
          }
          bindings.set(candidate.parameter, narrowed)
        } else if ('unionArms' in answer) {
          if (answer.deferredRecursiveArguments.length > 0) {
            lastRefusal.set(candidate.parameter, 'recursive-derived-argument-synthesized-union')
            return false
          }
          unionArms.set(candidate.parameter, withDeclaredAbsenceArms(candidate.parameter, answer.unionArms))
        } else {
          lastRefusal.set(candidate.parameter, answer.refused)
          return false
        }
        return true
      }
      const captured = capturedBy(protocolLedger, inferCandidate)
      if (captured.value) {
        protocolRequirements.set(candidate.parameter, captured.requirements)
        added += 1
      }
    }
    return added
  }
  // EVIDENCE EXHAUSTED.
  //
  // After strict inference stops adding bindings, unstated parameters may
  // join evidence from resolvable sites while skipping unresolved sites.
  // This relaxation cannot discard a resolved unusable type, narrow an
  // explicitly stated boundary, or let a default replace a supplied argument.
  // For defaulted parameters, an explicitly supplied any/unknown value remains
  // evidence with its actual checker type. Missing arguments still follow
  // the separate default/absence rules. All-silent evidence still refuses.
  //
  // The phases alternate, because a parameter bound from surviving evidence is
  // itself evidence: the strict fixpoint re-opens with the new bindings and
  // gets first refusal on all it can now type strictly. It stops when a relaxed
  // sweep adds nothing -- terminating because bindings are only ever added.
  const settleBindings = (allowExactEntrySolve: boolean): void => {
    for (let phase = 0; phase < 4; phase += 1) {
      for (let round = 0; round < 12; round += 1) if (bindingSweep(false, allowExactEntrySolve) === 0) break
      if (bindingSweep(true, allowExactEntrySolve) === 0) break
    }
  }
  // Settle ordinary bindings before tracing wrapper uses or other exact
  // parameter entry proofs. Deferred candidates still get the full budget before
  // the unrestricted validation of every published ABI.
  settleBindings(false)
  const hasDeferredEntries = (): boolean =>
    [...deferredEntrySolves].some((parameter) => !bindings.has(parameter) && !unionArms.has(parameter))
  if (!lexicalEntryPhase && hasDeferredEntries()) {
    if (deferExactArgumentAbi) {
      // These probes can require the entire caller occupancy graph to
      // infer a specialized carrier. Settle the other exact bindings first,
      // then revisit the remaining probes.
      postponeExactAbiEntries = true
      settleBindings(true)
      postponeExactAbiEntries = false
    }
    if (hasDeferredEntries()) settleBindings(true)
  }
  // Relaxed bindings seed cycles; they are not proof that a silent caller
  // cannot supply another shape. Seal the fixed point against EVERY incoming
  // argument, then withdraw dependent conclusions until the survivors are
  // closed. Without this check an unresolved forwarding parameter disappears
  // from its callee's evidence and an unrelated call dictates a wrong unbox.
  // Re-attribution and resolver caches must follow each withdrawal as well:
  // consumers inferred strictly can still depend on a provisional producer.
  //
  // ESCAPE is re-tested here too, not only inside `bindingSweep`, for a gap
  // measured on a factory `Capabilities( gl, extensions, parameters,
  // utils )`: `gl` and `parameters` bind in an early sweep, while `extensions`
  // and `utils` each depend on a whole separate factory (`Extensions`,
  // `Utils`) resolving first and so are still unbound several sweeps
  // later. `escapeReason`'s export/import check (`isModuleExportedDeclaration`
  // + `inProgramImportReferencesOf`) is re-evaluated fresh every sweep and, by
  // the time `extensions`/`utils` finally have argument evidence, it has
  // started returning `function-escapes:exported` for `Capabilities`
  // itself -- confirmed against a real refusal list carrying exactly this
  // reason for both parameters). `bindingSweep`'s
  // per-candidate loop skips any parameter already in `bindings`, so
  // `gl`/`parameters` are never asked again and keep a binding taken before
  // the escape was visible -- while their siblings on the SAME declaration,
  // tested one sweep later, are correctly refused. Escape is a fact about the
  // DECLARATION, not about which of its parameters happened to resolve
  // first: if the function escapes, every one of its parameters is bound
  // from a caller set this census can no longer prove complete, `gl`/
  // `parameters` included, and a wrong type is worse than a boxed one (this
  // module's own charter, above). Withdrawing only the late arrivals leaves
  // the early ones silently unsound -- answered, never refused, and never
  // revisited.
  //
  // Only the export/import reasons are retested, not the full `escapeReason`
  // surface: the member-closure reasons (`function-escapes:
  // uncounted-member-reference`, `function-escapes:uncounted-reference`, and
  // the generic reference-walk fallback) read `propagating`/`calls` for
  // OTHER declarations reachable through the same receiver -- a
  // `renderer` argument that a `Node.add` walks through its own
  // `arguments` frame is exactly this shape, closed by `memberClosed`. Once
  // any sibling candidate in that same chain withdraws earlier in this same
  // pass, `propagating.reset()` (a few lines below) clears the cache
  // `memberClosed` reads, and re-asking the full escape question mid-pass
  // read a still-valid closure proof as open -- breaking
  // `arguments-frame-member-closure.test.ts`'s positive case and
  // `implicit-arguments-tuple.test.ts`'s "closed callers" case. The
  // export/import check has no such dependency: whether `Capabilities`
  // is reachable from outside the compiled program is a property of the
  // module graph, invariant to which of ITS OWN parameters is currently
  // bound. Re-running exactly that check, and no more, makes the one
  // measured gap retroactive without reopening the proof the loosening
  // above exists to protect.
  let withdrew: boolean
  do {
    withdrew = false
    propagating.reset()
    unionTypes.clear()
    patternReadTypes.clear()
    argumentsByParameter.clear()
    omittedArguments.clear()
    attributeCalls()
    for (const candidate of notReassigned) {
      const parameter = candidate.parameter
      if (!bindings.has(parameter) && !unionArms.has(parameter)) continue
      const escaped = escapeReason(candidate.declaration)
      if (escaped === 'function-escapes:exported' || escaped === 'function-escapes:uncounted-import') {
        bindings.delete(parameter)
        unionArms.delete(parameter)
        protocolRequirements.delete(parameter)
        unionTypes.clear()
        statedBindings.delete(parameter)
        argumentsByParameter.delete(parameter)
        lastRefusal.set(parameter, escaped)
        propagating.reset()
        withdrew = true
        continue
      }
      const validation = capturedBy(protocolLedger, (): string | null => {
        const published = parameterTypeOf(parameter)
        if (boundCaptureParameters.has(parameter)) {
          const capture = boundCaptureArgumentType(parameter, !lexicalEntryPhase)
          if (!capture || !published) return 'argument-unresolved'
          if (capture.exactRecords) return withDeclaredAbsence(parameter, capture.type) === published ? null : 'argument-unresolved'
          return checker.isTypeAssignableTo(capture.type, published) ? null : 'argument-unresolved'
        }
        const answer = agreedArgumentType(candidate.declaration, parameter, candidate.index, true, !lexicalEntryPhase)
        if ('refused' in answer) return answer.refused
        if (answer.sawSilentSite) return 'argument-unresolved'
        const incoming = 'type' in answer ? [answer.type] : answer.unionArms
        const admits = (type: ts.Type): boolean =>
          published !== null &&
          ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 ||
            (published.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) &&
          checker.isTypeAssignableTo(type, published)
        if (!incoming.every(admits)) return 'call-sites-disagree'
        for (const argument of answer.deferredRecursiveArguments) {
          const resolved = propagating.known(argument) ?? propagating.resolve(argument)
          if (!resolved || isUnusableEvidence(resolved) || !admits(resolved)) return 'recursive-derived-argument-disagrees'
        }
        return null
      })
      if (validation.value === null) {
        if (validation.requirements.length > 0) {
          const prior = protocolRequirements.get(parameter) ?? []
          protocolRequirements.set(parameter, [...new Set([...prior, ...validation.requirements])])
        }
        continue
      }
      bindings.delete(parameter)
      unionArms.delete(parameter)
      protocolRequirements.delete(parameter)
      unionTypes.clear()
      statedBindings.delete(parameter)
      argumentsByParameter.delete(parameter)
      lastRefusal.set(parameter, validation.value)
      propagating.reset()
      withdrew = true
    }
  } while (withdrew)
  // A checker narrowing is evidence about the SAME parameter cell, not a
  // conversion request. Preserve every distinct concrete object kind the
  // checker exposes under a pure `[string]: any` upper bound, alongside the
  // dictionary arm used by unnarrowed reads. Preserve the complete finite
  // member set, as the ordinary synthesized-union path does.
  const publishFlowCarrierArms = (): boolean => {
    let grew = false
    for (const candidate of notReassigned) {
      const upper = candidate.flowCarrierUpperBound
      if (!upper || !ts.isIdentifier(candidate.parameter.name)) continue
      const symbol = checker.getSymbolAtLocation(candidate.parameter.name)
      const references = symbol ? valueFlow.memberReferencesToSymbol(symbol) : []
      const narrowed: ts.Type[] = []
      // The union form (`Record<string, any> | string`) is admitted for what
      // callers physically hand over, not for what a body guard could imagine:
      // a `normalizeHint(hint?: string | Document)` that tests
      // `Array.isArray(hint)` though no caller passes an array is the case: a speculative
      // array arm there only makes every later object read a three-way sum.
      for (const reference of upper.isUnion() ? [] : references) {
        const type = checker.getTypeAtLocation(reference)
        if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) !== 0) continue
        if (!isFlowContainerType(checker, reference, type)) continue
        if (!checker.isTypeAssignableTo(type, upper)) continue
        if (checker.isTypeAssignableTo(upper, type)) continue
        if (narrowed.some((seen) => checker.isTypeAssignableTo(type, seen) && checker.isTypeAssignableTo(seen, type))) continue
        narrowed.push(type)
      }
      // A call that explicitly crosses this boundary from `any` contributes a
      // real dynamic arm. Plain runtime objects must remain the boxes they are;
      // rebuilding them as dictionaries would change identity and lose
      // prototype/accessor behavior. Concrete Document/Array/Map callers keep
      // their native arms beside it.
      let dynamicCallArm: ts.Type | null = null
      for (const call of callsByDeclaration.get(candidate.declaration) ?? []) {
        const args = invocationOperands.get(call)!.args
        const argument = args?.[candidate.index]
        if (!argument) continue
        // Another open-document cell handed over whole hands over every arm it
        // holds: `describe(source: Document)` passing `source` on to
        // `keysOf(d: Document)` passes the array a caller put in `source`, and
        // a `d` that holds only the dictionary arm selected it out of the array.
        const forwarded = forwardedFlowCarrierArms(argument)
        if (forwarded !== null) {
          for (const arm of forwarded) {
            if ((arm.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) dynamicCallArm ??= arm
            else if (isFlowContainerType(checker, argument, arm) && checker.isTypeAssignableTo(arm, upper) && !narrowed.includes(arm))
              narrowed.push(arm)
          }
          continue
        }
        const passed = checker.getTypeAtLocation(argument)
        if ((passed.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
          dynamicCallArm ??= passed
          continue
        }
        // A caller handing over a Map, Set or Array hands over THAT object:
        // a function that passes its own `info` Map and keeps deleting from it
        // afterwards is the case, so a dictionary rebuilt from it would be a copy the
        // caller's later writes never reach. Its container is a carrier arm of
        // this cell exactly as a body `instanceof Map` narrowing makes one.
        // A caller's own union hands over each of its members: an
        // `update(filter, change: Patch<T> | Document[])` that
        // passes `change` on to `new UpdateOperation(..., change: Document)`
        // gives a cell that then holds the pipeline array as well as the document.
        for (const member of passed.isUnion() ? passed.types : [passed]) {
          if (!isFlowContainerType(checker, argument, member)) continue
          if (!checker.isTypeAssignableTo(member, upper)) continue
          // Identity, not mutual assignability: `Map<any, any>` and `Map<string,
          // string | Int32>` assign both ways, but they are two storages, and an
          // arm of one cannot hold the other without a copy.
          if (narrowed.includes(member)) continue
          narrowed.push(member)
        }
      }
      const arms = [...(upper.isUnion() ? upper.types : [upper]), ...narrowed, ...(dynamicCallArm ? [dynamicCallArm] : [])]
      if (arms.length === (upper.isUnion() ? upper.types.length : 1)) continue
      const published = withDeclaredAbsenceArms(candidate.parameter, arms)
      const previous = flowCarrierArms.get(candidate.parameter)
      if (previous !== undefined && previous.length === published.length && previous.every((arm, index) => arm === published[index]))
        continue
      grew = true
      // This late flow-container publication is a second synthesized-arm entry
      // point. It must preserve the same declared absence as the ordinary
      // `unionArms` path above; otherwise an optional open-document parameter
      // (a `Ref(..., fields?: Document)`) binds a required body union
      // while its callable slot remains optional.
      flowCarrierArms.set(candidate.parameter, published)
      flowCarrierBounds.set(candidate.parameter, upper)
      // The union is the cell's placement. A same-annotation binding learned
      // from call sites would otherwise outrank it in `parameterOf`.
      bindings.delete(candidate.parameter)
      statedBindings.delete(candidate.parameter)
      lastRefusal.delete(candidate.parameter)
    }
    return grew
  }
  /**
   * The arms an argument hands over when it is itself a read of an
   * open-document cell: the whole cell at its upper bound, the matching arms
   * where the caller's flow narrowed it, `null` for any other argument.
   */
  const forwardedFlowCarrierArms = (argument: ts.Expression): readonly ts.Type[] | null => {
    let unwrapped = argument
    while (ts.isParenthesizedExpression(unwrapped)) unwrapped = unwrapped.expression
    if (!ts.isIdentifier(unwrapped)) return null
    const parameter = valueSymbolAt(checker, unwrapped, hostProvided)?.declarations?.find(ts.isParameter)
    const arms = parameter ? flowCarrierArms.get(parameter) : undefined
    const upper = parameter ? flowCarrierBounds.get(parameter) : undefined
    if (!parameter || !arms || !upper) return null
    const read = checker.getNonNullableType(checker.getTypeAtLocation(unwrapped))
    if (checker.isTypeAssignableTo(read, upper) && checker.isTypeAssignableTo(upper, read)) return arms
    return flowCarrierArmsOf(unwrapped, parameter)
  }
  // A cell's arms feed the cells it is passed on to, so the publication runs
  // until no cell gains an arm; arms only ever grow, and each is a type some
  // caller or guard already states, so the set is finite.
  for (let round = 0; round <= notReassigned.length && publishFlowCarrierArms(); round++) {
    // A cell that grew may forward its new arms to the cells it is passed to.
  }
  // A stated JS parameter the census does not infer can still be left out by
  // a caller: `colorBuffer.setClear( 0, 0, 0, 1 )` against a declared
  // `@param {boolean} premultipliedAlpha`. Its cell then holds the
  // statement plus `undefined` -- see `omitted-stated-parameter.ts`. Asked of
  // the settled attribution after every withdrawal, so no argument binding it
  // reads can still be taken back; the closure proof runs under the ledger
  // like any inference, and its obligations are kept with the binding.
  propagating.reset()
  // `GEA_STATED_OMISSION_OFF` keeps the arm without this rule runnable, the way `GEA_BAG_OFF` is.
  // The parameters this rule widened. The class-instance rule below still owns
  // their LAYOUT -- see its own comment -- and keeps this rule's absence arm.
  const omissionWidened = new Set<ts.ParameterDeclaration>()
  for (const site of process.env['GEA_STATED_OMISSION_OFF'] ? [] : index.omissionSites) {
    if (bindings.has(site.parameter) || unionArms.has(site.parameter)) continue
    const answer = statedParameterWithOmission(
      checker,
      site.stated,
      site.index,
      callsByDeclaration.get(site.declaration) ?? [],
      (call) => invocationOperands.get(call)!.args,
      (argument) => propagating.known(argument) ?? propagating.resolve(argument) ?? checker.getTypeAtLocation(argument)
    )
    if (answer === null) continue
    if ('refused' in answer) {
      lastRefusal.set(site.parameter, answer.refused)
      continue
    }
    // Deliberately NOT gated on `escapeReason`. A caller the census cannot see
    // is held to the statement whether or not this binds -- that is what the
    // parameter's carrier is when it stays unbound -- so it can only add
    // statement values to the cell, never take away the `undefined` a caller
    // the census DOES see provably passes. Refusing an open caller set left
    // the bare statement standing, which is the one answer known to be wrong.
    const closure = (): string | null => ((contractsFor(site.declaration)?.length ?? 0) > 0 ? 'stated-omission-callback-contract' : null)
    const captured = capturedBy(protocolLedger, closure)
    if (captured.value !== null) {
      lastRefusal.set(site.parameter, captured.value)
      continue
    }
    bindings.set(site.parameter, answer.type)
    statedBindings.set(site.parameter, answer.type)
    protocolRequirements.set(site.parameter, captured.requirements)
    omissionWidened.add(site.parameter)
    if (process.env['GEA_BINDING_DEBUG'])
      console.error(`[STATED-OMISSION] ${describeParameter(site.parameter)} :: ${checker.typeToString(answer.type)}`)
  }
  // A record a caller hands to a stated record union with no single home for
  // it -- see `record-home-arms.ts`. Asked of the settled attribution, like the
  // omission rule above; not gated on escape for the same reason: the declared
  // arms stay, so a caller the census cannot see is still held to them, and
  // the arm only adds the value a caller the census DOES see provably passes.
  for (const site of index.recordHomeSites) {
    if (!ts.isIdentifier(site.parameter.name) || !site.stated.isUnion()) continue
    const declaredArms = site.stated.types
    const symbol = checker.getSymbolAtLocation(site.parameter.name)
    if (!symbol || index.assigned.has(symbol)) continue
    const added: ts.Type[] = []
    for (const call of callsByDeclaration.get(site.declaration) ?? []) {
      const argument = invocationOperands.get(call)?.args?.[site.index]
      if (!argument) continue
      const passed = checker.getTypeAtLocation(argument)
      for (const member of passed.isUnion() ? passed.types : [passed]) {
        if (added.includes(member) || carriesUnsubstitutedGeneric(checker, member)) continue
        if (isHomelessRecordArm(checker, site.stated, member)) added.push(member)
      }
    }
    if (added.length === 0) continue
    recordHomeArms.set(site.parameter, withDeclaredAbsenceArms(site.parameter, [...declaredArms, ...added]))
    if (process.env['GEA_BINDING_DEBUG'])
      console.error(`[RECORD-HOME] ${describeParameter(site.parameter)} :: ${added.map((arm) => checker.typeToString(arm)).join(' | ')}`)
  }
  // A class instance a caller hands to a stated data record -- see
  // `class-instance-record-statement.ts`. The class joins the statement as
  // one more arm of the cell, exactly as a homeless record joins its union
  // above, and for the same reason needs no proof that the census found every
  // caller: the statement's own arm stays, so a caller it cannot see still
  // converts into it, and the class arm only holds what a caller it CAN see
  // provably passes -- the object itself, never a copy of it.
  for (const site of index.classInstanceSites) {
    // A parameter the omission rule widened is still this rule's: widening
    // answers only "may it be absent", while this answers which object the
    // record statement holds. memory-pager's `updated(page)` receives a `Page`
    // instance the census types `Page | undefined`; bound as the bare widened
    // statement, the instance was viewed into the record's struct -- a copy --
    // and `pager.updates[0] === one` compared a record with a `Page`.
    const widened = omissionWidened.has(site.parameter)
    if ((bindings.has(site.parameter) && !widened) || unionArms.has(site.parameter) || recordHomeArms.has(site.parameter)) continue
    if (!ts.isIdentifier(site.parameter.name)) continue
    const symbol = checker.getSymbolAtLocation(site.parameter.name)
    if (!symbol || index.assigned.has(symbol)) continue
    const passed: ts.Type[] = []
    for (const call of callsByDeclaration.get(site.declaration) ?? []) {
      const argument = invocationOperands.get(call)?.args?.[site.index]
      if (argument) passed.push(propagating.known(argument) ?? propagating.resolve(argument) ?? checker.getTypeAtLocation(argument))
    }
    const classes = classInstanceArmsPassed(checker, site.stated, passed).filter((arm) => !carriesUnsubstitutedGeneric(checker, arm))
    if (classes.length === 0) continue
    // A structural field which exposes methods must keep the actual receiver
    // when the complete incoming cell has a single class. A union containing
    // a fictitious record arm would project that receiver through a structural
    // view before a later alias can install an own method on the object.
    const single = classes.length === 1 ? classes[0] : undefined
    if (
      single &&
      protocolLedger &&
      !widened &&
      !site.parameter.initializer &&
      !site.parameter.questionToken &&
      !site.stated.isUnionOrIntersection() &&
      checker.isTypeAssignableTo(single, site.stated) &&
      checker.getPropertiesOfType(site.stated).some((property) => {
        const type = checker.getTypeOfSymbolAtLocation(property, site.parameter)
        return concreteMethodReceiverFieldOf(checker, single, property.name, type, site.parameter) !== null
      })
    ) {
      const proof = protocolLedger.capture(() => {
        const session = sourceValueSessionOf(checker, valueFlow)
        const entries = session.closedParameterEntrySourcesOf(site.parameter)
        const values = entries?.length ? session.parameterValuesOf(site.parameter) : null
        return values?.length && exactSourceNominalValueTypeOf(checker, valueFlow, values) === single ? entries : null
      })
      if (proof.value && proof.requirements.every(protocolLedger.accepts)) {
        bindings.set(site.parameter, single)
        statedBindings.set(site.parameter, single)
        argumentsByParameter.set(site.parameter, new Set(proof.value))
        protocolRequirements.set(site.parameter, proof.requirements)
        continue
      }
    }
    const declaredArms = site.stated.isUnion() ? site.stated.types : [site.stated]
    const absence = widened ? [checker.getUndefinedType()] : []
    recordHomeArms.set(site.parameter, withDeclaredAbsenceArms(site.parameter, [...declaredArms, ...classes, ...absence]))
    if (widened) {
      bindings.delete(site.parameter)
      statedBindings.delete(site.parameter)
    }
    if (process.env['GEA_BINDING_DEBUG'])
      console.error(
        `[CLASS-INSTANCE] ${describeParameter(site.parameter)} :: ${classes.map((arm) => checker.typeToString(arm)).join(' | ')}`
      )
  }
  // A record a subclass redeclared a field as, handed to its base's
  // constructor -- see `override-field-arms.ts`'s `overrideRecordStatementOf`.
  // The same one-more-arm rule as the class instance above, on the same terms.
  const overrideArms = overrideFieldArmsOf(checker, files)
  for (const site of overrideArms.chainClasses.size === 0 ? [] : index.overrideRecordSites) {
    if (bindings.has(site.parameter) || unionArms.has(site.parameter) || recordHomeArms.has(site.parameter)) continue
    if (!ts.isIdentifier(site.parameter.name)) continue
    const symbol = checker.getSymbolAtLocation(site.parameter.name)
    if (!symbol || index.assigned.has(symbol)) continue
    const records = (overrideArms.parameterArms.get(site.parameter) ?? []).filter((arm) => !carriesUnsubstitutedGeneric(checker, arm))
    if (records.length === 0) continue
    const declaredArms = site.stated.isUnion() ? site.stated.types : [site.stated]
    recordHomeArms.set(site.parameter, withDeclaredAbsenceArms(site.parameter, [...declaredArms, ...records]))
    if (process.env['GEA_BINDING_DEBUG'])
      console.error(
        `[OVERRIDE-RECORD] ${describeParameter(site.parameter)} :: ${records.map((arm) => checker.typeToString(arm)).join(' | ')}`
      )
  }
  // ONE STATED PARAMETER PER COPY.
  //
  // Everything above answers per DECLARATION, and holds every caller to one
  // agreed type. A generic body is not one body: monomorphization gives it one
  // copy per instantiation (`specialization.ts`), each with its own frame, so
  // "what does this parameter receive" is a question about the callers of ONE
  // copy. A `shuffle<T>(sequence: Iterable<T>)` called with a
  // `Set<string>`, an `Address[]` and a `Description[]` is the case: across the
  // declaration those disagree and no single carrier holds all three, but each
  // copy is called with exactly one of them. Refused per declaration, every
  // copy's slot stayed the `Iterable` protocol's record, which no concrete
  // collection converts into without a copy -- three certification refusals.
  //
  // Asked only where the declaration-wide answer refused, of the same evidence
  // under the same statement tests, restricted to the calls that reach each
  // copy. A copy whose own callers disagree keeps the refusal, exactly as the
  // declaration did. The partition has to be COMPLETE: a call the census cannot
  // place in a copy from the root scope -- one written inside another generic
  // body, whose copy depends on which copy of THAT body is asking -- could
  // reach any of them, so one such call withholds every copy of the parameter.
  const copyBindings = new Map<ts.ParameterDeclaration, Map<number, ts.Type>>()
  if (specializations) {
    propagating.reset()
    for (const candidate of notReassigned) {
      const { declaration, parameter } = candidate
      if (!candidate.stated || bindings.has(parameter) || unionArms.has(parameter) || flowCarrierArms.has(parameter)) continue
      if (!specializations.isGeneric(declaration)) continue
      const copies = specializations.specializationsOf(declaration)
      if (copies.length < 2) continue
      if (escapeReason(declaration) !== null || (contractsFor(declaration)?.length ?? 0) > 0) continue
      const calls = callsByDeclaration.get(declaration) ?? []
      const callsByCopy = new Map<number, (ts.CallExpression | ts.NewExpression)[]>()
      let complete = calls.length > 0
      for (const call of calls) {
        const site = specializations.specializationAt(call)
        if (!site || site.declaration !== declaration) {
          complete = false
          break
        }
        const group = callsByCopy.get(site.ordinal)
        if (group) group.push(call)
        else callsByCopy.set(site.ordinal, [call])
      }
      if (!complete) continue
      const perCopy = new Map<number, ts.Type>()
      const requirements: IntrinsicProtocolRequirement[] = []
      for (const [ordinal, copyCalls] of callsByCopy) {
        const bindCopy = (): ts.Type | null => {
          const answer = agreedArgumentType(declaration, parameter, candidate.index, false, !lexicalEntryPhase, copyCalls)
          if (!('type' in answer) || answer.sawSilentSite || answer.deferredRecursiveArguments.length > 0) return null
          if (carriesUnsubstitutedGeneric(checker, answer.type)) return null
          const stated = instantiatedStatement(declaration, parameter, candidate.index, candidate.stated!, copyCalls)
          if (stated === null || !checker.isTypeAssignableTo(answer.type, stated)) return null
          if (!narrowsStatement(checker, parameter, stated, answer.type)) return null
          return withDeclaredAbsence(parameter, answer.type)
        }
        const captured = capturedBy(protocolLedger, bindCopy)
        if (captured.value === null) continue
        perCopy.set(ordinal, captured.value)
        requirements.push(...captured.requirements)
      }
      if (perCopy.size === 0) continue
      copyBindings.set(parameter, perCopy)
      protocolRequirements.set(parameter, requirements)
      // The declaration-wide refusal stands for any copy still unbound.
      if (perCopy.size === copies.length) lastRefusal.delete(parameter)
      if (process.env['GEA_BINDING_DEBUG'])
        for (const [ordinal, type] of perCopy)
          console.error(`[COPY-BINDING] ${describeParameter(parameter)} #${ordinal} :: ${checker.typeToString(type)}`)
    }
  }
  for (const [parameter, reason] of lastRefusal) refuse(reason, describeParameter(parameter))
  /**
   * A READ of a stated parameter answers the BODY's binding, not the slot's.
   *
   * The two differ by exactly the absence a DEFAULT exists to answer: the slot
   * carries `undefined` (`statedUpperBound` puts it there deliberately, so a
   * caller passing a possibly-absent value is not refused), and by the time
   * the body runs the initializer has replaced it, so the cell holds the
   * undefined-free type -- which is precisely what
   * `producers/bindings.ts`'s `contributeDefaultedParameter` builds as its
   * `bodyType`. Answering a read with the slot's union instead is a
   * cell-versus-read split: `this.#matchResult = matchResult` had the
   * cell holding `Result<[H, Route]>` while the read of the very same
   * parameter published `Result<[H, Route]> | undefined`.
   *
   * An initializer that IS `undefined` replaces nothing and the body really
   * can observe one -- the same carve-out, for the same reason, that
   * `contributeDefaultedParameter` states at length. An OPTIONAL parameter
   * with no default keeps its absence too: nothing filled it in.
   */
  const bodyBindingOf = (declaration: ts.ParameterDeclaration, narrowed: ts.Type): ts.Type => {
    if (!declaration.initializer) return narrowed
    if ((checker.getTypeAtLocation(declaration.initializer).flags & ts.TypeFlags.Undefined) !== 0) return narrowed
    return withoutUndefinedMember(checker, narrowed)
  }

  /**
   * A READ of a narrowed parameter keeps the absence the checker's own flow
   * analysis already removed there. `responseType ? new responseType(b) : u`
   * reads the cell inside a truthiness guard: the checker types that read
   * without `undefined`, and handing it the whole `typeof Reply | undefined`
   * binding instead made the construction's callee an `optional` with no
   * construct path. Only the absence members are taken from the checker --
   * everything else the read holds is still the census's answer.
   */
  const withReadAbsenceOf = (read: ts.Identifier, parameter: ts.ParameterDeclaration, bound: ts.Type): ts.Type => {
    if (!bound.isUnion()) return bound
    const checked = checker.getTypeAtLocation(read)
    if ((checked.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return bound
    const flagsOf = (type: ts.Type): number => (type.isUnion() ? type.types : [type]).reduce((flags, part) => flags | part.flags, 0)
    const present = flagsOf(checked)
    // The checker's read lacks an absence only as evidence that its flow ruled
    // it out when the parameter's own declaration admits it. A binding that
    // ADDS an absence the statement never spelled -- `omitted-stated-
    // parameter.ts`'s `@param {boolean} premultipliedAlpha` that
    // `colorBuffer.setClear( 0, 0, 0, 1 )` leaves out -- reads as `boolean` at
    // every mention, so stripping on that basis undid the widening at each
    // read: `premultipliedAlpha === true` converted the omitted
    // argument to a bare boolean and threw where the language answers false.
    const declared = flagsOf(checker.getTypeAtLocation(parameter))
    const dropped = (ts.TypeFlags.Undefined | ts.TypeFlags.Null) & ~present & declared
    // A narrowed `BufferSource` read under `ArrayBuffer.isView(data)` is an
    // `ArrayBufferView` to the checker: the arms its flow ruled out are the
    // callers' arms not assignable to what it reads there.
    const viewRead = (checked.isUnion() ? checked.types : [checked]).some(isLibArrayBufferViewType)
    if (dropped === 0 && !viewRead) return bound
    const kept = bound.types.filter(
      (part) =>
        (part.flags & dropped) === 0 && (!viewRead || (part.flags & ts.TypeFlags.Object) === 0 || checker.isTypeAssignableTo(part, checked))
    )
    if (kept.length === bound.types.length || kept.length === 0) return bound
    if (kept.length === 1 && kept[0] !== undefined) return kept[0]
    return checkerUnionOf(checker, kept) ?? bound
  }

  // Publication reads a settled binding set, so its memo is built once, after
  // the fixpoint stops -- unlike the propagating one, which is thrown away
  // each round because the answers it caches are answers to a smaller view.
  publishing.reset()

  /** Answers for `statedTypeAt`, settled once the fixpoint above has stopped. */
  const statedTypes = new NullableMemo<ts.Node, ts.Type>()

  const refusedParameterCell = (node: ts.Node): boolean => {
    if (ts.isParameter(node)) return lastRefusal.has(node)
    if (!ts.isIdentifier(node)) return false
    const parameter = checker.getSymbolAtLocation(node)?.declarations?.find(ts.isParameter)
    return parameter !== undefined && lastRefusal.has(parameter)
  }

  const computeStatedTypeAt = (node: ts.Node): ts.Type | null => {
    // A PRIOR ROUND's stated narrowings are forwarded, the same way `known`
    // above forwards `upstream.typeAt`: round two exists precisely so a
    // census that could not see round one's answers gets them, and a
    // narrowing this round did not make itself is still the settled fact
    // about that cell. Without this the FIELD census's narrowings (round
    // one, composed outside this census) were invisible to round two's
    // return census, which then typed a `return this.#field` from the
    // checker's un-narrowed annotation and split the two cells apart.
    //
    // This closure over `upstream` is the same chain the `upstream` parameter's
    // own doc above names: it is why the object this function returns keeps
    // every earlier round's `ValueFlowIndex` (and `source-value-session.ts`'s
    // ~1 GB solver session for it) reachable for the rest of the compile.
    inheritedStatedLookups.depth++
    let inherited: ts.Type | null
    try {
      inherited = upstream.statedTypeAt(node)
    } finally {
      inheritedStatedLookups.depth--
    }
    // ...except a parameter this round re-decided and refused. A prior round
    // bound it from a smaller view (a field it reads was not yet widened to
    // `any`, say), and this round's refusal is the settled fact: `typeAt`,
    // which the ABI slot reads (`structural-parts.ts`'s `parameterOf`),
    // answers only this round's bindings, so forwarding the stale narrowing
    // to the body alone splits the cell into "parameter N is bound as
    // `array-object(string)` but the ABI declares `array-object(dynamic)`".
    if (inherited && !(lastRefusal.size !== 0 && refusedParameterCell(node))) return inherited
    if (ts.isParameter(node)) return statedBindings.size === 0 ? null : (statedBindings.get(node) ?? null)
    if (!ts.isIdentifier(node)) return null
    // Both branches below need the identifier's parameter declaration and
    // nothing else, so the symbol is resolved ONCE. It used to be asked twice
    // -- and asked at all even when both maps were empty, which for a program
    // that states no narrowings is the entire cost for no possible answer.
    if (flowCarrierBounds.size === 0 && statedBindings.size === 0) return null
    const declarations = checker.getSymbolAtLocation(node)?.declarations
    if (!declarations) return null
    const parameter = declarations.find(ts.isParameter)
    // A user predicate may give an open dynamic dictionary a named-record
    // VIEW so its property reads become typed. That does not replace the
    // object with a record allocation: the same dictionary enters and
    // leaves the guarded branch. Keep the cell's physical upper-bound
    // carrier at the identifier; destructuring/property producers still
    // use the checker's narrowed member types for each value they extract.
    const upper = parameter ? flowCarrierBounds.get(parameter) : undefined
    if (upper) {
      const read = checker.getTypeAtLocation(node)
      const isProperNarrowing = checker.isTypeAssignableTo(read, upper) && !checker.isTypeAssignableTo(upper, read)
      if (isProperNarrowing && !isFlowContainerType(checker, node, read)) return upper
    }
    if (statedBindings.size === 0) return null
    for (const declaration of declarations) {
      if (!ts.isParameter(declaration)) continue
      const narrowed = statedBindings.get(declaration)
      if (!narrowed) continue
      if (guardNarrowsDynamicBinding(node, narrowed)) return null
      return withReadAbsenceOf(node, declaration, bodyBindingOf(declaration, narrowed))
    }
    return null
  }

  /**
   * A read inside a guard over a cell whose callers all handed it a dynamic
   * value: `function touch(value: unknown)` called with `held[0]` binds
   * `unknown`, and `if (value instanceof Date) value.setUTCFullYear(...)` reads
   * the cell where the checker has proved it holds a Date. The binding states
   * nothing about that read -- `unknown` is the cell's storage, not a claim
   * about what a guard found in it -- so answering the binding there kept the
   * branch on the box and turned every member access into a dynamic `[[Get]]`
   * on it. The checker's narrowing is the read's type, exactly as for a
   * parameter DECLARED `any`, which this census never binds; the narrowed
   * read then converts out of the dynamic cell once, at the read. A dead
   * branch (`never`) and an unnarrowed read keep the binding.
   */
  const guardNarrowsDynamicBinding = (read: ts.Identifier, bound: ts.Type): boolean => {
    if ((bound.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return false
    const flow = checker.getTypeAtLocation(read)
    return (flow.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) === 0
  }

  /** The copy-bound parameter a node is, or reads -- memoized, since every node of every copy asks. */
  const copyParameters = new Map<ts.Node, ts.ParameterDeclaration | null>()
  const copyParameterOf = (node: ts.Node): ts.ParameterDeclaration | null => {
    if (ts.isParameter(node)) return copyBindings.has(node) ? node : null
    if (!ts.isIdentifier(node)) return null
    const remembered = copyParameters.get(node)
    if (remembered !== undefined) return remembered
    const parameter = checker.getSymbolAtLocation(node)?.declarations?.find(ts.isParameter) ?? null
    const answer = parameter && copyBindings.has(parameter) ? parameter : null
    copyParameters.set(node, answer)
    return answer
  }
  const copyTypeAt = (node: ts.Node, ordinalOf: (owner: ts.Declaration) => number | null): ts.Type | null => {
    const parameter = copyParameterOf(node)
    if (!parameter) return null
    const ordinal = ordinalOf(parameter.parent)
    const narrowed = ordinal === null ? undefined : copyBindings.get(parameter)?.get(ordinal)
    if (!narrowed) return null
    return node === parameter || !ts.isIdentifier(node) ? narrowed : withReadAbsenceOf(node, parameter, bodyBindingOf(parameter, narrowed))
  }

  // Implicit slots have an owning signature but no parameter declaration.
  // Reuse the settled call attribution and resolver; never start a second
  // call-site inventory or infer from only the successfully typed callers.
  const implicitTuples = new Map<ts.Node, ImplicitArgumentsTuple>()
  /** Refused frames, for `debugReport` to print the open use behind each. */
  const implicitRefusals = new Map<ts.SignatureDeclaration, string>()
  // A `spread` edge names the spread's SOURCE, which it reads in bulk and never stores into.
  // Only membership is asked, and the census -- every round of it, each the
  // next one's upstream -- stays alive through production: a `Set` of every
  // write's naming expression was ~1.25 MB per round on a 48K-line app, where
  // a bit each over the numbers `callsOf`'s write receivers already gave them
  // is a few KB.
  const writeNames = new KeySet<ts.Expression>()
  for (const write of valueFlow.allWrites) if (write.naming && write.edge !== 'spread') writeNames.add(write.naming)
  if (process.env['GEA_IMPLICIT_FRAME_DEBUG']) console.error(`[IMPLICIT-FRAME] owners in index: ${index.implicitArgumentsUses.size}`)
  for (const [owner, uses] of index.implicitArgumentsUses) {
    const infer = (): ImplicitArgumentsInference => {
      const signature = checker.getSignatureFromDeclaration(owner)
      const slot = signature ? implicitArgumentsSlotOf(signature, checker) : null
      if (!slot) return { refused: 'implicit-arguments-no-frame' }
      const escape = escapeReason(owner, true)
      const calls = callsByDeclaration.get(owner) ?? []
      // A constructor handed only to open construct slots has callers known
      // in kind: the counted sites, and the slot's constructions, whose
      // arguments are a run-time list (`open-construct-slot.ts`).
      const openConstruction =
        escape !== null && ts.isConstructorDeclaration(owner) && constructsOnlyThroughOpenSlots(checker, valueFlow, owner, calls)
      if (escape && !openConstruction) return { refused: escape }
      // A TypeScript owner's synthetic slot is the full actual frame, which
      // its named parameters never alias when the frame is unmapped: in strict
      // code, and wherever a default makes the parameter list non-simple
      // (ECMA-262 10.2.11 creates a mapped object only for sloppy simple
      // lists). Its defaults and parameter writes then cannot reach the frame.
      const unmapped =
        slot.symbol === null &&
        (isStrictContext(owner, valueFlow.buildIsStrict) || owner.parameters.some((parameter) => parameter.initializer))
      if (owner.parameters.some((parameter) => parameter.dotDotDotToken || (parameter.initializer && !unmapped)))
        return { refused: 'implicit-arguments-non-simple-parameters' }
      if (
        !unmapped &&
        owner.parameters.some((parameter) => {
          const symbol = checker.getSymbolAtLocation(parameter.name)
          return symbol !== undefined && index.assigned.has(symbol)
        })
      )
        return { refused: 'implicit-arguments-parameter-reassigned' }
      const usable = (type: ts.Type | null, node: ts.Node): type is ts.Type =>
        !!type && !isUnusableEvidence(type) && !annotationStatesNothing(checker, node, type)
      return inferImplicitArgumentsTuple({
        checker,
        owner,
        slot,
        uses,
        calls,
        openConstruction,
        argumentsOf: (call) => invocationOperands.get(call)!.args,
        isWritten: (node) => writeNames.has(node),
        isRecursiveCall: (call) => isRecursiveCallWithin(call, owner),
        argumentTypeOf: (argument) => {
          const type = propagating.known(argument) ?? propagating.resolve(argument)
          return usable(type, argument) ? type : null
        },
        statedElements: owner.parameters.flatMap((parameter) => {
          const type = checker.getTypeAtLocation(parameter)
          return usable(type, parameter) ? [type] : []
        })
      })
    }
    const captured = capturedBy(protocolLedger, infer)
    const answer = captured.value
    if ('tuple' in answer) {
      implicitTuples.set(owner, answer.tuple)
      protocolRequirements.set(owner, captured.requirements)
      // A SETTLED frame can still be settled on a type nothing can carry, and
      // that outcome has no refusal to read: the census records only the
      // frames it turned down, so a frame that joined to a union no consumer
      // can lower looks identical to one that joined to a class. A program's
      // largest nested-dynamic group -- every variadic `.add( ... )` in the
      // program -- can be one such frame, and nothing printed it.
      if (process.env['GEA_IMPLICIT_FRAME_DEBUG']) {
        const file = owner.getSourceFile()
        const line = file.getLineAndCharacterOfPosition(owner.getStart()).line + 1
        const shape =
          answer.tuple.frame === 'array'
            ? `array element=${checker.typeToString(answer.tuple.element)}`
            : `tuple required=${answer.tuple.required} elements=[${answer.tuple.elements.map((element) => checker.typeToString(element)).join(', ')}]`
        console.error(
          `[IMPLICIT-FRAME] ${nameOfCallable(owner)?.getText() ?? '<anonymous>'} @${file.fileName.split('/').pop()}:${line} ${shape}`
        )
      }
    } else {
      const file = owner.getSourceFile()
      const line = file.getLineAndCharacterOfPosition(owner.getStart()).line + 1
      if (process.env['GEA_IMPLICIT_FRAME_DEBUG'])
        console.error(
          `[IMPLICIT-FRAME] REFUSED ${nameOfCallable(owner)?.getText() ?? '<anonymous>'} @${file.fileName.split('/').pop()}:${line} ${answer.refused}`
        )
      const evidence = answer.evidence
      const evidenceFile = evidence?.getSourceFile()
      const detail =
        evidence && evidenceFile
          ? `${answer.refused}: ${evidenceFile.fileName}:${evidenceFile.getLineAndCharacterOfPosition(evidence.getStart()).line + 1} ${evidence.getText().slice(0, 160)}`
          : answer.refused
      implicitRefusals.set(owner, answer.refused)
      refuse(
        answer.refused,
        `${nameOfCallable(owner)?.getText() ?? '<anonymous>'}(arguments) @${file.fileName.split('/').pop()}:${line}`,
        detail
      )
    }
  }

  /**
   * The element join `restElementTypeAt` publishes, per rest parameter.
   *
   * `ECMA-262 10.2.11` step 28 (`FunctionDeclarationInstantiation`) binds a
   * rest parameter to a fresh Array unconditionally, whatever arity each
   * caller uses -- so unlike an ordinary parameter there is no "position 0
   * disagrees with position 1" question to ask here: every argument at or
   * past the rest's own ordinal, at EVERY call, is one more member of the
   * SAME array, and this asks for the one type that join settles on.
   *
   * Built from `callsByDeclaration`/`propagating` exactly as the implicit-
   * arguments frame above is -- both read the settled call attribution this
   * census's own fixpoint already closed, and neither needs a fixpoint of
   * its own: a rest parameter's element can only be as good as the call
   * sites it is joined from, and nothing downstream of THIS census ever
   * feeds back into what a call site passes.
   *
   * Deliberately conservative, matching `collectPassedArguments`'s own
   * refusal philosophy: a spread argument anywhere in the tail, or any
   * argument this census cannot resolve to usable evidence, refuses the
   * WHOLE parameter rather than joining a partial view of what a caller
   * passes -- leaving the checker's own (dynamic) answer exactly as it was
   * before this existed.
   *
   * The call-site tail is not the only writer of this cell: a logging helper
   * that reassigns its own rest parameter outright --
   * `params = decorate( params )` inside `warn`/`error` -- is the case, and that
   * write replaces the SAME binding the tail above is joined into, not a
   * different question. `assignedEvidence` already carries it: the ordinary
   * sweep's own reassignment index (`indexParameterBindingProgram`, above)
   * walks `valueFlow.allWrites` by `ts.isParameter(declaration)` alone, never
   * filtering out a `dotDotDotToken` parameter, so a rest parameter's own
   * reassignment was captured from the start even though nothing read it
   * until now. `enhanceLogMessage` is declared `@returns {Array<any>}`, so
   * the honest join over BOTH sources is dynamic -- declining here, exactly
   * as the tail loop above declines on a spread or unusable argument, is
   * what keeps `warn`'s declaration and every one of its call sites agreeing
   * on the same (boxed) carrier instead of the census narrowing one end past
   * what the body's own write still produces.
   */
  const restElementTypes = new Map<ts.ParameterDeclaration, ts.Type>()
  for (const candidate of index.restParameterCandidates) {
    const calls = callsByDeclaration.get(candidate.declaration) ?? []
    if (calls.length === 0) continue
    const passed: ts.Type[] = []
    let refused = false
    for (const call of calls) {
      if (refused) break
      const effectiveArguments = invocationOperands.get(call)!.args
      for (const argument of (effectiveArguments ?? []).slice(candidate.index)) {
        if (ts.isSpreadElement(argument)) {
          refused = true
          break
        }
        const resolved = propagating.known(argument) ?? propagating.resolve(argument)
        if (!resolved || isUnusableEvidence(resolved)) {
          refused = true
          break
        }
        passed.push(resolved.isLiteral() ? checker.getBaseTypeOfLiteralType(resolved) : resolved)
      }
    }
    if (!refused) {
      const symbol = ts.isIdentifier(candidate.parameter.name) ? checker.getSymbolAtLocation(candidate.parameter.name) : undefined
      const writes = symbol ? assignedEvidence.get(symbol) : undefined
      if (writes === null) refused = true
      else
        for (const write of writes ?? []) {
          if (refused) break
          const written = write.operatorTyped
            ? checker.getTypeAtLocation(write.expression)
            : (propagating.known(write.expression) ?? propagating.resolve(write.expression))
          // The write replaces the WHOLE array, not one element -- read its
          // own element out through the numeric index signature (the same
          // primitive `indexedTypeOf` above uses for `array[i]`) before
          // joining it against the tail's per-element evidence, or a
          // reassignment to a plain `Array<any>` would join `string` against
          // the ARRAY type itself rather than against its `any` element.
          const element = written && checker.getIndexTypeOfType(checker.getNonNullableType(written), ts.IndexKind.Number)
          if (!element || carriesNoEvidence(element)) {
            refused = true
            break
          }
          passed.push(element.isLiteral() ? checker.getBaseTypeOfLiteralType(element) : element)
        }
    }
    if (refused || passed.length === 0) continue
    const joined = joinOfWrites(checker, passed)
    if (joined) restElementTypes.set(candidate.parameter, joined)
  }

  /**
   * A rest parameter whose body forwards its ENTIRE array on, via a bare
   * `...name` spread naming its own binding as a call's ONLY argument, hands
   * that same array to whatever the call resolves to. `warnOnce( ...params )`
   * calling `warn( ...params )` is exactly this: the
   * array `warnOnce` narrowed to `string` from its own callers' tail is the
   * IDENTICAL array `warn` receives, and `warn`'s own reassignment above
   * already forces it dynamic. A forwarder narrower than what its own target
   * settles on is not a smaller carrier for the same value, it is a SECOND,
   * disagreeing carrier for it -- exactly the shape `representation/verify.ts`
   * refuses to certify (`array-object(string) -> array-object(dynamic)`, no
   * conversion installed, and none may be: a mutable `ArrayObject` recast at a
   * call argument is a recorded aliasing miscompile, not a fallback here).
   *
   * Folded in as a SECOND pass, after every candidate's own call-site/
   * reassignment evidence has already settled, so which rest parameter
   * happens to be declared first in the file never changes the answer -- the
   * forward is asked once the map already holds every candidate's own-
   * evidence verdict, never a partial one.
   *
   * One-directional on purpose: the target's settled element folds into the
   * forwarder, never the reverse. `warn`'s own element is decided entirely by
   * `warn`'s OWN callers and its OWN body -- `warnOnce` forwarding into it is
   * not evidence about what `warn` does with the array, only about what
   * `warnOnce` must agree to.
   */
  const restCandidateByDeclaration = new Map(index.restParameterCandidates.map((candidate) => [candidate.declaration, candidate]))
  const isWithin = (node: ts.Node, ancestor: ts.Node): boolean => {
    for (let current: ts.Node | undefined = node; current; current = current.parent) if (current === ancestor) return true
    return false
  }
  for (const candidate of index.restParameterCandidates) {
    const symbol = ts.isIdentifier(candidate.parameter.name) ? checker.getSymbolAtLocation(candidate.parameter.name) : undefined
    if (!symbol) continue
    for (const call of allCalls) {
      if (!isWithin(call, candidate.declaration)) continue
      const effectiveArguments = invocationOperands.get(call)!.args
      if (!effectiveArguments || effectiveArguments.length !== 1) continue
      const sole = effectiveArguments[0]!
      if (!ts.isSpreadElement(sole) || !ts.isIdentifier(sole.expression) || checker.getSymbolAtLocation(sole.expression) !== symbol)
        continue
      const resolvedTarget = resolvedCallDeclarations.get(call)
      const targetCandidate = resolvedTarget ? restCandidateByDeclaration.get(resolvedTarget as ts.SignatureDeclaration) : undefined
      if (!targetCandidate || targetCandidate.parameter === candidate.parameter) continue
      const targetJoined = restElementTypes.get(targetCandidate.parameter)
      const ownJoined = restElementTypes.get(candidate.parameter)
      if (!targetJoined) restElementTypes.delete(candidate.parameter)
      else if (!ownJoined) restElementTypes.set(candidate.parameter, targetJoined)
      else {
        const combined = joinOfWrites(checker, [ownJoined, targetJoined])
        if (combined) restElementTypes.set(candidate.parameter, combined)
        else restElementTypes.delete(candidate.parameter)
      }
    }
  }

  const mixedConstructorParameters = new Map<ts.ParameterDeclaration, readonly ts.Type[]>()
  const mixedConstructorFields = new Map<ts.Node, readonly ts.Type[]>()
  const monomorphicNativeConstructorFields = new Map<string, Map<ts.Node, ts.Type>>()
  if (protocolLedger) {
    const session = sourceValueSessionOf(checker, valueFlow)
    for (const { parameter } of index.candidates) {
      const owner = parameter.parent
      if (
        !ts.isFunctionDeclaration(owner) ||
        !owner.name ||
        (owner.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
        parameter.type ||
        ts.getJSDocType(parameter)
      )
        continue
      const stores = valueFlow.referencesToDeclaration(parameter).filter((reference) => {
        const store = reference.parent
        return (
          ts.isBinaryExpression(store) &&
          store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          store.right === reference &&
          ts.isPropertyAccessExpression(store.left) &&
          store.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
          valueFlow.receiverOwnerOf(store.left.expression) === owner
        )
      })
      if (stores.length !== 1) continue
      const store = stores[0]!.parent as ts.BinaryExpression
      const index = runtimeParametersOf(owner).indexOf(parameter)
      const constructions: ts.NewExpression[] = []
      for (const reference of valueFlow.referencesToDeclaration(owner)) {
        if (reference === owner.name || isTypePositionReference(reference)) continue
        const call = reference.parent
        if (
          !ts.isNewExpression(call) ||
          call.expression !== reference ||
          !call.arguments?.[index] ||
          call.arguments.some(ts.isSpreadElement)
        ) {
          constructions.length = 0
          break
        }
        constructions.push(call)
      }
      if (
        constructions.length === 0 ||
        valueFlow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
      )
        continue
      const proof = protocolLedger.capture(() => {
        const parameters = new Map<ts.ParameterDeclaration, readonly ts.Type[]>()
        const active = new Set<ts.ParameterDeclaration>([parameter])
        const [construction] = constructions
        if (constructions.length === 1 && construction && ts.isPropertyAccessExpression(store.left)) {
          const actual = construction.arguments![index]!
          const nativeType = protocolLedger.guard(() => {
            const origins = session.valuesOf(actual)
            if (!origins?.length || !origins.every(ts.isExpression)) return null
            const types = new Set<ts.Type>()
            for (const origin of origins) {
              const apparent = checker.getTypeAtLocation(origin)
              const type = isUnusableEvidence(apparent)
                ? session.authenticatedNativeValueTypeOf(origin)
                : ((ts.isCallExpression(origin) || ts.isNewExpression(origin)) && session.nativeFactoryAllocationOf(origin)) ||
                    session.nativeOrdinaryPropertyRead(origin)
                  ? apparent
                  : null
              if (!type || isUnusableEvidence(type) || annotationStatesNothing(checker, origin, type) || isUnreducedTypeForm(type))
                return null
              types.add(type)
            }
            return types.size === 1 && session.constructorSlotRetainsInitializer(construction, store) ? [...types][0]! : null
          }, Boolean)
          if (nativeType) {
            parameters.set(parameter, [nativeType])
            // The constructor and its closed forwarding callers own the
            // same native value. Publishing only the constructor's formal
            // leaves the actual argument in an erased slot at entry.
            const retainNativeRelays = (expression: ts.Expression): void => {
              const value = unwrapErasedExpression(expression)
              const relay = ts.isIdentifier(value) ? valueFlow.targetOf(value)?.declaration : undefined
              if (
                !relay ||
                !ts.isParameter(relay) ||
                parameters.has(relay) ||
                relay.type ||
                ts.getJSDocType(relay) ||
                relay.initializer ||
                relay.dotDotDotToken ||
                valueFlow.writesToDeclaration(relay).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
              )
                return
              const incoming = protocolLedger.guard(() => {
                const actuals = privateDirectArgumentsOf(checker, valueFlow, relay) ?? commonJsDirectArgumentsOf(checker, valueFlow, relay)
                if (!actuals?.length) return null
                const completing: ts.Expression[] = []
                for (const argument of actuals) {
                  const origins = session.valuesOf(unwrapErasedExpression(argument))
                  if (origins === null) return null
                  // An argument without a normal completion cannot install
                  // a value in this formal. The value query still contributes
                  // its closure and protocol obligations to the relay.
                  if (origins.length === 0) continue
                  const types = nativeValueTypesOf(origins)
                  if (!types?.length || !types.every((type) => type === nativeType)) return null
                  completing.push(argument)
                }
                return completing.length ? completing : null
              }, Boolean)
              if (!incoming) return
              parameters.set(relay, [nativeType])
              for (const argument of incoming) retainNativeRelays(argument)
            }
            retainNativeRelays(actual)
            return { arms: [nativeType], parameters, nativeField: { key: store.left.name.text, type: nativeType } }
          }
        }
        let native = false
        let dynamic = false
        const leafArms = (expressions: readonly ts.Expression[]): readonly ts.Type[] | null => {
          const arms = new Set<ts.Type>()
          for (const expression of expressions) {
            const actual = unwrapErasedExpression(expression)
            const input = ts.isIdentifier(actual) ? valueFlow.targetOf(actual)?.declaration : null
            if (input && ts.isParameter(input)) {
              if (input.type || ts.getJSDocType(input) || active.has(input)) return null
              const incoming = privateDirectArgumentsOf(checker, valueFlow, input)
              if (!incoming) return null
              active.add(input)
              const forwarded = leafArms(incoming)
              active.delete(input)
              if (!forwarded) return null
              parameters.set(input, forwarded)
              for (const arm of forwarded) arms.add(arm)
              continue
            }
            const origins = session.valuesOf(actual)
            const leaves = origins?.length && origins.every(ts.isExpression) ? origins : [actual]
            for (const leaf of leaves) {
              // Source flow can synthesize the absent result of a native Get.
              // These nodes have no checker type, but their normal value is exact.
              if (leaf.kind === ts.SyntaxKind.NullKeyword) {
                arms.add(checker.getNullType())
                continue
              }
              if (ts.isVoidExpression(leaf)) {
                arms.add(checker.getUndefinedType())
                continue
              }
              const type = checker.getTypeAtLocation(leaf)
              if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
                if (!ts.isCallExpression(leaf)) return null
                const signature = checker.getResolvedSignature(leaf)
                const declared = signature?.declaration
                if (!declared?.getSourceFile().isDeclarationFile || checker.getReturnTypeOfSignature(signature!) !== type) return null
                dynamic = true
              } else {
                if (isUnusableEvidence(type) || annotationStatesNothing(checker, leaf, type) || isUnreducedTypeForm(type)) return null
                const host =
                  ((ts.isCallExpression(leaf) || ts.isNewExpression(leaf)) && session.nativeFactoryAllocationOf(leaf)) ||
                  session.nativeOrdinaryPropertyRead(leaf)
                if (!host && origins === null) return null
                native ||= host
              }
              arms.add(type.isLiteral() ? checker.getBaseTypeOfLiteralType(type) : type)
            }
          }
          return arms.size ? [...arms] : null
        }
        const arms = leafArms(constructions.map((call) => call.arguments![index]!))
        if (!arms || !native || !dynamic || !constructions.every((root) => session.constructorSlotRetainsInitializer(root, store)))
          return null
        parameters.set(parameter, arms)
        return { arms, parameters }
      })
      if (!proof.value) continue
      mixedConstructorFields.set(store, proof.value.arms)
      if (proof.value.nativeField) {
        const { key, type } = proof.value.nativeField
        let fields = monomorphicNativeConstructorFields.get(key)
        if (!fields) monomorphicNativeConstructorFields.set(key, (fields = new Map()))
        fields.set(store, type)
      }
      for (const [formal, arms] of proof.value.parameters) mixedConstructorParameters.set(formal, arms)
      protocolRequirements.set(store, proof.requirements)
    }
  }
  // The sweeps above were the last to attribute calls.
  callsByDeclaration = shareCallsByDeclaration(checker, callsByDeclaration)
  callTargets = shareCallTargets(checker, callTargets)
  resolvedCallDeclarations = shareResolvedCallDeclarations(checker, resolvedCallDeclarations)
  // Later composed censuses can retain earlier inferred facts. Their protocol
  // dependencies remain required while any dependent parameter facts survive.
  protocolLedger?.replace('parameter-bindings', [
    ...upstreamProtocolRequirements,
    ...[...protocolRequirements.values()].flat(),
    ...snapshotAttributionRequirements
  ])
  // `typeAt`, `patternReadTypeAt` and `statedTypeAt` below are the only fields
  // here that are not plain Map lookups -- see the `upstream` parameter's own
  // doc for why: they close over `publishing`/`computeStatedTypeAt`, which
  // close over this round's `valueFlow` and the whole `upstream` argument, so
  // THIS returned object is what keeps every earlier round's `ValueFlowIndex`
  // (and its `source-value-session.ts` solver session) reachable once it
  // becomes the next round's `upstream` -- and, for the settling round, for
  // the rest of the compile. `implicitArgumentsTupleAt`, `restElementTypeAt`,
  // `callDeclarationAt`, `callTargetsAt` and `argumentsAt` name neither and
  // are the ones a caller can hold onto for free.
  return {
    nativeTraversalRelayParameterAt: (parameter) => {
      const type = nativeTraversalRelayTypes.get(parameter) ?? upstream.nativeTraversalRelayParameterAt?.(parameter)
      return type && parameterTypeOf(parameter) === type ? type : null
    },
    implicitArgumentsTupleAt: (owner) => implicitTuples.get(owner) ?? null,
    interfaceClassByContract: index.interfaceClassByContract,
    restElementTypeAt: (parameter) => restElementTypes.get(parameter) ?? null,
    ...(mixedConstructorFields.size === 0
      ? {}
      : { ownedConstructorFieldArmsAt: (declaration: ts.Node) => mixedConstructorFields.get(declaration) ?? null }),
    ...(monomorphicNativeConstructorFields.size === 0 ? {} : { monomorphicNativeConstructorFields }),
    callDeclarationAt: (call) => resolvedCallDeclarations.get(call) ?? null,
    explicitThisAt: (call) => pendingExplicitThisReadings.get(call) ?? null,
    callTargetsAt: (call) => callTargets.get(call) ?? null,
    guardedNativeFieldTypeAt,
    guardedParameterStoreTruthAt: (expression) => {
      const call = unwrapErasedExpression(expression)
      const proof = guardedParameterStoreTruths.get(call)
      return proof && proof.value !== null && protocolLedger?.include(proof.requirements) ? proof.value : null
    },
    omissionWritesUndefinedAt: (parameter) => omittedArguments.has(parameter) && (bindings.has(parameter) || unionArms.has(parameter)),
    typeAt: (node) =>
      implicitArgumentsReadTypeAt(checker, node, (owner) => implicitTuples.get(owner) ?? null) ??
      (ts.isParameter(node) ? parameterTypeOf(node) : publishing.resolve(node)),
    argumentsAt: (parameter) => {
      const known = argumentsByParameter.get(parameter)
      // Both publications have passed the same caller/withdrawal proof. A
      // synthesized union cannot lose its source identities just because it
      // has no single checker Type to enter in `bindings`.
      return known === undefined || (!bindings.has(parameter) && !unionArms.has(parameter)) ? null : [...known]
    },
    patternReadTypeAt: (element) => {
      publishing.resolve(element)
      return patternReadTypes.get(element) ?? null
    },
    ...(copyBindings.size === 0 ? {} : { copyTypeAt }),
    statedTypeAt: (node) => {
      // Memoized, and safe to memoize only HERE: this is the published view,
      // returned after the fixpoint has stopped, so `statedBindings` and
      // `flowCarrierBounds` no longer change and the answer for a node is
      // settled. The propagating view deliberately keeps no memo, because its
      // answers are answers to a smaller set of bindings.
      //
      // It earns the memo: this was nearly a quarter of a large compile. Every
      // identifier in the program reaches it, and the body below asks the
      // checker for a symbol -- the single most expensive thing this compiler
      // can ask -- once per call.
      //
      // Only an identifier or a parameter costs that ask. Any other node's
      // answer is the upstream round's, forwarded with no checker question,
      // and remembering it kept a miss per node of the program here (~160K).
      if (!ts.isIdentifier(node) && !ts.isParameter(node)) return computeStatedTypeAt(node)
      const remembered = statedTypes.get(node)
      if (remembered !== undefined) return remembered
      const answer = computeStatedTypeAt(node)
      if (inheritedStatedLookups.depth === 0) statedTypes.set(node, answer)
      return answer
    },
    // A parameter and every UNNARROWED read of it are one storage cell. A
    // narrowed read keeps the checker's concrete arm so ordinary union loads
    // can select it from the placement rather than replacing the narrowing
    // with the full union again.
    unionArmsAt: (node) => {
      const declaration = ts.isParameter(node)
        ? node
        : ts.isIdentifier(node)
          ? valueSymbolAt(checker, node, hostProvided)?.declarations?.find(ts.isParameter)
          : undefined
      if (declaration) {
        const mixed = mixedConstructorParameters.get(declaration)
        if (mixed && (ts.isParameter(node) || (checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0))
          return mixed
        const arms = flowCarrierArms.get(declaration)
        const upper = flowCarrierBounds.get(declaration)
        if (arms && upper) {
          if (ts.isParameter(node)) return arms
          const read = checker.getTypeAtLocation(node)
          if (checker.isTypeAssignableTo(read, upper) && checker.isTypeAssignableTo(upper, read)) return arms
          // An optional parameter read still carries every physical object
          // arm; the checker's added nullish member only describes the
          // dynamic arm's possible absent state. Preserve the same placement
          // until control flow removes an actual container arm.
          const present = checker.getNonNullableType(read)
          if (checker.isTypeAssignableTo(present, upper) && checker.isTypeAssignableTo(upper, present)) return arms
          return ts.isIdentifier(node) ? flowCarrierArmsOf(node, declaration) : null
        }
      }
      const recordArms = declaration ? recordHomeArms.get(declaration) : undefined
      if (recordArms) return ts.isParameter(node) ? recordArms : recordHomeArmsAtRead(checker, recordArms, checker.getTypeAtLocation(node))
      // A read the checker's flow narrowed to one arm is a one-arm list, which
      // `structural.ts`'s `parameter-union-arms` rule publishes as the arm
      // itself; every other read answers exactly what `typeAt` does.
      if (declaration && ts.isIdentifier(node)) return unionReadArmsOf(node, declaration)
      return synthesizedUnionArmsAt(checker, node, unionArms)
    },
    boundCount:
      bindings.size + unionArms.size + flowCarrierArms.size + recordHomeArms.size + implicitTuples.size + mixedConstructorFields.size,
    refusals,
    refusalOf: (parameter) => lastRefusal.get(parameter) ?? null,
    debugReport: () => {
      const describeOpen = (entry: { readonly reference: ts.Expression; readonly kind: string }): string => {
        const reference = entry.reference
        const file = reference.getSourceFile()
        const location = `${file.fileName.split('/').pop()}:${file.getLineAndCharacterOfPosition(reference.getStart()).line + 1}`
        const parent = `${ts.SyntaxKind[reference.parent.kind]} ${reference.parent.getText().slice(0, 160)}`
        return `${entry.kind} ${reference.getText().slice(0, 120)} in ${parent} @${location}`
      }
      const row = (reason: string, subject: string, at: ts.Node, owner: ts.SignatureDeclaration): string => {
        const path = memberOpenUses.get(owner) ?? []
        const open = path[0]
        const context = open ? `; ${describeOpen(open)}` : ''
        const continuation = path
          .slice(1)
          .map((entry) => `    via ${describeOpen(entry)}`)
          .join('\n')
        const file = at.getSourceFile()
        return `  ${reason}  <-  ${subject} @${file.fileName.split('/').pop()}:${file.getLineAndCharacterOfPosition(at.getStart()).line + 1}${context}${continuation ? `\n${continuation}` : ''}`
      }
      const parameters = [...lastRefusal].map(([parameter, reason]) =>
        row(reason, parameter.getText().slice(0, 80), parameter, parameter.parent)
      )
      const frames = [...implicitRefusals].map(([owner, reason]) =>
        row(reason, `${nameOfCallable(owner)?.getText() ?? '<anonymous>'}(arguments)`, owner, owner)
      )
      return [...parameters, ...frames].join('\n') + '\n'
    }
  }
}

/**
 * The census as ONE COPY of a generic body sees it: `typeAt` and
 * `statedTypeAt` answer a copy-bound parameter (`copyTypeAt`) with what that
 * copy's own callers pass, and everything else exactly as the program-wide
 * census does. `path` is the copy chain the asking view is inside, innermost
 * last; the root scope, and a census that bound no copy, get the census back
 * unchanged.
 */
export const parameterCensusForCopy = (
  census: ParameterBindingCensus,
  path: readonly { readonly owner: ts.Declaration; readonly ordinal: number }[]
): ParameterBindingCensus => {
  const copyTypeAt = census.copyTypeAt
  if (!copyTypeAt || path.length === 0) return census
  const ordinalOf = (owner: ts.Declaration): number | null => {
    for (let index = path.length - 1; index >= 0; index -= 1) {
      const step = path[index]
      if (step && step.owner === owner) return step.ordinal
    }
    return null
  }
  return {
    ...census,
    typeAt: (node) => (ts.isParameter(node) ? copyTypeAt(node, ordinalOf) : null) ?? census.typeAt(node),
    statedTypeAt: (node) => copyTypeAt(node, ordinalOf) ?? census.statedTypeAt(node)
  }
}
