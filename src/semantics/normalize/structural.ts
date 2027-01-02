import ts from '#typescript'
import { mergedMethodBodyOf } from './merged-declaration.js'
import { callableCompletionValuesOf } from './flow/callable-completions.js'
import { literalMapContract } from './callback-parameter-contracts.js'
import { emptySpreadOperand } from './empty-spread-operand.js'
import { sourceDescriptorOwnProtocolOf } from './flow/source-descriptor-protocol.js'
import { literalArrayConcatOf, literalArrayEntriesOf, soleArrayLiteralBinding } from './literal-array-concat.js'
import { declaredIntegerWidthOf, isDeclaredFloat32 } from '../declared-integers.js'
import { sourceNativeOrdinaryResultPropertyKnown, sourceNativeResultPropertyKnown } from '../host-declaration-provenance.js'
import { isAmbientDeclaration } from '../ambient.js'
import { transparentClassAliasDeclarationTarget, transparentConstClassAliasTarget } from '../class-alias.js'
import {
  prepareStructuralRules,
  structuralDisagreementsEnabled,
  type StructuralDisagreement,
  type StructuralFormViolation,
  type StructuralRule
} from './structural-rules.js'
import type { ValueFlowIndex } from './flow/model.js'
import { recurrentRecordFactoryResultsOf, sourceValueSessionOf } from './flow/source-value-session.js'
import { concreteMethodReadOf } from './class-instance-record-statement.js'
import { stockArrayEffectMemberOf, stockArrayPushApplySyntax } from './stock-array-operation.js'
import { callableCompletionSummaryOf } from './flow/callable-completions.js'
import { returnedRecordBindingOf } from './flow/source-record-data.js'
import { sourceExecutionGuardsOf } from './flow/private-initial-condition.js'
import { deferredIntrinsicProtocolLedgerOf } from './deferred-intrinsic-protocols.js'
import {
  dominatingBindingValueOf,
  functionLocalBindingWritesAreComplete,
  localBindingValuesOf,
  mayExposeBinding,
  returnedObjectTestsMemberSnapshotAbsence,
  sequencedBindingValueOf
} from './flow/value-provenance.js'
import { sourcePrefixedPropertyKey, variableInitializationPrecedesRead } from './property-key-domain.js'
import { runtimeParametersOf } from './flow/targets.js'
import { recoveredConditionalMergeTypeOf } from './conditional-merge-type.js'
import { isStrictContext } from './producers/shared.js'
import { sourceAccessorDescriptorOf, type SourceAccessorDescriptor } from './flow/source-accessor-descriptor.js'
import { noSloppyAbsence, withAbsences, type SloppyAbsenceCensus } from './sloppy-absence.js'
import { emptySuppressedWriteArmCensus, type SuppressedWriteArmCensus } from './suppressed-write-arms.js'
import { predicateFalseArmsAt } from './predicate-false-arms.js'
import { recordStorageFamilies, type RecordStorageFamilies } from './record-storage-families.js'
import { emptyRecordStandInArmCensus, type RecordStandInArmCensus } from './record-stand-in-arms.js'
import { emptyAssertedArgumentArmCensus, type AssertedArgumentArmCensus } from './asserted-argument-arms.js'
import { emptySymbolKeyedThisSlotCensus, type SymbolKeyedThisSlotCensus } from './symbol-keyed-this-slots.js'
import type { SourceCallableObject } from './flow/source-callable-own-data.js'
import { emptyRecordLinkFamilyCensus, type RecordLinkFamilyCensus } from './record-link-families.js'
import {
  bivariantSlotArrayAliasTypeOf,
  bivariantSlotBindingTypeOf,
  bivariantSlotElementTypeOf,
  bivariantSlotParameterTypeOf,
  bivariantSlotReadTypeOf
} from './bivariant-slot-parameter.js'
import { emptyDeclaredMemberCensus, type DeclaredMemberCensus } from './structural-declarations.js'
import { createLocalUnionResolver, freshCopyTargetCandidate } from './structural-local-union.js'
import { narrowedUnionReadOf } from './narrowed-union-read.js'
import { createAnyBindingConsumerLayout } from './structural-any-binding-consumer.js'
import { anyCastMemberCallOf } from './any-cast-member-call.js'
import { createMutableMethodResolver } from './structural-mutable-method.js'
import { createMutableFieldResolver, type OrdinaryNamedDataRead } from './structural-mutable-field.js'
import { readsStatedDynamicValue } from './stated-dynamic-value.js'
import { structuralArrayReadAt } from './structural-array-read.js'
import { enclosingArgumentsFunction, implicitArgumentsSlotOf, isArgumentsObjectIdentifier } from './implicit-arguments.js'
import type { ImplicitArgumentsTuple } from './implicit-arguments-tuple.js'
import {
  createStructuralCallResultResolver,
  createStructuralConstructResultResolver,
  createStructuralOwnCallableInvocationResolver,
  isStructuralOwnCallableInvocationCandidate,
  structuralCallCompletionResult,
  structuralCallSignatures,
  type StructuralOwnCallableInvocation
} from './structural-callable.js'
import type { DeclarationId, StructuralTypeId } from '../../identity/ids.js'
import { genericFunctionChoiceMembersOf, genericSourceFunctionDeclarationOf } from './generic-function-choice.js'
import type { StructuralTypeTable } from '../model/structural-type-table.js'
import type {
  PropertyKeyShape,
  SignatureShape,
  StructuralIndexShape,
  StructuralMember,
  StructuralShape,
  TupleElement
} from '../model/structural-types.js'
import { isPrivateNameKey } from '../model/structural-types.js'
import {
  accessorSignatureOf,
  constructorImplementationSignatureOf,
  implementationSignatureOf,
  inheritedConstructSignatureOf,
  modifierOnlyMappedSourceOf,
  optionalMethodSignatureOf,
  declaredValueTypeOf,
  physicalInitializerTypeOf,
  physicalOverloadTypeAt,
  physicalStringObjectTypeAt
} from './structural-declarations.js'
import { createKeyofResolver, type KeyofOutcome } from './keyof.js'
import { constructorInstalledMemberDeclarationsOf, sourceClassCallableMemberPlanOf } from './flow/source-class-data.js'
import { deferredPrototypeBodyOf, isDeferredPrototypeMethod } from './flow/source-prototype-method-identity.js'
import {
  arityAdmittedSignature,
  denseArrayFromCopyAt,
  arrayPredicateNarrowedElementTypeOf,
  functionIntersectionMemberTypeOf,
  impliedPatternTargetOf,
  isGlobalObjectInterface,
  isStandardGlobalValue,
  isGlobalObjectMember,
  isHostMethodPresenceTest,
  isOpenTypeForm,
  isStandardInterfaceType,
  isLibArrayBufferViewType,
  isUnusableEvidence,
  widestOf
} from './derived-expression-type.js'
import { createLeafKeying, literalFor, primitiveFor, symbolKeyDeclarationOf } from './structural-leaves.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { mixedNumberLiteralAdditionTypeOf } from './number-literal-addition.js'
import { intrinsicAccessorGetterChainOf } from './intrinsic-accessor-getter.js'
import { createStructuralParts, selfReferentialCallableShapeOf } from './structural-parts.js'
import { bodyReadsThis, createReceiverResolver } from './structural-receiver.js'
import type { IdentityTable } from './identities.js'
import { createMemberRules, isInheritedConstructorMember, type MemberMode } from './structural-members.js'
import { emptyAbsentGlobalCensus, type AbsentGlobalCensus } from './absent-globals.js'
import { createLayoutTypeResolver } from './structural-layout-type.js'
import { emptyParameterBindingCensus, parameterCensusForCopy, type ParameterBindingCensus } from './parameter-bindings.js'
import { emptyCollectionBindingCensus, type CollectionBindingCensus } from './collection-bindings.js'
import { bagShapeOfType, bagShapeTypeAt, emptyObjectBagCensus, type ObjectBagCensus } from './object-bag-bindings.js'
import { declaredIndexValueOf, indexedAccessMemberTypes } from './structural-indexed-access.js'
import { joinedCallableOf } from './structural-joins.js'
import {
  censusFreshDictionaryStorage,
  computedDictionaryAllocationPlacementOf,
  isNullPrototypeCreate,
  dictionaryArmIndexOf,
  type FreshDictionaryStorageCensus,
  type FreshDictionaryStorageFact
} from './fresh-dictionary-storage.js'
import { creationOrderOf, creationOrderedProperties } from './structural-creation-order.js'
import {
  collectionMemberResultTypeAt,
  contextualArrayConstructTypeAt,
  inferredArrayElementAt,
  inferredArrayResultTypeAt,
  statedCollectionTypeAt,
  inferredCollectionTypeArgumentsAt,
  stringEntryLayoutAt,
  weakSeedLayoutAt,
  readsUnjoinedArrayMember,
  unstatedNeverArray
} from './structural-array-element.js'
import { createDeclaredBodyResolver } from './structural-declared-body.js'
import type { InstantiationCensus } from './instantiation.js'
import { emptyInstantiationCensus } from './instantiation.js'
import { emptySpecializationCensus, type SpecializationCensus } from './specialization.js'
import { createTypeParameterSubstitution, substitutedReceiverMemberOf } from './structural-generics.js'
import { layoutRelevantParameterIndices } from './structural-layout-relevance.js'
import { rootSpecialization, type SpecializationPath } from './identities.js'
import { emptyInterfaceFamilyCensus, type InterfaceFamily, type InterfaceFamilyCensus } from '../interface-families.js'
import { createInstantiatedMembers, type InstantiatedMembers } from './structural-instantiated-member.js'
import {
  createAliasRecurrence,
  isSelfReferentialSignal,
  createViewIndependentRecurrence,
  selfReferentialKeyOf,
  selfReferentialShapeOf,
  selfReferentialSignal,
  type AliasRecurrence
} from './structural-self-reference.js'
import {
  restParameterArrayElementAt,
  restStorageElementAt,
  restParameterCopyImageAt,
  censusRestElementAt,
  impliedPatternArrayElementAt,
  isOverloadOmissibleParameter
} from './parameter-slot.js'
import {
  physicalGeneratorOverloadResultAt,
  physicalInheritedCallableBindingAt,
  physicalInheritedCallableResultAt
} from './physical-overload-result.js'
import { arrayAssignmentPatternSourceExpression, arrayAssignmentTargetOf, objectAssignmentSource } from './assignment-patterns.js'
import { emptyCommonJsModuleRecordCensus, type CommonJsModuleRecordCensus } from './commonjs-module-record.js'

/**
 * Mapping checker types onto canonical structural shapes.
 *
 * The checker's own type objects are not usable as identity: they are per-
 * program, they carry target-irrelevant flags, and `typeToString` prints two
 * unrelated anonymous objects identically. So every type is translated once
 * into a shape whose canonical key decides identity.
 *
 * When a type cannot be named without inventing authority -- a declarationless
 * object whose members cannot be enumerated, a checker construct this layer does
 * not model -- the answer is `unresolved` with a reason. That is a real answer
 * that fails closed downstream, not a gap to paper over with `any`.
 */

/**
 * One copy of a generic class as the deriver sees it: its ordinal, its
 * layout-relevant fillings folded to structural ids, and the constructor
 * anchor typed inside it (the `class-constructor` shape whose `construct`
 * is the copy's own convention).
 */
export interface ClassCopyKey {
  readonly ordinal: number
  readonly typeArguments: readonly StructuralTypeId[]
  readonly constructor: StructuralTypeId
}

export interface StructuralMapper {
  readonly privateSpreadArray: (use: ts.Identifier) => ts.ArrayLiteralExpression | null
  /**
   * The same mapper, resolving type parameters as the named monomorphized copy
   * binds them.
   *
   * A view rather than a parameter on every method: `typeOf` recurses through a
   * dozen shape builders and threading a path through all of them would put the
   * same forwarded argument in every signature. Each view keeps its own
   * recursion anchors, because `T` really is a different shape in each copy and
   * one memo shared between them would hand the second copy the first one's
   * answer. They share the intern table, which is correct -- a shape is a shape
   * whichever copy produced it.
   */
  /**
   * `bindingPath` separates the two questions one path usually answers
   * together: which copy STAMPS the identities this view mints, and which
   * copies BIND the type parameters it substitutes.
   *
   * They are the same path everywhere but one: a call's RESOLVED signature is
   * a hybrid, whose shape belongs to the callee's declaration and whose type
   * arguments the checker substituted from the CALLER's frame. Scoping it
   * wholly to the callee keeps nested declared types out of the caller's
   * copy -- which is why `producers/shared.ts` scopes it at all -- but leaves
   * a caller type parameter the checker substituted in with nothing to bind
   * it, so `outer<T>(op: T) { inner(op) }` published a callee carrier over a
   * naked `T`. Scoping it wholly to the caller binds that parameter and mints
   * a second copy of every declared type inside the callee's own signature.
   * Neither path answers both; this takes each from the one that owns it.
   */
  readonly forSpecialization: (path: SpecializationPath, bindingPath?: SpecializationPath) => StructuralMapper
  /**
   * What THIS copy binds a type parameter to, returned unchanged when it binds
   * nothing (or the candidate is not a parameter at all).
   *
   * Exposed because "did this copy replace this parameter" is a question a
   * producer has to ask before it can tell a constraint-resolved answer from a
   * substituted one -- `producers/shared.ts`'s `boundReceiverTypeParameter`,
   * where the checker resolves a member on `T`'s CONSTRAINT and the copy knows
   * the concrete receiver that overrides it.
   */
  readonly substituteTypeParameter: (candidate: ts.Type) => ts.Type
  readonly typeOf: (type: ts.Type) => StructuralTypeId
  readonly typeAt: (node: ts.Node) => StructuralTypeId
  readonly nativeSidecarPayloadMemberReadCandidateAt?: (read: ts.Identifier) => boolean
  readonly nativeSidecarRelayPropertyTypeAt?: (read: ts.PropertyAccessExpression) => StructuralTypeId | null
  /** A source-keyed closed fresh allocation channel, shared by bindings and native frames. */
  readonly indexedStorageTypeAt: (node: ts.Node) => StructuralTypeId | null
  readonly sizedArrayAllocationTypeAt?: (node: ts.CallExpression) => StructuralTypeId | null
  /** A fresh value inside a stated-`any` binding laid out at its one consumer's type (`structural-any-binding-consumer.ts`). */
  readonly statedAnyBindingLayoutAt: (node: ts.Node) => StructuralTypeId | null
  readonly indexedStorageResultAt: (node: ts.Node) => StructuralTypeId | null
  readonly inferredArrayCallResultAt: (node: ts.Node) => StructuralTypeId | null
  readonly freshReturnedArrayBindingAt: (node: ts.Node) => StructuralTypeId | null
  readonly freshReturnedArrayIndexAt: (node: ts.ElementAccessExpression) => StructuralTypeId | null
  readonly erasedArrayPatternCallResultAt: (node: ts.Node) => { readonly type: StructuralTypeId; readonly element: StructuralTypeId } | null
  readonly typeofCallableChoiceCallResultAt: (node: ts.Node) => StructuralTypeId | null
  readonly freshCopyCallResultAt: (node: ts.Node) => StructuralTypeId | null
  readonly closedRecordCallResultAt: (node: ts.Node) => StructuralTypeId | null
  readonly moduleDataCellForReceiver: (receiver: ts.Expression) => ts.VariableDeclaration | null
  readonly nativeStringCallResultAt: (node: ts.Node) => StructuralTypeId | null
  readonly jsonStringifyMayHaveNoJsonFormAt: (node: ts.CallExpression) => boolean
  readonly mutableMethodStorageTypeAt: (node: ts.MethodDeclaration) => StructuralTypeId | null
  readonly mutableMethodReadTypeAt: (node: ts.Node) => StructuralTypeId | null
  readonly mutableFieldStorageTypeOf: (symbol: ts.Symbol, stated: StructuralTypeId) => StructuralTypeId | null
  readonly mutableFieldReadTypeAt: (node: ts.Node) => StructuralTypeId | null
  readonly mutableConstructedReceiverAt?: (node: ts.Expression, storage: StructuralTypeId, indexed: boolean) => StructuralTypeId | null
  readonly propertySnapshotTypeAt: (node: ts.PropertyAccessExpression) => StructuralTypeId | null
  readonly ordinaryNamedDataReadAt?: (node: ts.PropertyAccessExpression) => OrdinaryNamedDataRead | null
  readonly ordinaryNamedDataWriteAt?: (node: ts.PropertyAccessExpression) => StructuralTypeId | null
  readonly bindingReadNarrowingAt: (read: ts.Identifier) => StructuralTypeId | null
  /**
   * What a `Function.prototype.bind` call produces -- the bound callable,
   * receiver-less -- or `null` for any other node. One answer for the two
   * places that state a call's result: `typeAt` on the call and the
   * invocation producer's selected return type (`producers/invocations.ts`),
   * which the producer fails closed on when they disagree.
   */
  readonly boundCallResultAt: (node: ts.Node) => StructuralTypeId | null
  readonly finiteAppliedBindReceiverAt: (node: ts.CallExpression) => StructuralTypeId | null
  /** The result of every native constructor alternative, shared with the invocation's selected return. */
  readonly constructResultAt: (node: ts.Node) => StructuralTypeId | null
  readonly ordinaryOwnCallableInvocationAt: (node: ts.Node) => StructuralOwnCallableInvocation | null
  /** The carrier of the value a declaration binds, which for a class is its constructor object rather than its instances. */
  readonly valueTypeAt: (node: ts.Declaration) => StructuralTypeId
  /**
   * The INSTANCE side of a class node. A class declaration's node type already
   * is its instance type, but a class EXPRESSION is an expression, and the
   * checker types it as its value -- the constructor -- so `typeAt` on
   * `let C = class { y = 4 }` names the constructor object where an instance
   * receiver was meant. Answered from the constructor type's own construct
   * signature, which is the same instance type the class's methods receive
   * (`structural-receiver.ts`'s anonymous-expression branch).
   */
  readonly instanceTypeAt: (node: ts.ClassLikeDeclaration) => StructuralTypeId
  /**
   * The signature of a member read off an evolving array, over the element
   * the census proved rather than the `any`/`never` the checker still holds
   * at the read -- see `evolvingArrayMemberTypeAt` in this file. Exposed so
   * the invocation producer's `resolvedCalleeSignatureType` can prefer it
   * over the checker's resolved signature, which is instantiated from the
   * same stale receiver type and would otherwise re-box every argument.
   */
  readonly evolvingArrayMemberTypeAt: (node: ts.Node) => StructuralTypeId | null
  /**
   * `Object.getOwnPropertyDescriptor(receiver, key)`'s result, minted from the
   * receiver's own structural shape -- see this file's own
   * `objectDescriptorReturnTypeAt` for why `typeAt` already answers a bare
   * CallExpression this way, and why this is exposed the same way
   * `evolvingArrayMemberTypeAt` is: `producers/shared.ts`'s own
   * `objectDescriptorReturnTypeAt` (the invocation producer's own result
   * override, so `mintResult` and `context.types.typeAt` publish the
   * identical answer `validateInvocationResult` requires) delegates here
   * rather than re-deriving the same decision a second way.
   */
  readonly objectDescriptorReturnTypeAt: (node: ts.Node) => StructuralTypeId | null
  readonly returnsArrayLiteralAt: (call: ts.CallExpression) => boolean
  readonly assignedArrayAt: (call: ts.CallExpression) => StructuralTypeId | null
  /**
   * The shape of one call's own resolved signature -- the convention that
   * specific call actually invokes, with every one of the callee's own type
   * parameters already substituted by the checker's own argument inference.
   *
   * This exists because a generic method's *property* type and the *call*
   * made through it are two different questions: `arr.map`'s property type
   * carries `map`'s own unbound `<U>`, since nothing at that position has
   * committed to a value for it, but `checker.getResolvedSignature` on the
   * `CallExpression` invoking it has already committed -- that is what
   * resolving a call site over an overload set and inferring its type
   * arguments both mean. Building the shape from the resolved signature
   * instead of the property is exact for this one call, not an approximation:
   * the language itself performed this exact substitution to type-check the
   * call, and this reads that answer back rather than redoing the inference.
   */
  readonly resolvedSignatureTypeOf: (signature: ts.Signature, kind: 'call' | 'construct', resultOverride?: ts.Type) => StructuralTypeId
  /**
   * The raw `ts.Type` `typeAt` resolves a node to, one step before interning.
   * `producers/invocations.ts`'s `buildSelectedSignature` is the one caller:
   * a call's `SelectedSignature.returnType` and that SAME call's own
   * published result (`resultType`, via `context.types.typeAt(node)`) are
   * two computations of one fact, and `validateInvocationResult` refuses the
   * program when they disagree. `buildSelectedSignature` already tries the
   * checker's own answer and `context.returns` (the DECLARATION's own
   * return-statement census) first; once both are unusable evidence -- a
   * generic default collapsing the checker's answer to `any`, and no
   * function body for `context.returns` to read at all (a handler type that
   * resolves to an abstract call-signature member, not a declaration with
   * `return`s)
   * -- only this node-level, CALL-SITE census may still have a real answer,
   * and building a signature shape needs a raw `ts.Type` override, not
   * `typeAt`'s interned id. This is that same resolution
   * (`absentSubstitutedTypeAt`) exposed, so the two sides can never derive a
   * different answer for one node.
   */
  readonly rawTypeAt: (node: ts.Node) => ts.Type
  /** The census's pre-default read type of an array-pattern element, when it bound one -- see `ParameterBindingCensus.patternReadTypeAt`. */
  readonly patternReadTypeAt: (element: ts.BindingElement) => ts.Type | null
  readonly dictionaryAssignmentReadAt: (node: ts.Node) => ts.Type | undefined
  /**
   * Every node for which two of `structuralRules` both had an answer.
   *
   * Empty unless `GEA_STRUCTURAL_DISAGREEMENT` is set, and that is not a
   * convenience: collecting it asks rules the chain would have stopped before,
   * which INTERNS structural ids the compilation never needed and renumbers
   * every `gea_record_type_N` after them. So a run that publishes this list is
   * a run whose emitted C++ nobody may compare, so nothing on the normal path
   * publishes it.
   *
   * Shared by every specialization view, because a disagreement is a property
   * of the rule set, not of the copy that happened to ask.
   */
  readonly structuralDisagreements: readonly StructuralDisagreement[]
  /**
   * Rules caught answering for a form their `forms` does not claim.
   *
   * Empty unless `GEA_STRUCTURAL_FORM_AUDIT` is set, and non-empty is a defect
   * in the rule set itself, not in the program being compiled: a rule whose
   * declared domain is wrong is silently never asked for a whole syntactic
   * form. See `structuralFormAuditEnabled`.
   */
  readonly structuralFormViolations: readonly StructuralFormViolation[]
  /**
   * The copies of every generic class whose copies can differ in layout,
   * keyed by the class's root declaration id: each copy's ordinal with its
   * layout-relevant fillings folded to structural ids -- exactly the tail of
   * the class's constructor anchor key inside that copy. Read after typing
   * by the deriver (`physicalClassDeclarationOf`), which groups them by the
   * REPRESENTATION of those fillings and names each group by its lowest
   * ordinal. Empty for a class every one of whose copies agrees on its
   * relevant fillings; see `SpecializationCensus.copiesMayDifferInLayout`.
   */
  readonly classCopies: () => ReadonlyMap<DeclarationId, readonly ClassCopyKey[]>
}

/**
 * The TYPE PARAMETER a reference actually holds, where the checker answered
 * with its base constraint instead.
 *
 * `getTypeAtLocation` on a reference to a `T`-typed binding does not answer
 * `T`. TypeScript computes an APPARENT type for the reference so member
 * lookups and narrowing have a concrete shape to work against, and for an
 * unnarrowed generic that apparent type is the parameter's base constraint --
 * `object` inside a `json = <T extends JSONValue | {} | InvalidJSONValue>
 * (object: T) => ... JSON.stringify(object)` reads back as the whole
 * constraint union.
 *
 * That is an ERASURE of the monomorphization, and it disagrees with the cell:
 * the parameter's own declaration is typed `T`, which this copy substitutes to
 * what the call bound, so the binding held `{ hello: string }` while every
 * read of it published the constraint. A `binding-read-conversion` from a
 * record to a ten-armed union is not a conversion any backend should install
 * -- the two carriers describe one value, and only one of them is the value's
 * type.
 *
 * Answered only when the checker's type IS the constraint, object-identical.
 * A reference the flow analysis genuinely narrowed (`typeof object ===
 * 'string'`) reaches a different type, and that narrowing is real.
 */
const constraintErasedParameterAt = (checker: ts.TypeChecker, node: ts.Node): ts.Type | null => {
  if (!ts.isIdentifier(node)) return null
  const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration
  if (!declaration) return null
  if (!ts.isParameter(declaration) && !ts.isVariableDeclaration(declaration)) return null
  if (declaration.name === node) return null
  const declared = checker.getTypeAtLocation(declaration)
  if ((declared.flags & ts.TypeFlags.TypeParameter) === 0) return null
  return checker.getBaseConstraintOfType(declared) === checker.getTypeAtLocation(node) ? declared : null
}

/** The standard keyed collections a class can extend natively; their instances are the runtime's own collection objects. */
const nativeCollectionNames: ReadonlySet<string> = new Set(['Map', 'Set', 'WeakMap', 'WeakSet'])
/** The intrinsic `Promise`: a class extending it is a promise whose own fields ride beside the native state. */
const nativePromiseNames: ReadonlySet<string> = new Set(['Promise'])
const nativeErrorNames: ReadonlySet<string> = new Set([
  'Error',
  'EvalError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'TypeError',
  'URIError'
])

export const createStructuralMapper = (
  checker: ts.TypeChecker,
  identities: IdentityTable,
  table: StructuralTypeTable,
  instantiations: InstantiationCensus = emptyInstantiationCensus,
  specializations: SpecializationCensus = emptySpecializationCensus,
  parameters: ParameterBindingCensus = emptyParameterBindingCensus,
  absent: AbsentGlobalCensus = emptyAbsentGlobalCensus,
  collections: CollectionBindingCensus = emptyCollectionBindingCensus,
  bags: ObjectBagCensus = emptyObjectBagCensus,
  flow?: ValueFlowIndex,
  families: InterfaceFamilyCensus = emptyInterfaceFamilyCensus,
  moduleRecords: CommonJsModuleRecordCensus = emptyCommonJsModuleRecordCensus,
  declaredMembers: DeclaredMemberCensus = emptyDeclaredMemberCensus,
  isIntrinsicDescriptorCall: (call: ts.CallExpression) => boolean = () => false,
  standIns: RecordStandInArmCensus = emptyRecordStandInArmCensus,
  linkFamilies: RecordLinkFamilyCensus = emptyRecordLinkFamilyCensus,
  sloppyAbsence: SloppyAbsenceCensus = noSloppyAbsence,
  suppressedWrites: SuppressedWriteArmCensus = emptySuppressedWriteArmCensus,
  assertedArguments: AssertedArgumentArmCensus = emptyAssertedArgumentArmCensus,
  symbolSlots: SymbolKeyedThisSlotCensus = emptySymbolKeyedThisSlotCensus,
  ordinaryOwnCallableSourceAt?: (call: ts.CallExpression) => SourceCallableObject | null,
  accessorDescriptorAt?: (call: ts.CallExpression) => SourceAccessorDescriptor | null,
  nativeSourceLayoutTypeAt?: (node: ts.Node) => ts.Type | null,
  computedReadLayoutTypeAt?: (node: ts.ElementAccessExpression) => ts.Type | null,
  sourceProof?: <T>(work: () => T | null) => T | null,
  nativePropertyInitializerAt?: (node: ts.Expression, read: (node: ts.Node) => StructuralTypeId) => StructuralTypeId | null,
  brandedSequence?: (type: ts.IntersectionType) => ts.Type | undefined
): StructuralMapper => {
  const records = recordStorageFamilies(checker, flow, parameters)
  const computedDictionaryPlacement = computedDictionaryAllocationPlacementOf(checker, flow)
  const storageTypeOf = Object.assign((type: ts.Type) => computedDictionaryPlacement(type) ?? records(type), records)
  const freshDictionaries = censusFreshDictionaryStorage(checker, flow, parameters)
  // One disagreement list for the WHOLE mapper, for the same reason the caches
  // below are shared: two rules answering for one node is a fact about the rule
  // set, and a per-view list would report it once per copy that asked.
  const disagreements: StructuralDisagreement[] = []
  // One recurrence stack for the WHOLE mapper: the unfolding it folds crosses specialization views.
  const aliasRecurrence = createAliasRecurrence<StructuralTypeId>(checker)
  // One table cache for the WHOLE mapper, for the same reason: a copy's member
  // types are a property of the copy, and every view that passes through it
  // asks the same question.
  const instantiatedMembersFor = createInstantiatedMembers(checker, specializations)
  // And one recurrence key for every view-independent cycle, for the same reason.
  const viewIndependentKeyOf = createViewIndependentRecurrence(checker, (type) => linkFamilies.storageOf(type))
  // The ids those cycles settled on, for every view: a view that enters the
  // same cycle at another member (`State` where the first entered at
  // `State[]`) closes it through these instead of interning a second copy.
  const sharedCompleted = new Map<ts.Type, StructuralTypeId>()
  // Every generic class's copies, for every view: a class's copies are the
  // program's, not a view's, and their fillings are closed types, so both
  // answers are the same from every view. `classCopyKeys` is what
  // `classCopies` publishes to the deriver.
  const classCopyKeys = new Map<DeclarationId, Map<number, ClassCopyKey>>()
  // One layout-type resolver per copy, not per view. Its answers read the
  // checker, the copy's parameter census and the absent-global census, and
  // views that differ only in what they bind share all three -- yet each built
  // its own, so every node's layout type was resolved once per view: 909
  // views on a large program, each memo holding its own answers.
  const layoutResolvers = new Map<string, (node: ts.Node) => ts.Type>()
  const layoutTypeAtFor = (path: SpecializationPath, copyParameters: ParameterBindingCensus): ((node: ts.Node) => ts.Type) => {
    const key = identities.copyKeyOf(path)
    let resolver = layoutResolvers.get(key)
    if (!resolver)
      layoutResolvers.set(
        key,
        (resolver = createLayoutTypeResolver(checker, copyParameters, absent, nativeSourceLayoutTypeAt, computedReadLayoutTypeAt))
      )
    return resolver
  }
  const views = new Map<string, StructuralMapper>()
  const mapperFor = (path: SpecializationPath, bindingPath: SpecializationPath = path): StructuralMapper => {
    // Keyed by the copy, owner included, never by the ordinals alone: `copyKeyOf` (identities.ts) says why.
    // Both paths are in the key: two views differing only in what they BIND
    // are two different answers, and sharing one memo hands the second
    // whichever the first settled.
    const key = `${identities.copyKeyOf(path)}|${identities.copyKeyOf(bindingPath)}`
    const cached = views.get(key)
    if (cached) return cached
    const built = buildMapper(
      checker,
      identities.forSpecialization(path),
      table,
      instantiations,
      specializations,
      path,
      bindingPath,
      mapperFor,
      parameters,
      absent,
      collections,
      bags,
      flow,
      storageTypeOf,
      freshDictionaries,
      families,
      moduleRecords,
      declaredMembers,
      isIntrinsicDescriptorCall,
      standIns,
      linkFamilies,
      aliasRecurrence,
      instantiatedMembersFor(bindingPath),
      viewIndependentKeyOf,
      sharedCompleted,
      classCopyKeys,
      disagreements,
      sloppyAbsence,
      suppressedWrites,
      assertedArguments,
      symbolSlots,
      ordinaryOwnCallableSourceAt,
      accessorDescriptorAt,
      nativeSourceLayoutTypeAt,
      layoutTypeAtFor,
      sourceProof,
      nativePropertyInitializerAt,
      brandedSequence
    )
    views.set(key, built)
    return built
  }
  return mapperFor(rootSpecialization)
}

// Constant name lists the borrowed-prototype read consults (see
// `prototypeObjectTypeAt`), kept once rather than rebuilt by every view.
const borrowedPrototypeMethodNames: ReadonlySet<string> = new Set(['call', 'apply', 'bind'])
// The ambient constructors whose `.prototype` methods, read as values, carry
// an invoke that brand-checks a boxed receiver and dispatches to the
// instance's own member (`hostPrototypeMethodValueText`, targets/cpp). A
// constructor is added here only together with that dispatch: without it a
// borrow through the prototype's method would compile to a callable that
// throws for every receiver, which is a wrong answer where the instance
// path at least refuses.
const receiverDispatchingPrototypes: ReadonlySet<string> = new Set(['Date'])
const sourceSelectedParameterWatch = process.env.GEA_DEBUG_SOURCE_SELECTED_PARAMETER
const sourceSelectedParameterReports = new WeakMap<ts.Node, Set<string>>()
const traceSourceSelectedParameter = (parameter: ts.ParameterDeclaration, node: ts.Node, stage: string, detail = ''): void => {
  const body = parameter.parent
  if (
    !sourceSelectedParameterWatch ||
    !body ||
    !ts.isFunctionDeclaration(body) ||
    body.name?.text !== sourceSelectedParameterWatch ||
    (node.flags & ts.NodeFlags.Synthesized) !== 0
  )
    return
  let reports = sourceSelectedParameterReports.get(node)
  if (!reports) sourceSelectedParameterReports.set(node, (reports = new Set()))
  const message = `${stage} ${detail}`
  if (reports.has(message)) return
  reports.add(message)
  const file = node.getSourceFile()
  const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  console.error(`[SOURCE-SELECTED-PARAMETER] ${file.fileName}:${line} ${body.name.text} ${parameter.name.getText()} ${message}`)
}
/**
 * Prototype members whose `[[Call]]` is GENERIC over the receiver -- ECMA-262
 * 21.4.4.37 `Date.prototype.toJSON` runs ToPrimitive(this, number) and then
 * invokes `toISOString` on whatever it was given, never a brand check -- so
 * the boxed-receiver stub (`hostPrototypeMethodValueText`), whose invoke IS
 * a brand check, would render a borrow of it as a TypeError the language does
 * not throw. Such a borrow keeps the instance path's compile-time refusal
 * until the target states the generic form (ToPrimitive over a boxed value is
 * a runtime capability it does not carry yet); the VALUE read still renders,
 * so `name`/`length`/descriptor reflection over the member is untouched.
 */
const receiverGenericPrototypeMembers: ReadonlySet<string> = new Set(['toJSON'])
/**
 * The names each file declares with a spreading object literal -- a fact of
 * the file's syntax alone, so one answer per file serves every view; each of
 * the 907 views on a 48K-line app used to walk and hold its own.
 */
const spreadLiteralCellNames = new WeakMap<ts.SourceFile, ReadonlySet<string>>()
/** The nominal identity of a declared type, before its arguments or body are known. */
interface DeclaredAnchor {
  readonly kind: 'declared' | 'class-constructor' | 'class-instance'
  readonly declaration: DeclarationId
  readonly declarationNode: ts.Node
}

/**
 * What a structural view is built from: the censuses every view shares and the
 * one specialization path it describes.
 *
 * A base class, not constructor parameter properties, because `StructuralView`'s
 * field initializers read these and a subclass's initializers run after the
 * base constructor has assigned them.
 */
class StructuralViewInputs {
  constructor(
    readonly checker: ts.TypeChecker,
    readonly identities: IdentityTable,
    readonly table: StructuralTypeTable,
    readonly instantiations: InstantiationCensus,
    readonly specializations: SpecializationCensus,
    readonly path: SpecializationPath,
    readonly bindingPath: SpecializationPath,
    readonly mapperFor: (path: SpecializationPath, bindingPath?: SpecializationPath) => StructuralMapper,
    readonly programParameters: ParameterBindingCensus,
    readonly absent: AbsentGlobalCensus,
    readonly collections: CollectionBindingCensus,
    readonly bags: ObjectBagCensus,
    readonly flow: ValueFlowIndex | undefined,
    readonly storageTypeOf: RecordStorageFamilies,
    readonly freshDictionaries: FreshDictionaryStorageCensus,
    readonly families: InterfaceFamilyCensus,
    readonly moduleRecords: CommonJsModuleRecordCensus,
    readonly declaredMembers: DeclaredMemberCensus,
    readonly isIntrinsicDescriptorCall: (call: ts.CallExpression) => boolean,
    readonly standIns: RecordStandInArmCensus,
    readonly linkFamilies: RecordLinkFamilyCensus,
    readonly aliasRecurrence: AliasRecurrence<StructuralTypeId>,
    readonly instantiatedMembers: InstantiatedMembers,
    readonly viewIndependentKeyOf: (type: ts.Type) => string | null,
    readonly sharedCompleted: Map<ts.Type, StructuralTypeId>,
    readonly classCopyKeys: Map<DeclarationId, Map<number, ClassCopyKey>>,
    readonly disagreements: StructuralDisagreement[],
    readonly sloppyAbsence: SloppyAbsenceCensus,
    readonly suppressedWrites: SuppressedWriteArmCensus,
    readonly assertedArguments: AssertedArgumentArmCensus,
    readonly symbolSlots: SymbolKeyedThisSlotCensus,
    readonly ordinaryOwnCallableSourceAt: ((call: ts.CallExpression) => SourceCallableObject | null) | undefined,
    readonly accessorDescriptorAt: ((call: ts.CallExpression) => SourceAccessorDescriptor | null) | undefined,
    readonly nativeSourceLayoutTypeAt: ((node: ts.Node) => ts.Type | null) | undefined,
    readonly layoutTypeAtFor: (path: SpecializationPath, parameters: ParameterBindingCensus) => (node: ts.Node) => ts.Type,
    readonly sourceProof: (<T>(work: () => T | null) => T | null) | undefined,
    readonly nativePropertyInitializerAt:
      ((node: ts.Expression, read: (node: ts.Node) => StructuralTypeId) => StructuralTypeId | null) | undefined,
    readonly brandedSequence?: (type: ts.IntersectionType) => ts.Type | undefined
  ) {}
}

const inferredConstBinding = (binding: ts.Node): binding is ts.VariableDeclaration =>
  ts.isVariableDeclaration(binding) &&
  ts.isIdentifier(binding.name) &&
  !binding.type &&
  (ts.getCombinedNodeFlags(binding) & ts.NodeFlags.Const) !== 0 &&
  !ts.getJSDocType(binding)

const specializedDataReceiverAt = (view: StructuralView, access: ts.PropertyAccessExpression): ts.Type | null => {
  if (
    !view.bindingPath.length ||
    ts.isPropertyAccessChain(access) ||
    !ts.isIdentifier(access.expression) ||
    !(
      (ts.isPropertyAccessExpression(access.parent) && access.parent.expression === access) ||
      (inferredConstBinding(access.parent) && access.parent.initializer === access)
    )
  )
    return null
  const concrete = substitutedReceiverMemberOf(view.checker, view.substituteTypeParameter, access)
  if (!concrete || concrete.receiver.isUnionOrIntersection() || (concrete.member.flags & ts.SymbolFlags.Optional) !== 0) return null
  const declaration = concrete.member.valueDeclaration
  if (
    !declaration ||
    !(
      ts.isPropertyDeclaration(declaration) ||
      ts.isPropertyAssignment(declaration) ||
      ts.isShorthandPropertyAssignment(declaration) ||
      ts.isPropertySignature(declaration)
    )
  )
    return null
  const value = concrete.type
  const origin = value.getSymbol()
  if (
    !origin ||
    value.isUnionOrIntersection() ||
    (!(origin.flags & ts.SymbolFlags.Class) && !origin.declarations?.every((d) => d.getSourceFile().hasNoDefaultLib))
  )
    return null
  const stated = view.checker.getTypeAtLocation(access)
  if (
    stated === value ||
    !(stated.flags & ts.TypeFlags.Object) ||
    ((stated.getSymbol()?.flags ?? 0) & ts.SymbolFlags.Class) !== 0 ||
    stated.getCallSignatures().length ||
    !view.checker.isTypeAssignableTo(value, stated)
  )
    return null
  return value
}

/**
 * An IteratorResult literal is evaluated before done selects its arm.
 * The last call may index past the end even when every yield is a T.
 * Keep that read's undefined until the existing done-discriminated
 * conversion chooses between IteratorYieldResult and IteratorReturnResult.
 */
const iteratorResultReads = (
  checker: ts.TypeChecker,
  literal: ts.ObjectLiteralExpression
): readonly ts.ElementAccessExpression[] | null => {
  if (!ts.isReturnStatement(literal.parent) || literal.properties.length !== 2) return null
  const property = literal.properties.find((p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'value')
  if (!property || !ts.isPropertyAssignment(property)) return null
  const value = property.initializer
  const inputs: readonly ts.Expression[] = ts.isArrayLiteralExpression(value) ? value.elements : [value]
  const reads = inputs
    .filter(ts.isElementAccessExpression)
    .filter((read) => checker.isArrayType(checker.getTypeAtLocation(read.expression)))
  if (
    !reads.length ||
    (ts.isArrayLiteralExpression(value) && (!checker.isTupleType(checker.getTypeAtLocation(value)) || inputs.some(ts.isSpreadElement)))
  )
    return null
  const contextual = checker.getContextualType(literal)
  if (
    !contextual?.isUnion() ||
    contextual.types.length !== 2 ||
    !contextual.types.some((arm) => isStandardInterfaceType(checker, literal, 'IteratorYieldResult', arm)) ||
    !contextual.types.some((arm) => isStandardInterfaceType(checker, literal, 'IteratorReturnResult', arm))
  )
    return null
  const payload = checker.getContextualType(value)
  if (!payload || !checker.isTypeAssignableTo(checker.getUndefinedType(), payload)) return null
  return reads
}

const structuralRules: readonly StructuralRule<StructuralView>[] = [
  {
    name: 'indexed-iterator-result',
    forms: [ts.SyntaxKind.ElementAccessExpression, ts.SyntaxKind.ObjectLiteralExpression, ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      if (ts.isObjectLiteralExpression(node)) return iteratorResultReads(this.checker, node) ? this.spreadLiteralShapeOf(node) : null
      if (!ts.isElementAccessExpression(node) && !ts.isArrayLiteralExpression(node)) return null
      const value = ts.isArrayLiteralExpression(node.parent) ? node.parent : node
      const property = value.parent
      if (!ts.isPropertyAssignment(property) || property.initializer !== value || !ts.isObjectLiteralExpression(property.parent))
        return null
      const reads = iteratorResultReads(this.checker, property.parent)
      if (!reads) return null
      if (ts.isElementAccessExpression(node))
        return reads.includes(node)
          ? this.typeOf(this.checker.getNullableType(this.checker.getTypeAtLocation(node), ts.TypeFlags.Undefined))
          : null
      if (value !== node) return null
      const tuple = this.closedShapeAt(this.typeOf(this.checker.getTypeAtLocation(node)))
      if (tuple?.kind !== 'tuple' || tuple.elements.length !== node.elements.length) return null
      return this.table.intern({
        ...tuple,
        elements: tuple.elements.map((slot, index) => {
          const element = node.elements[index]!
          return ts.isElementAccessExpression(element) && reads.includes(element) ? { ...slot, type: this.typeAt(element) } : slot
        })
      })
    }
  },
  {
    name: 'module-data-cell-storage',
    forms: [ts.SyntaxKind.Identifier, ts.SyntaxKind.VariableDeclaration],
    resolve(node) {
      return (
        this.capturedPrimitiveCellAt(node) ??
        (ts.isIdentifier(node) ? this.capturedRecordReturnReadAt(node) : null) ??
        this.moduleDataCellStorageAt(node)
      )
    }
  },
  {
    name: 'selected-native-binding',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      return ts.isIdentifier(node) ? this.selectedNativeBindingTypeAt(node) : null
    }
  },
  {
    name: 'stated-any-binding-at-consumer-layout',
    forms: [
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.ArrayLiteralExpression,
      ts.SyntaxKind.ObjectLiteralExpression,
      ts.SyntaxKind.CallExpression
    ],
    resolve(node) {
      return this.anyBindingConsumerLayoutAt(node)
    }
  },
  {
    name: 'mutable-field-storage',
    forms: [ts.SyntaxKind.PropertyAccessExpression, ts.SyntaxKind.ElementAccessExpression],
    resolve(node) {
      return this.mutableFieldReadTypeAt(node)
    }
  },
  {
    // A concrete Map or class member used through a structural constraint
    // still has its own native operations. A copied method and the Get of
    // its receiver must consult the same instantiated member.
    name: 'specialized-data-receiver',
    forms: [ts.SyntaxKind.PropertyAccessExpression, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      if (!this.bindingPath.length) return null
      const local = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? this.flow?.targetOf(node)?.declaration : null
      if (local && !inferredConstBinding(local)) return null
      const access = local ? local.initializer : node
      if (!access || !ts.isPropertyAccessExpression(access)) return null
      const value = specializedDataReceiverAt(this, access)
      if (!value) return null
      const image = this.typeOf(value)
      if (local) {
        const held = this.typeAt(access)
        if (held !== image) {
          // A required constructor field can have an undefined arm in its
          // backing storage, before the constructor writes it. Keep the
          // full storage on Get and let the local's normal selection check
          // the required payload. A different payload still rules this out.
          const storage = this.table.isOpen(held) ? null : this.table.get(held).shape
          if (
            storage?.kind !== 'union' ||
            storage.members.length !== 2 ||
            !storage.members.includes(image) ||
            !storage.members.includes(this.typeOf(this.checker.getUndefinedType()))
          )
            return null
        }
      }
      return image
    }
  },
  {
    name: 'closed-fresh-indexed-storage',
    forms: [
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.Parameter,
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.ObjectLiteralExpression,
      ts.SyntaxKind.CallExpression,
      ts.SyntaxKind.AsExpression,
      ts.SyntaxKind.TypeAssertionExpression,
      ts.SyntaxKind.ConditionalExpression,
      ts.SyntaxKind.BinaryExpression,
      ts.SyntaxKind.PropertyAccessExpression,
      ts.SyntaxKind.ElementAccessExpression
    ],
    resolve(node) {
      return this.indexedStorageTypeAt(node)
    }
  },
  {
    // A read the checker narrowed to a bare class that may hold a record
    // spread from it -- see `record-stand-in-arms.ts`.
    name: 'record-stand-in-read',
    forms: [
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.AsExpression,
      ts.SyntaxKind.TypeAssertionExpression,
      ts.SyntaxKind.SatisfiesExpression,
      ts.SyntaxKind.NonNullExpression,
      ts.SyntaxKind.ConditionalExpression,
      ts.SyntaxKind.BinaryExpression
    ],
    resolve(node) {
      const arms = this.standIns.armsAt(node)
      if (arms === null) return null
      const [standIn, ...records] = arms
      const recordIds = this.standInArmIdsOf(records)
      return standIn === undefined || recordIds === null
        ? null
        : this.table.intern({ kind: 'union', members: [this.typeOf(standIn), ...recordIds] })
    }
  },
  {
    // `(this as any).buildAllMatchers()` into a stated slot: see `any-cast-member-call.ts`.
    name: 'any-cast-member-call',
    forms: [ts.SyntaxKind.PropertyAccessExpression, ts.SyntaxKind.CallExpression],
    resolve(node) {
      const found = anyCastMemberCallOf(this.checker, node)
      if (found === null) return null
      const result = this.typeOf(found.stated)
      if (ts.isCallExpression(node)) return result
      const callable = this.table.intern({
        kind: 'signature',
        call: [{ parameters: [], minimumArity: 0, thisParameter: this.typeAt(found.receiver), result }],
        construct: []
      })
      return this.table.intern({ kind: 'union', members: [callable, this.typeOf(this.checker.getUndefinedType())] })
    }
  },
  {
    // `buf.equals && buf.equals(x)`: see `isHostMethodPresenceTest`.
    name: 'host-method-presence-test',
    forms: [ts.SyntaxKind.PropertyAccessExpression],
    resolve(node) {
      return ts.isPropertyAccessExpression(node) &&
        isHostMethodPresenceTest(this.checker, node, this.absentSubstitutedTypeAt(node.expression))
        ? this.typeOf(this.checker.getBooleanType())
        : null
    }
  },
  {
    name: 'overload-omissible-parameter',
    forms: [ts.SyntaxKind.Parameter, ts.SyntaxKind.Identifier],
    resolve(node) {
      return this.overloadOmissibleParameterAt(node)
    }
  },
  {
    name: 'any-read-narrowed-to-open-view',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      return this.anyReadNarrowedToOpenViewAt(node)
    }
  },
  {
    name: 'instanceof-map-arm',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      const arm = this.instanceofMapArmAt(node)
      return arm === null ? null : this.typeOf(arm)
    }
  },
  {
    name: 'mutable-method-storage',
    forms: [ts.SyntaxKind.PropertyAccessExpression, ts.SyntaxKind.ElementAccessExpression],
    resolve(node) {
      return this.mutableMethods.readTypeAt(node)
    }
  },
  {
    name: 'original-exports-slots',
    forms: [ts.SyntaxKind.Identifier, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.CallExpression],
    resolve(node) {
      const slots = this.moduleRecords.originalExportSlotsAt(node)
      if (slots === null) return null
      return this.table.intern({
        kind: 'object',
        members: [...slots].map(([key, writes]) => {
          const members = [...new Set(writes.map((write) => this.typeAt(write)))]
          return {
            key: { kind: 'string', value: key },
            type: members.length === 1 ? members[0]! : this.table.intern({ kind: 'union', members }),
            optional: false,
            readonly: false,
            accessor: null
          }
        }),
        index: [],
        membersDropped: false
      })
    }
  },
  {
    // A CommonJS wrapper's `module` is not the ambient `{ exports: any }`
    // silhouette when the source proves one exact native export. Keep the
    // record local to that source module and map the same
    // expression at `module.exports` and a resolved `require` so a binding
    // cannot store a function while its read asks for a dynamic record.
    name: 'module-exports-record',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      const moduleExport = this.moduleRecords.moduleExportExpressionAt(node)
      if (moduleExport) {
        return this.table.intern({
          kind: 'object',
          members: [
            {
              key: { kind: 'string', value: 'exports' },
              type: this.typeAt(moduleExport),
              optional: false,
              readonly: false,
              accessor: null
            }
          ],
          index: [],
          membersDropped: false
        })
      }
      return null
    }
  },
  {
    name: 'exported-expression',
    // The erasure wrappers are in the domain because `unwrapExpression` peels
    // them before testing for an `exports` access, so the node ASKED about can
    // be the wrapper rather than the access underneath it.
    forms: [
      ts.SyntaxKind.PropertyAccessExpression,
      ts.SyntaxKind.ElementAccessExpression,
      ts.SyntaxKind.ParenthesizedExpression,
      ts.SyntaxKind.AsExpression,
      ts.SyntaxKind.TypeAssertionExpression,
      ts.SyntaxKind.NonNullExpression,
      ts.SyntaxKind.SatisfiesExpression,
      ts.SyntaxKind.PartiallyEmittedExpression,
      ts.SyntaxKind.CallExpression
    ],
    resolve(node) {
      const exported = this.moduleRecords.exportExpressionAt(node) ?? this.moduleRecords.requiredExportExpressionAt(node)
      if (exported) return this.typeAt(exported)
      return null
    }
  },
  {
    // A type assertion erases without converting the literal. Keep a
    // disjoint primitive in its actual carrier through immutable aliases.
    name: 'asserted-primitive-literal',
    forms: [ts.SyntaxKind.AsExpression, ts.SyntaxKind.TypeAssertionExpression, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const declaration = ts.isIdentifier(node) ? this.flow?.targetOf(node)?.declaration : node
      if (!declaration) return null
      const value = ts.isVariableDeclaration(declaration) ? declaration.initializer : declaration
      if (!value || !(ts.isAsExpression(value) || ts.isTypeAssertionExpression(value))) return null
      if (
        ts.isVariableDeclaration(declaration) &&
        (declaration.type || !ts.isIdentifier(declaration.name) || !(ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const))
      )
        return null
      const literal = unwrapErasedExpression(value.expression)
      const kind = ts.isStringLiteralLike(literal)
        ? ts.TypeFlags.StringLike
        : ts.isNumericLiteral(literal)
          ? ts.TypeFlags.NumberLike
          : literal.kind === ts.SyntaxKind.TrueKeyword || literal.kind === ts.SyntaxKind.FalseKeyword
            ? ts.TypeFlags.BooleanLike
            : 0
      if (!kind) return null
      const flags = this.checker.getTypeAtLocation(value).flags
      return flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike) && !(flags & kind)
        ? this.typeOf(this.checker.getTypeAtLocation(literal))
        : null
    }
  },
  {
    // `undefined as unknown as number` -- the shape every hand-written
    // iterator's `done: true` result has. An assertion is not a conversion:
    // the value that actually arrives is still the literal, and the asserted
    // type is only what consumers must accept. Publishing the asserted type
    // alone gave `{ value: undefined as unknown as number }` a `double` field,
    // and the emitter then had nowhere to put an `undefined` that faults --
    // `cppConstantLiteral` refuses a `double` for exactly that reason, so the
    // absence has to be in the carrier or the program has no honest emission.
    name: 'absence-assertion',
    forms: [ts.SyntaxKind.AsExpression, ts.SyntaxKind.TypeAssertionExpression],
    resolve(node) {
      if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
        const inner = unwrapErasedExpression(node.expression)
        const absent =
          inner.kind === ts.SyntaxKind.NullKeyword ? 'null' : ts.isIdentifier(inner) && inner.text === 'undefined' ? 'undefined' : null
        if (absent !== null) {
          const asserted = this.typeOf(this.checker.getTypeAtLocation(node))
          return this.table.intern({ kind: 'union', members: [asserted, this.table.intern({ kind: 'primitive', primitive: absent })] })
        }
      }
      return null
    }
  },
  {
    // `JSON.stringify(value)` returns `undefined`, not a string, when the
    // value has no JSON form -- `undefined` itself, a function, a symbol
    // (ECMA-262 25.5.2.1 step 12, SerializeJSONProperty's final
    // `return undefined`). lib.d.ts declares `string` regardless, so a value
    // that may be one of those is typed here as it really behaves.
    // `JSON.stringify(reply.version) ?? 0`, whose `?? 0` TypeScript
    // considers dead, is the arm a reply missing that field takes.
    name: 'json-stringify-may-be-undefined',
    forms: [ts.SyntaxKind.CallExpression],
    resolve(node) {
      if (!ts.isCallExpression(node) || !this.jsonStringifyMayHaveNoJsonFormAt(node)) return null
      if (node.arguments[0] === undefined) return this.typeOf(this.checker.getUndefinedType())
      return this.table.intern({
        kind: 'union',
        members: [this.typeOf(this.checker.getStringType()), this.table.intern({ kind: 'primitive', primitive: 'undefined' })]
      })
    }
  },
  {
    // A `for (const key in object)` head, and every read of it. The language
    // answers outright and without reference to the object: for-in enumerates
    // own enumerable STRING keys. TypeScript spells the binding
    // `Extract<keyof T, string>` so an index back into the same object narrows,
    // and inside a generic that spelling stays a conditional the checker
    // defers -- so the binding and every read in the loop body published an
    // unresolved carrier. tsc's `assign` and `copyProperties` are the measured
    // case; the census answers `string` for the bare-identifier and
    // destructured heads already, and a head the loop DECLARES had no rule.
    name: 'for-in-key-is-a-string',
    forms: [ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      if (this.forInKeyAt(node)) return this.typeOf(this.checker.getStringType())
      return null
    }
  },
  {
    // A binding, a read of it, or the choice expression itself, holding one of
    // several generic source functions: the union of the members' OPEN types,
    // never the checker's subtype-reduced declared type -- see
    // `generic-function-choice.ts`. Interned through this view's `typeOf`, so
    // a member whose type parameters THIS path binds (its own copy) reads as
    // that copy's closed callable, exactly as its bare name would.
    name: 'generic-function-choice',
    forms: [
      ts.SyntaxKind.ConditionalExpression,
      ts.SyntaxKind.BinaryExpression,
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.PropertyAccessExpression,
      ts.SyntaxKind.ParenthesizedExpression,
      ts.SyntaxKind.AsExpression,
      ts.SyntaxKind.NonNullExpression,
      ts.SyntaxKind.SatisfiesExpression,
      ts.SyntaxKind.TypeAssertionExpression
    ],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      const choice = genericFunctionChoiceMembersOf(this.checker, node)
      if (choice) {
        return this.table.intern({
          kind: 'union',
          members: choice.map((member) => view.typeOf(view.checker.getTypeAtLocation(member.name ?? member)))
        })
      }
      return null
    }
  },
  {
    // A generic source function handed to a slot that states ONE closed
    // signature: `match: typeof match<Router<T>, T> = match`,
    // `const f: (x: number) => number = identity`.
    //
    // The checker's type for the name is the OPEN generic, which derives to
    // `generic-function-set` -- a choice tag, not a callable -- while the
    // slot derives to `function-value-dispatch`. No conversion exists
    // between the two and none can: a set index is not a frame. The two
    // authorities disagree and the slot is the one that is right, because it
    // states the instantiation and the name states none.
    //
    // Reading the contextual signature here is the SAME question
    // `specialization.ts`'s `fromValueUse` already asks at this same node to
    // mint the copy (its "contextual type is a closed signature" branch), so
    // the copy this type names exists by construction rather than by
    // coincidence. Only a contextual type with exactly one call signature
    // and no type parameters of its own qualifies: a generic contextual type
    // (`const nodeVisitor: NodeVisitor = visitNode`) is a set the value stays
    // open in, and an overload set states no single frame.
    name: 'generic-function-value-at-stated-instantiation',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      if (!ts.isIdentifier(node) || !ts.isExpression(node)) return null
      const declaration = this.checker.getSymbolAtLocation(node)?.declarations?.[0]
      if (!declaration || !genericSourceFunctionDeclarationOf(declaration)) return null
      const contextual = this.checker.getContextualType(node)
      const signatures = contextual?.getCallSignatures() ?? []
      const only = signatures.length === 1 ? signatures[0] : undefined
      if (!contextual || !only || (only.getTypeParameters()?.length ?? 0) > 0) return null
      if (contextual.getConstructSignatures().length > 0) return null
      return this.typeOf(contextual)
    }
  },
  {
    // A binding pattern's type IS its source's: the pattern is the reference
    // half of `bind(reference, value)` and holds nothing of its own. The
    // checker types the pattern node from its own shape instead (a `[]`
    // initializer contextually typed by the pattern becomes the empty TUPLE
    // at the pattern while the literal itself is an array).
    name: 'binding-pattern-is-its-source',
    forms: [ts.SyntaxKind.ArrayBindingPattern, ts.SyntaxKind.ObjectBindingPattern],
    resolve(node) {
      // Re-tested rather than left to `forms`: a rule must answer correctly
      // for ANY node it is handed. `forms` is a claim the dispatcher can act
      // on and the audit can check, never the thing that makes a rule right
      // -- and this rule proved why. It was the first one ported, its kind
      // test was lifted into `forms` instead of kept, and it then answered
      // for call expressions, identifiers and string literals the moment
      // `GEA_STRUCTURAL_FORM_AUDIT` asked it outside its declared forms.
      if (!ts.isArrayBindingPattern(node) && !ts.isObjectBindingPattern(node)) return null
      const parent = node.parent
      if (ts.isVariableDeclaration(parent) && parent.initializer) return this.patternSourceTypeAt(parent.initializer)
      if (ts.isParameter(parent) || ts.isBindingElement(parent)) return this.typeAt(parent)
      return null
    }
  },
  {
    name: 'fresh-returned-array-position',
    forms: [ts.SyntaxKind.BindingElement, ts.SyntaxKind.Identifier, ts.SyntaxKind.VariableDeclaration],
    resolve(node) {
      return this.freshReturnedArrayBindingAt(node) ?? this.freshReturnedArrayIndexBindingAt(node)
    }
  },
  {
    // A parameter stated narrower than the callable slot its function value
    // is written into, a name its object pattern binds, and a read of
    // either: the slot's storage, with the statement realized as checked
    // reads. See `bivariant-slot-parameter.ts`.
    name: 'bivariant-slot-parameter',
    forms: [ts.SyntaxKind.Parameter, ts.SyntaxKind.BindingElement, ts.SyntaxKind.Identifier],
    resolve(node) {
      const slot = ts.isParameter(node)
        ? bivariantSlotParameterTypeOf(this.checker, node)
        : ts.isBindingElement(node)
          ? bivariantSlotBindingTypeOf(this.checker, node)
          : bivariantSlotReadTypeOf(this.checker, node)
      return slot === null ? null : this.typeOf(slot)
    }
  },
  {
    // An element of such an array read as its stated element: the box.
    // See `bivariantSlotElementTypeOf`.
    name: 'bivariant-slot-element',
    forms: [ts.SyntaxKind.ElementAccessExpression, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const element = bivariantSlotElementTypeOf(this.checker, node)
      return element === null ? null : this.typeOf(element)
    }
  },
  {
    // A value that IS such a parameter's boxed-element array by identity,
    // whatever narrower array type the checker reads it as. See
    // `bivariantSlotArrayAliasTypeOf`.
    name: 'bivariant-slot-array-alias',
    forms: [
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.ParenthesizedExpression,
      ts.SyntaxKind.NonNullExpression,
      ts.SyntaxKind.SatisfiesExpression,
      ts.SyntaxKind.AsExpression,
      ts.SyntaxKind.TypeAssertionExpression,
      ts.SyntaxKind.ConditionalExpression,
      ts.SyntaxKind.BinaryExpression,
      ts.SyntaxKind.ElementAccessExpression
    ],
    resolve(node) {
      const alias = bivariantSlotArrayAliasTypeOf(this.checker, node)
      return alias === null ? null : this.typeOf(alias)
    }
  },
  {
    // `Function.prototype.bind`, read as the callee of its own call. The
    // ambient declaration is FIVE overloads -- one per bound-argument arity --
    // and a value cannot be five conventions, so interning the read's own type
    // published `unresolved(no primitive joining 2 overload signatures into
    // one calling convention)` and killed every `host.readFile.bind(host)` in
    // the program (tsc's `program.ts`, `maybeBind`). TypeScript has already
    // chosen one overload at this site -- the argument count and the source's
    // own `this` type decide it -- so the read is that one signature, asked
    // for at the call the read is the callee of and nowhere else.
    //
    // `.call`/`.apply` need no such rule: each is declared once, and a borrow
    // through them is rewritten at the call anyway
    // (`ir/lower-invocation.ts`'s `deferredExplicitThisCalleeOf`).
    //
    // Asked EARLY: an optional link (`host.realpath?.bind`) is a union of the
    // overload set with the absence, and the local-union resolver above would
    // otherwise publish that union -- overload set included -- before this
    // rule was ever reached. The absence itself is kept, since the read really
    // can produce none.
    name: 'builtin-bind-signature',
    forms: [ts.SyntaxKind.PropertyAccessExpression],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      const boundBuiltin = this.builtinBindSignatureAt(node)
      if (boundBuiltin) {
        // The overload's result is the bound callable, receiver-less -- the
        // same answer the call node gives below, so the invocation producer
        // sees one return type from both.
        const signature = this.signatureOf(boundBuiltin)
        const bound = this.table.intern({
          kind: 'signature',
          call: [{ ...signature, result: this.withoutReceiver(signature.result) }],
          construct: []
        })
        const own = this.checker.getTypeAtLocation(node)
        const absences = (own.isUnion() ? own.types : []).filter(
          (member) => (member.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) !== 0
        )
        return absences.length === 0
          ? bound
          : this.table.intern({ kind: 'union', members: [bound, ...absences.map((a0) => view.typeOf(a0))] })
      }
      return null
    }
  },
  {
    // The bound function `host.readFile.bind(host)` PRODUCES: the checker
    // types it `OmitThisParameter<T>`, which for a method is `T` itself, and
    // `T`'s signature still names the method's implicit receiver
    // (`structural-receiver.ts`). The bound callable has none -- `bind` fixed
    // it -- so a value read out of this call must state a receiver-less
    // convention, or every slot it enters would be asked to bind the receiver
    // a second time. The absence of an optional link is kept as above.
    name: 'bound-call-result',
    forms: [ts.SyntaxKind.CallExpression, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const bound = this.boundCallResultAt(node) ?? this.boundCellResultAt(node)
      if (bound !== null) return bound
      return null
    }
  },
  {
    name: 'prototype-object-local',
    forms: [ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const prototypeLocal = this.prototypeObjectLocalTypeAt(node)
      if (prototypeLocal) return prototypeLocal
      return null
    }
  },
  {
    name: 'intrinsic-accessor-getter',
    forms: [ts.SyntaxKind.PropertyAccessExpression, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      return this.intrinsicAccessorGetterTypeAt(node)
    }
  },
  {
    name: 'array-pattern-rest',
    // The identifier arm resolves a SYMBOL to its declaration, so what that
    // declaration turns out to be does not widen the domain: the node asked
    // about is still only ever the element or a name for it.
    forms: [ts.SyntaxKind.BindingElement, ts.SyntaxKind.Identifier],
    resolve(node) {
      const restArray = this.arrayPatternRestTypeAt(node)
      if (restArray) return restArray
      return null
    }
  },
  {
    name: 'rest-assignment-shape',
    forms: [ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      return this.restAssignmentArrayShapeAt(node)
    }
  },
  {
    name: 'numeric-loop-initializer',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      return ts.isIdentifier(node) ? this.numericLoopInitializerTypeAt(node) : null
    }
  },
  {
    name: 'local-union',
    forms: [ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const declaration = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? this.flow?.targetOf(node)?.declaration : undefined
      const initializer = declaration && ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined
      if (
        initializer &&
        ts.isBinaryExpression(initializer) &&
        initializer.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
        this.parameters.preferredTypeAt?.(initializer)
      ) {
        // The settled native choice already checked every following writer.
        // Rejoining raw types would add the erased value from an unentered
        // legacy assignment and shadow the same proof at the selected read.
        const preferred = this.parameters.preferredTypeAt(node)
        if (preferred) return this.typeOf(preferred)
      }
      if (initializer && ts.isCallExpression(initializer)) {
        const assigned = this.assignedArrayAt(initializer)
        if (assigned) return assigned
      }
      const initializedArray = this.initializedArrayBindingTypeAt(node)
      if (initializedArray !== null) return initializedArray
      const localUnion = this.localUnionAt(node)
      if (localUnion) {
        const native = this.nativeSourceLayoutTypeAt?.(node)
        return native ? this.typeOf(native) : localUnion
      }
      return null
    }
  },
  {
    name: 'implicit-arguments-object',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      if (!isArgumentsObjectIdentifier(node, this.checker)) return null
      const owner = enclosingArgumentsFunction(node)
      const signature = owner ? this.checker.getSignatureFromDeclaration(owner) : undefined
      const slot = signature ? implicitArgumentsSlotOf(signature, this.checker) : null
      if (!signature || !slot) return null
      // The ABI and arguments allocation already use this signature's sealed
      // phantom slot. Publish that same carrier at the expression, so indexed
      // reads do not recover their element from lib.d.ts's erased IArguments.
      const frame = this.table.get(this.resolvedSignatureTypeOf(signature, 'call')).shape
      return frame.kind === 'signature' ? (frame.call[0]?.parameters[slot.ordinal]?.type ?? null) : null
    }
  },
  {
    // `Array.isArray(x) ? x[0] : x` where nothing in `x` is assignable to
    // the predicate's `any[]`: TypeScript narrows `x` to `T & any[]` rather
    // than to `never`, and types the read `any`. That `any` is the failed
    // narrowing's artifact, not a boundary the program declared -- see
    // `arrayPredicateNarrowedTypeOf`. Asked BEFORE the array read below,
    // because the receiver is still that intersection and the carrier it
    // interns is not the one the read should be resolved through.
    name: 'array-predicate-narrowed-element',
    forms: [ts.SyntaxKind.ElementAccessExpression],
    resolve(node) {
      if (!ts.isElementAccessExpression(node)) return null
      const element = arrayPredicateNarrowedElementTypeOf(this.checker, node)
      return element === null ? null : this.typeOf(element)
    }
  },
  {
    name: 'structural-array-read',
    forms: [ts.SyntaxKind.ElementAccessExpression],
    resolve(node) {
      if (
        ts.isElementAccessExpression(node) &&
        (this.initializedArrayStorageOf(node.expression) !== null || this.projectedRecordArrayElementAt(node.expression) !== null)
      ) {
        const storage = this.inferredArrayStorageTypeAt(node.expression)
        const projected = structuralArrayReadAt(this.checker, this.table, storage, node, true, true)
        if (projected !== null) return projected
      }
      const exact = ts.isElementAccessExpression(node) ? this.collections.arrayReadTypeAt(node) : null
      if (exact) return this.typeOf(exact)
      const censusedArrayElement = ts.isElementAccessExpression(node)
        ? inferredArrayElementAt(this.checker, this.collections, this.layoutTypeAt, node.expression)
        : null
      // Read through the receiver's actual structural carrier whenever the
      // checker left the indexed result unstated. A parameter census was the
      // first place this mattered, but it is not the only place: an evolving
      // local `const values = []` is deliberately corrected below to
      // `array<any>` when no write census can prove a narrower element, while
      // `values[i]` can still be reported as `never` at an earlier flow point.
      // Taking the result from that stale checker view gives one cell two
      // answers -- an array that physically stores values and an indexed read
      // with no carrier. The receiver is a child of the access, so resolving it
      // here strictly descends the AST and cannot recurse back to this node.
      const arrayReadSource = ts.isElementAccessExpression(node)
        ? censusedArrayElement
          ? this.table.intern({ kind: 'array', element: this.typeOf(censusedArrayElement), readonly: false, extension: [] })
          : (this.localUnionAt(node.expression) ?? this.typeAt(node.expression))
        : null
      if (arrayReadSource !== null && ts.isElementAccessExpression(node) && this.freshReturnedArrayLayouts.has(arrayReadSource)) {
        const positional = this.freshReturnedArrayIndexAt(node, arrayReadSource)
        if (positional !== null) return positional
      }
      const arrayRead = structuralArrayReadAt(
        this.checker,
        this.table,
        arrayReadSource,
        node,
        censusedArrayElement !== null,
        arrayReadSource !== null && this.freshReturnedArrayLayouts.has(arrayReadSource)
      )
      if (arrayRead) return arrayRead
      return null
    }
  },
  {
    // A recovered dynamic receiver makes the checker's downstream `never`
    // stale as well. This occurs one link after an evolving-array repair:
    // the checker typed `values[i]` as `never`, so it also typed
    // `values[i].field` as `never`; the mapper has since established that
    // the indexed value is `any`, whose property result is necessarily the
    // same dynamic boundary. Follow only that exact bottom-vs-any mismatch.
    // A genuinely `never` receiver and every statically shaped receiver keep
    // their own property type.
    name: 'never-property-of-any-receiver',
    forms: [ts.SyntaxKind.PropertyAccessExpression],
    resolve(node) {
      if (ts.isPropertyAccessExpression(node) && (this.absentSubstitutedTypeAt(node).flags & ts.TypeFlags.Never) !== 0) {
        const receiver = this.typeAt(node.expression)
        const receiverShape = this.table.get(receiver).shape
        if (receiverShape.kind === 'primitive' && receiverShape.primitive === 'any') return receiver
      }
      return null
    }
  },
  {
    name: 'function-intersection-member',
    forms: [ts.SyntaxKind.PropertyAccessExpression],
    resolve(node) {
      const member = functionIntersectionMemberTypeOf(this.checker, node)
      return member === null ? null : this.typeOf(member)
    }
  },
  {
    name: 'prototype-object',
    // The union of the three resolvers this rule ORs: two answer for a
    // property access, the third for a parameter or a name of one.
    forms: [ts.SyntaxKind.PropertyAccessExpression, ts.SyntaxKind.Parameter, ts.SyntaxKind.Identifier],
    resolve(node) {
      const prototypeObject =
        this.prototypeObjectTypeAt(node) ?? this.prototypeObjectParameterTypeAt(node) ?? this.prototypeObjectMemberTypeAt(node)
      if (prototypeObject) return prototypeObject
      return null
    }
  },
  {
    name: 'evolving-array-member',
    forms: [ts.SyntaxKind.PropertyAccessExpression],
    resolve(node) {
      const evolvingArrayMember = this.evolvingArrayMemberTypeAt(node)
      if (evolvingArrayMember) return evolvingArrayMember
      return null
    }
  },
  {
    name: 'census-member-signature',
    forms: [ts.SyntaxKind.PropertyAccessExpression],
    resolve(node) {
      const censusMemberSignature = this.censusMemberSignatureAt(node)
      if (censusMemberSignature) return censusMemberSignature
      return null
    }
  },
  {
    name: 'contextual-host-value',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      return this.contextualHostValueTypeAt(node)
    }
  },
  {
    name: 'call-result',
    forms: [ts.SyntaxKind.CallExpression],
    resolve(node) {
      const callResult = this.callResultAt(node)
      if (callResult) return callResult
      return null
    }
  },
  {
    // The generator half of `physical-overload` below, asked at the CALL
    // rather than at a binding: the callee already publishes the one
    // convention its implementation has, and this is the same fact on the
    // result side. See `physicalGeneratorOverloadResultAt`.
    name: 'physical-generator-overload-result',
    forms: [ts.SyntaxKind.CallExpression],
    resolve(node) {
      const physicalResult = physicalGeneratorOverloadResultAt(this.checker, node)
      if (physicalResult) return this.typeOf(physicalResult)
      return null
    }
  },
  {
    // The merged-interface half of the same fact: a member only an
    // interface re-declares runs the base body, and where the interface's
    // view is a callable union the stored callable cannot be placed into,
    // the result is the body's. See `physicalInheritedCallableResultAt`.
    name: 'physical-inherited-callable-result',
    forms: [ts.SyntaxKind.CallExpression],
    resolve(node) {
      const physicalResult = physicalInheritedCallableResultAt(this.checker, node)
      return physicalResult ? this.typeOf(physicalResult) : null
    }
  },
  {
    name: 'physical-inherited-callable-binding',
    forms: [ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const physicalBinding = physicalInheritedCallableBindingAt(this.checker, node)
      return physicalBinding ? this.typeOf(physicalBinding) : null
    }
  },
  {
    name: 'constructor-choice-result',
    forms: [ts.SyntaxKind.NewExpression],
    resolve(node) {
      return this.constructResultAt(node)
    }
  },
  {
    name: 'object-descriptor-return',
    forms: [ts.SyntaxKind.CallExpression],
    resolve(node) {
      const descriptorReturn = this.objectDescriptorReturnTypeAt(node)
      if (descriptorReturn) return descriptorReturn
      return null
    }
  },
  {
    // A parenthesized expression is its operand: the language attaches no
    // type of its own to the parentheses (`(cache = new Map())` inside a `||`
    // is the assignment, and the assignment's value is the allocation this
    // mapper laid out from its context). Asking the checker at the
    // parentheses instead hands back its own, pre-contextual reading of the
    // inside -- `Map<any, any>` -- and the merge that cites this node then
    // publishes a value nobody allocates.
    name: 'parenthesized-is-its-operand',
    forms: [ts.SyntaxKind.ParenthesizedExpression],
    resolve(node) {
      return ts.isParenthesizedExpression(node) ? this.typeAt(node.expression) : null
    }
  },
  {
    // A plain assignment and a comma expression both complete with their
    // right operand's value. The checker can retain a wider carrier than
    // the operand's own inference, for example Map<any, any> for a .set()
    // that returns a collection whose key and value census settled.
    name: 'right-hand-value',
    forms: [ts.SyntaxKind.BinaryExpression],
    resolve(node) {
      if (!ts.isBinaryExpression(node)) return null
      const operator = node.operatorToken.kind
      return operator === ts.SyntaxKind.EqualsToken || operator === ts.SyntaxKind.CommaToken ? this.typeAt(node.right) : null
    }
  },
  {
    // `JSON.stringify(v) ?? fallback` / `|| fallback` over a value that may
    // have no JSON form: the checker reads the left as `string`, so it keeps
    // only `string` and drops the fallback arm it thinks is dead. The rule
    // above widens the call to `string | undefined`; the logical result is
    // that call's kept `string` plus the fallback it can actually evaluate.
    name: 'json-stringify-fallback',
    forms: [ts.SyntaxKind.BinaryExpression],
    resolve(node) {
      if (!ts.isBinaryExpression(node)) return null
      const operator = node.operatorToken.kind
      if (operator !== ts.SyntaxKind.QuestionQuestionToken && operator !== ts.SyntaxKind.BarBarToken) return null
      const left = unwrapErasedExpression(node.left)
      if (!ts.isCallExpression(left) || left.arguments.length === 0 || !this.jsonStringifyMayHaveNoJsonFormAt(left)) return null
      const right = this.typeAt(node.right)
      const rightShape = this.table.get(right).shape
      if (rightShape.kind === 'primitive' && rightShape.primitive === 'any') return right
      const string = this.typeOf(this.checker.getStringType())
      const members = [...new Set([string, ...(rightShape.kind === 'union' ? rightShape.members : [right])])]
      return members.length === 1 ? string : this.table.intern({ kind: 'union', members })
    }
  },
  {
    // A read off a type guard's narrowed family view publishes the FAMILY's
    // field, not the guard's restatement of it. `node.arguments` after
    // `isRequireCall(node)` is `NodeArray<Expression> & [StringLiteralLike]`
    // to the checker -- an intersection member's property is the
    // intersection of the members' properties -- and `NodeArray<Expression>`
    // in the one object the family lays out (`familyMemberNarrowedBy`). The
    // guard restated what the field holds; the storage the read loads from
    // is the family's, and the array-and-tuple intersection is a shape no
    // carrier spells (its overload sets never join).
    name: 'narrowed-family-property',
    forms: [ts.SyntaxKind.PropertyAccessExpression],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      if (ts.isPropertyAccessExpression(node)) {
        const receiver = this.checker.getTypeAtLocation(node.expression)
        const narrowedMember = receiver.isIntersection() ? this.narrowedFamilyMemberOf(receiver) : null
        // Only a property the intersection's other parts RESTATE: one the
        // family member alone names keeps the checker's flow-sensitive
        // answer. An `options: RequestOptions & Abortable` (an
        // absorbed partner, `interface-families.ts`) that reads
        // `options.resultKey` after a `== null` guard is the case: the
        // declared `string | undefined` refused it as a computed key.
        const restated =
          narrowedMember !== null &&
          receiver.isIntersection() &&
          receiver.types.some((part) => part !== narrowedMember && view.checker.getPropertyOfType(part, node.name.text) !== undefined)
        const property = restated ? this.checker.getPropertyOfType(narrowedMember, node.name.text) : undefined
        if (property) return this.typeOf(this.checker.getTypeOfSymbolAtLocation(property, node))
      }
      return null
    }
  },
  {
    // A published record can recover a read the checker left dynamic or
    // typed only from its nullish initializer. Preserve the checker's
    // flow-sensitive absence when the member's original type had a live arm.
    name: 'dynamic-property-of-shaped-receiver',
    forms: [ts.SyntaxKind.PropertyAccessExpression],
    resolve(node) {
      if (ts.isPropertyAccessExpression(node)) {
        const read = this.checker.getTypeAtLocation(node)
        const absence = ts.TypeFlags.Null | ts.TypeFlags.Undefined
        const isOnlyAbsent = (type: ts.Type): boolean =>
          (type.flags & absence) !== 0 || (type.isUnion() && type.types.every((arm) => (arm.flags & absence) !== 0))
        if ((read.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) {
          const rawReceiver = this.checker.getTypeAtLocation(node.expression)
          const neverRead = (read.flags & ts.TypeFlags.Never) !== 0
          const receiverHasNoPresentType = (rawReceiver.flags & ts.TypeFlags.Never) !== 0 || isOnlyAbsent(rawReceiver)
          if (!neverRead && !isOnlyAbsent(read)) return null
          if (!neverRead || !receiverHasNoPresentType) {
            // Narrowing a field typed only from its null initializer can
            // produce never. The receiver's published storage can still
            // contain values assigned after that initializer.
            const member = this.checker.getPropertyOfType(this.checker.getNonNullableType(rawReceiver), node.name.text)
            if (!member || !isOnlyAbsent(this.checker.getTypeOfSymbol(member))) return null
          }
        }
        const receiverType = this.typeAt(node.expression)
        const complete = (type: StructuralTypeId): boolean => !this.table.isOpen(type) && this.table.reusable(type)
        if (!complete(receiverType)) return null
        const receiverShape = this.table.get(receiverType).shape
        // A recursive field can ask for this read before a receiver arm has
        // finished sizing its own fields. Only a completed layout can prove
        // which member this read loads.
        if (receiverShape.kind === 'union' && !receiverShape.members.every(complete)) return null
        const presentShapes =
          receiverShape.kind === 'union'
            ? receiverShape.members
                .map((member) => this.table.get(member).shape)
                .filter(
                  (shape) =>
                    !(
                      shape.kind === 'primitive' &&
                      (shape.primitive === 'undefined' || shape.primitive === 'null' || shape.primitive === 'never')
                    )
                )
            : [receiverShape]
        const values = new Set<StructuralTypeId>()
        let matchedAnyField = false
        for (const rawShape of presentShapes) {
          const shape = rawShape.kind === 'object-anchor' && complete(rawShape.body) ? this.table.get(rawShape.body).shape : rawShape
          if (shape.kind !== 'object' || shape.membersDropped) return null
          const field = shape.members.find((member) => member.key.kind === 'string' && member.key.value === node.name.text)
          if (!field) {
            if (shape.index.length > 0) return null
            values.add(this.table.intern({ kind: 'primitive', primitive: 'undefined' }))
            continue
          }
          matchedAnyField = true
          values.add(field.type)
        }
        if (!matchedAnyField) return null
        if (values.size === 1) return [...values][0]!
        if (values.size > 1) return this.table.intern({ kind: 'union', members: [...values] })
      }
      return null
    }
  },
  {
    // Keep literal fields instead of losing numeric keys to the contextual
    // ArrayLike index signature. The invocation separately proves its reads.
    name: 'dense-array-like-input',
    forms: [ts.SyntaxKind.ObjectLiteralExpression],
    resolve(node) {
      if (!ts.isObjectLiteralExpression(node)) return null
      const input = ts.isAsExpression(node.parent) ? node.parent : node
      const call = input.parent
      if (!ts.isCallExpression(call) || call.arguments[0] !== input || !denseArrayFromCopyAt(this.checker, call)) return null
      return this.typeOf(this.checker.getTypeAtLocation(node))
    }
  },
  {
    // An empty `{}` passed directly as the target of `Object.assign({}, ...)`
    // where at least one source is genuinely dynamic (`any`/`unknown`) is an
    // open string-keyed dictionary, not a closed 0-field record.
    name: 'empty-object-literal-open-assign-target',
    forms: [ts.SyntaxKind.ObjectLiteralExpression],
    resolve(node) {
      if (!ts.isObjectLiteralExpression(node) || node.properties.length !== 0) return null
      const call = node.parent
      if (
        !call ||
        !ts.isCallExpression(call) ||
        call.arguments.length < 2 ||
        call.arguments[0] !== node ||
        !ts.isPropertyAccessExpression(call.expression) ||
        call.expression.name.text !== 'assign' ||
        !ts.isIdentifier(call.expression.expression) ||
        call.expression.expression.text !== 'Object'
      )
        return null
      const hasDynamicSource = call.arguments
        .slice(1)
        .some((arg) => (this.layoutTypeAt(arg).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0)
      if (!hasDynamicSource) return null
      // An erased donor type can still have a closed allocation inventory.
      // Keep that copy on its original record with native extension fields.
      if (this.flow && this.sourceProof) {
        const session = sourceValueSessionOf(this.checker, this.flow)
        const copy = this.sourceProof(() => session.ownAssignmentOf(call))
        if (copy?.targets.length === 1 && copy.targets[0] === node) return null
      }
      return this.table.intern({
        kind: 'object',
        members: [],
        membersDropped: false,
        index: [{ key: 'string', value: this.table.intern({ kind: 'primitive', primitive: 'any' }), readonly: false }]
      })
    }
  },
  {
    // A literal whose spread copies an open source keeps that source's
    // index signatures -- see `openSpreadLiteralShapeOf`. Only where the
    // checker's own type dropped them: a literal it already typed open, or
    // typed `any`, is answered by the checker or by the rule below. An
    // array spread also drops the non-enumerable and inherited members.
    // A `const` the literal initializes, and every read of it, holds that
    // same open object: the checker types the cell from the closed literal
    // type, which is the hole this closes.
    name: 'object-literal-spreading-an-open-source',
    forms: [ts.SyntaxKind.ObjectLiteralExpression, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      const open = this.openSpreadResolutionOf(node)
      if (open !== null || !ts.isObjectLiteralExpression(node) || node.properties.some(ts.isSpreadAssignment)) return open
      // A literal holding such an object as a member value -- a function
      // returning `{ headers, url }` where `headers`
      // is `{ ...options.headers, 'Content-Type': ..., Metadata: true }`.
      // The checker types the member by the same closed spread type, so the
      // literal is rebuilt from its members, each asked here in turn.
      const holdsOpen = node.properties.some((property) => {
        const value = ts.isShorthandPropertyAssignment(property)
          ? property.name
          : ts.isPropertyAssignment(property)
            ? property.initializer
            : null
        if (value === null) return false
        let unwrapped: ts.Expression = value
        while (ts.isParenthesizedExpression(unwrapped)) unwrapped = unwrapped.expression
        return view.openSpreadResolutionOf(unwrapped) !== null
      })
      if (!holdsOpen || (this.checker.getTypeAtLocation(node).flags & ts.TypeFlags.Any) !== 0) return null
      return this.spreadLiteralShapeOf(node)
    }
  },
  {
    // A structural return annotation can omit keys the concrete method
    // actually returned. CopyDataProperties visits those keys as well.
    name: 'object-literal-spreading-a-bound-result',
    forms: [ts.SyntaxKind.ObjectLiteralExpression, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const literal = ts.isObjectLiteralExpression(node) ? node : this.openSpreadCellInitializerOf(node)
      if (!literal) return null
      for (const property of literal.properties) {
        if (!ts.isSpreadAssignment(property)) continue
        const source = property.expression
        const local = ts.isIdentifier(source) ? this.flow?.targetOf(source)?.declaration : null
        const call = local && inferredConstBinding(local) ? local.initializer : source
        if (!call || !this.boundRecordInvocationResultAt(call)) continue
        return this.spreadLiteralShapeOf(literal)
      }
      return null
    }
  },
  {
    name: 'object-literal-spreading-a-non-public-class-field',
    // The cell a `const` literal initializes is the literal's own object,
    // exactly as for an open source.
    forms: [ts.SyntaxKind.ObjectLiteralExpression, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const literal = ts.isObjectLiteralExpression(node) ? node : this.openSpreadCellInitializerOf(node)
      return literal !== null && this.spreadsNonPublicClassField(literal) ? this.spreadLiteralShapeOf(literal) : null
    }
  },
  {
    // A literal the checker typed `any` only because it spreads a source it
    // could not close: a generic `emitWithContext<EventKey>` that builds
    // `{ sourceId, connectionId, ...args[0] }` with `args:
    // Parameters<Events[EventKey]>`, whose element is `any` to the checker in
    // the generic body -- and a spread of `any` makes the whole literal
    // `any`. Every copy knows `args[0]` (the rest tuple closes per copy), so
    // the literal's shape is its written members and the source's own data
    // members, in `CopyDataProperties` order. Boxing it was a typed value
    // lowered to the dynamic carrier for want of this answer.
    //
    // A spread of the `Object` top type is the same literal: `Object` is
    // interned as `any` (see `typeOf`), but the checker does not fold
    // `{ ...x }` over it to `any` the way it does over `any` itself -- it
    // copies `Object`'s prototype members, which state none of the keys
    // the copy creates.
    name: 'object-literal-spreading-a-deferred-source',
    forms: [ts.SyntaxKind.ObjectLiteralExpression],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      return ts.isObjectLiteralExpression(node) &&
        node.properties.some(ts.isSpreadAssignment) &&
        ((this.checker.getTypeAtLocation(node).flags & ts.TypeFlags.Any) !== 0 ||
          node.properties.some((property) => {
            if (!ts.isSpreadAssignment(property)) return false
            const source = view.checker.getNonNullableType(view.checker.getTypeAtLocation(property.expression))
            return isGlobalObjectInterface(view.checker, property.expression, source)
          }))
        ? this.spreadLiteralShapeOf(node)
        : null
    }
  },
  {
    // A name in callee position whose call instantiates a generic is typed by
    // the copy that call reaches, not by the generic it was written against:
    // the identifier `identity` in `identity(1)` holds `(value: number) =>
    // number`, and holding the unbound `<T>(value: T) => T` there is the hole
    // monomorphization removes. The checker performed exactly this
    // substitution to type-check the call; this reads its answer back through
    // the copy's own view rather than redoing the inference.
    // A callee names its call's site; a generic function named as a VALUE
    // (`binarySearch(array, insert, identity, compare)`, `emitNodeList(emit,
    // ...)`) names its own -- `specialization.ts`'s `fromValueUse` keys the
    // copy that value is on the reference itself, and reading the name
    // through that copy's view is what closes its parameters: the checker's
    // instantiation where it made one, the constraints where it did not.
    // The value-use site is keyed on the REFERENCE, whatever its parent is:
    // an argument's parent is the call it is passed to, but a parameter
    // default's is the parameter (`nodeVisitor: NodeVisitor = visitNode`,
    // TypeScript's `visitEachChild`) and a property's is the assignment, and
    // none of those parents is a site of its own. So the parent is asked
    // only where it names the reference as its callee, and the reference
    // itself is asked whenever the parent answered nothing.
    name: 'specialization-copy',
    // The one rule 4.3 could not key, and the reason is a finding rather than
    // an omission: `namesItsSite` returns true by DEFAULT -- for every node
    // whose parent is not a call, new, tagged template or JSX opening element
    // -- so this rule asks about `node.parent` for arbitrary children of an
    // arrow function, a function expression, a type reference or an
    // `extends` clause. An arrow's concise body is any expression at all, so
    // the domain is not a closed set of forms; it is "almost everything",
    // which `forms: null` states honestly. Keying it means narrowing
    // `namesItsSite` to the positions that really name a site, which is a
    // change to what the rule ANSWERS and so not part of this port.
    forms: null,
    resolve(node) {
      const site =
        (this.namesItsSite(node) ? this.specializations.specializationAt(node.parent, this.substituteTypeParameter) : null) ??
        // A namespace-qualified name is the reference itself, exactly as an
        // identifier is -- `specialization.ts`'s `valueUseSubjectOf` keys the
        // value-use site on the whole `State.enter` access, because that is
        // what denotes the declaration (`namespace-paths.ts`). Asking for any
        // other property access costs nothing: only a node the census
        // recorded a site on answers, and a plain property read never is one.
        (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)
          ? this.specializations.specializationAt(node, this.substituteTypeParameter)
          : null)
      if (site) {
        const copy = this.mapperFor(this.copyPathOf(site))
        // The synthesized-union check of the non-specialized path below.
        const specializedUnionArms = this.parameters.unionArmsAt(node)
        if (specializedUnionArms) return this.table.intern({ kind: 'union', members: specializedUnionArms.map((arm) => copy.typeOf(arm)) })
        return copy.typeOf(this.absentSubstitutedTypeAt(node))
      }
      return null
    }
  },
  {
    // In a heterogeneous array the enclosing element union describes the
    // insertion, not the allocation. Its unique never[] arm already states
    // the nested empty literal's exact storage without a dynamic element.
    name: 'nested-empty-array-arm',
    forms: [ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      if (!ts.isArrayLiteralExpression(node) || node.elements.length || !ts.isArrayLiteralExpression(node.parent)) return null
      const outer = this.checker.getTypeAtLocation(node.parent)
      if (!this.checker.isArrayType(outer)) return null
      const element = this.checker.getIndexTypeOfType(outer, ts.IndexKind.Number)
      if (!element?.isUnion()) return null
      const checker = this.checker
      const arrays = element.types.filter((t) => checker.isArrayType(t))
      const inner = arrays[0]
      if (arrays.length !== 1 || !inner || !((checker.getIndexTypeOfType(inner, ts.IndexKind.Number)?.flags ?? 0) & ts.TypeFlags.Never))
        return null
      return this.typeOf(inner)
    }
  },
  {
    // The same absent-TYPE substitution the union arm above performs, at the
    // one other place a type enters from a source position: a binding whose
    // whole declared type is an absent host class, rather than one arm of a
    // union of them.
    // See `readerLayoutOf` in `structural-mutable-field.ts`: the slot it
    // fills is laid out at the same type.
    name: 'array-literal-reader-layout',
    forms: [ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      if (!ts.isArrayLiteralExpression(node)) return null
      return (ts.isCallExpression(node.parent) ? this.assignedArrayAt(node.parent) : null) ?? this.mutableFields.readerLayoutOf(node)
    }
  },
  {
    // [a, b] = [fn, callback] in statement position consumes each fresh
    // Function exactly once. A common array element type would manufacture
    // both a possible hole and a common receiver frame across unrelated slots.
    name: 'fresh-callback-assignment',
    forms: [ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      if (!ts.isArrayLiteralExpression(node)) return null
      const assignment = node.parent
      const flow = this.flow
      if (
        !flow ||
        !this.sourceProof ||
        !ts.isBinaryExpression(assignment) ||
        assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        assignment.right !== node ||
        !ts.isExpressionStatement(assignment.parent) ||
        !ts.isArrayLiteralExpression(assignment.left) ||
        assignment.left.elements.length !== node.elements.length ||
        !node.elements.length
      )
        return null
      const elements: TupleElement[] = []
      for (const [index, target] of assignment.left.elements.entries()) {
        const source = unwrapErasedExpression(node.elements[index]!)
        if (!ts.isIdentifier(target) || !(ts.isArrowFunction(source) || ts.isFunctionExpression(source))) return null
        const declaration = this.checker.getSymbolAtLocation(target)?.valueDeclaration
        if (
          !declaration ||
          !ts.isVariableDeclaration(declaration) ||
          !ts.isIdentifier(declaration.name) ||
          !declaration.type ||
          !ts.isVariableDeclarationList(declaration.parent) ||
          (declaration.parent.flags & ts.NodeFlags.Let) === 0
        )
          return null
        const type = this.checker.getTypeFromTypeNode(declaration.type)
        if (type.getCallSignatures().length !== 1 || !this.checker.isTypeAssignableTo(this.checker.getTypeAtLocation(source), type))
          return null
        elements.push({ type: this.typeOf(type), optional: false, rest: false, variadic: false })
      }
      return this.sourceProof(() => {
        const ledger = deferredIntrinsicProtocolLedgerOf(flow)
        if (
          !ledger?.sealedQueryAcceptance() ||
          !ledger.requirePrototypeKeys('Array', { names: ['@@iterator', 'next'], arrayIndices: true }, node)
        )
          return null
        return this.table.intern({ kind: 'tuple', readonly: false, elements })
      })
    }
  },
  {
    // A nested literal can already be stored with the optional positions
    // of its contextual tuple. Allocating its outer tuple at the narrower
    // initializer type would require stripping those absences to store it,
    // then adding them back to select the destination union arm.
    name: 'array-literal-tuple-union-arm',
    forms: [ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      if (
        !ts.isArrayLiteralExpression(node) ||
        !ts.isVariableDeclaration(node.parent) ||
        !node.parent.type ||
        node.parent.initializer !== node ||
        !node.elements.some(ts.isArrayLiteralExpression)
      )
        return null
      const target = this.checker.getContextualType(node)
      if (!target?.isUnion() || !target.types.every((arm) => this.checker.isTupleType(arm))) return null
      const own = this.checker.getTypeAtLocation(node)
      if (!this.checker.isTupleType(own)) return null
      const arms = target.types.filter((arm) => this.checker.isTypeAssignableTo(own, arm))
      return arms.length === 1 ? this.typeOf(arms[0]!) : null
    }
  },
  {
    name: 'fresh-string-entries',
    forms: [ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      return stringEntryLayoutAt(this.checker, this.table, (type) => this.typeOf(type), node)
    }
  },
  {
    name: 'weak-collection-seed',
    forms: [ts.SyntaxKind.NewExpression, ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      const view = this
      return weakSeedLayoutAt(
        this.checker,
        this.table,
        (type) => view.typeOf(type),
        (value) => view.typeAt(value),
        node
      )
    }
  },
  {
    name: 'fresh-returned-array-element-layout',
    forms: [ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      return ts.isArrayLiteralExpression(node) ? this.freshReturnedArrayTypeAt(node) : null
    }
  },
  {
    name: 'array-literal-implied-pattern',
    forms: [ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      return ts.isArrayLiteralExpression(node) ? this.impliedPatternArrayLiteralType(node) : null
    }
  },
  {
    name: 'inferred-call-result-storage',
    forms: [ts.SyntaxKind.CallExpression, ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      return (ts.isCallExpression(node) ? this.assignedArrayAt(node) : null) ?? this.inferredCallStorageValueAt(node)
    }
  },
  {
    name: 'empty-array-return-layout',
    forms: [ts.SyntaxKind.ArrayLiteralExpression],
    resolve(node) {
      return ts.isArrayLiteralExpression(node) ? this.returnedEmptyArrayTypeAt(node) : null
    }
  },
  {
    name: 'inferred-array-element',
    forms: [
      ts.SyntaxKind.ArrayLiteralExpression,
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.Parameter,
      ts.SyntaxKind.PropertyDeclaration,
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.PropertyAccessExpression
    ],
    resolve(node) {
      return this.inferredArrayStorageTypeAt(node)
    }
  },
  {
    // See `unstatedNeverArray` for why `never` is the wrong answer for an
    // array whose element nothing states, and the box the right one.
    name: 'unstated-never-array',
    forms: [
      ts.SyntaxKind.ArrayLiteralExpression,
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.PropertyDeclaration,
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.PropertyAccessExpression,
      // A parameter is here for ONE case: it is an alias of an array whose
      // component the collection census refused, so it must carry the same
      // boxed element the caller's cell does. See `unstatedNeverArray`.
      ts.SyntaxKind.Parameter
    ],
    resolve(node) {
      if (unstatedNeverArray(this.checker, this.collections, this.layoutTypeAt, node)) {
        return this.unstatedNeverArrayStorage(node)
      }
      return null
    }
  },
  {
    // The same box, read back through a computed key: each `never[]` arm the
    // checker answers is a member stored as the box.
    name: 'computed-read-of-unjoined-array-member',
    forms: [ts.SyntaxKind.ElementAccessExpression],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      if (!ts.isElementAccessExpression(node)) return null
      const read = this.layoutTypeAt(node)
      const arms = read.isUnion() ? read.types : [read]
      const isNeverArray = (arm: ts.Type): boolean =>
        view.checker.isArrayType(arm) &&
        ((view.checker.getTypeArguments(arm as ts.TypeReference)[0]?.flags ?? 0) & ts.TypeFlags.Never) !== 0
      if (!arms.some(isNeverArray) || !readsUnjoinedArrayMember(this.checker, this.collections, this.layoutTypeAt, node)) return null
      const box = this.table.intern({
        kind: 'array',
        element: this.table.intern({ kind: 'primitive', primitive: 'any' }),
        readonly: false,
        extension: []
      })
      const members = [...new Set(arms.map((arm) => (isNeverArray(arm) ? box : view.typeOf(arm))))]
      return members.length === 1 ? members[0]! : this.table.intern({ kind: 'union', members })
    }
  },
  {
    // The K/(V) a bare `new Map()`/`new Set()`/`new WeakMap()`/`new
    // WeakSet()` never states -- `collection-bindings.ts` has bound it since
    // its creation, and nothing downstream ever asked until now. See
    // `inferredCollectionTypeArgumentsAt`'s own header, in this file's
    // `structural-array-element.ts` sibling.
    //
    // Asked BEFORE the bag census, not after, because the two answer the
    // same node about the same storage and the collection census is the one
    // that looked at this cell's own uses. `let programs =
    // entryProperties.programs` is the shape: `programs` is a
    // slot of a property bag, so `bagShapeTypeAt` answers first
    // with the slot's own type -- `Map<any, any> | undefined`, the checker's
    // reading of the `new Map()` stored into it -- and the declaration kept
    // `optional(keyed-collection(map, dynamic, dynamic))` while every read
    // past the `if ( programs === undefined )` guard carried the census's
    // `keyed-collection(map, string, dynamic)`. Two authorities over one
    // cell, surfacing as an unsatisfiable `binding-read-conversion` per
    // read. Neither census is wrong about what it looked at; the collection
    // census simply looked at more (`programs.set( programCacheKey, ... )`
    // says what K is, the stored value's type does not), so it goes first.
    // It answers for a far narrower set of nodes than the bag census does --
    // only where a collection was actually bound for this exact owner,
    // allocation or read -- so this does not take work away from bags
    // generally, only where both describe one storage.
    name: 'inferred-collection-type-arguments',
    // Every one of these five is also a form `bag-shape` serves, which is what
    // makes the collection-before-bag order above load-bearing rather than
    // incidental: on exactly these kinds both rules can answer for one node.
    // The prose said so; the two form lists now make it checkable.
    forms: [
      ts.SyntaxKind.NewExpression,
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.PropertyDeclaration,
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.PropertyAccessExpression,
      ts.SyntaxKind.Parameter,
      ts.SyntaxKind.AsExpression,
      ts.SyntaxKind.TypeAssertionExpression,
      ts.SyntaxKind.CallExpression
    ],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      const inferredCollection = inferredCollectionTypeArgumentsAt(
        this.collections,
        this.table,
        (a0) => view.typeOf(a0),
        this.bags,
        this.layoutTypeAt(node),
        node,
        (value) => view.closedRecordCallResultAt(value),
        this.layoutTypeAt
      )
      if (inferredCollection) return inferredCollection
      return null
    }
  },
  {
    // The position's own statement, where the census had no writes to read
    // and the allocation itself states nothing -- and the syntax that carries
    // that allocation, unchanged, to the call the checker resolved off its
    // own dynamic reading. See `statedCollectionTypeAt`.
    name: 'stated-collection',
    forms: [
      ts.SyntaxKind.NewExpression,
      ts.SyntaxKind.ParenthesizedExpression,
      ts.SyntaxKind.BinaryExpression,
      ts.SyntaxKind.CallExpression
    ],
    resolve(node) {
      const statedCollection = statedCollectionTypeAt(this.checker, node)
      if (statedCollection) return this.typeOf(statedCollection)
      return null
    }
  },
  {
    // The same statement for `new Array(n)`, whose ambient overload is
    // `any[]` for the identical reason a bare `new Map()` is `Map<any,
    // any>`. See `contextualArrayConstructTypeAt`. An assignment carries it
    // to the cell's merge through `right-hand-value`, so
    // only the allocation itself needs a form here.
    name: 'contextual-array-construct',
    forms: [ts.SyntaxKind.NewExpression],
    resolve(node) {
      const contextualArray = contextualArrayConstructTypeAt(this.checker, node)
      if (contextualArray) return this.typeOf(contextualArray)
      return null
    }
  },
  {
    // The receiver's own type is not enough: `Map`/`WeakMap`'s `get` is a
    // prototype call, and a prototype call's result comes from the callee's
    // SIGNATURE -- which the checker instantiates from the receiver
    // EXPRESSION's type, not from what this compiler selected for it. See
    // `collectionMemberResultTypeAt` (`structural-array-element.ts`).
    name: 'collection-member-result',
    forms: [ts.SyntaxKind.CallExpression],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      const collectionMember = collectionMemberResultTypeAt(
        this.collections,
        this.table,
        (a0) => view.typeOf(a0),
        this.bags,
        this.layoutTypeAt,
        node,
        (value) => view.closedRecordCallResultAt(value)
      )
      if (collectionMember) return collectionMember
      return null
    }
  },
  {
    name: 'bag-shape',
    // A JS field written `this.field = {}` in a constructor makes the ASSIGNMENT
    // the field symbol's declaration as far as the checker is concerned, which
    // is why an `=` BinaryExpression is an owner form here and not only a
    // VariableDeclaration.
    forms: [
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.PropertyDeclaration,
      ts.SyntaxKind.Parameter,
      ts.SyntaxKind.BinaryExpression,
      ts.SyntaxKind.CallExpression,
      ts.SyntaxKind.NewExpression,
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.PropertyAccessExpression,
      ts.SyntaxKind.ElementAccessExpression,
      ts.SyntaxKind.ObjectLiteralExpression
    ],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      const inferredBag = bagShapeTypeAt(this.table, (a0) => view.typeOf(a0), this.bags, node)
      if (inferredBag) return inferredBag
      return null
    }
  },
  {
    name: 'rest-parameter-array-element',
    forms: [ts.SyntaxKind.Parameter, ts.SyntaxKind.Identifier],
    resolve(node) {
      // Real call-site evidence (`parameter-bindings.ts`'s `restElementTypeAt`,
      // joined over every reachable caller's actual arguments) outranks the
      // checker's own contextual-tuple widening -- the same priority an
      // ordinary parameter's census answer already has over a bare checker
      // guess. `structural-parts.ts`'s `parameterOf` asks the identical
      // question the identical way, so the ABI and this body-side reference
      // to the same parameter cannot disagree about which one answered.
      // In `parameterOf`'s own order: census evidence, then the rest
      // storage element, then the unannotated-tuple widening.
      const restElement =
        censusRestElementAt(this.checker, this.identities, this.parameters, node) ??
        restStorageElementAt(this.checker, this.identities, node, (type) => this.instantiatedMembers.through(type)) ??
        restParameterArrayElementAt(this.checker, this.identities, node, this.layoutTypeAt)
      if (restElement) return this.table.intern({ kind: 'array', element: this.typeOf(restElement), readonly: false, extension: [] })
      const copyImage = restParameterCopyImageAt(this.checker, this.identities, node, (type) => this.instantiatedMembers.through(type))
      return copyImage ? this.typeOf(copyImage) : null
    }
  },
  {
    name: 'implied-pattern-array-element',
    // NOT ObjectBindingPattern, though `impliedPatternParameterOf` admits one:
    // the pattern it finds IS this node, and the caller then requires the
    // parameter's name to be an ARRAY pattern, so an object pattern can never
    // reach a non-null answer here.
    forms: [ts.SyntaxKind.Parameter, ts.SyntaxKind.ArrayBindingPattern],
    resolve(node) {
      const impliedElement = impliedPatternArrayElementAt(this.checker, this.parameters, node)
      if (impliedElement) return this.table.intern({ kind: 'array', element: this.typeOf(impliedElement), readonly: false, extension: [] })
      return null
    }
  },
  {
    // A name bound to ONE function but annotated with an overloaded type.
    // `physicalOverloadTypeAt` states the rule; asked here, at the binding,
    // because the allocation already answers it from the initializer and the
    // two must not disagree about how many conventions one value has.
    name: 'physical-overload',
    forms: [
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.PropertyDeclaration,
      ts.SyntaxKind.PropertyAssignment,
      ts.SyntaxKind.ImportSpecifier,
      ts.SyntaxKind.ExportSpecifier,
      ts.SyntaxKind.ImportClause,
      ts.SyntaxKind.Identifier
    ],
    resolve(node) {
      const physical = physicalOverloadTypeAt(this.checker, node, this.parameters)
      if (physical) return this.typeOf(physical)
      return null
    }
  },
  {
    // `new String(x) as T` -- the same shape one type-object over. See `physicalStringObjectTypeAt`.
    name: 'physical-string-object',
    forms: [
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.PropertyDeclaration,
      ts.SyntaxKind.PropertyAssignment,
      ts.SyntaxKind.Identifier
    ],
    resolve(node) {
      const stringObjectPhysical = physicalStringObjectTypeAt(this.checker, node, this.parameters)
      if (stringObjectPhysical) return this.typeOf(stringObjectPhysical)
      return null
    }
  },
  {
    // `const Alias: CtorType = Cls as unknown as CtorType` holds `Cls`'s own
    // constructor: the assertions allocate nothing, heritage and `super()`
    // already read through them (`transparentConstClassAliasTarget`), and
    // the cell answering the annotation instead asked for a conversion of a
    // class constructor into a structural construct signature no class
    // constructor has (a class re-exported through such a double cast).
    name: 'physical-class-alias',
    forms: [ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const target = ts.isVariableDeclaration(node)
        ? transparentClassAliasDeclarationTarget(this.checker, node)
        : transparentConstClassAliasTarget(this.checker, node as ts.Identifier)
      return target ? this.typeOf(this.checker.getTypeAtLocation(target)) : null
    }
  },
  {
    // The checker's constraint erasure over this copy's own binding. Guarded
    // on the substitution actually resolving: a generic whose copy binds
    // nothing has no better answer than the constraint, and answering with a
    // naked parameter there would trade a wide carrier for no carrier.
    name: 'constraint-erased-parameter',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      const erased = constraintErasedParameterAt(this.checker, node)
      if (erased !== null && this.substituteTypeParameter(erased) !== erased) return this.typeOf(erased)
      return null
    }
  },
  {
    name: 'reaching-parameter-replacement',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      return ts.isIdentifier(node) ? this.reachingParameterTypeAt(node) : null
    }
  },
  {
    name: 'inferred-binding-with-stale-checker-narrowing',
    forms: [ts.SyntaxKind.Identifier, ts.SyntaxKind.VariableDeclaration],
    resolve(node) {
      const absence = ts.TypeFlags.Null | ts.TypeFlags.Undefined
      const stale = absence | ts.TypeFlags.Never
      const script = (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0
      if (!script && !ts.isIdentifier(node)) return null
      const raw = this.checker.getTypeAtLocation(node)
      if (!(raw.flags & (script ? stale | ts.TypeFlags.Any : ts.TypeFlags.Never))) return null
      const declaration = ts.isVariableDeclaration(node)
        ? node
        : ts.isIdentifier(node)
          ? this.checker.getSymbolAtLocation(node)?.valueDeclaration
          : undefined
      if (
        !declaration ||
        !ts.isVariableDeclaration(declaration) ||
        declaration.name === node ||
        !declaration.initializer ||
        ts.getJSDocType(declaration) !== undefined
      )
        return null
      const initializer = declaration.initializer
      const conditional = ts.isConditionalExpression(initializer)
      if (!conditional && (raw.flags & stale) === 0) return null
      const read = this.layoutTypeAt(node)
      const immutable = (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0
      // An impossible narrowing of a null-only binding can still appear in
      // the CFG. The load uses its actual cell, not never's undefined carrier.
      if (!script) {
        if (!immutable || !(read.flags & ts.TypeFlags.Never) || !(this.checker.getTypeAtLocation(declaration).flags & ts.TypeFlags.Null))
          return null
        const storage = this.typeAt(declaration)
        const shape = this.table.isOpen(storage) ? null : this.table.get(storage).shape
        return shape?.kind === 'primitive' && shape.primitive === 'null' ? storage : null
      }
      let held: StructuralTypeId
      if (
        ((read.flags & stale) !== 0 || (conditional && (read.flags & ts.TypeFlags.Any) !== 0)) &&
        (conditional ||
          ((ts.isPropertyAccessExpression(initializer) || ts.isElementAccessExpression(initializer)) &&
            (this.checker.getTypeAtLocation(initializer).flags & absence) !== 0)) &&
        this.flow &&
        (node === declaration || (ts.isIdentifier(node) && variableInitializationPrecedesRead(this.checker, this.flow, declaration, node)))
      ) {
        const values = localBindingValuesOf(this.flow, declaration)
        if (values?.length !== 1 || values[0] !== declaration.initializer) return null
        // The binding stores what the initializer actually publishes. The
        // checker's null seed and its derived bottom type predate that layout.
        if (conditional) {
          const merge = this.recoverInferredConditionalTypeAt(initializer)
          if (merge === null) return null
          held = merge
        } else held = this.typeAt(initializer)
      } else {
        if (node === declaration || !immutable || (read.flags & ts.TypeFlags.Never) === 0) return null
        // A reachable read of an immutable cell still loads its actual value.
        held = this.typeAt(declaration)
      }
      if (this.table.isOpen(held)) return null
      const shape = this.table.get(held).shape
      return shape.kind === 'unresolved' || (shape.kind === 'primitive' && shape.primitive === 'never') ? null : held
    }
  },
  {
    // A structural parameter can carry both its declared record and concrete
    // class instances. The checker knows only the declared record. Storing
    // a conditional in an inferred const must not select that smaller union
    // and discard the class before the first read of a common property.
    name: 'conditional-local-class-arms',
    forms: [ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.Identifier],
    resolve(node) {
      const local = ts.isVariableDeclaration(node)
        ? node
        : ts.isIdentifier(node)
          ? this.checker.getSymbolAtLocation(node)?.valueDeclaration
          : undefined
      if (
        !local ||
        !ts.isVariableDeclaration(local) ||
        local.type ||
        !ts.isIdentifier(local.name) ||
        !local.initializer ||
        !ts.isConditionalExpression(local.initializer) ||
        !ts.isVariableDeclarationList(local.parent) ||
        !(local.parent.flags & ts.NodeFlags.Const) ||
        ts.getJSDocType(local)
      )
        return null
      const declared = this.checker.getTypeAtLocation(local)
      if (!declared.isUnion() || !declared.types.every((arm) => arm.flags & ts.TypeFlags.Object)) return null
      // Respect a control-flow narrowing at the read.
      if (node !== local && this.checker.getTypeAtLocation(node) !== declared) return null
      const branches = [local.initializer.whenTrue, local.initializer.whenFalse]
      if (!branches.some((branch) => ts.isIdentifier(branch) && this.parameters.unionArmsAt(branch)?.some((arm) => arm.isClass())))
        return null
      return this.recoverInferredConditionalTypeAt(local.initializer)
    }
  },
  {
    // The local-writer census reads the initializer before there is a
    // computation operation to cite. Recover the same merge from its actual
    // branches when JavaScript inference erased the selected value.
    name: 'inferred-conditional-result',
    forms: [ts.SyntaxKind.ConditionalExpression],
    resolve(node) {
      if (
        !ts.isConditionalExpression(node) ||
        (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
        (this.checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0
      )
        return null
      return this.recoverInferredConditionalTypeAt(node)
    }
  },
  {
    // A disagreement the census resolved to a SYNTHESIZED union.
    // `unionArmsAt`'s own comment says why this is not a `ts.Type`
    // (`getUnionType` is not public); the structural union is built at
    // the one place `table.intern` and this copy's `typeOf` are both in
    // scope, where the plain `bound` fallback would have found nothing
    // and fallen through to `any`.
    name: 'parameter-union-arms',
    // The union of four composed censuses -- parameter, return, local, field --
    // each of which owns a different slice of this list.
    forms: [
      ts.SyntaxKind.Parameter,
      ts.SyntaxKind.Identifier,
      ts.SyntaxKind.VariableDeclaration,
      ts.SyntaxKind.PropertyDeclaration,
      ts.SyntaxKind.PropertyAccessExpression,
      ts.SyntaxKind.FunctionDeclaration,
      ts.SyntaxKind.FunctionExpression,
      ts.SyntaxKind.ArrowFunction,
      ts.SyntaxKind.MethodDeclaration,
      ts.SyntaxKind.GetAccessor,
      ts.SyntaxKind.CallExpression,
      ts.SyntaxKind.NewExpression
    ],
    resolve(node) {
      // Bound once: an arrow below reads it, and an arrow closes over a
      // local but not over this method's `this`.
      const view = this
      const unionArms = this.parameters.unionArmsAt(node)
      // A map arm the collection census bound for this cell is that map, not
      // the checker's `Map<any, any>` (`inferredCollectionTypeArgumentsAt`).
      const armType = (arm: ts.Type): StructuralTypeId =>
        inferredCollectionTypeArgumentsAt(
          view.collections,
          view.table,
          (a0) => view.typeOf(a0),
          view.bags,
          arm,
          node,
          (value) => view.closedRecordCallResultAt(value),
          view.layoutTypeAt
        ) ?? view.typeOf(arm)
      // One arm is a read the checker's flow narrowed to that arm of the
      // cell (`parameter-bindings.ts`'s `flowArmOf`): the arm, not a union.
      if (unionArms && unionArms.length === 1) return armType(unionArms[0]!)
      if (unionArms) return this.table.intern({ kind: 'union', members: unionArms.map(armType) })
      return null
    }
  },
  {
    name: 'dynamic-object-boundary',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      const dynamicObjectBoundary = this.dynamicObjectBoundaryAt(node)
      if (dynamicObjectBoundary) return this.typeOf(dynamicObjectBoundary)
      return null
    }
  },
  {
    name: 'unplaced-hoisted-read',
    forms: [ts.SyntaxKind.Identifier],
    resolve(node) {
      const unplacedHoistedRead = this.unplacedHoistedReadAt(node)
      if (unplacedHoistedRead) return this.typeOf(unplacedHoistedRead)
      return null
    }
  }
]

/**
 * One structural view: the mapper for one specialization path.
 *
 * A class rather than a closure because a compile builds one per path -- 907 on
 * a 48K-line app -- and keeps every one to the end of production, the
 * frontend's peak. As a closure each view held its own copy of every resolver
 * function (~160) plus a rule object and resolver per structural rule; as an
 * instance it holds only its state, and the code is shared on the prototype
 * and in `structuralRules` above.
 */
class StructuralView extends StructuralViewInputs {
  private readonly recordArrayWatch = process.env.GEA_DEBUG_ARRAY_STORAGE_BINDING
  private readonly typeParameterSubstitution = createTypeParameterSubstitution(
    this.identities,
    this.instantiations,
    this.specializations,
    this.bindingPath
  )
  readonly boundByPath = this.typeParameterSubstitution.boundByPath
  readonly censusBindingOf = this.typeParameterSubstitution.bindingOf
  readonly substituteTypeParameter = this.typeParameterSubstitution.substituteTypeParameter
  // What a parameter holds is a fact about the COPY this view describes: a
  // generic body's copies are called with different carriers. Scoped once,
  // here, so the ABI slot and every body read in this view ask one census.
  readonly parameters = parameterCensusForCopy(this.programParameters, this.path)
  // A type under translation must resolve to its anchor rather than recursing:
  // `interface Node { next: Node }` would otherwise never terminate.
  readonly inProgress = new Map<ts.Type, StructuralTypeId>()
  readonly completed = new Map<ts.Type, StructuralTypeId>()
  /** Self-reference with no declared name to anchor on -- a recursive type alias. See `structural-self-reference.ts`. */
  readonly walking = new Set<ts.Type>()
  // Created on the first self-referential type. A mapper is built per view --
  // 907 of them on a 48K-line app -- and almost none ever meets one, so these
  // and the per-view tables below marked the same way were each an empty
  // hash table per view for the whole compile.
  selfReferential: Set<ts.Type> | undefined
  /**
   * Every memo an in-flight attempt has written, so an unwind can take them
   * back. A stale citation, not a missing one: an unwound frame's memos are
   * keyed by checker type and survive, and the shapes behind them were interned
   * with the ABANDONED anchor inside -- so the retry's correct answer sits in
   * the table unused while the first attempt's conclusion outranks it. lib.dom's
   * `window` is the standing case (`Window & typeof globalThis`, `Window`
   * abandoned partway through): mentioning it at all selected a carrier
   * containing `unresolved(...)`. `null` when nothing is in flight.
   */
  journal: ts.Type[] | null = null
  selfReferentialKeys: Map<ts.Type, string> | undefined

  unresolved(reason: string, fallback?: 'erased-type-expression'): StructuralTypeId {
    return this.table.intern({ kind: 'unresolved', reason, ...(fallback ? { fallback } : {}) })
  }

  private readonly leafKeying = createLeafKeying(this.identities, this.checker)
  readonly keyOfSymbol = this.leafKeying.keyOfSymbol
  private readonly receiverResolver = createReceiverResolver(
    this.checker,
    (node) => this.layoutTypeAt(node),
    this.declaredMembers,
    this.flow
  )
  readonly implicitReceiverOf = this.receiverResolver.implicitReceiverOf
  readonly declaredMemberResultOf = this.receiverResolver.declaredMemberResultOf

  /**
   * The object half of a `T[K]`, resolved the way this copy resolves a bare `T`.
   *
   * The `TypeParameter` branch of `translate` answers a parameter in three
   * steps -- what this copy binds, what the program-wide census binds, and the
   * author's own DEFAULT -- and only the first of those reached here, so a
   * parameter answered by either of the other two carried a `T[K]` that had
   * nothing left to refuse with. A `class App<E extends Env = Env, ...>` that
   * nothing ever instantiates as `App<Something>` is the case: every
   * `E['Bindings']` in its methods asked about a parameter whose answer is its
   * default, `Env`, and got the refusal instead.
   *
   * The default is the language's own substitution, not a guess: a reference
   * that omits the argument IS the default, and the checker has already typed
   * every such reference that way. Answering `T[K]` with anything else would
   * put this layer and the checker into disagreement about one expression.
   *
   * A fourth step is NOT here but at the access itself
   * (`memberTypesThroughBound`): the declared upper bound. It belongs there
   * rather than here because the same rule answers a case this function's
   * shape cannot see -- an object type that is not a parameter at all.
   */
  resolvedObjectType(objectType: ts.Type): ts.Type {
    const substituted = this.substituteTypeParameter(objectType)
    if (substituted !== objectType) return substituted
    if ((objectType.flags & ts.TypeFlags.TypeParameter) === 0) return objectType
    const symbol = objectType.getSymbol()
    const declaration = symbol ? this.identities.declarationOfSymbol(symbol) : null
    if (!declaration || !ts.isTypeParameterDeclaration(declaration) || !declaration.default) return objectType
    // The instantiated default where the checker has one -- see the type-parameter
    // branch of `translate` below for why the declaration node alone is wrong.
    return this.checker.getDefaultFromTypeParameter(objectType) ?? this.checker.getTypeFromTypeNode(declaration.default)
  }

  /**
   * `T & {}` with `T := A | B | undefined` is `(A & {}) | (B & {}) |
   * (undefined & {})`, which is `A | B`.
   *
   * TypeScript distributes an intersection over its union members when it
   * BUILDS one (`getIntersectionType`), so the checker never hands this
   * mapper an intersection with a union member of its own -- until a copy
   * substitutes a union for the type parameter the checker left in place.
   * tsc's `assertIsDefined<T>(value: T)` and `cast<TOut extends TIn, TIn>`
   * narrow `value` to `T & {}`, and every copy bound to a union read an
   * intersection with a union member, which no record layout can hold: ~400
   * rows of "no primitive for an intersection whose member is not a record
   * shape" on the tsc self-compile. This is the checker's own reduction,
   * applied after substitution: distribute, drop `unknown` and the empty
   * object type (both intersect as identity), and reduce a product that pairs
   * an absence with anything else, or two primitives of different domains, to
   * `never`, which the union then drops. Only an UNNAMED intersection
   * distributes: a declared one keeps its name as its layout anchor.
   */
  // A recursive declaration is deliberately visible by id before its shape
  // exists. It is an atomic member until the frame that reserved it completes
  // it; inspecting it here violates the table's anchor protocol, while
  // retaining its id in each distributed product preserves the recurrence.
  closedShapeAt(id: StructuralTypeId): StructuralShape | null {
    return this.table.isOpen(id) ? null : this.table.get(id).shape
  }

  distributedIntersectionOf(members: readonly StructuralTypeId[]): StructuralTypeId | null {
    if (!members.some((member) => this.closedShapeAt(member)?.kind === 'union')) return null
    let products: StructuralTypeId[][] = [[]]
    for (const member of members) {
      const shape = this.closedShapeAt(member)
      const choices = shape?.kind === 'union' ? shape.members : [member]
      products = products.flatMap((product) => choices.map((choice) => [...product, choice]))
      if (products.length > 512) return null
    }
    const arms: StructuralTypeId[] = []
    for (const product of products) {
      const arm = this.reducedIntersectionOf(product)
      if (arm !== null && !arms.includes(arm)) arms.push(arm)
    }
    const only = arms[0]
    if (only === undefined) return this.typeOf(this.checker.getNeverType())
    return arms.length === 1 ? only : this.table.intern({ kind: 'union', members: arms })
  }

  /**
   * `reducedIntersectionOf` for a product with no union member, answered only
   * when the reduction leaves a single member (`X & unknown`, `X & {}`) or
   * `never` (`X & undefined`, `number & string`): `null` for `never`,
   * `undefined` when the product still has several members and keeps the
   * checker's own reconciliation instead.
   */
  /**
   * The declared object type an intersection restates exactly: a member is a
   * `Pick`/`Omit` of `D` (`D` is its alias's first type argument) and the
   * intersection's properties are `D`'s, one for one, with identical types
   * and optionality (readonly-ness is no part of a layout). `null` for anything else -- a class is
   * nominal and never restated structurally.
   */
  restatedDeclaredOf(type: ts.IntersectionType): ts.Type | null {
    for (const part of type.types) {
      const source = part.aliasTypeArguments?.[0]
      if (source === undefined || !source.isClassOrInterface() || ((source.symbol?.flags ?? 0) & ts.SymbolFlags.Interface) === 0) continue
      const wanted = this.checker.getPropertiesOfType(source)
      const have = this.checker.getPropertiesOfType(type)
      if (wanted.length === 0 || wanted.length !== have.length || this.checker.getIndexInfosOfType(type).length !== 0) continue
      const restates = wanted.every((property) => {
        const other = have.find((candidate) => candidate.name === property.name)
        return (
          other !== undefined &&
          (property.flags & ts.SymbolFlags.Optional) === (other.flags & ts.SymbolFlags.Optional) &&
          this.checker.getTypeOfSymbol(property) === this.checker.getTypeOfSymbol(other)
        )
      })
      if (restates && this.checker.getIndexInfosOfType(source).length === 0) return source
    }
    return null
  }

  collapsedIntersectionOf(members: readonly StructuralTypeId[]): StructuralTypeId | null | undefined {
    const primitiveMember = members.some((member) => {
      const shape = this.closedShapeAt(member)
      return (
        shape !== null &&
        (shape.kind === 'primitive' ||
          shape.kind === 'literal' ||
          (shape.kind === 'object' && shape.members.length === 0 && shape.index.length === 0))
      )
    })
    if (!primitiveMember) return undefined
    const reduced = this.reducedIntersectionOf(members)
    if (reduced === null) return null
    return members.includes(reduced) ? reduced : undefined
  }

  /** One product of the distribution, reduced as the checker reduces an intersection; `null` is `never`. */
  reducedIntersectionOf(product: readonly StructuralTypeId[]): StructuralTypeId | null {
    const isIdentity = (shape: StructuralShape): boolean =>
      (shape.kind === 'primitive' && shape.primitive === 'unknown') ||
      (shape.kind === 'object' && shape.members.length === 0 && shape.index.length === 0)
    const kept = [...new Set(product)].filter((member) => {
      const shape = this.closedShapeAt(member)
      return shape === null || !isIdentity(shape)
    })
    const first = product[0]
    if (kept.length === 0) return first ?? null
    const domains = kept.map((member) => {
      const shape = this.closedShapeAt(member)
      if (shape === null) return null
      if (shape.kind === 'primitive') return shape.primitive
      if (shape.kind === 'literal') return shape.primitive
      return null
    })
    if (domains.includes('never')) return null
    const primitives = new Set(domains.flatMap((domain) => (domain === null ? [] : [domain])))
    if (primitives.size > 1) return null
    const absent = [...primitives].some((domain) => domain === 'undefined' || domain === 'null' || domain === 'void')
    if (absent && kept.length > 1) return null
    const only = kept[0]
    if (kept.length === 1 && only !== undefined) return only
    if (kept.some((member) => this.closedShapeAt(member)?.kind === 'union')) return this.distributedIntersectionOf(kept)
    return this.table.intern({ kind: 'intersection', members: kept, declaration: null, resolved: null })
  }

  /**
   * The index half of `T[K]`, resolved the way `resolvedObjectType` resolves
   * the object half: the copy's binding first, then the parameter's own
   * constraint. `readPackageJsonField<K extends MatchingKeys<PackageJson,
   * string | undefined>>(json, fieldName: K): PackageJson[K]` (tsc's
   * moduleNameResolver.ts) is the shape -- the OBJECT is a plain interface
   * and only the index is a parameter, which the object-side substitution
   * alone never touched, so every copy refused "an indexed access whose
   * object type is still a type parameter" for an access whose object type
   * never was one. A copy bound to `"types"` reads `PackageJson["types"]`;
   * the value-use copy reads the constraint, the checker-evaluated union of
   * the matching keys, which `keysOf` enumerates as it does any literal
   * union. A union index is left as written for the same enumerator.
   */
  resolvedIndexType(indexType: ts.Type): ts.Type {
    const substituted = this.substituteTypeParameter(indexType)
    if (substituted !== indexType) return substituted
    if ((indexType.flags & ts.TypeFlags.TypeParameter) === 0) return indexType
    const bound = this.checker.getBaseConstraintOfType(indexType)
    return bound && bound !== indexType ? bound : indexType
  }

  /**
   * Whether a type is, or contains, a form the checker left DEFERRED -- a
   * conditional it could not evaluate, an unresolved indexed access, a
   * substitution. Such a type's base constraint is a fallback rather than a
   * statement, which is the distinction `memberTypesThroughBound` turns on.
   */
  carriesDeferredForm(type: ts.Type, depth = 0): boolean {
    if (depth > 8) return false
    const deferred = ts.TypeFlags.Conditional | ts.TypeFlags.IndexedAccess | ts.TypeFlags.Substitution
    if ((type.flags & deferred) !== 0) return true
    if (type.isUnion() || type.isIntersection()) return type.types.some((part) => this.carriesDeferredForm(part, depth + 1))
    return false
  }

  /**
   * `T[K]`'s member types read off `T`'s declared UPPER BOUND, for the object
   * types whose own shape cannot answer.
   *
   * A bound is information, not its absence. `E extends Env` states that every
   * `E` this program can produce is an `Env`, so every `E['Bindings']` is one
   * of `Env['Bindings']`'s own members -- and answering with those is
   * answering with a type every instantiation's value satisfies, which is
   * exactly what a storage carrier has to be. The alternative was a bottom
   * carrier, which is not a cell at all.
   *
   * The case that forced it is not a naked parameter, which is why this is not
   * inside `resolvedObjectType`. A fluent builder chain can substitute `E` with
   * a growing INTERSECTION -- `IfAnyThenEmptyObject<E extends Env ? Env extends
   * E ? {} : E : E> & IfAnyThenEmptyObject<E2 ...> & {}`, one arm per chained
   * call in the program -- because every call returns a builder whose
   * environment merges the last one's. Substitution resolves `E` to that intersection
   * perfectly well; what cannot answer `['Bindings']` is the intersection,
   * whose constituents are CONDITIONAL types the checker leaves deferred while
   * `E` is generic. Its base constraint is `{}`, the empty environment the
   * declaration states, and `{}` declares no `Bindings` -- so the access is
   * `undefined`, which is what `indexedAccessMemberTypes` already answers for
   * a missing key on a real object type.
   *
   * `getBaseConstraintOfType` rather than `getConstraintOfType`: a constraint
   * can itself be a type parameter (`<A, B extends A>`), and a carrier needs
   * the bound that is no longer one. A type with no constraint answers
   * `undefined` and the caller keeps its refusal -- nothing was stated, so
   * there is nothing to resolve against. `any`/`unknown` as the bound keeps it
   * too: those are answered above, where the object type itself is the top
   * type, and reaching them through a bound would turn "nothing is stated"
   * into a claim about members.
   */
  memberTypesThroughBound(objectType: ts.Type, indexType: ts.Type): readonly ts.Type[] | null {
    const bound = this.checker.getBaseConstraintOfType(objectType)
    if (!bound || bound === objectType) return null
    if ((bound.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return null
    // An EMPTY bound over a DEFERRED type states nothing, and must not be read
    // as stating absence. `indexedAccessMemberTypes` answers a missing key with
    // `undefined` -- the language's own answer, and the right one for a real
    // object type that genuinely declares no such member. `{}` arrived at as
    // the constraint of a conditional the checker could not evaluate is a
    // different fact wearing the same shape: it is TypeScript's fallback, not
    // the author's claim. A field `env: E['Bindings'] = {}` is where the two
    // part company -- in the copy whose object type is the builder chain's
    // intersection of deferred conditionals, absence would carrier the field as
    // `undefined`, a cell that provably cannot hold the initializer written on
    // the very same line. `unknown` is what is actually known there, and it is
    // a cell.
    if (
      this.carriesDeferredForm(objectType) &&
      bound.getProperties().length === 0 &&
      this.checker.getIndexInfosOfType(bound).length === 0
    ) {
      return [this.checker.getUnknownType()]
    }
    return indexedAccessMemberTypes(this.checker, bound, indexType)
  }

  // `getMinArgumentCount` is checker-internal. The public answer is the count of
  // leading parameters the call site must supply: everything before the first
  // optional, defaulted, or rest parameter.
  // What a suppressed type error stores beyond a cell's declared type is one
  // more native arm of every place its value provably reaches -- see
  // `suppressed-write-arms.ts`. Keyed by node and member, never by the union
  // TYPE: `ClientSession | undefined` is one checker type for every slot in
  // the program, and only this flow holds the foreign value.
  withForeignArms(id: StructuralTypeId, arms: readonly ts.Type[] | null): StructuralTypeId {
    if (arms === null) return id
    const shape = this.table.isOpen(id) ? null : this.table.get(id).shape
    if (shape?.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown')) return id
    const members = shape?.kind === 'union' ? [...shape.members] : [id]
    const before = members.length
    for (const arm of arms) {
      const armId = this.typeOf(arm)
      if (!members.includes(armId)) members.push(armId)
    }
    return members.length === before ? id : this.table.intern({ kind: 'union', members })
  }
  // The signature side of a followed parameter: its ABI slot and the body's
  // binding (`typeAt` on the same declaration) must name one carrier.
  suppressedWriteParameterAt(parameter: ts.ParameterDeclaration): StructuralTypeId | null {
    const arms = this.suppressedWrites.armsAt(parameter)
    return arms === null ? null : this.withForeignArms(this.typeOf(this.checker.getTypeAtLocation(parameter)), arms)
  }
  dictionaryStorageType(fact: FreshDictionaryStorageFact): StructuralTypeId {
    const entries = [...new Set(fact.component.values.map((a0) => this.typeOf(a0)))]
    const value = entries.length === 1 ? entries[0]! : this.table.intern({ kind: 'union', members: entries })
    return this.table.intern({
      kind: 'object',
      members: [],
      membersDropped: false,
      index: [{ key: fact.key, value, readonly: false }]
    })
  }
  replaceDictionaryArms(type: ts.Type, fact: FreshDictionaryStorageFact): StructuralTypeId | null {
    const arms = type.isUnion() ? type.types : [type]
    if (!arms.some((arm) => dictionaryArmIndexOf(this.checker, arm)?.key === fact.key)) return null
    const storage = this.dictionaryStorageType(fact)
    const members = [
      ...new Set(arms.map((arm) => (dictionaryArmIndexOf(this.checker, arm)?.key === fact.key ? storage : this.typeOf(arm))))
    ]
    return members.length === 1 ? members[0]! : this.table.intern({ kind: 'union', members })
  }
  indexedStorageTypeAt(node: ts.Node): StructuralTypeId | null {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const receiverType = this.checker.getTypeAtLocation(node.expression)
      const receivers = receiverType.isUnion() ? receiverType.types : [receiverType]
      const fact = this.freshDictionaries.storageAt(node.expression)
      if (fact && receivers.every((arm) => dictionaryArmIndexOf(this.checker, arm)?.key === fact.key)) {
        const members = fact.component.values.map((a0) => this.typeOf(a0))
        const raw = this.checker.getTypeAtLocation(node)
        const rawArms = raw.isUnion() ? raw.types : [raw]
        if (rawArms.some((arm) => (arm.flags & ts.TypeFlags.Undefined) !== 0)) members.push(this.typeOf(this.checker.getUndefinedType()))
        const unique = [...new Set(members)]
        return unique.length === 1 ? unique[0]! : this.table.intern({ kind: 'union', members: unique })
      }
      return null
    }
    const fact = this.freshDictionaries.storageAt(node)
    if (fact === null) return null
    if (ts.isObjectLiteralExpression(node) || (ts.isCallExpression(node) && isNullPrototypeCreate(this.checker, node)))
      return this.dictionaryStorageType(fact)
    return this.replaceDictionaryArms(this.checker.getTypeAtLocation(node), fact)
  }
  indexedStorageResultAt(node: ts.Node): StructuralTypeId | null {
    if (!ts.isFunctionLike(node)) return null
    const fact = this.freshDictionaries.resultOf(node)
    const signature = this.checker.getSignatureFromDeclaration(node)
    return fact && signature ? this.replaceDictionaryArms(this.checker.getReturnTypeOfSignature(signature), fact) : null
  }
  readonly mutableFields = createMutableFieldResolver(
    this.checker,
    this.table,
    this.flow,
    (type) => this.typeOf(type),
    (node) => this.typeAt(node),
    this.sourceProof,
    (node) => !readsStatedDynamicValue(this.parameters.statedTypeAt, node.expression),
    (key) => this.parameters.monomorphicNativeConstructorFields?.get(key),
    (receiver) => this.moduleDataCellForReceiver(receiver),
    (receiver) => {
      const parameter = this.flow?.targetOf(receiver)?.declaration
      return parameter && ts.isParameter(parameter) ? this.layoutTypeAt(receiver) : null
    },
    (receiver) => this.layoutTypeAt(receiver),
    (access) => specializedDataReceiverAt(this, access)
  )
  private readonly mutableFieldStorageTypeOf = (symbol: ts.Symbol, stated: StructuralTypeId): StructuralTypeId | null => {
    const declaration = symbol.valueDeclaration
    const arms = declaration && this.parameters.ownedConstructorFieldArmsAt?.(declaration)
    if (arms) return this.table.intern({ kind: 'union', members: [...new Set(arms.map((arm) => this.typeOf(arm)))] })
    const own = this.mutableFields.storageTypeOf(symbol, stated)
    const slots = new Set([own ?? stated])
    // Sharing a native record layout does not merge the allocations.
    // Each original slot still contributes its independently proved writes.
    for (const original of this.storageTypeOf.otherDataMembersOf(symbol)) {
      const floor = this.typeOf(this.checker.getTypeOfSymbol(original))
      const storage = this.mutableFields.storageTypeOf(original, floor)
      if (storage !== null) slots.add(storage)
    }
    return slots.size > 1 ? this.table.intern({ kind: 'union', members: [...slots] }) : own
  }
  private specializedThisDataSlotAt(node: ts.PropertyAccessExpression): StructuralTypeId | null {
    if (node.expression.kind !== ts.SyntaxKind.ThisKeyword || ts.isPropertyAccessChain(node)) return null
    const raw = this.checker.getTypeAtLocation(node.expression)
    const member = this.checker.getPropertyOfType(raw, node.name.text)
    const declaration = member?.valueDeclaration
    if (
      !member ||
      !declaration ||
      !ts.isPropertyDeclaration(declaration) ||
      !declaration.type ||
      !ts.isClassLike(declaration.parent) ||
      !declaration.parent.typeParameters?.length ||
      this.checker.getTypeOfSymbolAtLocation(member, node) !== this.checker.getTypeAtLocation(node)
    )
      return null
    const receiver = this.typeAt(node.expression)
    if (!this.table.reusable(receiver) || this.table.isOpen(receiver)) return null
    const instance = this.table.get(receiver).shape
    if (
      instance.kind !== 'class-instance' ||
      instance.declaration !== this.identities.declarationIdOf(declaration.parent, rootSpecialization) ||
      instance.typeArguments.length === 0 ||
      instance.typeArguments.some((argument) => this.table.isOpen(argument) || !this.table.reusable(argument)) ||
      instance.body === null ||
      this.table.isOpen(instance.body)
    )
      return null
    const body = this.table.get(instance.body).shape
    if (body.kind !== 'object') return null
    // The complete source inventory can list every construction of the
    // generic class. This body operates on one already placed instance.
    // Read its own data slot without pooling other copies' payloads.
    const slot = body.members.find(({ key }) => key.kind === 'string' && key.value === node.name.text)
    if (slot?.accessor !== null || !this.table.reusable(slot.type) || this.table.isOpen(slot.type)) return null
    const stored = this.table.get(slot.type).shape
    if (
      stored.kind === 'union' &&
      stored.members.filter((member) => {
        if (!this.table.reusable(member) || this.table.isOpen(member)) return true
        const arm = this.table.get(member).shape
        return arm.kind !== 'primitive' || (arm.primitive !== 'null' && arm.primitive !== 'undefined')
      }).length > 1
    )
      return null
    // A slot with several present carriers still needs the pointwise read
    // authority. The whole instance layout does not select one of them.
    return slot.type
  }
  readonly mutableFieldReadTypeAt = (node: ts.Node): StructuralTypeId | null => {
    if (ts.isPropertyAccessExpression(node)) {
      const snapshot = this.mutableFields.propertySnapshotTypeAt(node)
      if (snapshot !== null) return snapshot
      const specializedSlot = this.specializedThisDataSlotAt(node)
      if (specializedSlot !== null) return specializedSlot
      const nativeFields = this.parameters.monomorphicNativeConstructorFields?.get(node.name.text)
      if (nativeFields) {
        const native = this.mutableFields.monomorphicConstructorReadAt(node, nativeFields)
        if (native !== null) return native
      }
    }
    if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node) && this.parameters.ownedConstructorFieldArmsAt) {
      const observed = this.parameters.typeAt(node)
      if (!observed || (observed.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
        const receiver = this.layoutTypeAt(node.expression)
        const declaration = this.checker.getPropertyOfType(receiver, node.name.text)?.valueDeclaration
        const arms = declaration && this.parameters.ownedConstructorFieldArmsAt(declaration)
        if (arms) return this.table.intern({ kind: 'union', members: [...new Set(arms.map((arm) => this.typeOf(arm)))] })
      }
    }
    return this.mutableFields.readTypeAt(node)
  }
  readonly propertySnapshotTypeAt = (node: ts.PropertyAccessExpression): StructuralTypeId | null =>
    this.mutableFields.propertySnapshotTypeAt(node)
  private readonly structuralParts = createStructuralParts({
    parameters: this.parameters,
    checker: this.checker,
    identities: this.identities,
    typeOf: (type) => this.typeOf(type),
    layoutTypeAt: (node) => this.layoutTypeAt(node),
    parameterOverrideAt: (parameter) => {
      const override =
        this.callableChoiceStateFormalAt(parameter) ??
        this.typeofCallableActionTypeAt(parameter) ??
        this.lateSourceParameterTypeAt(parameter) ??
        this.mutableFields.constructorStorageParameterTypeAt(parameter) ??
        this.physicalFieldComparisonFormalAt(parameter) ??
        this.physicalNamedReadFormalAt(parameter) ??
        this.nativeSidecarPayloadParameterAt(parameter) ??
        this.originalRecordInitializerParameterAt(parameter) ??
        this.lateReturnedRecordParameterTypeAt(parameter) ??
        this.sourceSelectedParameterTypeAt(parameter) ??
        this.indexedStorageTypeAt(parameter) ??
        this.inferredArrayStorageTypeAt(parameter) ??
        this.refusedArrayParameterTypeAt(parameter) ??
        this.prototypeObjectParameterTypeAt(parameter) ??
        this.bivariantSlotParameterAt(parameter) ??
        this.suppressedWriteParameterAt(parameter)
      const watch = this.recordArrayWatch
      if (watch && ts.isIdentifier(parameter.name) && parameter.name.text === watch) {
        const element = this.collections.arrayParameterElementAt(parameter)
        this.traceRecordArrayAt(
          parameter,
          `signature-parameter element=${element ? this.checker.typeToString(element) : 'unpublished'} override=${override ?? 'none'}`
        )
      }
      return override
    },
    implicitArgumentsTypeAt: (declaration, frame) => this.implicitArgumentsSourceTypeAt(declaration, frame),
    resultOverrideAt: (node) =>
      this.moduleDataCellReturnAt(node) ??
      this.privateRecordFactoryResultAt(node) ??
      this.inferredDescriptorResultAt(node) ??
      this.indexedStorageResultAt(node) ??
      this.freshReturnedArrayResultAt(node) ??
      this.inferredArrayResultAt(node) ??
      this.freshCopyCallableResultAt(node) ??
      this.nativeStringCallableResultAt(node) ??
      this.typeofCallableChoiceReturnAt(node) ??
      this.callableChoiceLoopReturnAt(node) ??
      this.completeCallableSumReturnAt(node),
    implicitReceiverOf: this.implicitReceiverOf,
    declaredMemberResultOf: this.declaredMemberResultOf,
    declaredMembers: this.declaredMembers,
    keyOfSymbol: this.keyOfSymbol,
    // Same wrap the body-side rest-parameter reference below performs
    // (`table.intern({ kind: 'array', element: typeOf(restElement), ... })`)
    // exposed to `structural-parts.ts`'s `parameterOf`, which has no `table`
    // of its own -- see `StructuralPartsInput.internArray`'s doc.
    internArray: (element) => this.table.intern({ kind: 'array', element, readonly: false, extension: [] }),
    internUnion: (members) => this.table.intern({ kind: 'union', members }),
    // So `memberOf` can close the same keyed-collection-field gap `typeAt`
    // closes for every other node shape naming the same cell -- see
    // `StructuralPartsInput.collections`'s own doc.
    collections: this.collections,
    table: this.table,
    // The bag census the collection value slot needs -- see
    // `StructuralPartsInput.bags`.
    bags: this.bags,
    closedRecordValueAt: (node) => this.closedRecordCallResultAt(node),
    sloppyAbsence: this.sloppyAbsence,
    mutableFieldStorageTypeOf: this.mutableFieldStorageTypeOf,
    inferredLocalInitializerTypeAt: (expression) =>
      this.localUnions.inferredInitializerTypeAt(expression) ??
      this.nativePropertyInitializerAt?.(expression, (node) => this.typeAt(node)) ??
      null,
    returnedRestValueAt: (read) => {
      const flow = this.flow
      if (!flow || !(ts.isShorthandPropertyAssignment(read.parent) || ts.isPropertyAssignment(read.parent))) return null
      const binding = flow.targetOf(read)?.declaration
      if (!binding || !ts.isVariableDeclaration(binding) || binding.type || binding.initializer) return null
      const owner = ts.findAncestor(read, ts.isFunctionLike)
      if (
        !owner ||
        !ts.isFunctionDeclaration(owner) ||
        owner.type ||
        ts.getJSDocReturnType(owner) ||
        ts.getJSDocType(owner) ||
        callableCompletionValuesOf(flow, owner)?.length !== 1
      )
        return null
      return this.restAssignmentObjectShapeAt(binding)
    },
    initializedRecordValueTypeAt: (read) => this.mutableFields.initializedRecordValueTypeAt(read),
    recordFamilyInitializersOf: (member) => this.storageTypeOf.otherInitializersOf(member),
    foreignArmsOfMember: (symbol, id) => this.withForeignArms(id, this.suppressedWrites.armsOfMember(symbol))
  })
  readonly signatureOf = this.structuralParts.signatureOf
  readonly memberOf = this.structuralParts.memberOf
  readonly indexesOf = this.structuralParts.indexesOf
  readonly tupleElementsOf = this.structuralParts.tupleElementsOf

  private readonly memberRules = createMemberRules(this.identities, this.checker)
  readonly keeperFor = this.memberRules.keeperFor

  /**
   * The shape of a type the LANGUAGE indexes -- a tuple or an Array -- or
   * `null` for anything else.
   *
   * Factored out because there are two places a type can be shaped, and only
   * one of them used to ask this. `Array<T>`'s own members mention
   * `Array<T>` (`concat`, `slice`, `filter` all return one), so an array
   * reached mid-walk is SELF-REFERENTIAL, and the self-referential branch
   * anchored it and then handed it to `buildDeclaredShape` -- which builds
   * the interface's data-only projection, `{ length, [Symbol.unscopables],
   * [number]: T }` with every method dropped. `remember` then cached that
   * against the very `ts.Type` the array branch below owns, so every later
   * mention of the same array got the projection too, and the array branch
   * was never reached again.
   *
   * Reached that way, a `Node[]` carried as a `native-record-ref`: a
   * `const [ first, second, ... ] = nodes` asked for a
   * `destructuring:array-pattern:native-record-ref` helper no manifest
   * claims or should. Array projections of this kind were a small minority
   * against the honest `array-object` carriers -- an ordering leak, not a systemic
   * misclassification, which is exactly why it survived: most arrays are
   * reached from a position that asks the array branch first.
   *
   * `readonly` is `false` for the array case, as it has always effectively
   * been: the old expression was `isArrayLikeType(type) && !isArrayType(type)`
   * evaluated INSIDE an `isArrayType` branch, so it could not be anything
   * else. A `readonly T[]` is `ReadonlyArray<T>`, which `isArrayType` answers
   * `false` for and which reaches neither this helper nor that branch.
   */
  indexedShapeOf(type: ts.Type): StructuralShape | null {
    if (this.checker.isTupleType(type)) {
      const reference = type as ts.TupleTypeReference
      return { kind: 'tuple', elements: this.tupleElementsOf(reference), readonly: reference.target.readonly }
    }
    if (!this.checker.isArrayType(type)) return null
    const element = this.checker.getTypeArguments(type as ts.TypeReference)[0]
    if (!element) return { kind: 'unresolved', reason: 'array type without an element type argument' }
    return { kind: 'array', element: this.typeOf(element), readonly: false, extension: [] }
  }

  /**
   * Whether an interface's heritage reaches the standard `Array` or
   * `ReadonlyArray`, through any chain of source interfaces.
   */
  reachesStandardArray(target: ts.InterfaceType, anchor: ts.Node, visited: Set<ts.Type>): 'array' | 'readonly-array' | null {
    if (visited.has(target)) return null
    visited.add(target)
    for (const base of this.checker.getBaseTypes(target)) {
      if (isStandardInterfaceType(this.checker, anchor, 'Array', base)) return 'array'
      if (isStandardInterfaceType(this.checker, anchor, 'ReadonlyArray', base)) return 'readonly-array'
      // `ConcatArray<T>` is the third spelling of the same object, not a
      // separate shape -- see `arrayHeritageShapeOf`'s own note on why it is
      // recognized directly rather than through heritage.
      if (isStandardInterfaceType(this.checker, anchor, 'ConcatArray', base)) return 'readonly-array'
      const baseTarget = (base as ts.TypeReference).target ?? base
      if (!((baseTarget as ts.ObjectType).objectFlags & ts.ObjectFlags.Interface)) continue
      const reached = this.reachesStandardArray(baseTarget as ts.InterfaceType, anchor, visited)
      if (reached) return reached
    }
    return null
  }

  /** Whether a property is one the standard `Array`/`ReadonlyArray` interfaces themselves declare. */
  isStandardArrayMember(property: ts.Symbol): boolean {
    return (property.declarations ?? []).some((declaration) => {
      const owner = declaration.parent
      return (
        ts.isInterfaceDeclaration(owner) &&
        owner.getSourceFile().isDeclarationFile &&
        (owner.name.text === 'Array' || owner.name.text === 'ReadonlyArray' || owner.name.text === 'ConcatArray')
      )
    })
  }

  /**
   * A BRAND on an array-extending interface -- `" __sortedArrayBrand": any`
   * (TypeScript's `SortedReadonlyArray<T>`) -- names no storage: its type
   * admits no value a program could write, and its name is spelled to be
   * unwritable. The object deriver's `isVacuousBrand` makes the same call for
   * intersections; here the member is simply not part of the extension.
   */
  isArrayBrandMember(property: ts.Symbol, location: ts.Node): boolean {
    const name = property.getName()
    if (!(name.startsWith(' ') || name.startsWith('__'))) return false
    const flags = this.checker.getTypeOfSymbolAtLocation(property, location).flags
    return (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never | ts.TypeFlags.UniqueESSymbol)) !== 0
  }

  /**
   * An interface whose heritage reaches the standard `Array`/`ReadonlyArray`
   * -- TypeScript's own `NodeArray<T> extends ReadonlyArray<T>,
   * ReadonlyTextRange` -- is an ARRAY with extra fields, not an object that
   * happens to carry the array's members as storage. Enumerated as an object
   * it interned `map<U>`, `filter<S>` and the rest as fields whose type
   * parameters no copy ever binds (230 "type parameter ... reached
   * representation without monomorphization" rows on the tsc self-compile,
   * one shape), and the deriver laid out a record for a value every consumer
   * indexes and iterates.
   *
   * The element is the INSTANTIATED number-index type, so `NodeArray<T>` read
   * inside a generic copy still resolves `T` through that copy exactly as
   * `T[]` does. The extension is the interface's own data members -- every
   * property the array interfaces do not themselves declare, so a second base
   * (`ReadonlyTextRange`'s `pos`/`end`) contributes too -- minus brand
   * members, which state nothing storable. `readonly` stays `false` for the
   * same reason `indexedShapeOf` keeps it so: `Array` and `ReadonlyArray`
   * heritage must intern to ONE shape, since `MutableNodeArray<T>` and
   * `NodeArray<T>` are the same object under two spellings.
   */
  arrayHeritageShapeOf(type: ts.Type, location: ts.Node): StructuralShape | null {
    if (!(type.flags & ts.TypeFlags.Object)) return null
    const object = type as ts.ObjectType
    const target = object.objectFlags & ts.ObjectFlags.Reference ? (type as ts.TypeReference).target! : object
    if (!(target.objectFlags & ts.ObjectFlags.Interface)) return null
    // `ConcatArray<T>` is the one standard array interface that reaches
    // neither `Array` nor `ReadonlyArray` through heritage: `lib.es5.d.ts`
    // declares it standalone, with `readonly length`, `readonly [n: number]:
    // T`, `join` and `slice`, and `Array<T>`/`ReadonlyArray<T>`/every tuple
    // satisfy it structurally. It is a SPELLING of the array object, not an
    // object that happens to carry an array's members, and it is where every
    // `Array.prototype.concat(...items: ConcatArray<T>[])` argument lands --
    // so deriving it as a record made `a.concat(b)` refuse the rest pack it
    // had just built (`conversion:array-object(E)->native-record-ref`), for
    // every element type, in every program, e.g.
    // `Object.keys(a).concat(Object.keys(b))` or `nodes.concat(shifted)`.
    if (
      !this.reachesStandardArray(target as ts.InterfaceType, location, new Set()) &&
      !isStandardInterfaceType(this.checker, location, 'ConcatArray', type)
    )
      return null
    const element = this.checker.getIndexTypeOfType(type, ts.IndexKind.Number)
    if (!element) return null
    const extension: StructuralMember[] = []
    for (const property of creationOrderedProperties(this.checker, type, this.parameters)) {
      if (this.isStandardArrayMember(property) || this.isArrayBrandMember(property, location)) continue
      const member = this.memberOf(property, location)
      if (member) extension.push(member)
    }
    return { kind: 'array', element: this.typeOf(element), readonly: false, extension }
  }

  isStandardLibraryOnlyMember(property: ts.Symbol): boolean {
    const declarations = property.getDeclarations() ?? []
    return declarations.length > 0 && declarations.every((node) => node.getSourceFile().hasNoDefaultLib)
  }

  // `structural-creation-order.ts`'s phantoms: the keys a literal-union
  // computed name creates and the checker's type drops, laid out as optional
  // members at the position the literal creates them.
  withPhantomMembers(type: ts.Type, stated: readonly StructuralMember[]): readonly StructuralMember[] {
    const creation = creationOrderOf(this.checker, type, this.parameters)
    if (creation === null || creation.phantoms.size === 0) return stated
    const byName = new Map(stated.flatMap((member) => (member.key.kind === 'string' ? [[member.key.value, member] as const] : [])))
    if (byName.size !== stated.length) return stated
    return creation.order.flatMap((name): StructuralMember[] => {
      const phantom = creation.phantoms.get(name)
      if (phantom === undefined) {
        const member = byName.get(name)
        return member ? [member] : []
      }
      const own = this.checker.getTypeAtLocation(phantom)
      const value = own.isLiteral() || (own.flags & ts.TypeFlags.BooleanLiteral) !== 0 ? this.checker.getBaseTypeOfLiteralType(own) : own
      return [{ key: { kind: 'string', value: name }, type: this.typeOf(value), optional: true, readonly: false, accessor: null }]
    })
  }

  objectShapeOf(
    type: ts.Type,
    location: ts.Node | null,
    members: MemberMode = 'all',
    excluded?: (property: ts.Symbol) => boolean,
    originalDataMembers?: ReadonlyMap<ts.Symbol, ts.Symbol>
  ): StructuralShape {
    // `Object.prototype`'s members are no shape's own data, whichever type
    // carried them here -- see `isGlobalObjectMember`.
    const ordered = creationOrderedProperties(this.checker, type, this.parameters).filter(
      (property) => !isGlobalObjectMember(this.checker, property) && !isInheritedConstructorMember(this.checker, type, property)
    )
    const properties = excluded ? ordered.filter((property) => !excluded(property)) : ordered
    const kept = members === 'all' ? properties : properties.filter(this.keeperFor(properties, members))
    const stated = kept.flatMap((property) => {
      const member = this.memberOf(property, location, originalDataMembers?.get(property))
      return member ? [member] : []
    })
    let mapped = members === 'all' && !excluded ? this.withPhantomMembers(type, stated) : stated
    const indexes = [...this.indexesOf(type)]
    // A single finite computed name contributes one optional slot per
    // possible key. Its inferred string index duplicates those same slots.
    if (!stated.length && mapped.length && indexes.length === 1 && indexes[0]?.key === 'string') {
      const literal = type.getSymbol()?.declarations?.[0]
      if (
        literal &&
        ts.isObjectLiteralExpression(literal) &&
        literal.properties.length === 1 &&
        ts.isPropertyAssignment(literal.properties[0]!) &&
        ts.isComputedPropertyName(literal.properties[0]!.name)
      ) {
        indexes.pop()
        const missing = this.typeOf(this.checker.getUndefinedType())
        mapped = mapped.map((member) => {
          const value = this.table.get(member.type).shape
          const parts = value.kind === 'union' ? value.members : [member.type]
          return parts.includes(missing) ? member : { ...member, type: this.table.intern({ kind: 'union', members: [missing, ...parts] }) }
        })
      }
    }
    const stored = indexes.length === 1 && this.freshDictionaries.absentEntries.get(type)
    if (stored) indexes[0] = { ...indexes[0]!, value: this.typeOf(stored) }
    if (location && ts.isObjectLiteralExpression(location) && members === 'all') {
      const runtimeMembers = mapped.filter((member) => {
        if (member.key.kind !== 'symbol' || member.accessor !== null) return false
        const keyDeclarationId = member.key.declaration
        const property = kept.find((candidate) => {
          const keyDeclaration = symbolKeyDeclarationOf(this.checker, this.identities, candidate)
          return keyDeclaration !== null && this.identities.declarationIdOf(keyDeclaration) === keyDeclarationId
        })
        const declarations = property?.declarations
        // A `: boolean` lambda, not the guard itself: `every` with a type guard would retype the declarations as a narrower array.
        return (
          !!declarations?.length &&
          declarations.every((declaration): boolean => ts.isPropertyAssignment(declaration)) &&
          !declarations[0]!.getSourceFile().isDeclarationFile
        )
      })
      if (runtimeMembers.length) {
        const existing = indexes.findIndex((index) => index.key === 'symbol')
        const prior = existing < 0 ? undefined : indexes[existing]
        const values = [...new Set([...runtimeMembers.map((member) => member.type), ...(prior ? [prior.value] : [])])]
        const value = values.length === 1 ? values[0]! : this.table.intern({ kind: 'union', members: values })
        const index = {
          key: 'symbol' as const,
          value,
          readonly: false,
          runtimeMembers: runtimeMembers.flatMap((member) => (member.key.kind === 'symbol' ? [member.key.declaration] : [])),
          finite: prior === undefined
        }
        if (existing < 0) indexes.push(index)
        else indexes[existing] = index
      }
    }
    return {
      kind: 'object',
      members: mapped,
      index: indexes,
      membersDropped: kept.length !== properties.length
    }
  }

  /**
   * The structure a declared name stands for.
   *
   * A name without a body is a name the later layers cannot lay out, so the body
   * is interned here while the nominal identity is still anchored -- a member
   * that refers back to the declaration resolves to the anchor instead of
   * re-entering translation.
   */
  /**
   * The storage a class instance owns.
   *
   * Only `Property` members: a method and an accessor live on the prototype, so
   * putting either in the instance's structure would claim per-instance storage
   * the language does not allocate, and every instance would carry a copy of
   * every method. A field that happens to hold a function (`onClick = () => {}`)
   * *is* per-instance storage, and the symbol flags are what tell the two apart
   * -- not the type of the value they hold.
   */
  classInstanceBodyOf(type: ts.Type, location: ts.Node, nativeCollection = false): StructuralTypeId | null {
    // A class declared in a declaration file is enumerated like any other. Its
    // *fields* are data, and a subclass this program does define inherits them
    // -- refusing the layout would leave that subclass with no carrier at all.
    // What the program genuinely cannot do with such a class is construct one or
    // call one of its methods, and both of those refuse where they happen: the
    // construction has no body to run, and a method key resolves to no callable.
    //
    // A class extending a native collection leaves out every member only the
    // standard library declares: `size` and `[Symbol.toStringTag]` are the
    // native base object's, and a struct field for them would be storage
    // nothing ever writes.
    const shape = this.objectShapeOf(
      type,
      location,
      'data-only',
      nativeCollection ? (a0) => this.isStandardLibraryOnlyMember(a0) : undefined
    )
    // `objectShapeOf` walks `type.getProperties()` -- the checker's OWN
    // member table -- which is blind to a field installed only through a
    // `const _this = this` alias (`source-class-data.ts`'s
    // `constructorInstalledMemberWritesOf` says why the checker never learns
    // one). Without this, such a field got no struct member at all, and every
    // read/write of it fell back to the fully dynamic `gea_readOwnField`/
    // `gea_writeOwnField` expando protocol -- the closure PROOF for a call
    // reached through it could still certify (that fallback fixed the flow-
    // index side, in `source-class-data.ts`), but the emitted storage stayed
    // boxed. `flow` is only absent for a handful of callers that never had a
    // constructor-function/class-alias question to ask in the first place
    // (see `buildMapper`'s `flow?: ValueFlowIndex`); `ts.isClassLike` matches
    // this function's one call site, gated the same way at `declaredAnchorOf`.
    const extra: StructuralMember[] = []
    if (this.flow && ts.isClassLike(location) && shape.kind === 'object') {
      const installed = constructorInstalledMemberDeclarationsOf(this.flow, location)
      if (installed.size > 0) {
        const existing = new Set(shape.members.flatMap((member) => (member.key.kind === 'string' ? [member.key.value] : [])))
        for (const [key, declarations] of installed) {
          if (existing.has(key)) continue
          const values = [...new Set(declarations.map((declaration) => this.typeOf(this.checker.getTypeAtLocation(declaration.right))))]
          extra.push({
            key: { kind: 'string', value: key },
            type: values.length === 1 ? values[0]! : this.table.intern({ kind: 'union', members: values }),
            optional: false,
            readonly: false,
            accessor: null
          })
        }
      }
    }
    // A module-private symbol key the class writes on `this` without declaring
    // it -- see `symbol-keyed-this-slots.ts`. Optional with no initializer, so
    // the slot is absent until the first write, as the expando it replaces was.
    // A subclass's shape lists inherited members too, so it carries every
    // base class's slots.
    const slotOwners: ts.ClassLikeDeclaration[] = []
    for (let owner: ts.ClassLikeDeclaration | null = ts.isClassLike(location) ? location : null; owner && !slotOwners.includes(owner);) {
      slotOwners.push(owner)
      const heritage = owner.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]
      const base = heritage ? this.checker.getTypeAtLocation(heritage).getSymbol()?.valueDeclaration : undefined
      owner = base && ts.isClassLike(base) ? base : null
    }
    if (shape.kind === 'object') {
      for (const property of slotOwners.flatMap((owner) => this.symbolSlots.slotsOf(owner))) {
        const member = this.memberOf(property, location)
        if (!member || member.key.kind !== 'symbol') continue
        const declaration = member.key.declaration
        if (shape.members.some((existing) => existing.key.kind === 'symbol' && existing.key.declaration === declaration)) continue
        extra.push({ ...member, optional: true, readonly: false, accessor: null })
      }
    }
    if (extra.length > 0 && shape.kind === 'object') return this.table.intern({ ...shape, members: [...shape.members, ...extra] })
    return this.table.intern(shape)
  }

  private readonly declaredBodyResolver = createDeclaredBodyResolver({
    table: this.table,
    typeOf: (a0) => this.typeOf(a0),
    signatureOf: this.signatureOf,
    objectShapeOf: (type, location, members) => this.objectShapeOf(type, location, members),
    arrayHeritageShapeOf: (a0, a1) => this.arrayHeritageShapeOf(a0, a1)
  })
  readonly declaredBodyOf = this.declaredBodyResolver.declaredBodyOf

  declaredAnchorOf(type: ts.Type): DeclaredAnchor | null {
    // `type Img = { imageId: number; describe(): number }` -- a type alias to
    // an anonymous object-literal type -- has its OWN symbol answer the
    // anonymous `__type` symbol pointing at the `TypeLiteral` node, not the
    // `TypeAliasDeclaration`, because that is genuinely what `type.getSymbol()`
    // returns for an alias to an object literal type (verified against the
    // checker directly). The `?? type.aliasSymbol` fallback below therefore
    // never fires for this one specific shape, and `Img` never gets the
    // `declared` nominal anchor an `interface Img {...}` gets for the
    // identical body -- two spellings of the same kind of declaration ending
    // up with two different identity treatments. Preferring `aliasSymbol`
    // whenever the own symbol resolves to a `TypeLiteral` (rather than always
    // preferring it, which would wrongly re-route `type X = SomeInterface`
    // away from `SomeInterface`'s own, already-correct anchor) makes `Img`
    // resolve through the alias exactly like `interface Img` does, without
    // changing any other declared type's resolution.
    //
    // ⛔ A MAPPED type is deliberately NOT treated as anonymous here, and this
    // was measured both ways. `Record<K, V>` is `type Record<K, T> = { [P in
    // K]: T }`, so an instantiation's own symbol answers the anonymous
    // `__type` of that `MappedTypeNode` rather than the `TypeAliasDeclaration`
    // -- which means a type recursing THROUGH a mapped alias has no
    // declaration to break the cycle on, and a `class Node { #children:
    // Record<string, Node> }` refuses as `a self-referential type of this
    // shape is not modelled`. Routing such a type through the ALIAS instead
    // does fix that, and it costs a whole certificate elsewhere: with the
    // alias as the anchor, a host-bound member reached through a mapped type
    // demands `native-boundary:__type@1`, a protocol nothing registers, and
    // it was net WORSE in obligations as well, so there is nothing left on
    // the other side of the trade. A cycle through a mapped alias needs `selfReferentialShapeOf` to
    // model that shape, not a second nominal anchor for it -- which is what it
    // now does: its dictionary case closes `Record<string, Node>` on the
    // anchor the retry already reserved, leaving this decision untouched.
    const ownSymbol = type.getSymbol()
    const ownDeclaration = ownSymbol ? this.identities.declarationOfSymbol(ownSymbol) : null
    const anonymous = ownDeclaration !== null && (ts.isTypeLiteralNode(ownDeclaration) || ts.isJSDocTypeLiteral(ownDeclaration))
    const symbol = (anonymous ? type.aliasSymbol : null) ?? ownSymbol ?? type.aliasSymbol
    if (!symbol) return null
    const declaration = this.identities.declarationOfSymbol(symbol)
    if (!declaration) return null
    // DOM constructors commonly have an inline object type rather than a
    // named Constructor interface. The ambient variable owns that identity;
    // its overloads describe calls to a host object, not a source closure
    // whose incompatible signatures must share one calling convention.
    if (
      ts.isTypeLiteralNode(declaration) &&
      ts.isVariableDeclaration(declaration.parent) &&
      declaration.parent.type === declaration &&
      isAmbientDeclaration(declaration.parent) &&
      type.getConstructSignatures().length > 0
    ) {
      return {
        kind: 'class-constructor',
        declaration: this.identities.declarationIdOf(declaration.parent, rootSpecialization),
        declarationNode: declaration.parent
      }
    }
    // At the ROOT path, deliberately, and never at the copy this walk happens
    // to be inside. `identities` is a per-copy VIEW (`identities.ts`'s
    // `declarationIdOf: (declaration, override) => ... prefixFor(declaration,
    // path)`), so asking it without an override mints `decl|f77|148` from a
    // root walk and `decl|f77|148@0` from a copy's -- two nominal anchors for
    // ONE declaration, and therefore two structural shapes, two `class-ref`
    // carriers and two C++ struct names (`cppTypeOf` spells a class-ref as
    // `cppClassName(representation.declaration)`).
    //
    // Which copy a walk was in is not part of a nominal type's identity. What
    // IS part of it -- the instantiation's own type arguments -- is already in
    // the anchor key below, folded through `layoutRelevantParameterIndices` so
    // that two instantiations differing only in a phantom parameter share one
    // physical layout. The copy path says nothing the arguments do not, and
    // saying it twice is what split generic classes into a
    // root-cited half and a copy-cited half whose members only one of the two
    // could ever find.
    const id = this.identities.declarationIdOf(declaration, rootSpecialization)
    if (ts.isClassLike(declaration)) {
      // A class's constructor object and its instances are different values with
      // different members; merging them loses `new` semantics entirely.
      const isConstructorSide = type.getCallSignatures().length + type.getConstructSignatures().length > 0
      return { kind: isConstructorSide ? 'class-constructor' : 'class-instance', declaration: id, declarationNode: declaration }
    }
    // A JSDoc `@typedef {object} Node` is a declared name just as an
    // `interface Node` is. The checker's own type for it has the synthetic
    // JSDoc type-literal as its symbol and the typedef as `aliasSymbol`, so
    // stopping here would re-enter the anonymous object through `Node[]` and
    // lose the only finite native layout. The alias declaration is the stable
    // checker identity that closes that cycle; this is declaration-kind
    // parity, not a protocol for a particular JSDoc library.
    if (
      ts.isInterfaceDeclaration(declaration) ||
      ts.isTypeAliasDeclaration(declaration) ||
      ts.isJSDocTypedefTag(declaration) ||
      ts.isEnumDeclaration(declaration)
    ) {
      return { kind: 'declared', declaration: id, declarationNode: declaration }
    }
    // A pre-`class` JavaScript CONSTRUCTOR FUNCTION's instances are nominal,
    // and named by the function: `function Clipping( properties ) {
    // this.uniform = uniform; ... }` gives TypeScript's own JS inference a
    // construct signature whose return type it prints as `Clipping`,
    // symboled to the function declaration itself. Anchoring it here is what
    // lets that type be SELF-REFERENTIAL, which every one of these is: the
    // instance carries `this.setState = function ( state ) { ... }`, whose
    // own receiver is the instance (`structural-receiver.ts`'s
    // `jsConstructorReceiverOf`). Reached anonymously the walk collides with
    // itself and `selfReferentialShapeOf` models no object shape with NAMED
    // members (its dictionary case is index-only on purpose, because the
    // retry cannot reach the location-aware member walk), so the whole
    // instance -- every field, every method -- refuses as `a self-referential
    // type of this shape is not modelled`; anchored, the member that refers
    // back resolves to the anchor, exactly as a class instance's does.
    //
    // The INSTANCE side only. The function's own type has the same symbol, and
    // it is not a declared name for a structure: it is the callable, whose
    // carrier is `function-and-constructor`. The split is the one
    // `ts.isClassLike` above makes for the identical reason -- a constructor
    // object and its instances are different values with different members --
    // told apart the same way, by whether the type carries a signature.
    if (ts.isFunctionDeclaration(declaration) || ts.isFunctionExpression(declaration)) {
      if (type.getCallSignatures().length + type.getConstructSignatures().length > 0) return null
      return { kind: 'declared', declaration: id, declarationNode: declaration }
    }
    return null
  }

  /**
   * The body of a `declared`/`class-constructor`/`class-instance` anchor,
   * once its type arguments are already in hand.
   *
   * Shared between the ordinary declared-anchor path (`translate`, below) and
   * the self-referential retry (`typeOf`'s `selfReferential` branch): a class
   * whose OWN type argument mentions the class again -- `Node<EventMap>`
   * where `EventMap` describes an event carrying `Node<EventMap>` as its
   * target, the usual typed event-map pattern -- cannot
   * compute this anchor's key up front, because the key needs the argument's
   * structural id and deriving that id is what re-enters the class. That is a
   * genuine cycle, not an undeclared shape: the retry mechanism already
   * detects it and reserves an anchor before calling this, at which point
   * `checker.getTypeArguments(...).map(typeOf)` re-entering the same class
   * resolves through that anchor (`inProgress`) instead of recursing. Only
   * the ordinary path's *key* depends on having the type arguments already
   * -- the *body* this function builds does not care which path reserved its
   * anchor.
   */

  /**
   * The one layout every interface of a family shares -- `interface-families.ts`
   * says why the layout follows the object rather than the view. Each member
   * is enumerated through `objectShapeOf` exactly as a lone interface's body
   * is, then the members merge by key: a field is required only where every
   * member of the family declares it required (an object of the family may
   * lack it otherwise, and `memberOf`'s own rule applies -- the absence has
   * to be in the TYPE, since that is all a field's carrier derives from), and
   * its type is the union of what the members declare, flattened, so that
   * `Identifier` beside `Identifier | undefined` is one three-state union and
   * not a union nesting a union, which `union.ts` would carry as two arms of
   * one carrier.
   *
   * Reserved as an ANCHOR before any member is walked: a member's own field
   * types name family-mates (`Node.parent: Node`, `SourceFile.statements:
   * NodeArray<Statement>`), each a declared anchor whose body is this same
   * layout, so the walk re-enters here with the reservation made and reads
   * the id back instead of recursing. Abandoned on an unwind for the reason
   * `typeOfWalk` abandons its own: the retry re-reserves under the same key.
   */
  familyBodyOf(declared: DeclaredAnchor): StructuralTypeId | null {
    if (declared.kind !== 'declared' || !ts.isInterfaceDeclaration(declared.declarationNode)) return null
    const family = this.families.familyOf(declared.declaration)
    if (!family) return null
    const { id, fresh } = this.table.anchor(`interface-family:${family.key}`)
    if (!fresh) return id
    let settled = false
    try {
      this.table.complete(id, this.familyLayoutOf(family))
      settled = true
    } finally {
      if (!settled) this.table.abandon(id)
    }
    return id
  }

  /**
   * The one family member an intersection NARROWS, when that is all it does.
   *
   * tsc's type guards return `node is CallExpression & { expression:
   * Identifier; arguments: [StringLiteralLike] }` and `node is
   * BinaryExpression & { operatorToken: AssignmentOperatorToken }`
   * (`isRequireCall`, `isAssignmentExpression`, ...): the checker narrows
   * `node` to an intersection of a family member with an object literal
   * type that restates some of the member's own fields more precisely. The
   * value is the same object -- there is exactly one `Node` allocation, and
   * the family exists so that every view of it is ONE layout -- but the
   * intersection interned as its own shape below, whose `resolved` image is
   * a fresh record with every field required, so every guarded read asked
   * for `native-record-ref(family) -> record(...)`, a conversion that would
   * copy an object the program still holds by identity (72 rows over
   * `utilities.ts`, `checker.ts`, `utilitiesPublic.ts`).
   *
   * Admitted only where the intersection adds nothing to the object: every
   * non-family member is an anonymous object literal type with no index,
   * call or construct signature, and every property it names is a field the
   * family already declares. A brand (`& { __x: unique symbol }`) or a new
   * field is a different type and keeps the general path. Two family
   * members of the same family are the same layout (`Expression &
   * Declaration`); members of different families are not one object.
   */
  // Created on first use (see `selfReferential`).
  familyFieldNames: Map<DeclarationId, ReadonlySet<string>> | undefined
  memberFieldNames: Map<DeclarationId, ReadonlySet<string>> | undefined
  /** The keys the family's interface members declare, absorbed partners aside. */
  familyMemberFieldNames(family: InterfaceFamily): ReadonlySet<string> {
    let names = this.memberFieldNames?.get(family.key)
    if (!names) {
      const collected = new Set<string>()
      for (const declaration of family.members) {
        const symbol = this.checker.getSymbolAtLocation(declaration.name)
        if (!symbol) continue
        for (const property of this.checker.getPropertiesOfType(this.checker.getDeclaredTypeOfSymbol(symbol)))
          collected.add(property.getName())
      }
      names = collected
      ;(this.memberFieldNames ??= new Map()).set(family.key, names)
    }
    return names
  }
  familyMemberNarrowedBy(type: ts.IntersectionType): StructuralTypeId | null {
    const member = this.narrowedFamilyMemberOf(type)
    return member === null ? null : this.typeOf(member)
  }
  narrowedFamilyMemberOf(type: ts.IntersectionType): ts.Type | null {
    let family: InterfaceFamily | null = null
    let member: ts.Type | null = null
    // Family parts beyond the first: two names with no narrowing literal are
    // an intersection of members (`interface-families.ts`'s `viewMemberOf`
    // takes a most-derived one), which `derive.ts` answers, not the first name.
    let members = 0
    const narrowings: ts.Type[] = []
    for (const part of type.types) {
      const anchor = this.declaredAnchorOf(part)
      const own =
        anchor?.kind === 'declared' && ts.isInterfaceDeclaration(anchor.declarationNode) ? this.families.familyOf(anchor.declaration) : null
      if (own) {
        if (family !== null && own !== family) return null
        family = own
        if (member !== null && member !== part) members++
        member ??= part
        continue
      }
      if ((part.flags & ts.TypeFlags.Object) === 0 || ((part as ts.ObjectType).objectFlags & ts.ObjectFlags.Anonymous) === 0) return null
      if ((part.getSymbol()?.declarations ?? []).some((declaration) => !ts.isTypeLiteralNode(declaration))) return null
      narrowings.push(part)
    }
    if (family === null || member === null) return null
    if (members > 0 && narrowings.length === 0) return null
    let names = this.familyFieldNames?.get(family.key)
    if (!names) {
      const collected = new Set(this.familyMemberFieldNames(family))
      for (const absorbed of family.absorbed)
        for (const property of this.checker.getPropertiesOfType(absorbed)) collected.add(property.getName())
      names = collected
      ;(this.familyFieldNames ??= new Map()).set(family.key, names)
    }
    for (const part of narrowings) {
      if (
        this.checker.getIndexInfosOfType(part).length > 0 ||
        part.getCallSignatures().length > 0 ||
        part.getConstructSignatures().length > 0
      )
        return null
      if (!this.checker.getPropertiesOfType(part).every((property) => names.has(property.getName()))) return null
    }
    return member
  }

  familyLayoutOf(family: InterfaceFamily): StructuralShape {
    return this.mergedLayoutOf(
      [
        ...family.members.flatMap((member): { type: ts.Type; location: ts.Node }[] => {
          const symbol = this.checker.getSymbolAtLocation(member.name)
          return symbol ? [{ type: this.checker.getDeclaredTypeOfSymbol(symbol), location: member }] : []
        }),
        // Absorbed intersection partners (`& Abortable`): all-optional, and
        // not counted as views, so every member field keeps its requiredness.
        // A key a member already declares keeps the member's type: a partner
        // restating it (`& { writeConcern?: never }`) narrows a view, not the
        // object.
        ...family.absorbed.flatMap((type): { type: ts.Type; location: ts.Node; excluded: (property: ts.Symbol) => boolean }[] => {
          const location = type.getSymbol()?.declarations?.[0]
          const declared = this.familyMemberFieldNames(family)
          return location ? [{ type, location, excluded: (property) => declared.has(property.getName()) }] : []
        })
      ],
      family.members.length,
      family.excess
    )
  }

  /**
   * The one object several views of it lay out as: each part enumerated as a
   * lone declaration's body is, merged by key -- required only where every
   * one of `count` views requires it, typed as the flattened union of what
   * they declare. `familyLayoutOf` and the linked-record families share it.
   */
  mergedLayoutOf(
    parts: readonly { readonly type: ts.Type; readonly location: ts.Node; readonly excluded?: (property: ts.Symbol) => boolean }[],
    count: number,
    // Types stored under a key beyond what any view declares for it
    // (`interface-families.ts`'s `widenBySpreadExcess`), joined to that
    // key's union.
    excess: ReadonlyMap<string, readonly ts.Type[]> = new Map<string, readonly ts.Type[]>()
  ): StructuralShape {
    interface MergedField {
      readonly key: StructuralMember['key']
      readonly types: StructuralTypeId[]
      declaredBy: number
      requiredBy: number
      readonlyBy: number
    }
    // An open anchor is a family-mate's (or another recursive type's) body
    // still being built; it names one member and nothing to flatten.
    const flatten = (id: StructuralTypeId): readonly StructuralTypeId[] => {
      if (this.table.isOpen(id)) return [id]
      const shape = this.table.get(id).shape
      return shape.kind === 'union' ? shape.members.flatMap(flatten) : [id]
    }
    const merged = new Map<string, MergedField>()
    for (const view of parts) {
      const shape = this.objectShapeOf(view.type, view.location, 'all', view.excluded)
      if (shape.kind !== 'object') continue
      // A field left out of this view's types still counts as one it
      // declares: only its TYPE is stated by the other views.
      const withheld = view.excluded
        ? view.type.getProperties().flatMap((property): StructuralMember[] => {
            const key = view.excluded!(property) ? this.keyOfSymbol(property) : null
            if (!key) return []
            const readonly = (property.declarations ?? []).some(
              (declaration) => (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Readonly) !== 0
            )
            return [
              {
                key,
                type: this.typeOf(this.checker.getNeverType()),
                optional: (property.flags & ts.SymbolFlags.Optional) !== 0,
                readonly,
                accessor: null
              }
            ]
          })
        : []
      for (const field of [...shape.members, ...withheld]) {
        if (field.accessor !== null) continue
        const keyText = JSON.stringify(field.key)
        const slot = merged.get(keyText) ?? { key: field.key, types: [], declaredBy: 0, requiredBy: 0, readonlyBy: 0 }
        if (!merged.has(keyText)) merged.set(keyText, slot)
        if (!withheld.includes(field)) for (const part of flatten(field.type)) if (!slot.types.includes(part)) slot.types.push(part)
        slot.declaredBy += 1
        if (!field.optional) slot.requiredBy += 1
        if (field.readonly) slot.readonlyBy += 1
      }
    }
    for (const slot of merged.values()) {
      const extra = slot.key.kind === 'string' ? excess.get(String(slot.key.value)) : undefined
      for (const type of extra ?? []) for (const part of flatten(this.typeOf(type))) if (!slot.types.includes(part)) slot.types.push(part)
    }
    const undefinedType = this.typeOf(this.checker.getUndefinedType())
    const members: StructuralMember[] = [...merged.values()].map((slot) => {
      const optional = slot.requiredBy < count
      const types = optional && !slot.types.includes(undefinedType) ? [...slot.types, undefinedType] : slot.types
      const only = types.length === 1 ? types[0] : undefined
      return {
        key: slot.key,
        type: only ?? this.table.intern({ kind: 'union', members: types }),
        optional,
        readonly: slot.readonlyBy === slot.declaredBy,
        accessor: null
      }
    })
    return { kind: 'object', members, index: [], membersDropped: false }
  }

  erasedTypeArgument() {
    return this.table.intern({ kind: 'primitive', primitive: 'any' })
  }

  /**
   * The class copy this view is inside, or `null` when the view binds no copy
   * of it.
   *
   * The LAST step naming the class wins, which is the precedence
   * `createPathBinding` (structural-generics.ts) already gives the type
   * parameters that step binds. A path can name one owner twice --
   * `copyPathOf` appends the copy a site names onto the copy the site sits
   * inside, so `new Box<R>(...)` written inside `Box<T>` is walked at
   * `[Box#0, Box#1]` -- and taking the first there bound `T` from one copy
   * while calling the other's constructor object a `Box<T>`.
   */
  copyOfClassInPath(owner: ts.ClassLikeDeclaration): { readonly ordinal: number; readonly arguments: readonly ts.Type[] } | null {
    for (let index = this.bindingPath.length - 1; index >= 0; index -= 1) {
      const step = this.bindingPath[index]
      if (!step || step.owner !== owner) continue
      const copy = this.specializations.specializationsOf(owner)[step.ordinal]
      return copy ? { ordinal: copy.ordinal, arguments: copy.arguments } : null
    }
    return null
  }

  /**
   * The copy of the class this view is inside, with its fillings folded
   * through the class's layout-relevant indices exactly as the instance
   * anchor folds a written instantiation -- the arguments the copy's
   * constructor object is read AT. `null` when the view is inside no copy
   * of the class. Recorded against the copy's ordinal for the deriver
   * (`classCopies`) once the anchor is reserved, by `recordClassCopy`.
   */
  foldedCopyOf(
    owner: ts.ClassLikeDeclaration,
    layoutRelevant: ReadonlySet<number> | null
  ): { readonly ordinal: number; readonly typeArguments: readonly StructuralTypeId[] } | null {
    const copy = this.copyOfClassInPath(owner)
    if (!copy) return null
    return {
      ordinal: copy.ordinal,
      typeArguments: copy.arguments.map((argument, index) =>
        layoutRelevant && !layoutRelevant.has(index) ? this.erasedTypeArgument() : this.typeOf(argument)
      )
    }
  }

  recordClassCopy(root: DeclarationId, ordinal: number, typeArguments: readonly StructuralTypeId[], constructor: StructuralTypeId): void {
    const known = this.classCopyKeys.get(root) ?? new Map<number, ClassCopyKey>()
    const saved = known.get(ordinal)
    if (!saved || !this.table.reusable(saved.constructor)) known.set(ordinal, { ordinal, typeArguments, constructor })
    this.classCopyKeys.set(root, known)
  }

  /**
   * The keys one family member declares, own and inherited -- the `declared`
   * shape's `familyMemberKeys`. Read from the checker's property table of the
   * member's DECLARED type, never by interning a member type: the family's
   * layout may still be open here (a member reached through a family-mate's
   * field), and the keys are all the answer needs.
   */
  familyMemberKeysOf(declared: DeclaredAnchor): readonly PropertyKeyShape[] | null {
    const interfaceDeclaration = declared.declarationNode
    if (!ts.isInterfaceDeclaration(interfaceDeclaration)) return null
    const symbol = this.checker.getSymbolAtLocation(interfaceDeclaration.name)
    if (!symbol) return null
    const keys: PropertyKeyShape[] = []
    for (const property of this.checker.getPropertiesOfType(this.checker.getDeclaredTypeOfSymbol(symbol))) {
      const key = this.keyOfSymbol(property)
      // A property with no key shape is one the layout could not name either;
      // refusing the whole fact keeps every site that named this member on the
      // family's full layout, which is the answer before this fact existed.
      if (!key) return null
      keys.push(key)
    }
    return keys
  }

  buildDeclaredShape(type: ts.Type, declared: DeclaredAnchor, typeArguments: readonly StructuralTypeId[]): StructuralShape {
    const { kind, declaration } = declared
    if (kind === 'declared') {
      const familyBody = this.familyBodyOf(declared)
      const linkMembers = familyBody === null ? this.linkFamilies.membersOf(type) : null
      const body =
        familyBody ??
        (linkMembers
          ? this.table.intern(
              this.mergedLayoutOf(
                linkMembers.map((member) => ({
                  type: member.type,
                  location: member.declaration,
                  ...(member.links === 'family'
                    ? { excluded: (property: ts.Symbol) => this.linkFamilies.isLink(this.checker.getTypeOfSymbol(property)) }
                    : {})
                })),
                linkMembers.length
              )
            )
          : this.declaredBodyOf(type, declared.declarationNode))
      const nativeError = this.interfaceNativeErrorBaseOf(type, declared.declarationNode)
      const familyMemberKeys = familyBody === null ? null : this.familyMemberKeysOf(declared)
      return {
        kind,
        declaration,
        typeArguments,
        body,
        ...(nativeError ? { nativeError } : {}),
        ...(familyMemberKeys ? { familyMemberKeys } : {})
      }
    }
    if (kind === 'class-constructor') {
      // An overloaded constructor's IMPLEMENTATION declares the one frame the
      // body runs with -- see `constructorImplementationSignatureOf`. Asked
      // before the checker's own answer below, which is every overload and no
      // single convention, exactly as `valueTypeAt` asks
      // `implementationSignatureOf` before the symbol-level answer for a
      // method's overload set.
      const implementation =
        constructorImplementationSignatureOf(this.checker, declared.declarationNode) ??
        inheritedConstructSignatureOf(this.checker, declared.declarationNode, type.getConstructSignatures())
      const constructSignatures = implementation ? [implementation] : type.getConstructSignatures()
      return {
        kind,
        declaration,
        typeArguments,
        // The constructor object's calling convention is what `new` invokes;
        // a constructor value carrying no signature has no convention to
        // select, and every construction fails closed.
        construct:
          constructSignatures.length > 0
            ? this.table.intern({ kind: 'signature', call: [], construct: constructSignatures.map((one) => this.signatureOf(one)) })
            : null
      }
    }
    // A class reached only as a field type has no constructor event to publish
    // its base's storage. Intern that checker-authenticated ancestry here so
    // the final carrier closure can resolve it without flattening inheritance.
    // A concrete reference to a generic class is not itself a declaration.
    // getBaseTypes answers on its target, in terms of that target's type
    // parameters. Only a closed answer is also a base of the concrete copy.
    if (type.isClassOrInterface()) {
      for (const base of this.checker.getBaseTypes(type)) this.typeOf(base)
    } else {
      const target = (type as ts.TypeReference).target
      const parameters = target?.typeParameters
      const owner = declared.declarationNode
      if (parameters?.length && ts.isClassLike(owner)) {
        const heritage = owner.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)
        // A type literal such as Base<{ field: T }> carries no type arguments
        // of its own. Check the parameter bindings in the written heritage too.
        const mentionsParameter = (node: ts.Node): boolean =>
          (ts.isIdentifier(node) && parameters.some((parameter) => parameter.symbol === this.checker.getSymbolAtLocation(node))) ||
          ts.forEachChild(node, mentionsParameter) === true
        if (heritage && !mentionsParameter(heritage))
          for (const base of this.checker.getBaseTypes(target)) if (!isOpenTypeForm(base)) this.typeOf(base)
      }
    }
    const nativeCollection = this.nativeCollectionBaseOf(type)
    const nativeError = kind === 'class-instance' ? this.nativeErrorBaseOf(type) : null
    const nativePromise = kind === 'class-instance' ? this.nativeCollectionBaseOf(type, nativePromiseNames) : null
    return {
      kind,
      declaration,
      typeArguments,
      body: this.classInstanceBodyOf(type, declared.declarationNode, nativeCollection !== null || nativePromise !== null),
      ...(nativeCollection ? { nativeCollection } : {}),
      ...(nativeError ? { nativeError } : {}),
      ...(nativePromise ? { nativePromise } : {})
    }
  }

  /**
   * The lib `Error` interface a class extends, directly or through class
   * bases, or `null`. The error interfaces are not generic, so unlike
   * `nativeCollectionBaseOf` there is nothing of this instance to substitute.
   */
  nativeErrorBaseOf(type: ts.Type): StructuralTypeId | null {
    const walk = (target: ts.Type, depth: number): StructuralTypeId | null => {
      if (depth > 32 || !target.isClassOrInterface()) return null
      for (const base of this.checker.getBaseTypes(target)) {
        const symbol = base.getSymbol()
        const declarations = symbol?.declarations ?? []
        if (declarations.some(ts.isClassLike)) {
          const found = walk((base as ts.TypeReference).target ?? base, depth + 1)
          if (found) return found
          continue
        }
        if (!symbol || !nativeErrorNames.has(symbol.name)) continue
        if (declarations.length === 0 || !declarations.every((node) => node.getSourceFile().hasNoDefaultLib)) continue
        return this.typeOf(base)
      }
      return null
    }
    const reference = (type as ts.TypeReference).target ?? type
    return walk(reference, 0)
  }

  /**
   * The lib `Error` interface a PROGRAM interface extends through interface
   * bases, or `null` -- `structural-types.ts`'s `declared.nativeError`.
   *
   * Only interface bases are walked. An interface that extends a CLASS names
   * that class's instances, whose carrier is the class's own, and an interface
   * merged with a class declaration is the class; neither is an error the
   * program merely re-typed. The lib error interfaces themselves are answered
   * by their own declaration policy and never reach here.
   */
  interfaceNativeErrorBaseOf(type: ts.Type, declarationNode: ts.Node): StructuralTypeId | null {
    if (!ts.isInterfaceDeclaration(declarationNode) || declarationNode.getSourceFile().hasNoDefaultLib) return null
    const own = type.getSymbol()?.declarations ?? []
    if (own.some((node) => ts.isClassLike(node) || node.getSourceFile().hasNoDefaultLib)) return null
    const walk = (target: ts.Type, depth: number): StructuralTypeId | null => {
      if (depth > 32 || !target.isClassOrInterface()) return null
      for (const base of this.checker.getBaseTypes(target)) {
        const symbol = base.getSymbol()
        const declarations = symbol?.declarations ?? []
        if (!symbol || declarations.length === 0 || declarations.some(ts.isClassLike)) continue
        if (nativeErrorNames.has(symbol.name) && declarations.some((node) => node.getSourceFile().hasNoDefaultLib)) return this.typeOf(base)
        if (!declarations.every(ts.isInterfaceDeclaration)) continue
        const found = walk((base as ts.TypeReference).target ?? base, depth + 1)
        if (found) return found
      }
      return null
    }
    return walk((type as ts.TypeReference).target ?? type, 0)
  }

  /**
   * The standard keyed collection a class extends, directly or through its
   * class bases, with the collection's type arguments as THIS instance fills
   * them.
   *
   * `getBaseTypes` answers only for the class's own declaration, in terms of
   * its own type parameters; the public checker cannot instantiate that
   * answer. A base argument that is exactly one of the class's parameters is
   * substituted with this instance's argument for it, which is every shape
   * `extends Map<string, V>` takes. An argument that mentions a parameter
   * deeper than that stays open, and the collection derives as unresolved
   * rather than as some other `Map`.
   */
  nativeCollectionBaseOf(type: ts.Type, names: ReadonlySet<string> = nativeCollectionNames): StructuralTypeId | null {
    const reference = (type as ts.TypeReference).target !== undefined ? (type as ts.TypeReference) : null
    const walk = (target: ts.InterfaceType, actuals: readonly ts.Type[], depth: number): StructuralTypeId | null => {
      if (depth > 32) return null
      const parameters = target.typeParameters ?? []
      const substitute = (argument: ts.Type): ts.Type => {
        const index = parameters.indexOf(argument as ts.TypeParameter)
        return index >= 0 && actuals[index] !== undefined ? actuals[index]! : argument
      }
      for (const base of this.checker.getBaseTypes(target)) {
        const symbol = base.getSymbol()
        const declarations = symbol?.declarations ?? []
        const writtenArguments = this.checker.getTypeArguments(base as ts.TypeReference)
        const baseArguments = writtenArguments.map(substitute)
        const classDeclaration = declarations.find(ts.isClassLike)
        if (classDeclaration) {
          const baseTarget = (base as ts.TypeReference).target ?? base
          if (!baseTarget.isClassOrInterface()) continue
          const found = walk(baseTarget, baseArguments, depth + 1)
          if (found) return found
          continue
        }
        if (!symbol || !names.has(symbol.name)) continue
        if (declarations.length === 0 || !declarations.every((node) => node.getSourceFile().hasNoDefaultLib)) continue
        // Written arguments this instance does not rebind are the checker's own
        // closed type, interned as every other `Map<K, V>` is. A substituted
        // one has no `ts.Type` to intern, so the collection is stated by its
        // declaration and arguments alone -- all a collection carrier reads.
        if (baseArguments.every((argument, index) => argument === writtenArguments[index])) return this.typeOf(base)
        const anchor = this.declaredAnchorOf(base)
        if (!anchor) continue
        return this.table.intern({
          kind: 'declared',
          declaration: anchor.declaration,
          typeArguments: baseArguments.map((argument) => this.typeOf(argument)),
          body: null
        })
      }
      return null
    }
    const target = reference ? reference.target! : type
    if (!target.isClassOrInterface()) return null
    return walk(target, reference ? this.checker.getTypeArguments(reference) : (target.typeParameters ?? []), 0)
  }

  // `keyof` reads its answer back out of the sealed table, so the table is the
  // only thing it needs from this closure -- which is why it lives on its own.
  readonly keyofOfShapeId = createKeyofResolver(this.table)

  typeOf(type: ts.Type): StructuralTypeId {
    // Every view of one linked object lays out as its instance's canonical
    // member, whose body merges them all -- see `record-link-families.ts`.
    const linked = this.linkFamilies.storageOf(type)
    if (linked !== type) return this.typeOf(linked)
    // Assignment-connected record views must agree before any layout is
    // interned, including the element reached through an array or tuple.
    const storage = this.storageTypeOf(type)
    if (storage !== type) return this.typeOf(storage)
    // A mapped type that changes only modifiers is its SOURCE, physically --
    // see `modifierOnlyMappedSourceOf`. Answered before the alias-recurrence
    // guard, because the point is that there is no recursion here at all:
    // `Mutable<T>` never was a second object for the walk to re-enter.
    const modifierOnly = modifierOnlyMappedSourceOf(type)
    if (modifierOnly) return this.typeOf(modifierOnly)
    return this.aliasRecurrence.within(
      type,
      () => this.typeOfWalk(type),
      (a0) => this.foldToAncestor(a0),
      (reason) => this.unresolved(reason)
    )
  }

  /**
   * The id a recurring alias instantiation resolves to: its ancestor's, which
   * closes the cycle instead of unrolling it (`structural-alias-recurrence.ts`).
   * The cases are the three states the ancestor's own walk can be in; only the
   * last is new, and it reuses the retry a directly self-referential type takes.
   */
  foldToAncestor(ancestor: ts.Type): StructuralTypeId {
    const done = this.completed.get(ancestor)
    if (done && this.table.reusable(done)) return done
    if (done) this.completed.delete(ancestor)
    const pending = this.inProgress.get(ancestor)
    if (pending) return pending
    if (this.walking.has(ancestor)) throw selfReferentialSignal(ancestor)
    return this.unresolved(
      `a recurring type alias ${ancestor.aliasSymbol?.name ?? '(unnamed)'} resolved to an ancestor whose own walk had already unwound`
    )
  }

  typeOfWalk(type: ts.Type): StructuralTypeId {
    const done = this.completed.get(type)
    if (done && this.table.reusable(done)) return done
    if (done) this.completed.delete(type)
    const shared = this.sharedCompleted.get(type)
    if (shared !== undefined) {
      if (this.table.reusable(shared)) return this.remember(type, shared)
      this.sharedCompleted.delete(type)
    }
    const pending = this.inProgress.get(type)
    if (pending) return pending
    // Re-entered while its own walk is still running, with no anchor to resolve
    // to: unwind to that walk's own frame, which retries under an anchor.
    if (this.walking.has(type)) throw selfReferentialSignal(type)

    if (this.selfReferential?.has(type)) {
      // `fresh` is the table's own answer to who owns this reservation. A walk
      // that did not create it must not complete it and must not abandon it:
      // the anchor is either finished already or being built by an outer frame,
      // and in both cases the id alone is the whole answer here.
      // The ordinal is local to this mapper view, while anchors live in the
      // compilation-wide table. Include both view paths so unrelated recursive
      // types cannot reuse another view's `self-referential:0`, and an open
      // type translated under different bindings keeps its own layout.
      // -- unless no binding can reach the type at all, in which case every
      // view closes the cycle at one anchor (`createViewIndependentRecurrence`).
      const sharedKey = this.viewIndependentKeyOf(type)
      const recurrenceKey =
        sharedKey ??
        `${this.identities.copyKeyOf(this.path)}|${this.identities.copyKeyOf(this.bindingPath)}|${selfReferentialKeyOf((this.selfReferentialKeys ??= new Map()), type)}`
      const { id: anchor, fresh } = this.table.anchor(recurrenceKey)
      if (!fresh) return this.remember(type, anchor)
      this.inProgress.set(type, anchor)
      this.walking.add(type)
      let settled = false
      let completedShape: StructuralShape = { kind: 'unresolved', reason: 'a self-referential type of this shape is not modelled' }
      try {
        // A declared name (class instance, class constructor, interface, type
        // alias) whose OWN type argument mentions it again -- see
        // `buildDeclaredShape`'s docstring for the concrete event-map case --
        // is not an anonymous cycle `selfReferentialShapeOf` needs to know a
        // fourth shape for: it is one of the three shapes the ordinary
        // declared-anchor path already builds, just reached through the one
        // path that cannot compute its own anchor key up front. The anchor
        // for `type` is already reserved above, so recomputing its type
        // arguments here resolves any mention of `type` itself through
        // `inProgress` instead of recursing.
        const declared = this.declaredAnchorOf(type)
        // An Array or a tuple is shaped as one HERE too, ahead of the
        // declared-name path -- see `indexedShapeOf`'s own comment for what
        // reaching this frame first used to cost. The anchor is already
        // reserved, so the element's own walk resolves a mention of `type`
        // through `inProgress` exactly as `buildDeclaredShape`'s does.
        const bagOrIndexed = bagShapeOfType((a0) => this.typeOf(a0), this.bags, type) ?? this.indexedShapeOf(type)
        const declaredArguments = !bagOrIndexed && declared ? this.typeArgumentsOf(type).map((a0) => this.typeOf(a0)) : null
        // The declared path keys this same instantiation by its arguments
        // (`declared:<decl>:<args>`), and `type Tree = Map<string, Tree>`
        // reaches it again -- inside its own body walk (`Map`'s members name
        // `Map<string, Tree>`) and as `new Map()`'s type. Bind that key before
        // the body is built so every road is this one id. Only a plain
        // declared name whose arguments that path would key unchanged --
        // every parameter layout-relevant -- so the key is exactly its own.
        if (declared?.kind === 'declared' && declaredArguments) {
          const anchorNode = declared.declarationNode
          const owner = ts.isClassLike(anchorNode) || ts.isInterfaceDeclaration(anchorNode) ? anchorNode : null
          const relevant = owner ? layoutRelevantParameterIndices(this.checker, owner) : null
          if (!relevant || declaredArguments.every((_, index) => relevant.has(index))) {
            this.table.bindAnchorKey(`${declared.kind}:${declared.declaration}:${declaredArguments.join(',')}`, anchor)
          }
        }
        const shape =
          bagOrIndexed ??
          (declared && declaredArguments
            ? this.buildDeclaredShape(type, declared, declaredArguments)
            : selfReferentialShapeOf(
                this.checker,
                type,
                (a0) => this.typeOf(a0),
                this.tupleElementsOf,
                this.indexesOf,
                (one) => selfReferentialCallableShapeOf(one, this.signatureOf),
                (one) => {
                  const original = this.storageTypeOf.originalDataMembersOf(one)
                  const watched = process.env['GEA_RECORD_LAYOUT_FIELDS_DEBUG']
                  if (
                    watched &&
                    one
                      .getProperties()
                      .map((member) => member.getName())
                      .join(',') === watched
                  ) {
                    const describe = (declaration: ts.Declaration | undefined): string => {
                      if (!declaration) return '-'
                      const file = declaration.getSourceFile()
                      const line = file.getLineAndCharacterOfPosition(declaration.getStart(file)).line + 1
                      return `${file.fileName}:${line}:${ts.SyntaxKind[declaration.kind]}`
                    }
                    const owner = one.getSymbol()
                    process.stderr.write(
                      `[RECORD-RETRY] owner=${describe(owner?.valueDeclaration ?? owner?.declarations?.[0])} ` +
                        `original=${original !== null} members=${one
                          .getProperties()
                          .map((member) => `${member.name}:${member.declarations?.map(describe).join('+') ?? '-'}`)
                          .join(',')}\n`
                    )
                  }
                  if (original) {
                    // A retry can carry transient checker members of this
                    // same literal. Size their storage from the exact source
                    // slots while completing the existing recursive anchor.
                    return this.objectShapeOf(one, original.literal, 'all', undefined, original.members)
                  }
                  const anchorLocation =
                    one
                      .getProperties()
                      .map((property) => this.identities.declarationOfSymbol(property))
                      .find((declaration): declaration is ts.Declaration => declaration !== null) ?? null
                  return this.objectShapeOf(one, anchorLocation)
                }
              ))
        completedShape = shape ?? completedShape
        this.table.complete(anchor, completedShape)
        settled = true
      } finally {
        this.walking.delete(type)
        this.inProgress.delete(type)
        if (!settled) this.table.abandon(anchor)
      }
      // A cycle another view already closed, entered here at a different
      // member, reaches through `sharedCompleted` a shape the table holds
      // under an earlier id. That shape cites nothing of this walk -- one
      // citing the fresh anchor could equal no earlier shape -- so the
      // earlier id is the answer and the anchor stays uncited: one cycle,
      // one set of ids, whichever member a view happened to enter at.
      const canonical = this.table.intern(completedShape)
      if (sharedKey !== null) this.sharedCompleted.set(type, canonical)
      return this.remember(type, canonical)
    }

    this.walking.add(type)
    // Only the OUTERMOST attempt journals: the frame the signal names is the
    // one whose retry redoes the work.
    const outermost = this.journal === null
    const attempt: ts.Type[] = this.journal ?? []
    this.journal = attempt
    const mark = attempt.length
    const tableMark = this.table.watermark()
    try {
      return this.translate(type)
    } catch (error) {
      if (!isSelfReferentialSignal(error) || error.selfReferentialType !== type) throw error
      // Withdrawn before the retry: these name anchors that no longer exist.
      //
      // Deleting the `completed` memo is enough for anything this SAME walk
      // built by plain interning: a member id baked into its structural key,
      // so a shape that no longer resolves the same way mints a new id on its
      // own. It is not enough for a DECLARED type that finished its own build
      // successfully inside this failed attempt -- one that read a sibling
      // anchor's id while that sibling was still open (a legitimate
      // self-reference at the time, e.g. `MessageEvent.source` reading
      // `Window`'s in-progress anchor while `Window`'s own build was still
      // running). That declared type's OWN build never threw, so `translate`'s
      // finally never abandoned it; it is sitting there complete, citing an id
      // that is about to become an abandoned, unresolved stub. Its table KEY
      // has to be released too (`releaseKey`, a no-op for anything that is not
      // an anchor key), so the next `typeOf` call for it does not silently
      // reuse a shape built on a since-abandoned sibling and instead rebuilds
      // against whatever that sibling's retry actually resolves to.
      for (const remembered of attempt.slice(mark)) {
        const rememberedId = this.completed.get(remembered)
        this.completed.delete(remembered)
        if (rememberedId !== undefined && this.table.citesAbandoned(rememberedId)) this.table.releaseKey(rememberedId)
      }
      // And whatever the attempt minted that no checker type is remembered
      // under -- an interface family's shared layout above all. Left keyed, the
      // retry completes each released family member with that same layout
      // again: an identical shape under a second id (see the table's
      // `releaseCitingAbandonedSince`).
      this.table.releaseCitingAbandonedSince(tableMark)
      attempt.length = mark
      ;(this.selfReferential ??= new Set()).add(type)
    } finally {
      this.walking.delete(type)
      if (outermost) this.journal = null
    }
    // Retry inside the alias-recurrence frame that owns this walk. Calling
    // `typeOf` here would enter `aliasRecurrence.within` again before the
    // outer frame's `finally` has popped the same alias. The recurrence guard
    // would then find an ancestor whose failed walk has stopped walking but
    // whose retry has not reserved its anchor yet, and publish an unresolved
    // carrier instead of taking the self-referential branch above.
    //
    // The retry itself must bypass only that already-active outer guard. Every
    // nested type reached while rebuilding still enters through `typeOf`, so
    // equivalent back edges fold to the new `inProgress` anchor and a changed
    // alias instantiation continues to refuse fail-closed.
    return this.typeOfWalk(type)
  }

  /**
   * A type reference's OWN type arguments.
   *
   * `checker.getTypeArguments` answers with the reference's full argument list,
   * and for a target that declares a `this` type -- which every class and every
   * interface reached through one does -- that list carries one MORE entry than
   * the declaration has parameters: a trailing slot holding the reference's
   * `this` type, threaded through as an argument that no source ever writes.
   *
   * `super.has(name)` inside `class CaseInsensitiveMap<K extends string>
   * extends Map<K, string>` is the case that exposed it. The `Map` reference
   * answers THREE arguments -- `K`, `string`, `this` -- and
   * `representation/collections.ts`'s arity guard then refused, correctly, a
   * `map` that "needs exactly 2". The guard was right and the count was wrong.
   *
   * The declaration's own parameter list is the authority on how many arguments
   * a reference to it has, so the answer is cut to it. Cutting rather than
   * asserting: a target with no `typeParameters` at all (a tuple reached
   * through this path, an anonymous reference) is left exactly as the checker
   * answered.
   */
  typeArgumentsOf(type: ts.Type): readonly ts.Type[] {
    // A generic alias of an object-literal type (`type Cell<T> = { value: T }`)
    // anchors on the ALIAS (`declaredAnchorOf`), and its anonymous object type
    // carries no type arguments of its own. Its instantiation is the alias's
    // arguments; without them `Cell<string>` and `Cell<number>` keyed one
    // anchor and the first to complete it laid out both.
    if (type.aliasTypeArguments !== undefined && (type.getFlags() & ts.TypeFlags.Object) !== 0) {
      const own = type.getSymbol()
      const ownDeclaration = own ? this.identities.declarationOfSymbol(own) : null
      if (ownDeclaration !== null && (ts.isTypeLiteralNode(ownDeclaration) || ts.isJSDocTypeLiteral(ownDeclaration)))
        return type.aliasTypeArguments
    }
    const reference = type as ts.TypeReference
    const args = this.checker.getTypeArguments(reference) ?? []
    // `target` read as possibly absent, as the `?.` already treats it: the API
    // types it present, and a typescript-go reference can answer none.
    const declared = (reference as { readonly target?: ts.GenericType }).target?.typeParameters?.length
    return declared !== undefined && args.length > declared ? args.slice(0, declared) : args
  }

  /**
   * Whether an alias symbol IS one of the standard library's own type-level
   * operators, by name -- `null` in a program whose lib does not declare it.
   *
   * Resolved lazily and once per name, in the scope of the alias declaration
   * being asked about, exactly the way `host-protocols.ts`'s
   * `promiseDeclarationOf` resolves `Promise`: the question is "does this
   * alias mean the language's own operator", and `checker.resolveName` is the
   * public API that answers it without a use site. Resolving by name rather
   * than trusting the spelling is the whole point -- a program's own
   * `type Awaited<T> = ...` is a different operator with the same name.
   */
  // Created on first use (see `selfReferential`).
  globalAliases: Map<string, ts.Symbol | null> | undefined
  isGlobalAlias(name: string, symbol: ts.Symbol, at: ts.Node): boolean {
    const aliases = (this.globalAliases ??= new Map<string, ts.Symbol | null>())
    if (!aliases.has(name)) aliases.set(name, this.checker.resolveName(name, at, ts.SymbolFlags.TypeAlias, false) ?? null)
    const resolved = aliases.get(name) ?? null
    return resolved !== null && resolved === symbol
  }

  /**
   * The one type-level operator argument, if this type is one of the two the
   * checker can still evaluate, and its own single argument.
   */
  operatorArgument(type: ts.Type, name: string): ts.Type | null {
    const alias = type.aliasSymbol
    const argument = type.aliasTypeArguments?.[0]
    if (!alias || !argument || type.aliasTypeArguments?.length !== 1) return null
    const at = alias.declarations?.[0]
    return at && this.isGlobalAlias(name, alias, at) ? argument : null
  }

  /**
   * This copy's filling for a type, closed as far as anything here can close it.
   *
   * Three ways, tried in order, and the third is what makes the operators
   * below compose. The image is the checker's own instantiation of a copy's
   * member type (`structural-instantiated-member.ts`); the path substitution
   * answers for a bare parameter a copy binds; and the recursion answers for a
   * parameter wrapped in one of the operators -- `NonNullable<T>` closes
   * because `T` does.
   */
  closedForm(type: ts.Type): ts.Type | null {
    const image = this.instantiatedMembers.through(type)
    if (image) return image
    const substituted = this.substituteTypeParameter(type)
    if (substituted !== type) return substituted
    return this.reducedOperator(type)
  }

  /**
   * A DEFERRED `Awaited<T>` or `NonNullable<T>`, re-asked of the checker with
   * this copy's own filling in place of the hole.
   *
   * `await fn()` inside `withRespawn<T>(fn: () => Promise<T>)` types as
   * `Awaited<T>`. The checker cannot reduce `T extends PromiseLike<infer U>`
   * while `T` is open, so it keeps the conditional unreduced -- and a
   * conditional type names no structure, so everything downstream of it
   * refused: the await's own result, the `const` it initializes, the `return`
   * that publishes it. In a library that is generic almost everywhere this
   * is the single largest root of refusals.
   *
   * Monomorphization has already closed the hole this walk is inside, so the
   * reduction is not deferred any more -- only the checker's ability to spell
   * it as a type is. `getAwaitedType` and `getNonNullableType` are the
   * checker's OWN implementations of the two operators, so handing one the
   * closed argument asks precisely the question that was deferred, rather than
   * re-deriving an answer beside the language's. Nothing is reduced when the
   * argument is still open, and an answer that comes back conditional again is
   * discarded: both leave the shape exactly as it was.
   *
   * These are the ONLY two this layer reduces, and the reason is the same for
   * both: the checker exposes the operator. `resolvedTrueType`/
   * `resolvedFalseType` on a deferred `ts.ConditionalType` are lazily populated
   * and read `undefined` from outside the checker, so a general "pick the
   * branch the closed check type satisfies" rule has no branches to pick --
   * measured, not assumed. `T[number]` is refused here for the mirror-image
   * reason: `getIndexedAccessType` is not on the public checker at all.
   *
   * `NonNullable` is NOT gated on `TypeFlags.Conditional`, and that is not an
   * oversight: since TypeScript 4.8 it is spelled `T & {}`, so a deferred one
   * arrives as an INTERSECTION. A generic method
   * `transform(item: NonNullable<T>): Promise<NonNullable<T>>`, awaited in
   * several copies, is the case -- and gating on the flag is what left
   * it unreduced while the bare `Awaited<T>` beside it reduced fine.
   */
  reducedOperator(type: ts.Type): ts.Type | null {
    const awaited = this.operatorArgument(type, 'Awaited')
    if (awaited) {
      const closed = this.closedForm(awaited)
      const reduced = closed ? this.checker.getAwaitedType(closed) : null
      return reduced && (reduced.flags & ts.TypeFlags.Conditional) === 0 ? reduced : null
    }
    const nullable = this.operatorArgument(type, 'NonNullable')
    if (nullable) {
      const closed = this.closedForm(nullable)
      const reduced = closed ? this.checker.getNonNullableType(closed) : null
      return reduced && (reduced.flags & ts.TypeFlags.Conditional) === 0 ? reduced : null
    }
    return null
  }

  /**
   * A DEFERRED `Parameters<F>`, laid out as the tuple of the parameters the
   * closed `F` declares.
   *
   * A typed event emitter `Emitter<Events>` can declare helpers as
   * `emitAndLog<EventKey extends keyof Events>(event: EventKey | symbol,
   * ...args: Parameters<Events[EventKey]>)`. Each call site's copy binds both
   * `Events` (the subclass's event map) and `EventKey` (the literal event
   * name), so the rest parameter is closed in every copy -- but the checker
   * deferred it while both were open, and no copy can ask it to evaluate the
   * conditional again: the public checker has no instantiation and, unlike
   * `Awaited` and `NonNullable`, no operator for this one.
   *
   * It does not need either. The tuple `Parameters` produces is exactly the
   * closed callee's parameter list, which the checker reports signature by
   * signature, so the layout is built from those facts rather than from a
   * type nobody can spell. The callee closes the way an indexed access
   * anywhere else in this mapper does -- the copy's binding, then the
   * parameter's declared default -- and only a callee with ONE non-generic
   * signature whose rest parameter, if any, is a plain array answers;
   * anything else stays deferred and is refused below exactly as before.
   */
  closedCallee(type: ts.Type): ts.Type | null {
    if (type.flags & ts.TypeFlags.IndexedAccess) {
      const access = type as ts.IndexedAccessType
      const object = this.closedForm(access.objectType) ?? this.resolvedObjectType(access.objectType)
      const index = this.resolvedIndexType(access.indexType)
      if (object.flags & ts.TypeFlags.Instantiable || !index.isStringLiteral()) return null
      const property = object.getProperty(index.value)
      return property ? this.checker.getTypeOfSymbol(property) : null
    }
    const closed = this.closedForm(type) ?? type
    return closed.flags & ts.TypeFlags.Instantiable ? null : closed
  }

  parametersOperatorShape(type: ts.Type): StructuralTypeId | null {
    const argument = this.operatorArgument(type, 'Parameters')
    const callee = argument ? this.closedCallee(argument) : null
    const signatures = callee?.getCallSignatures() ?? []
    const signature = signatures[0]
    if (signatures.length !== 1 || !signature || (signature.typeParameters?.length ?? 0) > 0) return null
    const elements: TupleElement[] = []
    for (const parameter of signature.getParameters()) {
      const declaration = parameter.valueDeclaration
      const declared = this.checker.getTypeOfSymbol(parameter)
      if (declaration && ts.isParameter(declaration) && declaration.dotDotDotToken) {
        if (!this.checker.isArrayType(declared)) return null
        const element = this.checker.getTypeArguments(declared as ts.TypeReference)[0]
        if (!element) return null
        elements.push({ type: this.typeOf(element), optional: false, rest: true, variadic: false })
        continue
      }
      const optional = declaration !== undefined && ts.isParameter(declaration) && this.checker.isOptionalParameter(declaration)
      elements.push({
        type: this.typeOf(optional ? this.checker.getNonNullableType(declared) : declared),
        optional,
        rest: false,
        variadic: false
      })
    }
    return this.table.intern({ kind: 'tuple', elements, readonly: false })
  }

  /**
   * The stand-in record arms (`record-stand-in-arms.ts`) as the shapes that
   * admit only themselves, or `null` when one is not a plain record -- then
   * nothing is added and certification keeps its refusal.
   */
  standInArmIdsOf(records: readonly ts.Type[] | null): StructuralTypeId[] | null {
    if (records === null) return null
    const ids: StructuralTypeId[] = []
    for (const record of records) {
      const id = this.typeOf(record)
      const shape = this.table.get(id).shape
      if (shape.kind !== 'object') return null
      ids.push(shape.standIn ? id : this.table.intern({ ...shape, standIn: true }))
    }
    return ids
  }

  translate(type: ts.Type): StructuralTypeId {
    // Asked BEFORE anything else, because it answers about the very type that
    // was handed in rather than about its parts: an open member type of a
    // monomorphized copy has an instantiated image, and every question below --
    // is it a conditional, a union, a record -- has a different answer for the
    // image than for the hole. See `structural-instantiated-member.ts`.
    const instantiated = this.instantiatedMembers.through(type)
    if (instantiated) return this.remember(type, this.typeOf(instantiated))
    // ⛔ BEFORE the conditional refusal below, not after it. A deferred
    // `Awaited<T>` IS a `ts.TypeFlags.Conditional` -- that is what the two
    // operators are spelled as -- so refusing every conditional first made
    // this line unreachable for the exact shape it exists to answer, and the
    // `getAwaitedType` reduction below it only ever ran for a `NonNullable`,
    // which since TypeScript 4.8 arrives as an INTERSECTION instead.
    //
    // A generic `readBody<T>` is the case:
    // `Promise.resolve(fromBuffer(raw, request))` over a
    // `(buf, request) => T | Promise<T>` types as
    // `Promise<Awaited<T | Promise<T>>>`, and the copy that closed `T` got the
    // refusal rather than the reduction -- a `promise(unresolved)` obligation
    // at every such site.
    //
    // Safe ahead of the refusal because this reads only `aliasSymbol` and
    // `aliasTypeArguments`, two plain fields on the type object, and calls the
    // checker only with an argument monomorphization has already CLOSED. What
    // the refusal is positioned to come before is declared-alias
    // NORMALIZATION further down, which asks a recursive conditional alias to
    // instantiate the very form it deferred -- a fluent builder's environment
    // accumulator (`IfAnyThenEmptyObject<...>`, one alias deeper per chained call)
    // exhausted TypeScript's stack there. That alias is neither `Awaited` nor
    // `NonNullable`, so `operatorArgument` rejects it on the name and this
    // line returns before any checker call.
    const awaited = this.reducedOperator(type)
    if (awaited) return this.remember(type, this.typeOf(awaited))
    const parameterList = this.parametersOperatorShape(type)
    if (parameterList !== null) return this.remember(type, parameterList)
    // A conditional that still exists after this copy's instantiated-member
    // image was asked for, and that neither operator above could reduce, is
    // unresolved.
    if (type.flags & ts.TypeFlags.Conditional)
      return this.remember(
        type,
        this.unresolved(
          'an anonymous conditional type is still gated on a type parameter; monomorphization never filled it',
          'erased-type-expression'
        )
      )
    const primitive = primitiveFor(type)
    if (primitive) return this.remember(type, this.table.intern(primitive))
    const literal = literalFor(this.checker, type)
    if (literal) return this.remember(type, this.table.intern(literal))
    const bag = bagShapeOfType((a0) => this.typeOf(a0), this.bags, type)
    if (bag) return this.remember(type, this.table.intern(bag))

    // The global `Object` INTERFACE is a top type, and its layout is a
    // fiction.
    //
    // `Object` declares only what every value already has -- `toString`,
    // `valueOf`, `hasOwnProperty` -- and every non-nullish value in the
    // language is assignable to it, so it states nothing about what a
    // particular cell holds. `derived-expression-type.ts`'s
    // `annotationStatesNothing` has said exactly that for a long time, and
    // JSDoc `@type {Object}` / `@return {Object}` tags reach this very
    // interface -- but only the write-discovery CENSUSES consulted it, so
    // this layer went on interning `Object` as a `declared` shape with a
    // real body, and `representation/derive.ts` went on turning that body
    // into a `native-record-ref` naming a struct of prototype methods. Two
    // authorities, one saying "states nothing" and the other emitting a
    // layout for it.
    //
    // Nothing can be stored in that struct. It was the target of unmet
    // conversion obligations whose pair simply has no node -- `boolean`, an `HTMLElement` handle, an object literal and an
    // array of class instances all flowing into a cell typed `?Object` --
    // and no conversion could exist for any of them, because the target
    // layout was never real.
    //
    // `any` is the honest carrier, and it is the box: a genuinely dynamic
    // boundary, which is what `Object` is. The `ObjectConstructor` interface
    // -- the type of the global `Object` VALUE -- is excluded by
    // `isGlobalObjectInterface`'s own construct-signature test, so
    // `Object.keys` and friends keep their real callable shape.
    //
    // Anchored on the type's own declaration purely because `resolveName`
    // needs some node to resolve a GLOBAL from; which node it is cannot
    // change the answer, and a user interface declaring the same members
    // still fails the declaration-identity test.
    const objectAnchor = type.getSymbol()?.declarations?.[0]
    if (objectAnchor && isGlobalObjectInterface(this.checker, objectAnchor, type)) {
      return this.remember(type, this.table.intern({ kind: 'primitive', primitive: 'any' }))
    }
    // `IArguments` is the checker's name for the `arguments` object, and the
    // `arguments` object IS the phantom rest array this compiler mints for a
    // body that reads it (`producers/bindings.ts`'s `argumentsObjectValueAt`
    // binds the reference to that array). A function returning `arguments`
    // therefore returns that array, and typing the result by the interface's
    // declared layout (a record with `length` and `callee`) put a second
    // authority over one value: the body's return carrier said array-object,
    // the signature's result said native-record-ref, and the return
    // conversion between them cannot exist.
    if (objectAnchor && isStandardInterfaceType(this.checker, objectAnchor, 'IArguments', type)) {
      return this.remember(
        type,
        this.table.intern({
          kind: 'array',
          element: this.table.intern({ kind: 'primitive', primitive: 'any' }),
          readonly: false,
          extension: []
        })
      )
    }

    if (type.flags & ts.TypeFlags.UniqueESSymbol) {
      const symbol = type.getSymbol()
      const declaration = symbol ? this.identities.declarationOfSymbol(symbol) : null
      return this.remember(
        type,
        declaration
          ? this.table.intern({ kind: 'unique-symbol', declaration: this.identities.declarationIdOf(declaration) })
          : this.unresolved('unique symbol without a declaration anchor')
      )
    }

    // `TypeParameter` extends `Type` with no extra members, so the predicate
    // `this is TypeParameter` narrows the *false* branch to `never` and hides
    // every later check. The flag carries the same fact without that collapse.
    if (type.flags & ts.TypeFlags.TypeParameter) {
      const symbol = type.getSymbol()
      const declaration = symbol ? this.identities.declarationOfSymbol(symbol) : null
      // The polymorphic `this` type is a type parameter whose symbol is the
      // *class*, not a `TypeParameterDeclaration`. It is not a parameter a
      // caller instantiates: every value it can hold is an instance of that
      // class, so the class instance shape is its exact answer rather than an
      // erasure to a constraint. Treating it as an uninstantiated parameter is
      // what made every unannotated `this.field` read reach representation with
      // no carrier at all.
      //
      // JavaScript declares the same thing without the `class` keyword.
      // `function Renderer(gl) { this.setMode = setMode }`, called with `new`,
      // is a constructor function: the binder marks its symbol
      // `SymbolFlags.Class` alongside `Function`, `getDeclaredTypeOfSymbol`
      // answers with the inferred instance type exactly as it does for a
      // class -- and its declaration is a `FunctionDeclaration`, so
      // `isClassLike` alone said no. Pre-`class` JavaScript libraries are
      // written this way throughout, and every `this.` inside one reached
      // representation as an uninstantiated parameter. The flag is checked rather than the syntax because the
      // syntax is the only thing that differs.
      if (symbol && declaration && (ts.isClassLike(declaration) || (symbol.flags & ts.SymbolFlags.Class) !== 0)) {
        // Routed through the class's own declared type rather than interned
        // here, so the anchor that makes recursive member walks terminate is the
        // one shared with every other mention of the class. Interning a second
        // shape under the same nominal key would race that anchor's completion.
        return this.remember(type, this.typeOf(this.checker.getDeclaredTypeOfSymbol(symbol)))
      }
      if (!declaration) return this.remember(type, this.unresolved('type parameter without a declaration anchor'))
      // What the copy this body belongs to binds the parameter to. This is the
      // monomorphization: `identity<T>` compiled inside copy 0 has `T` as
      // `number` and inside copy 1 as `string`, and both are exact rather than
      // an approximation, because each copy really is a separate function in
      // the language.
      //
      // The program-wide census answers the remaining case: a parameter bound
      // once everywhere, whose owner the census did not copy -- an ambient
      // declaration has no body to duplicate, so there is no copy for the path
      // to name and the unique binding is the whole answer.
      //
      // The substitution happens here, at the one place a type parameter is
      // turned into a shape, rather than in the deriver. A shape is what every
      // later stage keys on -- carriers, conventions, layouts -- so a parameter
      // substituted downstream would leave the graph citing one shape and the
      // representation another, which is the two-authorities defect this
      // architecture exists to avoid.
      const bound = this.boundByPath(declaration) ?? this.censusBindingOf(declaration)
      if (bound && bound !== type) return this.remember(type, this.typeOf(bound))
      // A parameter nothing bound, but that the author gave a DEFAULT, is not
      // an uninstantiated parameter: the language substitutes the default for
      // every reference that omits the argument, so `class App extends
      // Component` really is `Component<GeaElement>` and the checker has
      // already typed it that way. Reading it here keeps the shape and the
      // checker in agreement -- without it the un-monomorphized copy of the
      // base carried a naked parameter into its own field layout, which the
      // deriver correctly refused ("field \"el\" carries unresolved(type
      // parameter ... reached representation without monomorphization)") and
      // which cost a font-rendering program its whole emission.
      //
      // After the two bindings above on purpose: a copy that really did
      // substitute something must keep what it substituted, and the default is
      // only the answer when nothing did.
      //
      // Measured cost, stated rather than hidden: programs that reach DOM
      // generics gain boxed carriers, because `lib.dom`'s `E = Element`
      // and `lib.es5`'s `TArrayBuffer = ArrayBuffer` resolve to types no host
      // table claims a carrier for. None of them compiles either way, and
      // before this they were the same values counted as missing primitives
      // rather than as boxes -- neither state is native, and the cure for both
      // is a carrier for `Element`, not a naked type parameter. Excluding
      // defaults of `any` was tried and measured: it barely moved the number.
      //
      // The default is asked of THIS parameter, not re-typed from its
      // declaration node. A method's default can name the enclosing
      // interface's parameter -- `Promise<T>.then<TResult1 = T, ...>` -- and
      // reading the node `= T` in the declaration's own scope hands back
      // `Promise`'s open `T` even when the receiver was `Promise<Response>`
      // and the checker had already instantiated the default to `Response`.
      // That open `T` reached representation through a promise method read as
      // a VALUE with no call to bind it -- an `isPromise` guard
      // (`typeof (res as Promise<Response>).then === 'function'`) -- and the
      // function-value carrier `(...)->promise(unresolved)` had no emitter
      // recipe. `getDefaultFromTypeParameter` returns the instantiated default
      // where one exists and the declaration's own where it does not, so the
      // measured cases above are unchanged.
      if (ts.isTypeParameterDeclaration(declaration) && declaration.default) {
        const instantiated = this.checker.getDefaultFromTypeParameter(type) ?? this.checker.getTypeFromTypeNode(declaration.default)
        return this.remember(type, this.typeOf(instantiated))
      }
      // A parameter a CALLABLE owns, reached where no copy binds it, is that
      // callable used as a VALUE: a generic arrow handed to `memoizeOne`, a
      // generic function passed where the parameter's type is itself generic
      // (`emitNodeList(emit, ...)` over `EmitFunction = <T extends Node>(node:
      // T, ...) => void`), or the result the checker propagated such an
      // argument's parameters into. One closure exists at runtime for all of
      // those, so its type parameters have exactly one filling, the
      // constraint -- the same one `specialization.ts`'s `constraintBindingsOf`
      // mints its copy over, and the one the checker itself lands on when a
      // call through the value cannot infer the parameter. A class, interface
      // or alias parameter is not answered this way: those are copied per
      // instantiation and never reached unbound by a body this compiles.
      if (ts.isTypeParameterDeclaration(declaration) && ts.isFunctionLike(declaration.parent)) {
        const constraint = this.checker.getBaseConstraintOfType(type) ?? this.checker.getUnknownType()
        if (constraint !== type) return this.remember(type, this.typeOf(constraint))
      }
      // A parameter an interface of a FAMILY owns (`Token<TKind extends
      // SyntaxKind>`), reached while the family's one layout is built from
      // the open declaration: the layout's field is the union over every
      // instantiation the program will ever make, and the constraint is that
      // union's upper bound -- `kind: SyntaxKind`, which is what every
      // `Token<SyntaxKind.X>` view reads it back through anyway. The census
      // admits only a constrained parameter, so `unknown` is never the answer.
      if (ts.isTypeParameterDeclaration(declaration) && ts.isInterfaceDeclaration(declaration.parent)) {
        const ownerSymbol = this.checker.getSymbolAtLocation(declaration.parent.name)
        const owner = ownerSymbol ? this.identities.declarationOfSymbol(ownerSymbol) : null
        if (owner && this.families.familyOf(this.identities.declarationIdOf(owner, rootSpecialization))) {
          const constraint = this.checker.getBaseConstraintOfType(type) ?? this.checker.getUnknownType()
          if (constraint !== type) return this.remember(type, this.typeOf(constraint))
        }
      }
      return this.remember(type, this.table.intern({ kind: 'type-parameter', declaration: this.identities.declarationIdOf(declaration) }))
    }

    // `keyof T`. `isIndexType` is the public narrowing predicate for the flag,
    // matching the `isUnion`/`isTupleType` style already used below rather
    // than reading `.type` off the bare `Type` interface.
    if (type.isIndexType()) {
      const baseId = this.typeOf(type.type)
      let outcome: KeyofOutcome
      try {
        outcome = this.keyofOfShapeId(baseId)
      } catch {
        // The base is a nominal type whose own body is still being built --
        // `keyof` reaching back into a declaration it is itself a member of.
        // The sealed-table read a moment from completing cannot answer that
        // yet, and reading around it with a second pass would race the
        // anchor this same walk is in the middle of completing, so this
        // states the gap instead of throwing out of `typeOf` entirely.
        outcome = { kind: 'unmodelled', reason: `keyof of ${baseId}, whose declaration has not finished normalizing, is not modelled` }
      }
      return this.remember(type, outcome.kind === 'resolved' ? outcome.id : this.unresolved(outcome.reason))
    }

    // `T[K]`. The checker resolves every concrete indexed access before this
    // layer sees it, so one reaching here is the generic form -- and the
    // substitution this copy performs is what makes it concrete.
    // `structural-indexed-access.ts` states the rest.
    if ((type.flags & ts.TypeFlags.IndexedAccess) !== 0) {
      const access = type as ts.IndexedAccessType
      const objectType = this.resolvedObjectType(access.objectType)
      const indexType = this.resolvedIndexType(access.indexType)
      // `any[K]` is `any` and `unknown[K]` is an error the checker already
      // reported -- neither is a member set to enumerate, and refusing it
      // reports a gap where the program declared one. A `Handler<E = any>`
      // binds `E` to `any` in one of a generic class's copies, so `E['Bindings']`
      // there is the top type by the language's own rule, not a hole this
      // layer failed to fill. Answering with the object type itself adds no
      // dynamism: it IS the declared-any the program already carries.
      if ((objectType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return this.remember(type, this.typeOf(objectType))
      // `args[0]` where `...args: Parameters<Events[K]>`: the object is the
      // deferred operator this copy closes to a tuple (`parametersOperatorShape`),
      // so a literal position reads that element -- possibly absent where the
      // element is optional or past a rest, as a tuple read anywhere else is.
      const parameterList = indexType.isNumberLiteral() ? this.parametersOperatorShape(access.objectType) : null
      const listShape = parameterList === null ? null : this.table.get(parameterList).shape
      if (listShape?.kind === 'tuple' && indexType.isNumberLiteral()) {
        const element = listShape.elements[indexType.value]
        const absent = this.typeOf(this.checker.getUndefinedType())
        if (!element) return this.remember(type, absent)
        return this.remember(
          type,
          element.optional || element.rest ? this.table.intern({ kind: 'union', members: [element.type, absent] }) : element.type
        )
      }
      // Partial<Record<keyof T & string, V>> exposes a deferred
      // Record<...>[string] even when the mapped record already has a
      // concrete string index. It needs no substitution to identify V.
      if (objectType === access.objectType && indexType === access.indexType && (objectType.flags & ts.TypeFlags.Object) !== 0) {
        const indexed = declaredIndexValueOf(this.checker, objectType, indexType)
        if (indexed && indexed !== type) return this.remember(type, this.typeOf(indexed))
      }
      const substituted =
        objectType === access.objectType && indexType === access.indexType
          ? null
          : indexedAccessMemberTypes(this.checker, objectType, indexType)
      // The bound of the type the PROGRAM WROTE is asked before the bound of
      // what this copy substituted into it, and the two disagree in
      // favour of the first. A `class App<E extends Env>`'s `env: E['Bindings']`
      // has `Env`'s own `Bindings?: Record<string, unknown>` as its bound
      // answer -- a dictionary that may be absent, which is what the
      // declaration says. The substituted intersection's bound is `{}`, which
      // declares no `Bindings` at all and so answers `undefined` -- and a
      // cell of `undefined` cannot hold that member's own `= {}` initializer.
      // Both are upper bounds; the tighter one is not always the truer one,
      // and the one the author stated outranks the one a copy produced.
      // A substitution that answers pure ABSENCE steps aside for the bound, and
      // a field `env: E['Bindings'] = {}` is why. The copy that binds `E` to
      // an empty environment (`{}`) really does have no `Bindings` member, so absence is
      // the language's own answer for a READ there -- but the field's STORAGE
      // was sized by the declaration, which TypeScript checked against `E`'s
      // constraint `Env`, where `Bindings?: Record<string, unknown>`. That is
      // how `= {}` on the same line is legal at all. A copy cannot shrink a
      // cell below what the declaration it copies admits, so the constraint's
      // answer outranks the copy's here, and absence survives only when no
      // bound has anything better to say.
      const statesOnlyAbsence = substituted !== null && substituted.every((member) => (member.flags & ts.TypeFlags.Undefined) !== 0)
      const members =
        (statesOnlyAbsence ? null : substituted) ??
        this.memberTypesThroughBound(access.objectType, indexType) ??
        this.memberTypesThroughBound(objectType, indexType) ??
        substituted
      const only = members?.length === 1 ? members[0] : undefined
      if (only) return this.remember(type, this.typeOf(only))
      if (members) return this.remember(type, this.table.intern({ kind: 'union', members: members.map((a0) => this.typeOf(a0)) }))
      return this.remember(
        type,
        this.unresolved(
          'an indexed access whose object type is still a type parameter has no member set to resolve',
          'erased-type-expression'
        )
      )
    }

    if (type.isUnion()) {
      // A member whose bound type substitutes to `unknown`/`any` in this
      // copy absorbs the whole union -- `Component<RootElement = unknown>`'s
      // own `readonly el: RootElement | null` must collapse to bare
      // `unknown` for the exact same reason `unknown | null` written
      // directly, with no generic involved, is never a two-member union to
      // begin with: the checker's own union construction already performs
      // this simplification (`getUnionType` is not on the public
      // `ts.TypeChecker` surface, so it is replicated here rather than
      // called). Only the top type absorbs this way -- `never` is the
      // bottom type and a `T | never` union does not collapse the same
      // direction, so it is deliberately not handled here.
      const absorbing = type.types
        .map(this.substituteTypeParameter)
        .find((candidate) => candidate.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
      if (absorbing) return this.remember(type, this.typeOf(absorbing))
      // The global `Object` interface absorbs it too. It is interned as `any`
      // (above), and a union with a member that is `any` IS `any`; but the
      // checker keeps `Object | string` as a two-member union, because it only
      // reduces by `any` flags, so the member reached here as an `any` arm
      // BESIDE a string one. A sum with an open arm is not a sum: its arms are
      // not disjoint (every value is the open arm's), a `false` handed to the
      // parameter matched neither arm, and a live string was ambiguous between
      // them at the unbox. A JSDoc parameter documented `{?(Object|string)}`
      // to which some caller passes `false` is the case. `Object`
      // admits every non-nullish value -- strings included -- so the union
      // states nothing the open carrier does not.
      const objectMember = type.types.find((member) => {
        const anchor = member.getSymbol()?.declarations?.[0]
        return anchor !== undefined && isGlobalObjectInterface(this.checker, anchor, member)
      })
      if (objectMember) return this.remember(type, this.typeOf(objectMember))
      // An arm naming a type the host says is ABSENT is not an arm this
      // program can ever take. `absentGlobals` already folds the VALUE
      // (`typeof HTMLImageElement !== 'undefined'` is `false` on a headless
      // ANGLE host, `absent-globals.ts`); this is the same fact asked of the
      // TYPE, so a union declared `HTMLImageElement | HTMLCanvasElement |
      // ImageData` collapses rather than demanding a carrier for a DOM class
      // that cannot exist here. Substituting per MEMBER rather than over the
      // whole union is what lets a mixed union keep the arms that are real.
      // `never[]` is what an EMPTY ARRAY LITERAL with no contextual type
      // checks as, and it is assignable to every array type -- so beside
      // another array-like arm it names no value the union does not already
      // hold, and no second carrier. `(path.match(/.../g) || [])` is the
      // shape: `RegExpMatchArray | never[]`, which
      // carried as a tagged union of a match result and an EMPTY STRUCT, and
      // an `Array.prototype` method on that has no static receiver at all --
      // the read fell back to boxing the arm and asking a dynamic
      // `getProperty("map")` that nothing answers.
      //
      // Dropped only when the union keeps an arm that is itself indexable by
      // number, so a `never[]` standing alone (or beside non-array arms) is
      // untouched: this removes a REDUNDANT arm, it does not decide that an
      // empty array is some other type.
      const numericElementOf = (arm: ts.Type): ts.Type | undefined => this.checker.getIndexTypeOfType(arm, ts.IndexKind.Number)
      // A string answers a numeric index too -- its apparent `String` declares
      // `[index: number]: string` -- but an empty Array is no value of it:
      // `(x) => f(x) ?? []` with `f` returning `string | null` types `string |
      // never[]`, and absorbing the `never[]` arm left the callback's result
      // carrier a bare `std::string` its own `[]` has no arm in.
      const stringValued = (arm: ts.Type): boolean =>
        (arm.flags & ts.TypeFlags.StringLike) !== 0 ||
        (arm.isIntersection() && arm.types.some((part) => (part.flags & ts.TypeFlags.StringLike) !== 0))
      const absorbsEmptyArray = (arm: ts.Type): boolean => !stringValued(arm) && numericElementOf(arm) !== undefined
      // Contentless means EMPTY, not merely tuple-shaped: a tuple's numeric
      // index type is the union of its own elements, so a `[T, Params]` arm
      // answers a real element type and is a distinct shape this must not
      // touch (a `Result<T>` whose two arms are a 1-tuple and a 2-tuple). The two contentless spellings are `never[]` and the
      // zero-length tuple `[]`, which is what `x.match(re) || []` derives:
      // 13.2.4.2 gives an ArrayLiteral with no elements an Array of length 0,
      // and a value with no element cannot disagree with any element type, so
      // it is already a value of the arm beside it.
      const isEmptyArrayArm = (arm: ts.Type): boolean => {
        // `isArrayType` answers only for `Array<T>` -- a tuple is an array-LIKE
        // whose target is its own synthetic type -- so the tuple is asked first.
        if (this.checker.isTupleType(arm)) {
          const shape = (arm as ts.TupleTypeReference).target
          return shape.fixedLength === 0 && shape.elementFlags.length === 0
        }
        if (!this.checker.isArrayType(arm)) return false
        const element = this.checker.getTypeArguments(arm as ts.TypeReference)[0]
        return element !== undefined && (element.flags & ts.TypeFlags.Never) !== 0
      }
      const withoutEmptyArrays = type.types.filter((arm) => !isEmptyArrayArm(arm))
      const arms =
        withoutEmptyArrays.length === type.types.length || withoutEmptyArrays.length === 0 || !withoutEmptyArrays.some(absorbsEmptyArray)
          ? type.types
          : withoutEmptyArrays
      const sole = arms.length === 1 ? arms[0] : undefined
      if (sole) return this.remember(type, this.typeOf(this.absent.substituteAbsentType(sole)))
      const present = arms.map((member) => this.absent.substituteAbsentType(member))
      // A record the program stores where this union names only its class --
      // `record-stand-in-arms.ts` -- is one more arm of the one carrier this
      // union type is, wherever it appears.
      const standInArms = this.standInArmIdsOf(this.standIns.armsOf(type))
      if (standInArms)
        return this.remember(type, this.table.intern({ kind: 'union', members: [...present.map((a0) => this.typeOf(a0)), ...standInArms] }))
      // A record an argument hands this union through `as unknown as` is the
      // same object in the callee -- `asserted-argument-arms.ts` -- so it is
      // its own carrier's arm, never a stand-in copy of another shape.
      const assertedArms = this.assertedArguments.armsOf(type)
      if (assertedArms)
        return this.remember(
          type,
          this.table.intern({
            kind: 'union',
            members: [...present.map((a0) => this.typeOf(a0)), ...assertedArms.map((a0) => this.typeOf(a0))]
          })
        )
      // A union of homogeneous tables retains the native storage of whichever
      // table entered it. Joining their entry types would require changing that
      // mutable allocation's storage and every alias; a type union supplies no
      // such allocation proof. Exact carrier duplicates collapse in union.ts.
      return this.remember(type, this.table.intern({ kind: 'union', members: present.map((a0) => this.typeOf(a0)) }))
    }
    // A family view that is not a member -- an object literal the family
    // adopted, or a member through `Omit` and its kin (`interface-families.ts`'s
    // `viewMemberOf`) -- is the family's one layout, so handing it to the
    // family's other views moves nothing.
    const viewMember = this.families.viewMemberOf?.(type) ?? null
    if (viewMember !== null) return this.remember(type, this.typeOf(viewMember))
    if (type.isIntersection()) {
      const sequence = this.brandedSequence?.(type)
      if (sequence) return this.remember(type, this.typeOf(sequence))
      const integerWidth = declaredIntegerWidthOf(type)
      if (integerWidth !== null) return this.remember(type, this.table.intern({ kind: 'primitive', primitive: integerWidth }))
      if (isDeclaredFloat32(type)) return this.remember(type, this.table.intern({ kind: 'primitive', primitive: 'float32' }))
      // The alias's own anchor, recorded beside the members rather than instead
      // of them: a branded alias (`type Rgb565 = number & { readonly
      // __geaRgb565: unique symbol }`) erases to its substantive member, and
      // the name is the only thing left that says which host type it is. This
      // still interns and derives as an intersection -- `derive.ts` reads the
      // anchor only where an installed host states a carrier for it.
      const anchor = this.declaredAnchorOf(type)
      const declaration = anchor?.kind === 'declared' ? anchor.declaration : null
      // A type guard's `Member & { field: Narrower }` is the family object
      // itself -- see `familyMemberNarrowedBy`. Asked before the members are
      // interned: the narrowing's own object literal would otherwise be laid
      // out as a record nothing converts the family reference into. Asked
      // for a NAMED intersection too (`type LiteralImportTypeNode =
      // ImportTypeNode & { readonly argument: LiteralTypeNode & { ... } }`):
      // the alias names a view, and the anchor a branded alias keeps below
      // never applies -- a family member is never a brand's substantive half.
      const narrowedMember = this.familyMemberNarrowedBy(type)
      if (narrowedMember !== null) return this.remember(type, narrowedMember)
      const members = type.types.map((a0) => this.typeOf(a0))
      const joined = declaration === null ? joinedCallableOf(this.table, type, members) : null
      if (joined) return this.remember(type, joined)
      const distributed = declaration === null ? this.distributedIntersectionOf(members) : null
      if (distributed !== null) return this.remember(type, distributed)
      // The same reduction for a product with no union member, taken only
      // where it closes the product to ONE member or to `never`. Narrowing a
      // copy's `T | null` away from null gives `Awaited<T> & ({} |
      // undefined)`, and the checker cannot reduce it while `T` is open;
      // after substitution `WithKey<Chunk> & {}` stood as an intersection
      // with an `unknown` member and derived a SECOND record for the one
      // filling. The yield slot of a generic cursor class's
      // `[Symbol.asyncIterator]` held that record while the narrowed read held
      // the filling's own, and no conversion joins two records of one type.
      const collapsed = declaration === null ? this.collapsedIntersectionOf(members) : undefined
      if (collapsed !== undefined) return this.remember(type, collapsed ?? this.typeOf(this.checker.getNeverType()))
      // `Pick<D, Exclude<keyof D, K>> & { [k in K]: D[k] }` restores `D`
      // field for field -- a `WithKey<Item>`, whose `_id` the
      // omit drops and the intersection puts back with the same type. It is
      // `D` to the language (identical properties), and a separately laid-out
      // record for it would give `Cursor<WithKey<Item>>` and
      // `Cursor<Item>` two layouts that no conversion may join
      // without breaking the objects' aliasing. Asked for a named alias too:
      // `WithKey` is one, and its name states no host carrier.
      const restated = this.restatedDeclaredOf(type)
      if (restated !== null) return this.remember(type, this.typeOf(restated))
      // The checker's own reconciliation of the members, interned beside them.
      // See the `resolved` field's doc comment (`model/structural-types.ts`):
      // reading `A & B`'s members off the intersection TYPE is asking the one
      // authority that owns the reduction, instead of merging carriers pairwise
      // a layer later.
      // A deferred member means the checker has not reconciled this
      // intersection. Asking for its synthesized properties forces the
      // checker to instantiate the deferred conditional recursively and also
      // gives each equivalent unfolding a fresh resolved shape. Keep the
      // explicit members as the fail-closed answer until monomorphization has
      // supplied an instantiated image. This lets recursive generic APIs fold
      // on their physical member layout instead of expanding type-only fluent
      // history indefinitely.
      //
      // A TYPE-PARAMETER member is the same hole seen from the other side: the
      // checker reconciles `{ waitMS: number } & T` through `T`'s CONSTRAINT,
      // while `members` above carry the copy's own filling of `T`. Reading
      // the reconciliation there drops every member the filling has beyond
      // its bound (a generic `resolveOptions<T>` lost `name` off a
      // `Named & Timeouts` filling), so the substituted members stand alone.
      const resolved =
        this.carriesDeferredForm(type) || type.types.some((part) => (part.flags & ts.TypeFlags.TypeParameter) !== 0)
          ? null
          : this.table.intern(this.objectShapeOf(type, null, 'interface'))
      return this.remember(type, this.table.intern({ kind: 'intersection', members, declaration, resolved }))
    }

    const indexed = this.indexedShapeOf(type)
    if (indexed) return this.remember(type, this.table.intern(indexed))

    const declared = this.declaredAnchorOf(type)
    if (declared) {
      // Anchor before walking members. Every cycle in the type graph passes
      // through a declared name, so this is the one place that makes recursion
      // terminate: a member that refers back resolves to an id that already
      // exists instead of re-entering translation.
      // The key uses the arguments' canonical structural ids, not the checker's
      // type objects: the checker hands back a fresh object for each mention of
      // one instantiation, so object identity would mint a new anchor per member
      // and the member walk below would never converge.
      //
      // A class or interface's own type parameter that never reaches a stored
      // field -- `layoutRelevantParameterIndices`'s own question -- is folded
      // to one canonical placeholder instead of its real argument. Two
      // instantiations that disagree ONLY on such a parameter (a fluent
      // builder `App<E,S,BasePath>` across every distinct chained call,
      // `S` never stored) are the SAME physical layout, and
      // keying them apart mints one specialization per call site -- the
      // shape of the producer stack overflow this exists to cut
      // off. An `App<E,...>`'s `env: E['Bindings']` keeps `E` unerased: an
      // unproven position is never folded, only one the field walk actually
      // proved irrelevant.
      const ownerNode = declared.declarationNode
      const genericOwner = ts.isClassLike(ownerNode) || ts.isInterfaceDeclaration(ownerNode) ? ownerNode : null
      const layoutRelevant = genericOwner ? layoutRelevantParameterIndices(this.checker, genericOwner) : null
      //
      // A class's CONSTRUCTOR type (`typeof Box`) carries no type arguments,
      // so the constructor side of a generic class was one anchor for every
      // instantiation -- one construct signature, one instance carrier and
      // one thunk, whichever copy completed it first, and `new Box<string>`
      // beside `new Box<number>` converted its argument to the other copy's
      // parameter. Inside a copy of the class, when the class's copies can
      // differ in layout at all (`copiesMayDifferInLayout`), the copy's own
      // fillings are the arguments the constructor object is being read AT
      // (`this.constructor`, `new Box(...)` in a method, and every
      // `new Box<string>(...)` site, which the census types in the copy it
      // reaches), folded exactly as the instance side folds its written
      // arguments; the deriver's `physicalClassDeclarationOf` then keys the
      // two sides of one instantiation to one physical class. Outside any
      // copy the arguments stay empty, which is the root's own constructor
      // object.
      const copy =
        declared.kind === 'class-constructor' && ts.isClassLike(ownerNode) && this.specializations.copiesMayDifferInLayout(ownerNode)
          ? this.foldedCopyOf(ownerNode, layoutRelevant)
          : null
      // A class whose copies must not split has ONE struct. Keying each
      // instantiation's anchor on its own written fillings gives that one
      // struct several shapes, and its field carriers then come from
      // whichever shape completed the anchor first -- for
      // `ReadableStream<any>` beside `ReadableStream<Uint8Array>` that was
      // the `any` one, so the struct stored `dynamic` and every read in the
      // concrete copy refused a narrowing no target installs. The census
      // names the most specific copy instead; keying every instantiation
      // there gives the collapse a single honest shape, and the wider
      // copies' reads widen out of it.
      const canonical =
        declared.kind === 'class-instance' && genericOwner && ts.isClassLike(genericOwner)
          ? this.specializations.canonicalLayoutFillings(genericOwner)
          : null
      const typeArguments =
        declared.kind === 'class-constructor'
          ? (copy?.typeArguments ?? [])
          : this.typeArgumentsOf(type).map((argument, index) => {
              if (layoutRelevant && !layoutRelevant.has(index)) return this.erasedTypeArgument()
              return this.typeOf(canonical?.[index] ?? argument)
            })
      // A REINTERPRETED class (`specialization.ts`'s `reinterpretedClasses`)
      // has one layout, its `any` copy, and every concrete instantiation is
      // only a view of it. That copy may have no checker spelling at all, so
      // its body is built from the class's own declared type read through
      // the copy's bindings -- `transform: (doc: T) => any` as
      // `(doc: any) => any` -- and never from the concrete view that happened
      // to reach the anchor first, which would store one view's filling.
      const reinterpretedOrdinal =
        declared.kind === 'class-instance' && genericOwner && ts.isClassLike(genericOwner)
          ? this.specializations.reinterpretedCopyOf(genericOwner)
          : null
      if (reinterpretedOrdinal !== null && genericOwner) {
        const ownerSymbol = (type as { readonly target?: ts.GenericType }).target?.getSymbol() ?? type.getSymbol()
        const generic = ownerSymbol ? this.checker.getDeclaredTypeOfSymbol(ownerSymbol) : null
        if (generic && generic !== type) {
          const folded = this.mapperFor(this.copyPathOf({ declaration: genericOwner, ordinal: reinterpretedOrdinal })).typeOf(generic)
          this.remember(type, folded)
          return folded
        }
      }
      // Reserved before the body is built, because building it walks members and
      // a member can reach this same anchor through a second checker type
      // object. `fresh` says which of the two this call is: the reserver
      // completes, everyone else just reads the id back.
      const { id: anchor, fresh } = this.table.anchor(`${declared.kind}:${declared.declaration}:${typeArguments.join(',')}`)
      if (copy) this.recordClassCopy(declared.declaration, copy.ordinal, copy.typeArguments, anchor)
      this.inProgress.set(type, anchor)
      this.remember(type, anchor)
      let settled = false
      try {
        if (fresh) this.table.complete(anchor, this.buildDeclaredShape(type, declared, typeArguments))
        settled = true
      } finally {
        this.inProgress.delete(type)
        // An unwound walk leaves nothing standing: not the memo, and -- when
        // this walk is the one that reserved it -- not the reservation either.
        if (!settled) {
          this.completed.delete(type)
          if (fresh) this.table.abandon(anchor)
        }
      }
      return anchor
    }

    const callSignatures = type.getCallSignatures()
    const constructSignatures = type.getConstructSignatures()
    if (callSignatures.length > 0 || constructSignatures.length > 0) {
      // The type of an overloaded SOURCE function is every declared overload,
      // which is the checker's right answer for resolving a call and the
      // wrong one for the VALUE: the one function object that exists is the
      // implementation, and it declares exactly one signature.
      // `sharedAbiOf` (derive.ts) saw N conventions here and boxed every read
      // of `pad` -- and every unannotated `const padder = pad`, field and
      // parameter that shares the type object -- as
      // `dynamic(unjoinable-declared-overload-set)`, a typed function value
      // boxed. Inside a copy of a GENERIC implementation it was worse: the
      // overloads' own type parameters, which no copy ever binds, reached
      // representation as naked holes (TypeScript's `core.ts` `some`, `find`,
      // `every`, `filter`, `map`...). One answer at the one place the type
      // is interned, through this copy's own `signatureOf`, so the
      // implementation's `T` is substituted exactly as its body's would be.
      // `valueTypeAt` gives the DECLARATION the same answer.
      const implementation = this.sourceOverloadImplementationOf(callSignatures, constructSignatures)
      const receiverCopy = implementation ? this.receiverCopyOfOverloadedMember(type, implementation) : null
      if (receiverCopy !== null) return this.remember(type, this.mapperFor(this.copyPathOf(receiverCopy)).typeOf(type))
      const generic = this.genericSourceFunctionOf(type, callSignatures, constructSignatures, implementation)
      return this.remember(
        type,
        this.table.intern({
          kind: 'signature',
          call: implementation ? [this.signatureOf(implementation)] : callSignatures.map((one) => this.signatureOf(one)),
          construct: constructSignatures.map((one) => this.signatureOf(one)),
          ...(generic ? { generic } : {})
        })
      )
    }

    if (type.flags & ts.TypeFlags.Object) {
      const symbol = type.getSymbol()
      const location = symbol ? this.identities.declarationOfSymbol(symbol) : null
      if (location) {
        // An object literal with at least one method whose OWN body reads
        // `this` can have that method's member signature read `this` back to
        // the literal itself (`{ imageId: 1, describe() { return
        // this.imageId } }`) -- `implicitReceiverOf` above now answers such a
        // method's receiver with `layoutTypeAt(parent)`, which is THIS type
        // (or the type it shares identity with via the contextual-type
        // preference). Interning the body plainly, as the pure-data branch
        // below does, would walk `describe`'s own signature *while this exact
        // walk is still running* and recurse forever -- there is no anchor
        // yet for the receiver to resolve to. So a self-referencing object
        // literal is anchored EAGERLY, before its members are walked, exactly
        // as `declaredAnchorOf`'s interface/class/type-alias branch above
        // already anchors before descending -- the one difference being the
        // anchor here is keyed by the literal's own declaration
        // (`ObjectLiteralExpression`) rather than by a named
        // interface/class/alias, since a bare literal has no such name.
        //
        // Scoped to a method whose body ACTUALLY reads `this` (not merely
        // "has a method", and not an accessor -- an accessor's member type in
        // the shape is the property type, not its own signature, so it never
        // re-enters through `objectShapeOf`'s member walk the way a method
        // does, exactly as `implicitReceiverOf` above reasons). Anchoring
        // every callable-bearing literal regardless of `this` usage was tried
        // first and cost 25/116 corpus programs their certification --
        // ordinary event-handler-shaped literals (`{ onClick() { ... } }`,
        // never reading `this`) do not need this identity change and paid for
        // it anyway, by widening which literals reach `implicitReceiverOf`'s
        // interface-signature branch downstream (removed in edit 4 -- see
        // that edit's discussion, "Cause 3" in `risks.md`). A pure-data
        // object literal, and a callable-bearing one whose methods never read
        // `this`, both keep interning straight into `objectShapeOf`,
        // completely unchanged, below.
        //
        // A `function` expression held by a PROPERTY (`{ m: function () {
        // return this } }`) is the same method spelled the ES5 way, and
        // `structural-receiver.ts`'s `jsConstructorReceiverOf` grants it the
        // same receiver behind the same body gate -- so it needs the same
        // anchor, or the receiver's self-reference has no nominal carrier.
        const hasSelfReferencingMethod = type.getProperties().some((property) => {
          const declaration = this.identities.declarationOfSymbol(property)
          if (declaration === null) return false
          if ((property.flags & ts.SymbolFlags.Method) !== 0) {
            return ts.isMethodDeclaration(declaration) && declaration.body !== undefined && bodyReadsThis(declaration.body)
          }
          return (
            ts.isPropertyAssignment(declaration) &&
            ts.isFunctionExpression(declaration.initializer) &&
            declaration.initializer.body !== undefined &&
            bodyReadsThis(declaration.initializer.body)
          )
        })
        if (!hasSelfReferencingMethod) {
          return this.remember(type, this.table.intern(this.objectShapeOf(type, location)))
        }
        const declarationKey = `object-literal:${this.identities.declarationIdOf(location)}`
        const { id: anchor, fresh } = this.table.anchor(declarationKey)
        this.inProgress.set(type, anchor)
        this.remember(type, anchor)
        let settled = false
        try {
          if (fresh) {
            const body = this.table.intern(this.objectShapeOf(type, location))
            this.table.complete(anchor, { kind: 'object-anchor', declaration: this.identities.declarationIdOf(location), body })
          }
          settled = true
        } finally {
          this.inProgress.delete(type)
          if (!settled) {
            this.completed.delete(type)
            if (fresh) this.table.abandon(anchor)
          }
        }
        return anchor
      }
      // The object itself has no declaring symbol to anchor a `location` on --
      // `typeof globalThis` is the standing example, a synthetic checker type
      // whose OWN symbol has zero declarations (verified directly against the
      // checker: `type.getSymbol()` answers a real symbol named `globalThis`,
      // but `getDeclarations()` on it is empty). Its members are not
      // similarly synthetic: each is an ordinary ambient binding with a real
      // declaration of its own, and `memberOf` already prefers a member's own
      // declaration over the `location` it is passed (`declaration ?? location`
      // above), so any member here resolves correctly without ever consulting
      // `location`. Borrowing one member's declaration as the fallback only
      // matters for a member that itself has none, which is exactly the case
      // this branch could not previously tell apart from "every member is
      // fine, only the container lacks a name" -- and that harder case still
      // refuses below, unchanged.
      //
      // `data-only` mode is not just `declaredBodyOf`'s existing "we do not
      // implement ambient methods" reason (structural.ts's `declaredBodyOf`,
      // a few lines below): for a declarationless object it is also what
      // keeps this walk finite. `typeof globalThis`'s own `globalThis`
      // property mentions the type again (`declare var globalThis: typeof
      // globalThis`) and there is no anchor reserved here to break that
      // cycle on, unlike the `declared`/`class-instance` branch above. But
      // `globalThis` is checker-flagged `Module`, not `Property` -- like
      // every other ambient `var`/`function` binding at global scope
      // (`Array`, `console`, `eval`, ...), which are *not*
      // `SymbolFlags.Property` even though they read as ordinary data from
      // JS. `data-only` mode (`isDataMember`, below) filters exactly these
      // out, so the self-reference is never visited and never has a chance
      // to recurse.
      // A checker type flagged `Object`, with no declaring symbol AND no
      // structural facet at all -- no property, no index signature (call and
      // construct signatures were already excluded by the check above) -- is
      // not a shape this program wrote and this walk failed to normalize. It
      // is TypeScript's own internal answer to "some value, narrowed only to
      // exclude `null`/`undefined`": what `unknown` (or an unconstrained
      // generic, or the `{}` top type) becomes after a truthy check with no
      // `typeof`/`instanceof` narrowing to say anything more. `typeToString`
      // prints it `{}`, which reads exactly like an empty object literal, but
      // it is not one: a real `{}` literal anchors on its own
      // `ObjectLiteralExpression` and is caught by the `location` branch
      // above, as a genuinely, physically empty record. This one has no
      // declaration anywhere to anchor on because nothing in the program
      // wrote it -- the checker synthesized it purely to narrow the runtime
      // set of possible values without exposing a name for it. Laying it out
      // as an empty C++ record would claim a shape the runtime value might
      // not physically have at all (only `null`/`undefined` are excluded; it
      // could still be a `number`, a `string`, a function, anything), so the
      // honest carrier is the one plain `unknown` already gets: `dynamic`,
      // not a refusal.
      if (type.getProperties().length === 0 && this.checker.getIndexInfosOfType(type).length === 0) {
        return this.remember(type, this.table.intern({ kind: 'primitive', primitive: 'unknown' }))
      }
      // A member's own declaration is what `memberOf` asks at; the borrowed
      // sibling declaration below only ever answered for a member that has
      // NONE, and it is `null` when no member has one. That used to be a
      // refusal, on the reasoning that a location had to come from somewhere --
      // but the location was never the question. `getTypeOfSymbol` asks a
      // declarationless symbol for its type directly (`structural-parts.ts`'s
      // `typeOfSymbolAt`), which is available here and strictly more truthful
      // than borrowing an unrelated member's node. Every member with a
      // declaration still resolves at its own, so nothing that already worked
      // moves; what this unblocks is JSDoc-typed JavaScript, whose objects
      // reach here with no member declaration anywhere.
      const anchorLocation =
        type
          .getProperties()
          .map((property) => this.identities.declarationOfSymbol(property))
          .find((declaration): declaration is ts.Declaration => declaration !== null) ?? null
      return this.remember(type, this.table.intern(this.objectShapeOf(type, anchorLocation, 'data-only')))
    }

    // The `object` keyword type -- "any value that is not a primitive" -- is
    // its own flag (`NonPrimitive`), not `TypeFlags.Object`: it is a pure
    // keyword with no declaring symbol, so `type.getSymbol()` above is always
    // `undefined` for it and the branch that needs one never applies. It also
    // has no properties, no call/construct signature, and no index signature
    // of its own to enumerate (verified against the checker directly), so an
    // object shape with an empty member list and no index is not a guess --
    // it is exactly what `getProperties()`/`getIndexInfosOfType()` already
    // report for it. That is the same physical SHAPE `{}` gets -- no members,
    // no index -- but NOT the same physical CARRIER, and the difference
    // matters. `representation/derive.ts` turns an empty object shape into a
    // `record` with zero fields, and `record`'s conversion-from-dynamic has no
    // installed materializer anywhere in this codebase
    // (`conversion/build.ts`'s `emptyConversionRegistry.recordMaterializer: ()
    // => null`, never overridden by the C++ backend). That gap is universal
    // across every record shape today, so this choice costs nothing YET -- but
    // it is a latent trap, not a safe default. Record structs are nominal and
    // per-shape (`targets/cpp/records.ts`'s `cppRecordStructName(shapeId)`, one
    // distinct C++ struct per shape, no shared base), so the day anyone
    // installs a record materializer, a dynamic value narrowing to `record` of
    // this empty shape will either fabricate a fresh, identity-unrelated empty
    // struct -- breaking anything that depended on WHICH object it was, a
    // WeakMap key or an `===` -- or be reinterpreted as a struct type it never
    // was. The measured form is a key argument to a bare `new WeakMap()`
    // in untyped JavaScript, where TS's
    // own `K extends object = object` default filled in for inference it had
    // nothing to work from. The cure is upstream -- infer the collection's type
    // arguments from its uses -- NOT a carrier general enough to swallow the
    // question, which would box a hot path and hide the gap.
    if (type.flags & ts.TypeFlags.NonPrimitive)
      return this.remember(type, this.table.intern({ kind: 'object', members: [], index: [], membersDropped: false }))

    // A SUBSTITUTION type is its base type, with a narrower constraint the
    // checker remembers for inference -- nothing more.
    //
    // TypeScript mints one inside the TRUE branch of a conditional, where it
    // knows `T extends X` held: the type of a value there is still `T`, but
    // every inference made from it may assume `X`. So the two are mutually
    // assignable and `getReducedType` erases the wrapper; the base is the
    // answer, and taking the CONSTRAINT instead would name an upper bound the
    // value need not have.
    //
    // Not any of the flags the tests above match, so without this a
    // substitution falls through to the bare-flags refusal below. Measured
    // at zero sites so far and kept for the reason the reduction itself
    // states: a form the language erases must not be a refusal, and the one
    // line costs nothing.
    if (type.flags & ts.TypeFlags.Substitution) return this.remember(type, this.typeOf((type as ts.SubstitutionType).baseType))

    // An ANONYMOUS deferred conditional -- `X extends Y ? A : B` written
    // inline, with no alias to name it.
    //
    // Named separately from the bare-flags refusal below because that refusal
    // reads as a gap in this switch and this is not one: it is the same wall
    // `structural-declared-body.ts` states for an ALIASED conditional, reached
    // by a type that has no alias symbol and so never becomes a `declared`
    // shape at all. There is nothing to reduce it with -- `resolvedTrueType`/
    // `resolvedFalseType` on a deferred conditional read `undefined` from
    // outside the checker, and `reducedOperator` above can only answer for the
    // two operators the checker exposes -- so the only routes out are the
    // instantiated image `translate` already consults first, or closing the
    // check type upstream. "checker type with flags 16777216" sent a reader
    // looking for a missing type FORM; the form is modelled, the reduction is
    // not.
    return this.remember(type, this.unresolved(`checker type with flags ${type.flags} is not modelled`))
  }

  remember(type: ts.Type, id: StructuralTypeId): StructuralTypeId {
    this.completed.set(type, id)
    this.journal?.push(type) // so an unwind can take it back -- see `typeOf`'s retry
    return id
  }

  readonly layoutTypeAt = this.layoutTypeAtFor(this.path, this.parameters)

  /**
   * The type at a node, with an absent host type collapsed -- and with that
   * collapse followed through a member read.
   *
   * `substituteAbsentType` answers about the type a node was declared with, so
   * it collapses the RECEIVER on its own: `canvas`, declared
   * `HTMLCanvasElement` by a library's JSDoc, is `never` on a host with no DOM.
   * The member read is a different node, and the checker still answers it with
   * `HTMLCanvasElement.addEventListener`'s whole overload set -- so one
   * expression ends up carrying two incompatible facts: a receiver no value can
   * inhabit, and a member typed by the class that receiver cannot be. The
   * member is the half that has to give. Reading a property of a value that
   * cannot exist produces a value that cannot exist.
   *
   * This is not an optimization. On a headless rendering target, a whole
   * class of violations and unresolved carriers was this one shape -- `canvas.getContext`
   * (five overloads) and `canvas.addEventListener`/`removeEventListener` (two
   * each) -- refused as "no primitive joining N overload signatures into one
   * calling convention". That refusal was correct about the overloads and
   * wrong about the question: the overload set is a phantom. On this target
   * `canvas` is a native handle, and joining arms of a class that cannot exist
   * was never something the program asked for.
   *
   * It recurses through the receiver rather than reading `layoutTypeAt` there
   * directly, so a chain collapses from wherever the absent type actually is:
   * in `a.b.c` it is `a` that cannot exist, and `a.b` has to be `never` before
   * `a.b.c` can be.
   */
  absentSubstitutedTypeAt(node: ts.Node): ts.Type {
    const own = this.absent.substituteAbsentType(this.layoutTypeAt(node))
    if ((own.flags & ts.TypeFlags.Never) !== 0) return own
    if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return own
    const receiver = this.absentSubstitutedTypeAt(node.expression)
    return (receiver.flags & ts.TypeFlags.Never) !== 0 ? receiver : own
  }

  /**
   * The bare `object` keyword, alone or beside `null`/`undefined`. The
   * checker narrows an `unknown` by `typeof value === 'object'` to
   * `object | null`, and that union is where the boundary below was missed:
   * the operand of the `value != null` that follows was converted to the
   * zero-field record `object` lowers to -- an `adoptProduct` that allocates
   * a struct and migrates the document into an alias view -- only to test
   * the optional for presence. A serializer's `isAnyArrayBuffer(value)` guard
   * asks that of every object it serializes, which made the wasted allocation
   * a measurable share of CPU on a serialization-heavy benchmark.
   */
  narrowedOnlyToObject(type: ts.Type): boolean {
    if ((type.flags & ts.TypeFlags.NonPrimitive) !== 0) return true
    if (!type.isUnion()) return false
    let object = false
    for (const member of type.types) {
      if ((member.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0) continue
      if ((member.flags & ts.TypeFlags.NonPrimitive) === 0) return false
      object = true
    }
    return object
  }

  /**
   * A value declared `any`/`unknown` and narrowed only to the bare `object`
   * type (or to `object | null`, see `narrowedOnlyToObject`) is still a
   * dynamic boundary. `typeof value === 'object'` proves that
   * property operations are permitted; it does not discover a field layout
   * or turn the value into a closed empty record. Keeping the declaration's
   * carrier here lets `key in value` and later dynamic reads consult the real
   * runtime object instead of asking a zero-field C++ struct to answer them.
   * A stronger narrowing (an interface, class, array, or other named shape)
   * has ordinary Object flags rather than NonPrimitive and remains untouched.
   */
  dynamicObjectBoundaryAt(node: ts.Node): ts.Type | null {
    if (!ts.isIdentifier(node)) return null
    if (!this.narrowedOnlyToObject(this.absentSubstitutedTypeAt(node))) return null
    const symbol = this.checker.getSymbolAtLocation(node)
    const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0]
    if (!symbol || !declaration) return null
    const declared = this.checker.getTypeOfSymbolAtLocation(symbol, declaration)
    return (declared.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 ? declared : null
  }

  /**
   * A read the checker's control-flow analysis cannot place. An unannotated,
   * uninitialized `var t;` is auto-typed: the checker evolves the cell through
   * the assignments it can SEE, and a read that follows only the declaration
   * answers `undefined` -- the initial state -- even when a nested function
   * (`{ m: function () { t = this } }`, called before the read) has written the
   * cell in between, because the analysis never follows a call. The census read
   * every write through the flow index and bound the cell to what they store;
   * a bare-`undefined` read of such a cell tested nothing, so it is not a
   * narrowing the cell has to be converted for. The cell's own type is the
   * answer. A read the checker places from a write in the reader's OWN scope,
   * and a cell every write of which sits beside its reads, keep the checker's
   * view: there the `undefined` is the program's, not the analysis's.
   */
  unplacedHoistedReadAt(node: ts.Node): ts.Type | null {
    if (!this.flow || !ts.isIdentifier(node)) return null
    const own = this.absentSubstitutedTypeAt(node)
    if ((own.flags & ts.TypeFlags.Undefined) === 0 || own.isUnion()) return null
    const declaration = this.checker.getSymbolAtLocation(node)?.valueDeclaration
    if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.type || declaration.initializer) return null
    if (node === declaration.name || !ts.isIdentifier(declaration.name)) return null
    const reader = ts.findAncestor(node, ts.isFunctionLike) ?? null
    const writes = this.flow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
    if (!writes.length || !writes.some((write) => (ts.findAncestor(write.site, ts.isFunctionLike) ?? null) !== reader)) return null
    const cell = this.parameters.typeAt(declaration)
    return cell && (cell.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Undefined)) === 0 ? cell : null
  }

  /**
   * Whether this node is the one its parent site NAMES, rather than merely a
   * child of it.
   *
   * A call is recorded as one instantiation site, and everything under it --
   * the callee, but also every ARGUMENT -- has that call as its parent. Only
   * the callee is typed by the copy the call reaches; an argument is typed by
   * the scope it is written in, which is the ENCLOSING copy, and reading it
   * through the callee's copy loses whatever that enclosing copy binds. In
   * `outer<T>(op: T) { inner(op) }` compiled as `outer<Heavy>`, `op` read
   * through `inner`'s copy is a naked `T` again -- the exact hole
   * monomorphization removes, put back one node to the right of where it was
   * removed.
   *
   * A type reference (`Foo<Bar>`) is recorded on the reference node itself and
   * names no separate callee, so it answers `true` and behaves as before.
   */
  namesItsSite(node: ts.Node): boolean {
    const site = node.parent
    if (ts.isCallOrNewExpression(site)) return site.expression === node
    if (ts.isTaggedTemplateExpression(site)) return site.tag === node
    if (ts.isJsxOpeningLikeElement(site)) return site.tagName === node
    return true
  }

  /**
   * The type of the *value* a declaration introduces.
   *
   * `getTypeAtLocation` on a class declaration answers with the instance type,
   * because that is what the name means in a type position. The value the
   * declaration binds is the constructor object, which is the symbol's type --
   * a different type with different members, and asking the wrong one is how a
   * constructor ends up carried as one of its own instances.
   */

  readonly ordinaryOwnCallableInvocationAt = createStructuralOwnCallableInvocationResolver(
    this.checker,
    this.table,
    this.flow,
    this.signatureOf,
    this.ordinaryOwnCallableSourceAt
  )
  readonly anyBindingConsumerLayoutAt = createAnyBindingConsumerLayout({
    checker: this.checker,
    identities: this.identities,
    specializations: this.specializations,
    flow: this.flow,
    layoutAt: (copy, type) => this.mapperFor(copy).typeOf(type)
  })
  private readonly localUnions = createLocalUnionResolver(
    this.checker,
    this.table,
    this.parameters,
    this.flow,
    (node) => this.typeAt(node),
    (node) => (ts.isExpression(node) ? this.objectDescriptorReturnTypeAt(unwrapErasedExpression(node)) : null),
    (node) => (ts.isExpression(node) ? (this.ordinaryOwnCallableInvocationAt(unwrapErasedExpression(node))?.observedResult ?? null) : null),
    (node, allowSourceConstruction) => this.mutableFields.propertyWriterTypeAt(node, allowSourceConstruction),
    (node) => this.mutableFields.propertySnapshotTypeAt(node),
    (values) =>
      this.sourceProof?.(() => {
        if (!this.flow) return null
        const session = sourceValueSessionOf(this.checker, this.flow)
        return values.every((value) => session.numberCompletionAt(value)) ? true : null
      }) === true,
    (node) => this.freshCopyResultAt(node),
    (store) => this.copyWriterIsUnentered(store),
    (node) => isStructuralOwnCallableInvocationCandidate(unwrapErasedExpression(node)),
    (read) => this.flow !== undefined && sourceValueSessionOf(this.checker, this.flow).bindingReadExcludesUndefined(read),
    (type) => this.typeOf(type)
  )
  private copyWriterIsUnentered(store: ts.BinaryExpression): boolean {
    const flow = this.flow
    if (!flow || !this.sourceProof) return false
    const watched = ts.isIdentifier(store.left) && store.left.text === process.env.GEA_LOCAL_STORAGE_DEBUG
    const guards = sourceExecutionGuardsOf(store).filter(({ selector }) => {
      const test = unwrapErasedExpression(selector)
      return (
        ts.isBinaryExpression(test) &&
        (ts.isTypeOfExpression(unwrapErasedExpression(test.left)) || ts.isTypeOfExpression(unwrapErasedExpression(test.right)))
      )
    })
    return (
      this.sourceProof(() => {
        if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
        const session = sourceValueSessionOf(this.checker, flow)
        for (const { selector, truth } of guards) {
          const actual = session.conditionTruthAt(selector)
          if (watched)
            console.error(
              '[LOCAL-WRITER-GUARD]',
              JSON.stringify({ writer: store.getText().slice(0, 170), selector: selector.getText(), truth, actual })
            )
          if (actual === !truth) return true
        }
        return session.switchExcludesExpression(store) ? true : null
      }) === true
    )
  }
  private freshCopyResultAt(node: ts.Expression): StructuralTypeId | null {
    const call = unwrapErasedExpression(node)
    if (!this.flow || !this.sourceProof || !ts.isCallExpression(call)) return null
    const target = freshCopyTargetCandidate(call)
    if (!target || (this.checker.getTypeAtLocation(call).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return null
    const session = sourceValueSessionOf(this.checker, this.flow)
    const copy = this.sourceProof(() => session.ownAssignmentOf(call))
    // The intrinsic returns its actual first argument. A discarded checker
    // result must not place this fresh record in a Dynamic local arm.
    return copy?.targets.length === 1 && copy.targets[0] === target ? this.typeAt(target) : null
  }
  readonly localUnionAt = this.localUnions.typeAt
  readonly numericLoopInitializerTypeAt = this.localUnions.numericLoopInitializerTypeAt
  recoverInferredConditionalTypeAt(node: ts.ConditionalExpression): StructuralTypeId | null {
    const first = this.typeAt(node.whenTrue)
    const second = this.typeAt(node.whenFalse)
    const merged = recoveredConditionalMergeTypeOf(this.table, first, second)
    if (merged !== null || !this.flow || !this.sourceProof) return merged
    const whenTrue = recoveredConditionalMergeTypeOf(this.table, first, first)
    const whenFalse = recoveredConditionalMergeTypeOf(this.table, second, second)
    if (whenTrue === null && whenFalse === null) return null
    const flow = this.flow
    return this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      // The guard remains evaluated. Only a source-proven constant outcome
      // can exclude an arm from the actual value stored by this expression.
      const truth = sourceValueSessionOf(this.checker, flow).conditionTruthAt(node.condition)
      return truth === null ? null : truth ? whenTrue : whenFalse
    })
  }
  readonly reachingParameterTypeAt = (node: ts.Identifier): StructuralTypeId | null => {
    const flow = this.flow
    const binding = flow?.targetOf(node)?.declaration
    if (!flow || !binding || !ts.isParameter(binding) || binding.name === node || !isStrictContext(node, flow.buildIsStrict)) return null
    const read = outermostErasureOf(node)
    const access = read.parent
    const readsNativeMember =
      ts.isPropertyAccessExpression(access) &&
      !ts.isPropertyAccessChain(access) &&
      access.expression === read &&
      sourceNativeOrdinaryResultPropertyKnown(flow, access.name.text)
    const synthesized = this.parameters.unionArmsAt(binding)
    const stated = !synthesized && readsNativeMember ? this.layoutTypeAt(binding) : null
    const heldArms = synthesized ?? (stated?.isUnion() ? stated.types : [])
    if (heldArms.length < 2) return null
    const source = sequencedBindingValueOf(flow, node, binding) ?? dominatingBindingValueOf(flow, node, binding)
    if (source === null) return null
    const type = this.typeAt(source)
    if (this.table.isOpen(type)) return null
    const shape = this.table.get(type).shape
    if (stated !== null || shape.kind === 'union' || (shape.kind === 'primitive' && shape.primitive === 'any')) {
      if (!readsNativeMember || readsStatedDynamicValue(this.parameters.statedTypeAt, source)) return null
      const held = new Set(heldArms.map((arm) => this.typeOf(arm)))
      return (
        this.sourceProof?.(() => {
          const session = sourceValueSessionOf(this.checker, flow)
          const origins = session.valuesOf(node)
          if (!origins?.length) return null
          const selected = new Set<StructuralTypeId>()
          let native = false
          for (const origin of origins) {
            let result: ts.Type | null
            if (origin.kind === ts.SyntaxKind.NullKeyword) result = this.checker.getNullType()
            else if (ts.isVoidExpression(origin)) result = this.checker.getUndefinedType()
            else {
              if (!ts.isPropertyAccessExpression(origin) || !sourceNativeOrdinaryResultPropertyKnown(flow, origin.name.text)) return null
              result = session.authenticatedNativeValueTypeOf(origin)
              native = true
            }
            if (!result) return null
            const arms = result.isUnion() ? result.types : [result]
            for (const arm of arms) {
              const member = this.typeOf(arm)
              if (!held.has(member)) return null
              selected.add(member)
            }
          }
          if (!native || held.size <= selected.size) return null
          return selected.size === 1 ? [...selected][0]! : this.table.intern({ kind: 'union', members: [...selected] })
        }) ?? null
      )
    }
    if (shape.kind === 'unresolved' || shape.kind === 'type-parameter') return null
    return shape.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown') ? null : type
  }
  private readonly moduleDataCellStorage = new WeakMap<ts.VariableDeclaration, StructuralTypeId | null>()
  private readonly pendingModuleDataCells = new WeakSet<ts.VariableDeclaration>()
  // A local used to save and restore an open module cell must be able
  // to carry that cell through a nested call. Minified JS can reuse it
  // for unrelated boolean or numeric temporaries in sibling switch arms.
  private savedModuleCellCarrierAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || (!ts.isVariableDeclaration(node) && !ts.isIdentifier(node)) || (node.flags & ts.NodeFlags.JavaScriptFile) === 0)
      return null
    const local = ts.isVariableDeclaration(node) ? node : flow.targetOf(node)?.declaration
    if (!local || !ts.isVariableDeclaration(local) || local.type || ts.getJSDocType(local) || !ts.isIdentifier(local.name)) return null
    const owner = ts.findAncestor(local, ts.isFunctionLike)
    if (!owner) return null
    for (const write of flow.writesToDeclaration(local)) {
      if (write.slot !== 'whole' || !write.value || !ts.isIdentifier(write.value)) continue
      const cell = flow.targetOf(write.value)?.declaration
      if (
        !cell ||
        !ts.isVariableDeclaration(cell) ||
        cell.initializer?.kind !== ts.SyntaxKind.NullKeyword ||
        !ts.isSourceFile(cell.parent.parent.parent) ||
        cell.type ||
        ts.getJSDocType(cell) ||
        !flow
          .writesToDeclaration(cell)
          .some(
            (restore) =>
              restore.slot === 'whole' &&
              restore.value &&
              ts.isIdentifier(restore.value) &&
              flow.targetOf(restore.value)?.declaration === local &&
              ts.findAncestor(restore.site, ts.isFunctionLike) === owner
          )
      )
        continue
      const held = this.typeAt(cell)
      if (!this.table.reusable(held) || this.table.isOpen(held)) continue
      const shape = this.table.get(held).shape
      if (shape.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown')) return held
    }
    return null
  }

  // A module cursor can be advanced through a local that also receives
  // the head of a list from an erased property. A later reassignment of
  // that local must not turn the cursor back into its null initializer.
  private relayCursorAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const cell = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : undefined
    if (
      !cell ||
      !ts.isVariableDeclaration(cell) ||
      cell.type ||
      ts.getJSDocType(cell) ||
      cell.initializer?.kind !== ts.SyntaxKind.NullKeyword ||
      !ts.isVariableStatement(cell.parent.parent) ||
      !ts.isSourceFile(cell.parent.parent.parent) ||
      this.pendingModuleDataCells.has(cell)
    )
      return null
    for (const store of flow.writesToDeclaration(cell)) {
      if (store.slot !== 'whole' || !store.value || !ts.isIdentifier(store.value)) continue
      const local = flow.targetOf(store.value)?.declaration
      if (!local || !ts.isVariableDeclaration(local) || local.type || ts.getJSDocType(local) || !ts.findAncestor(local, ts.isFunctionLike))
        continue
      const sources = flow.writesToDeclaration(local)
      if (
        !sources.some(
          ({ slot, value }) =>
            slot === 'whole' &&
            value &&
            ts.isPropertyAccessExpression(value) &&
            ts.isIdentifier(value.expression) &&
            flow.targetOf(value.expression)?.declaration === cell
        )
      )
        continue
      this.pendingModuleDataCells.add(cell)
      try {
        const carrier = this.typeAt(store.value)
        if (this.table.isOpen(carrier)) continue
        const shape = this.table.get(carrier).shape
        if (shape.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown')) return carrier
      } finally {
        this.pendingModuleDataCells.delete(cell)
      }
    }
    return null
  }
  moduleDataCellStorageAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const binding = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : undefined
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      binding.type ||
      ts.getJSDocType(binding) ||
      binding.initializer?.kind !== ts.SyntaxKind.NullKeyword ||
      !ts.isVariableStatement(binding.parent.parent) ||
      !ts.isSourceFile(binding.parent.parent.parent) ||
      this.pendingModuleDataCells.has(binding)
    )
      return null
    const previous = this.moduleDataCellStorage.get(binding)
    if (previous !== undefined && (previous === null || this.table.reusable(previous))) return previous
    const observedField = flow.referencesToDeclaration(binding).find((reference) => {
      const get = reference.parent
      if (!ts.isPropertyAccessExpression(get) || get.expression !== reference || ts.isPropertyAccessChain(get)) return false
      // A linked cursor publishes the same new value to its own cell and
      // the previous object's next slot. The store is only a nomination;
      // the complete source inventory below still sizes the whole cell.
      const field = outermostErasureOf(get)
      const writer = field.parent
      if (ts.isBinaryExpression(writer) && writer.operatorToken.kind === ts.SyntaxKind.EqualsToken && writer.left === field) {
        const inner = outermostErasureOf(writer)
        const outer = inner.parent
        if (
          ts.isBinaryExpression(outer) &&
          outer.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          outer.right === inner &&
          ts.isIdentifier(outer.left) &&
          flow.targetOf(outer.left)?.declaration === binding
        )
          return true
      }
      const statement = ts.findAncestor(get, ts.isStatement)
      if (!statement || !ts.isBlock(statement.parent)) return false
      const block = statement.parent
      const prior = block.statements[block.statements.indexOf(statement) - 1]
      if (!prior || !ts.isExpressionStatement(prior)) return false
      const store = unwrapErasedExpression(prior.expression)
      return (
        ts.isBinaryExpression(store) &&
        store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(store.left) &&
        flow.targetOf(store.left)?.declaration === binding
      )
    })
    const key = observedField && ts.isPropertyAccessExpression(observedField.parent) ? observedField.parent.name.text : null
    // A replacement may send the currently stored value through a helper
    // that returns either that same record or a fresh allocation. Nominate
    // the whole cell from the feedback edge, then ask for all its writers.
    const feedsReplacement =
      key === null &&
      flow.writesToDeclaration(binding).some((write) => {
        if (write.slot !== 'whole' || write.edge !== 'identifier-assignment' || !write.value) return false
        const call = unwrapErasedExpression(write.value)
        return (
          ts.isCallExpression(call) &&
          !ts.isCallChain(call) &&
          ts.isIdentifier(call.expression) &&
          call.arguments.some((argument) => {
            const value = unwrapErasedExpression(argument)
            return ts.isIdentifier(value) && flow.targetOf(value)?.declaration === binding
          })
        )
      })
    if (key === null && !feedsReplacement) {
      this.moduleDataCellStorage.set(binding, null)
      return null
    }
    this.pendingModuleDataCells.add(binding)
    try {
      const type = this.sourceProof(() => {
        const source = sourceValueSessionOf(this.checker, flow)
        const values = source.moduleDataCellStorageValuesOf(binding)
        if (values === null) return null
        if (key === null) {
          const carriers = this.originalRecordPayloadShape(values)
          if (!carriers) return null
          const members = [this.typeOf(this.checker.getNullType()), ...carriers]
          const layout = this.table.intern({ kind: 'union', members })
          // A closed inventory of original objects does not size a producer
          // that still publishes an erased carrier. The callable ABI and all
          // cell writes must agree before the feedback slot can be native.
          for (const write of flow.writesToDeclaration(binding)) {
            if (write.slot !== 'whole' || write.site === binding || !write.value) continue
            const value = unwrapErasedExpression(write.value)
            const writer = this.closedRecordCallResultAt(value) ?? this.typeAt(value)
            if (!this.table.reusable(writer) || this.table.isOpen(writer)) return null
            const shape = this.table.get(writer).shape
            if (!this.hasNativeSidecarPayloadArms(layout, shape.kind === 'union' ? shape.members : [writer])) return null
          }
          return layout
        }
        const members = new Set([this.typeOf(this.checker.getNullType())])
        let sawAllocation = false
        for (const value of values) {
          if (value.kind === ts.SyntaxKind.NullKeyword) continue
          if (ts.isVoidExpression(value)) {
            members.add(this.typeOf(this.checker.getUndefinedType()))
            continue
          }
          if (!ts.isObjectLiteralExpression(value) && !ts.isArrayLiteralExpression(value)) return null
          if (
            ts.isObjectLiteralExpression(value) &&
            !value.properties.some(
              (property) =>
                ts.isPropertyAssignment(property) &&
                (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) &&
                property.name.text === key
            )
          )
            return null
          const owner = this.typeAt(value)
          if (!this.table.reusable(owner) || this.table.isOpen(owner)) return null
          const shape = this.table.get(owner).shape
          if (shape.kind !== 'object' && shape.kind !== 'object-anchor' && shape.kind !== 'array') return null
          members.add(owner)
          sawAllocation = true
        }
        return sawAllocation ? this.table.intern({ kind: 'union', members: [...members] }) : null
      })
      if (type !== null) this.moduleDataCellStorage.set(binding, type)
      return type
    } finally {
      this.pendingModuleDataCells.delete(binding)
    }
  }
  selectedNativeBindingTypeAt(node: ts.Identifier): StructuralTypeId | null {
    const flow = this.flow
    const operand = outermostErasureOf(node)
    const parent = operand.parent
    if (!flow || !this.sourceProof || !parent) return null
    if (ts.isBinaryExpression(parent) && parent.right === operand && parent.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
      if ((this.layoutTypeAt(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return null
      const fallback = this.sourceProof(() => sourceValueSessionOf(this.checker, flow).nativeLogicalChoiceFallbackTypeOf(parent))
      return fallback ? this.typeOf(fallback) : null
    }
    if (ts.isConditionalExpression(parent)) {
      const type = this.sourceProof(() => sourceValueSessionOf(this.checker, flow).selectedNativeBindingReceiverTypeOf(node))
      return type ? this.typeOf(type) : null
    }
    if (!ts.isPropertyAccessExpression(parent) || parent.expression !== operand) return null
    const use = outermostErasureOf(parent).parent
    if (!use) return null
    const comparison =
      ts.isBinaryExpression(use) &&
      (use.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        use.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
    const chained = ts.isPropertyAccessExpression(use) && !ts.isPropertyAccessChain(use) && use.expression === outermostErasureOf(parent)
    const candidate = comparison || chained ? outermostErasureOf(use).parent : use
    if (!candidate || !ts.isConditionalExpression(candidate)) return null
    const type = this.sourceProof(() => {
      const source = sourceValueSessionOf(this.checker, flow)
      return source.selectedConditionalPropertyReceiverTypeOf(parent) ?? source.selectedNativePropertyReceiverTypeOf(parent)
    })
    return type ? this.typeOf(type) : null
  }
  readonly bindingReadNarrowingAt = (node: ts.Identifier): StructuralTypeId | null =>
    this.lateSourceParameterArgumentTypeAt(node) ??
    this.numericLoopInitializerTypeAt(node) ??
    this.selectedNativeBindingTypeAt(node) ??
    this.localUnions.presentTypeAt(node) ??
    this.localUnions.reachingTypeAt(node) ??
    this.reachingParameterTypeAt(node) ??
    this.sourceSelectedParameterReadTypeAt(node)
  readonly callResultAt = createStructuralCallResultResolver(
    this.checker,
    this.table,
    (node) => this.typeAt(node),
    this.ordinaryOwnCallableInvocationAt
  )
  readonly constructResultAt = createStructuralConstructResultResolver(this.table, (node) => this.typeAt(node))
  impliedPatternArrayLiteralType(node: ts.ArrayLiteralExpression): StructuralTypeId | null {
    // A tuple, or the empty literal the checker types `never[]` against a
    // rest pattern's `any[]` silhouette (`f([])` for `function f([...r])`).
    const own = this.checker.getNonNullableType(this.absentSubstitutedTypeAt(node))
    if (!this.checker.isTupleType(own) && !(node.elements.length === 0 && this.checker.isArrayType(own))) return null
    const target = impliedPatternTargetOf(this.checker, node)
    if (!target) return null
    if (node.elements.some((element) => ts.isSpreadElement(element))) return null
    // A nested element's default (`[[x, y, z] = [4, 5, 6]]`) is stored in
    // THAT element's slot -- the census's own binding for it, which is the
    // outer array's element (a tuple record here) -- not in the root
    // parameter's: reading the root's slot typed this literal as an array OF
    // its own tuple and passed `4` into a three-field record.
    if (target.element) {
      const slot = this.parameters.typeAt(target.element)
      return slot && !isUnusableEvidence(slot) ? this.typeOf(slot) : null
    }
    // The parameter's census slot (every tuple arm's positions, joined) is
    // the element this literal is stored as; the literal's own tuple shape
    // is not, or `f([1, 2]); f([])` would pass a `never[]` into a `number[]`.
    const bound = target.parameter ? this.parameters.typeAt(target.parameter) : null
    const boundElement = target.parameter
      ? (impliedPatternArrayElementAt(this.checker, this.parameters, target.parameter) ??
        (bound ? this.checker.getIndexTypeOfType(this.checker.getNonNullableType(bound), ts.IndexKind.Number) : undefined))
      : undefined
    // A hole (`[,]`) is a position holding nothing -- the array's element
    // read there is `undefined`, which the pattern's own absence already
    // covers -- so it states no element type of its own.
    const written = node.elements
      .filter((element) => !ts.isOmittedExpression(element))
      .map((element) => this.checker.getBaseTypeOfLiteralType(this.absentSubstitutedTypeAt(element)))
    const element =
      boundElement && !isUnusableEvidence(boundElement)
        ? boundElement
        : written.length === 0
          ? this.checker.getNeverType()
          : widestOf(this.checker, written)
    if (!element) return null
    return this.table.intern({ kind: 'array', element: this.typeOf(element), readonly: false, extension: [] })
  }

  /**
   * A rest element of an array pattern over a plain array IS that array's
   * type -- the remaining elements, in an Array -- and the checker's own
   * answer is not: `var [x, ...rest] = [1, 2, 3]` types `rest` as the tuple
   * `[number, number]` because it typed the literal as a tuple, while the
   * value the pattern reads out of (`impliedPatternArrayLiteralType`) is an
   * ordinary array of unknown length. Answered for the element and for every
   * reference to it, since both are laid out from the same cell. A pattern
   * over a source that stays a tuple keeps the checker's tuple.
   *
   * Answers only for `rest` itself, never for a cell some OTHER assignment
   * also reaches. `rest = JSON.parse(...)` after `var [x, ...rest] = [1, 2,
   * 3]` is the identical defect `restAssignmentArrayShapeAt` (below) was
   * fixed for, one syntax over: this function is keyed by the symbol's
   * DECLARATION alone and, before this guard, never asked whether anything
   * else writes it, so a genuinely dynamic later value stored into `rest`
   * still read back as `array-object(scalar(number))` from the pattern
   * alone -- a fail-open `unboxDynamicArray<double>` that aborted the moment
   * the dynamic value held something else. See that function's own header
   * for the full trace; this is its DECLARATION-pattern twin.
   */
  arrayPatternRestTypeAt(node: ts.Node): StructuralTypeId | null {
    const element = ts.isBindingElement(node)
      ? node
      : ts.isIdentifier(node)
        ? this.checker.getSymbolAtLocation(node)?.valueDeclaration
        : undefined
    if (!element || !ts.isBindingElement(element) || !element.dotDotDotToken || !ts.isArrayBindingPattern(element.parent)) return null
    if (this.flow) {
      const symbol = ts.isIdentifier(element.name) ? this.checker.getSymbolAtLocation(element.name) : undefined
      if (!symbol) return null
      // The element's OWN binding is itself recorded as a write (`destructuring`,
      // `value: null` -- `recordBindingPattern`), so a real value here is always
      // a SEPARATE, later assignment this function has no way to fold in.
      const reassigned = this.flow.writesToSymbol(symbol).some((write) => write.slot === 'whole' && write.value !== null)
      if (reassigned) return null
    }
    // The empty tuple is an exact shape when the source is a fresh
    // literal with every position already consumed. Keep it through the
    // binding and its uses, including a return or a shorthand property.
    const declaration = element.parent.parent
    if (
      ts.isVariableDeclaration(declaration) &&
      !declaration.type &&
      declaration.initializer &&
      ts.isArrayLiteralExpression(declaration.initializer) &&
      !declaration.initializer.elements.some(ts.isSpreadElement) &&
      declaration.initializer.elements.length <= element.parent.elements.indexOf(element)
    ) {
      const tail = this.checker.getTypeAtLocation(element)
      if (this.checker.isTupleType(tail) && this.checker.getTypeArguments(tail as ts.TupleTypeReference).length === 0)
        return this.typeOf(tail)
    }
    const source = this.typeAt(element.parent)
    return this.table.get(source).shape.kind === 'array' ? source : null
  }

  /**
   * A REST target of an array-destructuring ASSIGNMENT (`var a, r; [a, ...r]
   * = [1, 2, 3]`), for a bare `r` with no annotation and no initializer.
   *
   * `arrayPatternRestTypeAt` above answers the DECLARATION-pattern twin of
   * this (`var [x, ...rest] = ...`), where the rest names a `ts.BindingElement`
   * this layer can walk straight to the pattern from. An assignment target
   * names no such element -- `r` is an ordinary bare `VariableDeclaration`,
   * written later through `[a, ...r] = arr`, and `local-bindings.ts`'s
   * `identifierWritesOf` (which types every OTHER bare-declaration write
   * through a recovered `ts.Expression`) explicitly refuses a rest target:
   * there is no single sub-expression that states "the remaining elements,"
   * and there is no public checker API to synthesize one --
   * `structural-array-element.ts`'s header documents the identical wall for
   * `never[]`.
   *
   * The source array's OWN resolved carrier already answers the question
   * this layer needs, without synthesizing anything: a rest capture over an
   * `array`-shaped source holds exactly that source's element, whatever the
   * capture's start position -- the identical fact `arrayPatternRestTypeAt`
   * trades on. So this asks every REST write of the symbol for its pattern's
   * source, resolves that source through this same mapper, and adopts its
   * shape outright when it is an `array` -- never a `tuple`, which states a
   * fixed arity the rest slice does not share, and never anything else,
   * which states a value no array carrier could hold.
   *
   * Several rest writes to the same cell must AGREE (the identical shape) or
   * this refuses outright -- a real disagreement is not this layer's to
   * resolve, and a wrong pick would be worse than the box the cell keeps
   * today. A write whose source cannot be resolved to an array shape states
   * nothing either way and is skipped rather than treated as a conflict.
   *
   * The premise this whole function trades on is "`r` is written ONLY
   * through rest capture" (the header's own words: "written LATER through
   * `[a, ...r] = arr]`"). It used to take that on faith -- the write loop
   * below `continue`d past any write that was not itself a recognised rest
   * capture, silently discarding it rather than checking whether the
   * premise actually held. A plain `r = JSON.parse(...)` reassignment after
   * `[a, ...r] = [1, 2, 3]` reached exactly that `continue`, so this
   * function answered "array of number" from the ONE write it understood
   * while a genuinely dynamic value flowed into the SAME cell from the one
   * it ignored -- the store then read that dynamic value back through
   * `unboxDynamicArray<double>`, which aborted at runtime the moment the
   * parsed JSON held strings. Certified clean, compiled clean, `gea:
   * SIGABRT`. Fixed by refusing outright the moment ANY write this
   * authority cannot itself vouch for as a rest capture exists, rather than
   * silently answering from the subset it does understand -- the same
   * "a write that states nothing is not a write that disagrees, but a write
   * this authority never SAW is not evidence of agreement either" correction
   * `local-bindings.ts`'s `branchArmsOf` made for `||`/`??`/`?:` writes.
   */
  restAssignmentArrayShapeAt(node: ts.Node): StructuralTypeId | null {
    if (!this.flow) return null
    const declaration = ts.isVariableDeclaration(node)
      ? node
      : ts.isIdentifier(node)
        ? ts.isShorthandPropertyAssignment(node.parent)
          ? this.checker.getShorthandAssignmentValueSymbol(node.parent)?.valueDeclaration
          : this.checker.getSymbolAtLocation(node)?.valueDeclaration
        : undefined
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      declaration.type ||
      declaration.initializer ||
      !ts.isIdentifier(declaration.name)
    )
      return null
    const symbol = this.checker.getSymbolAtLocation(declaration.name)
    if (!symbol) return null
    let agreed: StructuralTypeId | null = null
    let sawRestWrite = false
    const writes = this.flow.writesToSymbol(symbol)
    if (writes.length === 1 && writes[0]?.edge === 'destructuring' && ts.isSpreadAssignment(writes[0].site))
      return this.restAssignmentObjectShapeAt(declaration)
    for (const write of writes) {
      if (write.slot !== 'whole') continue
      const target = write.edge === 'destructuring' && write.value === null && write.naming ? arrayAssignmentTargetOf(write.naming) : null
      if (!target || !ts.isSpreadElement(target.keyNode)) {
        // Not a rest capture this authority recognises -- a bare/defaulted
        // destructuring element, a plain reassignment, a reused for-of head,
        // whatever it is, it is a write this loop cannot fold into `agreed`,
        // so the "written ONLY through rest capture" premise is false and
        // the honest answer is refusal, not an answer from a subset.
        return null
      }
      sawRestWrite = true
      const source = arrayAssignmentPatternSourceExpression(target.pattern)
      if (!source) continue
      const sourceShape = this.typeAt(source)
      if (this.table.get(sourceShape).shape.kind !== 'array') continue
      if (agreed !== null && agreed !== sourceShape) return null
      agreed = sourceShape
    }
    return sawRestWrite ? agreed : null
  }

  /** A direct assignment of a fresh record can give an unannotated local
   * its exact own rest keys. Require a single unconditional store and
   * later reads in the same block. Defaults and other targets could mutate
   * the source between extraction and CopyDataProperties. */
  private restAssignmentObjectShapeAt(declaration: ts.VariableDeclaration): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !ts.isVariableDeclarationList(declaration.parent) || !(declaration.parent.flags & ts.NodeFlags.Let)) return null
    const writes = flow.writesToDeclaration(declaration)
    const write = writes.length === 1 ? writes[0] : null
    if (
      !write ||
      write.edge !== 'destructuring' ||
      write.slot !== 'whole' ||
      !ts.isSpreadAssignment(write.site) ||
      !ts.isIdentifier(write.site.expression) ||
      !functionLocalBindingWritesAreComplete(flow, declaration)
    )
      return null
    const target = write.site.expression
    const pattern = write.site.parent
    if (!ts.isObjectLiteralExpression(pattern)) return null
    const source = objectAssignmentSource(pattern)
    if (!source || !ts.isObjectLiteralExpression(source)) return null
    let store: ts.Node = pattern.parent
    while (ts.isParenthesizedExpression(store.parent)) store = store.parent
    if (ts.isVariableDeclaration(store.parent) && store.parent.initializer === store && ts.isVariableDeclarationList(store.parent.parent))
      store = store.parent.parent
    const statement = store.parent
    const owner = ts.findAncestor(statement, ts.isFunctionLike)
    if (
      (!ts.isVariableStatement(statement) && !ts.isExpressionStatement(statement)) ||
      !ts.isBlock(statement.parent) ||
      declaration.parent.parent.parent !== statement.parent ||
      declaration.end > statement.pos ||
      flow
        .referencesToDeclaration(declaration)
        .some(
          (read) =>
            read !== declaration.name && read !== target && (read.pos < statement.end || ts.findAncestor(read, ts.isFunctionLike) !== owner)
        )
    )
      return null
    const excluded = new Set<string>()
    for (const field of pattern.properties) {
      if (field === write.site) break
      if (
        !(
          (ts.isShorthandPropertyAssignment(field) && !field.objectAssignmentInitializer) ||
          (ts.isPropertyAssignment(field) && ts.isIdentifier(field.initializer))
        ) ||
        !(ts.isIdentifier(field.name) || ts.isStringLiteralLike(field.name))
      )
        return null
      excluded.add(field.name.text)
    }
    if (
      !source.properties.every(
        (field) =>
          (ts.isShorthandPropertyAssignment(field) || ts.isPropertyAssignment(field)) &&
          (ts.isIdentifier(field.name) || ts.isStringLiteralLike(field.name)) &&
          field.name.text !== '__proto__'
      )
    )
      return null
    const id = this.typeOf(this.checker.getTypeAtLocation(source))
    if (this.table.isOpen(id)) return null
    const shape = this.table.get(id).shape
    if (
      shape.kind !== 'object' ||
      shape.membersDropped ||
      shape.index.length ||
      shape.members.length !== source.properties.length ||
      shape.members.some((member) => member.optional || member.accessor || member.key.kind !== 'string')
    )
      return null
    const members = shape.members.filter((member) => member.key.kind === 'string' && !excluded.has(member.key.value))
    return this.table.intern({ kind: 'object', members, membersDropped: false, index: [] })
  }

  /**
   * The copy a site's instantiation names, as a path this mapper can be asked
   * for: the copies enclosing the *site's* declaration, not this walk's whole
   * path. A generic named from inside an unrelated generic's body is not
   * nested in it, and carrying that outer step would compose `decl|X@0.0` --
   * an id the census, which walks that generic from its own scope, never
   * publishes.
   *
   * A SELF-instantiation (`App#clone()` naming `new App<...>` with its own
   * type parameters) resolves to the identical (declaration, ordinal) pair as
   * the enclosing path's own last step, since `prefixFor` is inclusive of
   * self-containment. Appending a second frame there composes `decl|App@0.0`
   * for a copy already named `decl|App@0` -- the spurious-nesting shape, one
   * step short -- so the enclosing path is reused unchanged when its last
   * step already IS this copy.
   */
  /**
   * The generic source function `type` is the OPEN type of, from this view.
   *
   * `typeof identity` where `function identity<T>(x: T): T` is a module-level
   * function with a body, read from a view that binds none of its type
   * parameters (the root, or a copy of something else). Inside `identity`'s
   * own copy the same `ts.Type` reads with `T` bound, and is the copy's own
   * closed callable, not a choice. Only a module- or namespace-level
   * declaration qualifies: a nested generic closes over its frame, and a
   * choice among closures would need the captured environment beside the
   * tag. See `StructuralShape`'s `generic` and `representation/model.ts`'s
   * `generic-function-set`.
   */
  genericSourceFunctionOf(
    type: ts.Type,
    callSignatures: readonly ts.Signature[],
    constructSignatures: readonly ts.Signature[],
    implementation: ts.Signature | null
  ): DeclarationId | null {
    if (constructSignatures.length > 0 || callSignatures.length === 0) return null
    const signatures = implementation ? [implementation] : callSignatures
    // Open = this PATH binds none of it. Not `substituteTypeParameter`: that
    // also answers from the instantiation census's one-instantiation fallback,
    // which closes a root-view `T` whose only copy is the one a set call
    // minted -- reading the choice's own member as that copy's closed callable.
    const open = signatures.every((signature) => {
      const parameters = signature.getTypeParameters() ?? []
      return (
        parameters.length > 0 &&
        parameters.some((parameter) => {
          const declared = parameter.getSymbol()?.declarations?.[0]
          return declared === undefined || this.boundByPath(declared) === null
        })
      )
    })
    if (!open) return null
    const declaration = implementation?.declaration ?? type.getSymbol()?.valueDeclaration
    if (!declaration || !ts.isFunctionDeclaration(declaration) || declaration.body === undefined) return null
    if (declaration.getSourceFile().isDeclarationFile) return null
    if (!(ts.isSourceFile(declaration.parent) || ts.isModuleBlock(declaration.parent))) return null
    if (declaration.asteriskToken !== undefined || (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Async) !== 0) return null
    return this.identities.declarationIdOf(declaration, rootSpecialization)
  }

  /**
   * The class copy an overloaded method's value was read off, when this view
   * does not already bind that class's parameters.
   *
   * The overloads of a generic `Store<Item>.find` arrive instantiated, but the
   * one IMPLEMENTATION signature the value physically carries is read off the
   * open declaration, so a read from outside the class
   * (`db.store<Item>(name).find(filter, options)`) left `WithKey<T>`
   * and its conditionals naked. The copy whose instantiated class has this
   * very member type is the receiver's; reading the value under it binds the
   * implementation's class parameters exactly as the method's own body is.
   */
  receiverCopyOfOverloadedMember(
    type: ts.Type,
    implementation: ts.Signature
  ): { readonly declaration: ts.Declaration; readonly ordinal: number } | null {
    const method = implementation.declaration
    if (!method || !ts.isMethodDeclaration(method) || !ts.isClassLike(method.parent)) return null
    const owner = method.parent
    const parameters = owner.typeParameters
    if (!parameters || parameters.length === 0 || parameters.some((parameter) => this.boundByPath(parameter) !== null)) return null
    const name = ts.isIdentifier(method.name) || ts.isStringLiteral(method.name) ? method.name.text : null
    if (name === null) return null
    const copies = this.specializations.specializationsOf(owner)
    for (const [ordinal, copy] of copies.entries()) {
      const closed = copy.instantiated
      const member = closed ? this.checker.getPropertyOfType(closed, name) : undefined
      if (member && this.checker.getTypeOfSymbol(member) === type) return { declaration: owner, ordinal }
    }
    return null
  }

  copyPathOf(site: { readonly declaration: ts.Declaration; readonly ordinal: number }): SpecializationPath {
    const enclosing = this.identities.prefixFor(site.declaration, this.path)
    const last = enclosing[enclosing.length - 1]
    const isSelfReference = last !== undefined && last.owner === site.declaration && last.ordinal === site.ordinal
    return isSelfReference ? enclosing : [...enclosing, { owner: site.declaration, ordinal: site.ordinal }]
  }

  /**
   * The implementation signature behind a call-signature set that is one
   * overloaded SOURCE function or method -- every signature
   * declared by a body-less overload or the body of the same symbol, in a
   * source file -- or `null` for any other callable type. An ambient overload
   * set (`document.createElement`) has no body to be the value and keeps the
   * checker's answer.
   */
  sourceOverloadImplementationOf(
    callSignatures: readonly ts.Signature[],
    constructSignatures: readonly ts.Signature[]
  ): ts.Signature | null {
    const first = callSignatures[0]
    if (!first || constructSignatures.length > 0) return null
    if (callSignatures.length === 1) {
      // One public generic overload still has a separate physical function.
      // Its own T (and e.g. Hint<T>) has no filling at a first-class read.
      // Only replace the open declaration signature, never an instantiated
      // call or a generic implementation whose copy still needs its T.
      const declaration = first.getDeclaration()
      if (!declaration || !ts.isFunctionDeclaration(declaration) || declaration.body || declaration.getSourceFile().isDeclarationFile)
        return null
      if (!first.getTypeParameters()?.length || this.checker.getSignatureFromDeclaration(declaration) !== first) return null
      const implementation = implementationSignatureOf(this.checker, declaration)
      return implementation?.getTypeParameters()?.length ? null : implementation
    }
    let symbol: ts.Symbol | undefined
    for (const signature of callSignatures) {
      const declaration = signature.getDeclaration()
      if (
        !declaration ||
        !(ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration) || ts.isMethodSignature(declaration))
      )
        return null
      if (declaration.getSourceFile().isDeclarationFile) return null
      const name = ts.getNameOfDeclaration(declaration)
      const owner = name ? this.checker.getSymbolAtLocation(name) : undefined
      if (!owner || (symbol !== undefined && owner !== symbol)) return null
      symbol = owner
    }
    return implementationSignatureOf(this.checker, (symbol && mergedMethodBodyOf(symbol)) ?? first.getDeclaration())
  }

  private stockArrayPushMemberTypeAt(node: ts.PropertyAccessExpression): ts.Type | null {
    if (!this.flow || !this.sourceProof || node.name.text !== 'push') return null
    const member = outermostErasureOf(node)
    const use = member.parent
    const apply = ts.isPropertyAccessExpression(use) && use.expression === member ? outermostErasureOf(use).parent : null
    const lookup = this.checker.resolveName('Array', node, ts.SymbolFlags.Interface, false)
    if (!lookup?.declarations?.some((declaration) => declaration.getSourceFile().hasNoDefaultLib)) return null
    const property = this.checker.getPropertyOfType(this.checker.getDeclaredTypeOfSymbol(lookup), node.name.text)
    if (!property?.declarations?.every((declaration) => declaration.getSourceFile().hasNoDefaultLib)) return null
    const session = sourceValueSessionOf(this.checker, this.flow)
    const proved = this.sourceProof(() => {
      if (ts.isCallExpression(use) && stockArrayEffectMemberOf(use) === node) return session.stockArrayOperationEffectOf(use)
      if (apply && ts.isCallExpression(apply) && stockArrayPushApplySyntax(apply)?.push === node)
        return session.stockArrayPushApplyOf(apply)
      return false
    })
    return proved ? this.checker.getTypeOfSymbolAtLocation(property, node) : null
  }

  private literalMapReceiverAt(callback: ts.Node) {
    const flow = this.flow
    if (!flow || !this.sourceProof) return null
    return this.sourceProof(() => {
      const contract = literalMapContract(this.checker, flow, callback)
      const ledger = deferredIntrinsicProtocolLedgerOf(flow)
      if (!contract || !ledger?.sealedQueryAcceptance() || !contract.requirements.every(ledger.accepts)) return null
      ledger.include(contract.requirements)
      return contract.literalReceiver
    })
  }

  // The generic library signature still says any[] after a literal receiver
  // and its callback have been closed. Map stores the callback's actual
  // result. Only the entire optional expression includes the absent arm.
  private literalMapAt(call: ts.Node) {
    if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression) || call.expression.name.text !== 'map') return null
    const callback = call.arguments[0]
    if (!callback || !ts.isArrowFunction(callback) || !ts.isReturnStatement(call.parent) || !this.literalMapReceiverAt(callback))
      return null
    const signature = structuralCallSignatures(this.table, this.typeAt(callback))
    if (!signature || signature.length !== 1) return null
    const element = signature[0]!.result
    const shape = this.table.isOpen(element) ? null : this.table.get(element).shape
    if (shape?.kind !== 'primitive' || !['number', 'string', 'boolean'].includes(shape.primitive)) return null
    const storage = this.table.intern({ kind: 'array', element, readonly: false, extension: [] })
    const result = ts.isCallChain(call)
      ? this.table.intern({ kind: 'union', members: [storage, this.typeOf(this.checker.getUndefinedType())] })
      : storage
    return { storage, result }
  }

  private spreadArrayLiterals?: WeakMap<ts.Identifier, ts.ArrayLiteralExpression | null>
  privateSpreadArray(use: ts.Identifier) {
    const flow = this.flow
    if (!flow || !this.sourceProof) return null
    const prior = this.spreadArrayLiterals?.get(use)
    if (prior !== undefined) return prior
    const declaration = flow.targetOf(use)?.declaration
    if (
      !declaration ||
      !inferredConstBinding(declaration) ||
      !declaration.initializer ||
      !ts.isArrayLiteralExpression(declaration.initializer)
    )
      return null
    const literal = this.sourceProof(() => soleArrayLiteralBinding(this.checker, flow, use)?.initializer ?? null)
    ;(this.spreadArrayLiterals ??= new WeakMap()).set(use, literal)
    return literal
  }

  private literalEntriesAt(call: ts.Node) {
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      !ts.isCallExpression(call) ||
      !ts.isPropertyAccessExpression(call.expression) ||
      call.expression.name.text !== 'entries'
    )
      return null
    const plan = this.sourceProof(() => literalArrayEntriesOf(this.checker, flow, call))
    if (!plan) return null
    return { storage: this.typeOf(plan.storage), signature: this.signatureOf(plan.signature) }
  }

  private literalConcatAt(call: ts.Node) {
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      !ts.isCallExpression(call) ||
      !ts.isPropertyAccessExpression(call.expression) ||
      call.expression.name.text !== 'concat'
    )
      return null
    const plan = this.sourceProof(() => literalArrayConcatOf(this.checker, flow, call))
    if (!plan) return null
    const arrayOf = (element: StructuralTypeId) => this.table.intern({ kind: 'array', element, readonly: false, extension: [] })
    const elements = plan.elements.map((type) => this.typeOf(type))
    const item = elements.length === 1 ? elements[0]! : this.table.intern({ kind: 'union', members: elements })
    const storage = arrayOf(item)
    const packed = plan.spreads
      ? arrayOf(plan.appends ? this.table.intern({ kind: 'union', members: [...elements, storage] }) : storage)
      : storage
    return { storage, packed, signature: plan.signature }
  }

  private namespaceCallResultAt(
    call: ts.Node,
    resultOf: (declaration: ts.FunctionDeclaration) => StructuralTypeId | null
  ): StructuralTypeId | null {
    if (
      !this.flow ||
      !ts.isCallExpression(call) ||
      !ts.isPropertyAccessExpression(call.expression) ||
      !ts.isIdentifier(call.expression.expression)
    )
      return null
    const declaration = this.flow.callSiteOf(call)?.checkerDeclaration
    if (!declaration || !ts.isFunctionDeclaration(declaration)) return null
    const owner = this.checker.getSymbolAtLocation(call.expression.expression)
    if (!owner?.declarations?.some(ts.isNamespaceImport)) return null
    return resultOf(declaration)
  }

  private literalArrayReturnAt(declaration: ts.FunctionDeclaration | ts.FunctionExpression): StructuralTypeId | null {
    if (
      !this.flow ||
      declaration.type ||
      declaration.asteriskToken ||
      declaration.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    const tail = declaration.body?.statements.at(-1)
    if (!tail || !ts.isReturnStatement(tail) || !tail.expression) return null
    const value = unwrapErasedExpression(tail.expression)
    const result = this.literalConcatAt(value)?.storage ?? this.literalMapAt(value)?.result ?? this.entryPairStorageAt(value)?.storage
    return result && callableCompletionValuesOf(this.flow, declaration)?.length === 1 ? result : null
  }

  /** For a fresh returned accumulator with a single stock push writer,
   * reassembled entry pairs retain the iterator's [number, T] layout. The
   * checker otherwise widens [i, v] to any[] from the original annotation. */
  private entryPairStorageAt(node: ts.Node) {
    const flow = this.flow
    if (!flow || !this.sourceProof) return null
    const input =
      ts.isArrayLiteralExpression(node) && ts.isCallExpression(node.parent) && ts.isPropertyAccessExpression(node.parent.expression)
        ? node.parent.expression.expression
        : node
    const binding = ts.isVariableDeclaration(input)
      ? input
      : ts.isIdentifier(input)
        ? flow.targetOf(input)?.declaration
        : ts.isArrayLiteralExpression(input)
          ? input.parent
          : null
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      binding.type ||
      !binding.initializer ||
      !ts.isArrayLiteralExpression(binding.initializer) ||
      binding.initializer.elements.length ||
      !ts.isVariableDeclarationList(binding.parent) ||
      !(binding.parent.flags & ts.NodeFlags.Const)
    )
      return null
    const uses = flow.referencesToDeclaration(binding)
    if (uses.length < 2 || uses.length > 3 || !ts.isIdentifier(binding.name) || (uses.length === 3 && !uses.includes(binding.name)))
      return null
    const writer = uses.find((use) => ts.isPropertyAccessExpression(use.parent))
    const result = uses.find((use) => ts.isReturnStatement(use.parent))
    if (
      !writer ||
      !ts.isIdentifier(writer) ||
      !result ||
      !ts.isPropertyAccessExpression(writer.parent) ||
      writer.parent.name.text !== 'push' ||
      !ts.isCallExpression(writer.parent.parent) ||
      writer.parent.parent.arguments.length !== 1 ||
      ts.findAncestor(writer, ts.isFunctionLike) !== ts.findAncestor(result, ts.isFunctionLike) ||
      !variableInitializationPrecedesRead(this.checker, flow, binding, writer)
    )
      return null
    const call = writer.parent.parent
    const pair = call.arguments[0]
    if (!pair || !ts.isArrayLiteralExpression(pair) || pair.elements.length !== 2 || stockArrayEffectMemberOf(call) !== writer.parent)
      return null
    const loop = ts.findAncestor(call, ts.isForOfStatement)
    if (!loop || !ts.isVariableDeclarationList(loop.initializer) || !(loop.initializer.flags & ts.NodeFlags.Const)) return null
    const pattern = loop.initializer.declarations[0]?.name
    if (
      !pattern ||
      !ts.isArrayBindingPattern(pattern) ||
      pattern.elements.length !== 2 ||
      !pair.elements.every((item, i) => {
        const element = pattern.elements[i]
        return (
          ts.isIdentifier(item) &&
          element &&
          ts.isBindingElement(element) &&
          !element.dotDotDotToken &&
          !element.initializer &&
          ts.isIdentifier(element.name) &&
          flow.targetOf(item)?.declaration === element
        )
      })
    )
      return null
    const plan = this.literalEntriesAt(loop.expression)
    if (!plan || !functionLocalBindingWritesAreComplete(flow, binding)) return null
    const source = this.table.get(plan.storage).shape
    if (source.kind !== 'array') return null
    const proved = this.sourceProof(() => {
      const ledger = deferredIntrinsicProtocolLedgerOf(flow)
      return ledger?.sealedQueryAcceptance() && ledger.requirePrototypeKeys('Array', { names: ['push'], arrayIndices: true }, call)
    })
    if (!proved) return null
    const elements = [this.table.intern({ kind: 'primitive', primitive: 'number' }), source.element].map((type) => ({
      type,
      optional: false,
      rest: false,
      variadic: false
    }))
    const element = this.table.intern({ kind: 'tuple', elements, readonly: false })
    return { element, storage: node === pair ? element : this.table.intern({ kind: 'array', element, extension: [], readonly: false }) }
  }

  /** A fresh literal copied into a fresh array has no pre-existing
   * descriptors. Only admit direct reads of the local result. Unknown
   * consumers could enumerate or mutate keys outside the extension slots.
   * Cache the private use proof per binding, replaying the intrinsic ledger
   * for every query. */
  private assignedArrayStorage?: WeakMap<ts.CallExpression, StructuralTypeId | null>
  assignedArrayAt(call: ts.CallExpression): StructuralTypeId | null {
    if (!ts.isPropertyAccessExpression(call.expression) || call.expression.name.text !== 'assign') return null
    const [target, donor] = call.arguments
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      !target ||
      !ts.isArrayLiteralExpression(target) ||
      !donor ||
      !ts.isObjectLiteralExpression(donor) ||
      call.arguments.length !== 2 ||
      ts.isCallChain(call)
    )
      return null
    const constructor = call.expression.expression
    const check = () => {
      const declaration = call.parent
      if (
        !ts.isVariableDeclaration(declaration) ||
        declaration.initializer !== call ||
        declaration.type ||
        !ts.isIdentifier(declaration.name) ||
        !ts.isVariableDeclarationList(declaration.parent) ||
        !(declaration.parent.flags & ts.NodeFlags.Const) ||
        !isStandardGlobalValue(this.checker, constructor, 'Object') ||
        !this.checker.getResolvedSignature(call)?.getDeclaration()?.getSourceFile().hasNoDefaultLib ||
        !functionLocalBindingWritesAreComplete(flow, declaration)
      )
        return null
      const arrayType = this.checker.getTypeAtLocation(target)
      if (!this.checker.isArrayType(arrayType)) return null
      const names = new Set<string>()
      for (const field of donor.properties) {
        if (
          !ts.isPropertyAssignment(field) ||
          !ts.isIdentifier(field.name) ||
          names.has(field.name.text) ||
          field.name.text === '__proto__' ||
          this.checker.getPropertyOfType(arrayType, field.name.text) ||
          !(
            ts.isStringLiteralLike(field.initializer) ||
            ts.isNumericLiteral(field.initializer) ||
            field.initializer.kind === ts.SyntaxKind.TrueKeyword ||
            field.initializer.kind === ts.SyntaxKind.FalseKeyword
          )
        )
          return null
        names.add(field.name.text)
      }
      if (!names.size) return null
      for (const read of flow.referencesToDeclaration(declaration)) {
        if (read === declaration.name) continue
        const access = read.parent
        if (
          !(
            ts.isPropertyAccessExpression(access) &&
            access.expression === read &&
            (access.name.text === 'length' || names.has(access.name.text))
          ) &&
          !(ts.isElementAccessExpression(access) && access.expression === read && ts.isNumericLiteral(access.argumentExpression))
        )
          return null
        const use = access.parent
        if (!((ts.isPropertyAssignment(use) && use.initializer === access) || (ts.isReturnStatement(use) && use.expression === access)))
          return null
      }
      const source = this.table.get(this.typeOf(this.checker.getTypeAtLocation(donor))).shape
      const array = this.table.get(this.typeOf(arrayType)).shape
      if (
        array.kind !== 'array' ||
        array.extension.length ||
        source.kind !== 'object' ||
        source.membersDropped ||
        source.index.length ||
        source.members.length !== names.size ||
        source.members.some((field) => field.key.kind !== 'string' || !names.has(field.key.value) || field.optional || field.accessor)
      )
        return null
      return this.table.intern({ ...array, extension: source.members })
    }
    const storage = (this.assignedArrayStorage ??= new WeakMap()).get(call)
    const result = storage === undefined ? check() : storage
    if (storage === undefined) this.assignedArrayStorage.set(call, result)
    if (!result) return null
    return this.sourceProof(() => {
      const ledger = deferredIntrinsicProtocolLedgerOf(flow)
      const names = donor.properties.map((field) => (field.name as ts.Identifier).text)
      return ledger?.sealedQueryAcceptance() &&
        ledger.requireMember('Object', 'assign', call) &&
        ledger.include([
          { intrinsic: 'Array', prototypeKeys: { names }, prototypeAbsentNames: names, location: call },
          { intrinsic: 'Object', prototypeKeys: { names }, prototypeAbsentNames: names, location: call }
        ])
        ? result
        : null
    })
  }

  private literalConcatInputAt(node: ts.Node): StructuralTypeId | null {
    if (!this.flow) return null
    if (ts.isArrayLiteralExpression(node) && ts.isCallExpression(node.parent))
      return (
        this.assignedArrayAt(node.parent) ?? this.literalConcatAt(node.parent)?.storage ?? this.entryPairStorageAt(node)?.storage ?? null
      )
    const binding = ts.isVariableDeclaration(node)
      ? node
      : ts.isIdentifier(node)
        ? this.flow.targetOf(node)?.declaration
        : ts.isArrayLiteralExpression(node)
          ? node.parent
          : undefined
    if (!binding || !ts.isVariableDeclaration(binding) || !binding.initializer || !ts.isArrayLiteralExpression(binding.initializer))
      return null
    if (!binding.type) return this.entryPairStorageAt(binding)?.storage ?? null
    const read = this.flow.referencesToDeclaration(binding).find((ref) => ref !== binding.name)
    if (
      !read ||
      !ts.isPropertyAccessExpression(read.parent) ||
      read.parent.expression !== read ||
      !ts.isCallExpression(read.parent.parent) ||
      read.parent.parent.expression !== read.parent
    )
      return null
    return this.literalConcatAt(read.parent.parent)?.storage ?? this.literalEntriesAt(read.parent.parent)?.storage ?? null
  }

  /**
   * A member read off an EVOLVING array -- `var xs = []; xs.push('a')` -- whose
   * element the census proved (`inferredArrayElementAt`) but the checker still
   * carries as `any`/`never` at the read. The checker instantiates
   * `Array<T>.push` from the receiver EXPRESSION's type, so its signature says
   * `(...items: any[]) => number`, and every argument the call packs into that
   * rest slot is boxed on the way in and unboxed again by the native `push`
   * -- a `gea::Value` per pushed element for an array whose storage is
   * already `ArrayObject<std::string>`. Two authorities over one slot; the
   * census's element is the one the storage was chosen by, so it is the one
   * the member's own parameters carry too. Only the argument positions that
   * are the ELEMENT (`any`) or a rest of it (`any[]`) are rewritten -- the
   * shapes of `push`/`unshift`/`splice`/`indexOf`/`includes`/`fill` -- a
   * result or a nested callback stays the checker's, since nothing here is
   * asked about it and a wrong guess there is a silent miscompile.
   */
  evolvingArrayMemberTypeAt(node: ts.Node): StructuralTypeId | null {
    if (!ts.isPropertyAccessExpression(node)) return null
    if (node.name.text === 'entries' && ts.isCallExpression(node.parent) && node.parent.expression === node) {
      const plan = this.literalEntriesAt(node.parent)
      if (plan) return this.table.intern({ kind: 'signature', call: [plan.signature], construct: [] })
    }
    if (node.name.text === 'concat' && ts.isCallExpression(node.parent) && node.parent.expression === node) {
      const plan = this.literalConcatAt(node.parent)
      if (plan) {
        const signature = this.signatureOf(plan.signature)
        const parameters = signature.parameters.map((parameter) => ({ ...parameter, type: plan.packed, slot: plan.packed }))
        return this.table.intern({ kind: 'signature', call: [{ ...signature, parameters, result: plan.storage }], construct: [] })
      }
    }
    const trace = (stage: string) => this.traceRecordArrayAt(node.expression, `member-${node.name.text}-${stage}`)
    let element = inferredArrayElementAt(this.checker, this.collections, this.layoutTypeAt, node.expression)
    let recoveredMember: ts.Type | null = null
    let physicalElement: StructuralTypeId | null =
      node.name.text === 'push' ? (this.entryPairStorageAt(node.expression)?.element ?? null) : null
    const initialized = this.initializedArrayStorageOf(node.expression)
    if (initialized && (!element || !this.checker.isArrayType(this.checker.getNonNullableType(this.layoutTypeAt(node.expression))))) {
      recoveredMember = this.stockArrayPushMemberTypeAt(node)
      if (recoveredMember) element = initialized.element
    }
    if ((!element || (element.flags & ts.TypeFlags.Never) !== 0) && node.name.text === 'push') {
      // An overwritten local can already have an exact structural array
      // carrier at this occurrence while the checker still sees its old
      // scalar initializer. Reuse that carrier only for an authenticated use.
      const receiver = this.typeAt(node.expression)
      if (this.table.reusable(receiver) && !this.table.isOpen(receiver)) {
        const shape = this.table.get(receiver).shape
        const members = shape.kind === 'union' ? shape.members : [receiver]
        let array: StructuralTypeId | null = null
        for (const id of members) {
          if (!this.table.reusable(id) || this.table.isOpen(id)) {
            array = null
            break
          }
          const member = this.table.get(id).shape
          if (member.kind === 'primitive' && (member.primitive === 'null' || member.primitive === 'undefined')) continue
          if (member.kind !== 'array' || member.readonly || (array !== null && array !== id)) {
            array = null
            break
          }
          array = id
        }
        if (array !== null) {
          const carrier = this.table.get(array).shape
          if (carrier.kind === 'array' && this.table.reusable(carrier.element) && !this.table.isOpen(carrier.element)) {
            const item = this.table.get(carrier.element).shape
            if (item.kind !== 'unresolved' && !(item.kind === 'primitive' && ['any', 'unknown', 'never'].includes(item.primitive))) {
              recoveredMember = this.stockArrayPushMemberTypeAt(node)
              if (recoveredMember) physicalElement = carrier.element
            }
          }
        }
      }
    }
    if (
      physicalElement === null &&
      (!element || (element.flags & ts.TypeFlags.Never) !== 0) &&
      unstatedNeverArray(this.checker, this.collections, this.layoutTypeAt, node.expression)
    ) {
      physicalElement = this.table.intern({ kind: 'primitive', primitive: 'any' })
    }
    if (physicalElement === null && (!element || (element.flags & ts.TypeFlags.Never) !== 0)) {
      trace('no-inferred-element')
      const watch = this.recordArrayWatch
      if (ts.isIdentifier(node.expression) && node.expression.text === watch) {
        const receiver = this.layoutTypeAt(node.expression)
        trace(
          `checker=${this.checker.typeToString(receiver).slice(0, 100)} initialized=${initialized ? this.checker.typeToString(initialized.element).slice(0, 100) : 'none'} census=${this.collections.arrayRefusalForRead(node.expression) ?? 'none'}`
        )
      }
      return null
    }
    // A closed parameter family also establishes the method convention
    // when its actual array has an open element slot.
    if (
      element &&
      (element.flags & ts.TypeFlags.Any) !== 0 &&
      (!ts.isIdentifier(node.expression) || this.collections.arrayParameterElementAt(node.expression) !== element)
    ) {
      trace('unsupported-open-element')
      return null
    }
    // The checker's own member type, interned directly: asking `typeAt` of
    // this same node would re-enter here.
    let member = recoveredMember ?? this.checker.getTypeAtLocation(node)
    if ((member.flags & ts.TypeFlags.Any) !== 0) {
      const receiver = this.checker.getNonNullableType(this.layoutTypeAt(node.expression))
      if (!this.checker.isArrayType(receiver)) {
        trace('no-checker-array-member')
        return null
      }
      const symbol = this.checker.getPropertyOfType(receiver, node.name.text)
      if (!symbol) return null
      member = this.checker.getTypeOfSymbolAtLocation(symbol, node)
    }
    const declared = this.typeOf(member)
    const shape = this.table.get(declared).shape
    if (shape.kind !== 'signature' || shape.call.length !== 1 || shape.construct.length !== 0) {
      trace('no-single-signature')
      return null
    }
    // `any` for the evolving array the checker gave up on, `never` for the one
    // it is still tracking (`push` off a fresh `[]` is `(...items: never[])`).
    const unstated = new Set<StructuralTypeId>()
    for (const primitive of ['any', 'never'] as const) {
      const id = this.table.intern({ kind: 'primitive', primitive })
      unstated.add(id)
      unstated.add(this.table.intern({ kind: 'array', element: id, readonly: false, extension: [] }))
    }
    const checkedElement = physicalElement ?? this.typeOf(element!)
    const signatureDeclaration = member.getCallSignatures()[0]?.getDeclaration()
    const signatureOwner = signatureDeclaration?.parent
    const projected =
      physicalElement ??
      (signatureOwner &&
      ts.isInterfaceDeclaration(signatureOwner) &&
      isStandardInterfaceType(this.checker, node, 'Array', this.checker.getTypeAtLocation(signatureOwner.name))
        ? (this.projectedRecordArrayElementAt(node.expression) ??
          (this.initializedArrayStorageOf(node.expression) !== null ? checkedElement : null))
        : null)
    const elementId = projected ?? checkedElement
    trace(projected === null ? 'unprojected' : `projected-${projected}`)
    const elementArray = this.table.intern({ kind: 'array', element: elementId, readonly: false, extension: [] })
    const elementParameter = signatureOwner && ts.isInterfaceDeclaration(signatureOwner) ? signatureOwner.typeParameters?.[0] : undefined
    const elementSymbol =
      projected !== null && elementParameter && signatureDeclaration?.getSourceFile().hasNoDefaultLib
        ? this.checker.getSymbolAtLocation(elementParameter.name)
        : undefined
    const projectedDeclarationSlot = (position: number): StructuralTypeId | null => {
      const declaration = signatureDeclaration?.parameters[position]
      if (!elementSymbol || !declaration?.type) return null
      const type = this.checker.getTypeAtLocation(declaration.type)
      if (type.getSymbol() === elementSymbol) return elementId
      if (!this.checker.isArrayType(type)) return null
      const [item] = this.checker.getTypeArguments(type as ts.TypeReference)
      return item?.getSymbol() === elementSymbol ? elementArray : null
    }
    const substitute = (id: StructuralTypeId): StructuralTypeId => {
      const storage = this.table.get(id).shape
      // The record-family census can replace a concrete-looking checker
      // element too. Its rest slot must pack the same native element that
      // the actual Array receives, never the first checker-compatible record.
      if (projected !== null) {
        if (id === checkedElement) return projected
        if (storage.kind === 'array' && storage.element === checkedElement) return elementArray
      }
      return unstated.has(id) ? (storage.kind === 'array' ? elementArray : elementId) : id
    }
    const call = shape.call[0]
    if (!call || (projected === null && !call.parameters.some((parameter) => unstated.has(parameter.type)))) return null
    const parameters = call.parameters.map((parameter, position) => {
      // The ambient declaration still names T in positions whose resolved
      // checker type selected just one of the source family's record writers.
      // Use that declaration's relation, never the substituted checker's id.
      const projectedSlot = projectedDeclarationSlot(position)
      return {
        ...parameter,
        type: projectedSlot ?? substitute(parameter.type),
        slot: projectedSlot && !parameter.optional && !parameter.hasInitializer ? projectedSlot : substitute(parameter.slot)
      }
    })
    if (
      parameters.every(
        (parameter, index) => parameter.type === call.parameters[index]!.type && parameter.slot === call.parameters[index]!.slot
      )
    )
      return null
    return this.table.intern({ kind: 'signature', call: [{ ...call, parameters }], construct: [] })
  }

  /**
   * The signature of a member read off a receiver the CENSUS typed and the
   * checker carries as `any` -- a method reading `this.levels`
   * through a descriptor-defined field -- when the member is an overload set
   * the census could not narrow to one convention: `memberTypeOf`'s
   * `singleConventionAt` needs the checker's resolved signature to pick, and a
   * call through an `any` receiver resolves to the fabricated no-parameter
   * signature instead. Picked here by the argument count, the checker's own
   * first overload-resolution step (`arityAdmittedSignature`), and interned as
   * the ONE selected signature over the census receiver's instantiation -- so
   * `levels.splice( l, 0, level )` names the rest-taking overload and the
   * lowering packs the item, where the joined overload set declared no rest
   * slot and the item reached `Array.prototype.splice`'s renderer bare.
   */
  contextualHostValueTypeAt(node: ts.Node): StructuralTypeId | null {
    if (!ts.isIdentifier(node)) return null
    const parent = node.parent
    if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === node) return null
    const declaration = this.checker.getSymbolAtLocation(node)?.valueDeclaration
    if (!declaration || !isAmbientDeclaration(declaration)) return null
    const value = this.checker.getTypeAtLocation(node)
    const [generic, ...otherGenerics] = value.getCallSignatures()
    const holes = generic?.getTypeParameters() ?? []
    const genericDeclaration = generic?.getDeclaration()
    if (!generic || otherGenerics.length > 0 || holes.length === 0 || !genericDeclaration) return null
    const [contextual, ...otherContextuals] = this.checker.getContextualType(node)?.getCallSignatures() ?? []
    if (!contextual || otherContextuals.length > 0 || (contextual.getTypeParameters()?.length ?? 0) > 0) return null
    const isHole = (type: ts.TypeNode): boolean => {
      const written = this.checker.getTypeAtLocation(type)
      return holes.some((hole) => hole === written)
    }
    const mentionsHole = (type: ts.Node): boolean => (ts.isTypeNode(type) && isHole(type)) || ts.forEachChild(type, mentionsHole) === true
    if (genericDeclaration.type && mentionsHole(genericDeclaration.type)) return null
    const filled = new Map<number, ts.Type>()
    for (const [position, parameter] of genericDeclaration.parameters.entries()) {
      if (!parameter.type || !mentionsHole(parameter.type)) continue
      const symbol = contextual.parameters[position]
      const supplied = symbol?.valueDeclaration
      if (!isHole(parameter.type) || !symbol || !supplied || !ts.isParameter(supplied) || supplied.questionToken || supplied.dotDotDotToken)
        return null
      filled.set(position, this.checker.getTypeOfSymbolAtLocation(symbol, node))
    }
    const declared = this.table.get(this.typeOf(value)).shape
    if (declared.kind !== 'declared' || declared.body === null) return null
    const body = this.table.get(declared.body).shape
    const [call, ...otherCalls] = body.kind === 'signature' ? body.call : []
    if (body.kind !== 'signature' || !call || otherCalls.length > 0) return null
    const parameters = call.parameters.map((parameter, position) => {
      const type = filled.get(position)
      if (type === undefined) return parameter
      const siteType = this.typeOf(type)
      return { ...parameter, type: siteType, slot: siteType, optional: false, hasInitializer: false }
    })
    const minimumArity = Math.max(call.minimumArity, ...[...filled.keys()].map((position) => position + 1))
    const site = this.table.intern({ ...body, call: [{ ...call, parameters, minimumArity }] })
    return this.table.intern({ ...declared, body: site })
  }

  censusMemberSignatureAt(node: ts.Node): StructuralTypeId | null {
    if (!ts.isPropertyAccessExpression(node)) return null
    if ((this.absentSubstitutedTypeAt(node).flags & ts.TypeFlags.Any) === 0) return null
    const call = node.parent
    if (!call || !ts.isCallExpression(call) || call.expression !== node) return null
    const receiver = this.parameters.typeAt(node.expression)
    if (!receiver || (receiver.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) !== 0) return null
    const property = this.checker.getPropertyOfType(this.checker.getNonNullableType(receiver), node.name.text)
    if (!property) return null
    const member = this.checker.getTypeOfSymbolAtLocation(property, node)
    if (member.getCallSignatures().length < 2 || member.getConstructSignatures().length > 0) return null
    const selected = arityAdmittedSignature(member, call)
    if (!selected || (selected.getTypeParameters()?.length ?? 0) > 0) return null
    return this.table.intern({ kind: 'signature', call: [this.signatureOf(selected)], construct: [] })
  }

  /**
   * `Object.getOwnPropertyDescriptor(receiver, key)`'s result, minted from the
   * RECEIVER's own structural shape rather than the ambient `PropertyDescriptor`
   * interface's own declared `value?: any`.
   *
   * The library's own signature is `getOwnPropertyDescriptor(o: any, p:
   * PropertyKey): PropertyDescriptor | undefined` -- fixed and non-generic, so
   * every call resolves to the identical ambient shape no matter what `o` is.
   * That is the right answer for a receiver this compiler never gave a shape of
   * its own (`Math`, `Array.prototype`, a value the program declared `any`):
   * there is no narrower fact to publish, and `value: any` is honest. It is the
   * wrong answer for a record literal, an array, or an in-program function,
   * whose OWN declared members already answer "what is `receiver[key]`" -- and
   * publishing the ambient `any` there is exactly the "typed value lowered into
   * `gea_cpp_value`" defect this compiler exists to refuse:
   * `Object.getOwnPropertyDescriptor({ a: 1 }, "a").value` would box a `number`
   * the record's own layout already states, for no reason but the library
   * text's own `any`.
   *
   * Lives here, in `typeAt`'s own module, rather than beside
   * `producers/invocations.ts`'s other result overrides: this is asked of the
   * bare CallExpression node ITSELF (not just consulted from inside the
   * invocation producer's own result computation), because `context.types.typeAt`
   * is the ONE authority every OTHER consumer of this same node's type reads
   * from -- a property access's own receiver type
   * (`producers/properties.ts`), a local binding's declared type
   * (`local-bindings.ts`) -- and an override that only changed what the
   * invocation producer PUBLISHES for its own operation result left every one
   * of those asking `context.types.typeAt` on the very same node with the
   * old, ambient, boxed answer: the call's own SSA value came out fully
   * native while the record it got stored into, and the receiver of a plain
   * `d.value` off it, still boxed. `evolvingArrayMemberTypeAt` above is
   * exposed the same way for the identical reason.
   *
   * Gated to receivers this compiler already treats as having a REAL,
   * in-program shape: `membersDropped === false` for an object literal
   * (`membersDropped` is `true` for an ambient interface enumerated
   * `data-only`, `host/object-protocol.ts`'s own distinction between the two),
   * and a physical, non-ambient value declaration for a function. A host
   * intrinsic still falls through to the ambient signature below untouched --
   * its own static reflection, if any, is a separate, host-table-driven
   * mechanism this function has no business pre-empting.
   *
   * A literal key that names a member answers with that member's own type. A
   * runtime key, or a literal that names no member, answers with the union of
   * every member this receiver states (an array: its element and `length`; a
   * function: `name` and `length`), plus the record's dynamic-property
   * SIDECAR's own boxed arm for a key `Object.defineProperty` could have
   * added after the fact -- the one accepted, bounded exception this feature
   * carries, matching the sidecar's own storage
   * (`emit-dynamic-properties.ts`).
   */
  private descriptorMapAt(call: ts.CallExpression): StructuralTypeId | null {
    const flow = this.flow
    const [target] = call.arguments
    if (!flow || !this.sourceProof || call.arguments.length !== 1 || !target || !ts.isIdentifier(target)) return null
    const declaration = flow.targetOf(target)?.declaration
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      declaration.type ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      !(declaration.parent.flags & ts.NodeFlags.Const) ||
      !declaration.initializer ||
      !ts.isObjectLiteralExpression(declaration.initializer) ||
      !functionLocalBindingWritesAreComplete(flow, declaration) ||
      !variableInitializationPrecedesRead(this.checker, flow, declaration, target)
    )
      return null
    const source = declaration.initializer
    const names = new Set<string>()
    for (const field of source.properties) {
      if (
        !ts.isPropertyAssignment(field) ||
        !(ts.isIdentifier(field.name) || ts.isStringLiteralLike(field.name)) ||
        field.name.text === '__proto__' ||
        names.has(field.name.text)
      )
        return null
      names.add(field.name.text)
    }
    // A data-only literal and its known attribute updates have exactly
    // these own keys. Escaping aliases, other stores, and getter installation
    // need a runtime key inventory rather than this closed result layout.
    return this.sourceProof(() => {
      const ledger = deferredIntrinsicProtocolLedgerOf(flow)
      if (!ledger?.sealedQueryAcceptance()) return null
      const intrinsic = (site: ts.CallExpression, name: string) =>
        ts.isPropertyAccessExpression(site.expression) &&
        site.expression.name.text === name &&
        !ts.isCallChain(site) &&
        isStandardGlobalValue(this.checker, site.expression.expression, 'Object') &&
        this.checker.getResolvedSignature(site)?.getDeclaration()?.getSourceFile().hasNoDefaultLib &&
        ledger.requireMember('Object', name, site)
      if (!intrinsic(call, 'getOwnPropertyDescriptors')) return null
      for (const read of flow.referencesToDeclaration(declaration)) {
        if (read === declaration.name || read === target) continue
        const update = read.parent
        if (
          !ts.isCallExpression(update) ||
          update.arguments[0] !== read ||
          update.arguments.length !== 3 ||
          !ts.isExpressionStatement(update.parent) ||
          !intrinsic(update, 'defineProperty')
        )
          return null
        const [, key, attributes] = update.arguments
        if (
          !key ||
          !ts.isStringLiteralLike(key) ||
          !names.has(key.text) ||
          !attributes ||
          !ts.isObjectLiteralExpression(attributes) ||
          !attributes.properties.every(
            (field) =>
              ts.isPropertyAssignment(field) &&
              ts.isIdentifier(field.name) &&
              ['enumerable', 'configurable', 'writable'].includes(field.name.text) &&
              (field.initializer.kind === ts.SyntaxKind.TrueKeyword || field.initializer.kind === ts.SyntaxKind.FalseKeyword)
          ) ||
          !sourceDescriptorOwnProtocolOf(this.checker, flow, update)
        )
          return null
      }
      const root = this.typeAt(target)
      if (this.table.isOpen(root)) return null
      const shape = this.table.get(root).shape
      if (
        shape.kind !== 'object' ||
        shape.index.length ||
        shape.membersDropped ||
        shape.members.length !== names.size ||
        shape.members.some((field) => field.optional || field.accessor || field.key.kind !== 'string' || !names.has(field.key.value))
      )
        return null
      const boolean = this.table.intern({ kind: 'primitive', primitive: 'boolean' })
      const members = shape.members.map((field) => ({
        ...field,
        readonly: false,
        type: this.table.intern({
          kind: 'object',
          members: ['value', 'writable', 'enumerable', 'configurable'].map((value) => ({
            key: { kind: 'string', value },
            type: value === 'value' ? field.type : boolean,
            optional: false,
            readonly: false,
            accessor: null
          })),
          index: [],
          membersDropped: false
        })
      }))
      return this.table.intern({ kind: 'object', members, index: [], membersDropped: false })
    })
  }

  objectDescriptorReturnTypeAt(call: ts.Node): StructuralTypeId | null {
    if (!ts.isCallExpression(call)) return null
    const node = call.expression
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'getOwnPropertyDescriptors') return this.descriptorMapAt(call)
    if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'getOwnPropertyDescriptor') return null
    if (!this.isIntrinsicDescriptorCall(call)) return null
    const target = call.arguments[0]
    const keyArgument = call.arguments[1]
    if (!target) return null
    const literalKey = keyArgument
      ? ts.isStringLiteralLike(keyArgument)
        ? keyArgument.text
        : ts.isNumericLiteral(keyArgument)
          ? keyArgument.text
          : null
      : null
    const intern = (built: StructuralShape): StructuralTypeId => this.table.intern(built)
    const boolId = intern({ kind: 'primitive', primitive: 'boolean' })
    const accessor = this.accessorDescriptorAt
      ? this.accessorDescriptorAt(call)
      : this.flow
        ? sourceAccessorDescriptorOf(this.checker, this.flow, call)
        : null
    if (accessor !== null) {
      const undefinedId = intern({ kind: 'primitive', primitive: 'undefined' })
      const callableType = (body: NonNullable<typeof accessor.getter>): StructuralTypeId | null => {
        const shape = this.table.get(this.typeAt(body)).shape
        if (shape.kind !== 'signature' || shape.call.length !== 1) return null
        // Reflecting a Function does not bind its original receiver. Its
        // public invocation view retains the source result/parameter types;
        // the later native callable conversion preserves the actual frame.
        const { implicitReceiver: _implicit, ...signature } = shape.call[0]!
        return intern({ kind: 'signature', call: [{ ...signature, thisParameter: null }], construct: [] })
      }
      const get = accessor.getter === null ? undefinedId : callableType(accessor.getter)
      const set = accessor.setter === null ? undefinedId : callableType(accessor.setter)
      if (get !== null && set !== null) {
        const descriptor = intern({
          kind: 'object',
          members: [
            { key: { kind: 'string', value: 'get' }, type: get, optional: false, readonly: false, accessor: null },
            { key: { kind: 'string', value: 'set' }, type: set, optional: false, readonly: false, accessor: null },
            { key: { kind: 'string', value: 'enumerable' }, type: boolId, optional: false, readonly: false, accessor: null },
            { key: { kind: 'string', value: 'configurable' }, type: boolId, optional: false, readonly: false, accessor: null }
          ],
          index: [],
          membersDropped: false
        })
        return intern({ kind: 'union', members: [descriptor, undefinedId] })
      }
    }
    // The `value` this descriptor carries for one candidate receiver shape, or
    // `null` when this shape names no rendering this feature supports (a plain
    // `dynamic`/`unknown` receiver, an interface flattened to `membersDropped`).
    // Split out of the top level so a receiver typed as a UNION of shapes --
    // `describe(obj, key)` called once with a record and once with an array,
    // neither call site specializing the shared body -- can ask this same
    // question of each arm and union the answers, rather than refusing the
    // whole call the way an unhandled `shape.kind` correctly does.
    // `any | T` is `any`: an arm that already admits every value absorbs the
    // others, exactly as the checker reduces the same union. Interning the
    // unreduced pair instead published `tagged-union(dynamic | number)` for
    // `Array.prototype`'s `any` element, a carrier no installed conversion
    // reaches from the boxed read the array arm performs, and the whole call
    // was refused for a receiver whose honest answer was simply `any`.
    const anyId = intern({ kind: 'primitive', primitive: 'any' })
    const unionOf = (arms: readonly StructuralTypeId[]): StructuralTypeId => {
      const distinct = [...new Set(arms)]
      if (distinct.includes(anyId)) return anyId
      const first = distinct[0]
      return distinct.length === 1 && first !== undefined ? first : intern({ kind: 'union', members: distinct })
    }
    const valueIdOfShape = (shape: StructuralShape): StructuralTypeId | null => {
      // A native class anchor carries its own member layout in the same body
      // as an ordinary declared record. Discarding that body here widens a
      // known field into ambient PropertyDescriptor.value:any before the
      // result is even lowered, forcing a needless box/unbox round trip.
      if ((shape.kind === 'declared' || shape.kind === 'class-instance') && shape.body !== null)
        return valueIdOfShape(this.table.get(shape.body).shape)
      if (shape.kind === 'object' && !shape.membersDropped) {
        // A declared-any string dictionary may own an accessor installed under
        // a runtime key. Its index value is not proof that every own property
        // is a data descriptor. Retain the ambient descriptor's real optional
        // callable halves rather than minting a record that erases get/set.
        const soleIndex = shape.index.length === 1 ? shape.index[0] : undefined
        const indexedValue = soleIndex === undefined ? null : this.table.get(soleIndex.value).shape
        if (
          shape.members.length === 0 &&
          soleIndex?.key === 'string' &&
          indexedValue?.kind === 'primitive' &&
          indexedValue.primitive === 'any'
        )
          return null
        // An accessor member's descriptor is an ACCESSOR descriptor: `get` and
        // `set`, no `value`. The data-descriptor record minted below has no
        // field for either, so a shape that may answer with one keeps the
        // ambient `PropertyDescriptor`, which states both halves.
        const accessorMayAnswer =
          literalKey !== null
            ? shape.members.some((member) => member.accessor !== null && member.key.kind === 'string' && member.key.value === literalKey)
            : shape.members.some((member) => member.accessor !== null)
        if (accessorMayAnswer) return null
        if (literalKey !== null) {
          // A literal key that names no member this record's own structural
          // type declares is not proof the key is absent: `Object.defineProperty(o,
          // "b", ...)` adds "b" to the object's dynamic-property SIDECAR (see
          // `emit-dynamic-properties.ts`), which this type never sees, because
          // a record's structural shape only ever tracks its declared literal
          // fields. The sidecar stores its values boxed (`gea::Value` -- the
          // one accepted, bounded exception this feature carries, matching a
          // genuinely dynamic key with no static type to give it), so the
          // descriptor's `value` for a key the shape doesn't declare must stay
          // `dynamic` rather than borrowing an unrelated declared field's type.
          const match = shape.members.find((member) => member.key.kind === 'string' && member.key.value === literalKey)
          if (match) return match.type
          const index = shape.index.find(
            (candidate) =>
              candidate.key === 'string' || (candidate.key === 'number' && literalKey !== '' && Number.isFinite(Number(literalKey)))
          )
          return index?.value ?? intern({ kind: 'primitive', primitive: 'any' })
        } else if (shape.members.length > 0) {
          // A runtime (non-literal) key: `describe(obj, key)`'s `value` must
          // be able to hold whichever declared field `key` names at runtime,
          // so it is the union of the record's own field types -- the
          // emitter renders this as a switch over the record's known keys
          // (`finiteRecordUnionGetText`'s pattern), never a boxed carrier. A
          // runtime key can ALSO name a key the type declares nothing about,
          // so the value must also admit the sidecar's own boxed arm, exactly
          // as the literal-miss case above does, or a key the switch does not
          // recognize has nowhere sound to fall through to.
          const arms = [...new Set(shape.members.map((member) => member.type))]
          const keyType = keyArgument ? this.checker.getTypeAtLocation(keyArgument) : null
          const index = shape.index.find(
            (candidate) =>
              keyType !== null &&
              ((candidate.key === 'string' && (keyType.flags & ts.TypeFlags.StringLike) !== 0) ||
                (candidate.key === 'number' && (keyType.flags & ts.TypeFlags.NumberLike) !== 0) ||
                (candidate.key === 'symbol' && (keyType.flags & ts.TypeFlags.ESSymbolLike) !== 0))
          )
          arms.push(index?.value ?? intern({ kind: 'primitive', primitive: 'any' }))
          // Through `unionOf`, like every sibling branch: an unreduced
          // `any | number` pair published `tagged-union(dynamic | number)`
          // for the `?.value` read, and the optional chain's `undefined`
          // arm has no conversion into that carrier, so a
          // `getOwnPropertyDescriptor(item, String(key))?.value` was refused
          // where its honest answer, as for `Array.prototype`'s element
          // above, is simply `any`.
          return unionOf(arms)
        }
        return null
      }
      if (shape.kind === 'array') {
        const numberId = intern({ kind: 'primitive', primitive: 'number' })
        if (literalKey === 'length') return numberId
        // An index's descriptor `value` is the STORED element, and an Array's
        // storage admits the language's `undefined` at a present index
        // independently of what its element type says: 12.9.6 gives a tagged
        // template's invalid escape an `undefined` cooked element inside an
        // array the checker still types `string`, and the runtime carries
        // exactly that as `ArrayObject`'s `undefineds` bit beside its element.
        // Answering with a bare `shape.element` gave the descriptor record no
        // carrier for that case, so the emitter proved the read unreachable
        // and `test/runtime/template-strings-array-identity.ts` aborted on
        // `gea::host::unreachableValue<std::string>()` -- with the emitter
        // side already correct (`indexDescriptor` in
        // `targets/cpp/host/emit-host-object.ts` handles the absent value) and
        // simply fed a false premise. Only the reflective read widens: a
        // TYPED read of the same index still publishes the element, because
        // the element type is what a typed read is entitled to.
        if (literalKey !== null && /^(0|[1-9]\d*)$/.test(literalKey))
          return unionOf([shape.element, intern({ kind: 'primitive', primitive: 'undefined' })])
        // `extension` is the data an interface ADDS to the Array it extends --
        // `TemplateStringsArray`'s own `raw`, or `NodeArray<T>`'s `pos`/`end`.
        // A literal key naming one of those fields answers with that field's
        // OWN type: it is not an element (the element type is a red herring
        // for it) and not the generic "any other key" case either. Missing
        // this let `Object.getOwnPropertyDescriptor(templateStrings,
        // "raw").value` -- an array-object -- fall into the element/number
        // union below and mint `TaggedUnion<std::string, double>`, which then
        // refused every real read of `raw`'s array value at runtime.
        if (literalKey !== null) {
          const extensionMatch = shape.extension.find((member) => member.key.kind === 'string' && member.key.value === literalKey)
          if (extensionMatch) return extensionMatch.type
        } else if (shape.extension.length > 0) {
          // A runtime key can equally name an extension field, so it must be
          // in the union the same way a record's runtime-key case unions its
          // declared members above.
          return unionOf([shape.element, numberId, ...shape.extension.map((member) => member.type)])
        }
        return unionOf([shape.element, numberId])
      }
      if (shape.kind === 'signature') {
        const name = ts.isPropertyAccessExpression(target) ? target.name : ts.isIdentifier(target) ? target : null
        const symbol = name ? this.checker.getSymbolAtLocation(name) : undefined
        const declaration = symbol ? this.identities.valueDeclarationOfSymbol(symbol) : null
        // A host's own method (`Date.prototype.getTime`, `Array.from`) answers
        // the same two questions with the same two types: 10.2.10's `name`
        // and `length` are what a builtin function owns, and the emitter reads
        // both off the callable's facts. What stays refused is a callable
        // interface with declared members of its own, whose `name` could be
        // a data member the declaration states.
        // An OVERLOADED host method (`Array.from`, 4 signatures) stays on the
        // boxed path: its value has no single calling convention to carry,
        // so the typed descriptor arm could not receive it.
        const isRealFunction =
          declaration &&
          (ts.isFunctionDeclaration(declaration) ||
            ts.isFunctionExpression(declaration) ||
            ts.isArrowFunction(declaration) ||
            ((ts.isMethodSignature(declaration) || ts.isMethodDeclaration(declaration)) && shape.call.length === 1))
        if (!isRealFunction) return null
        const stringId = intern({ kind: 'primitive', primitive: 'string' })
        const numberId = intern({ kind: 'primitive', primitive: 'number' })
        if (literalKey === 'name') return stringId
        if (literalKey === 'length') return numberId
        return intern({ kind: 'union', members: [stringId, numberId] })
      }
      if (shape.kind === 'union') {
        const arms: StructuralTypeId[] = []
        for (const member of shape.members) {
          const memberValueId = valueIdOfShape(this.table.get(member).shape)
          if (memberValueId === null) return null
          if (!arms.includes(memberValueId)) arms.push(memberValueId)
        }
        if (arms.length === 0) return null
        return unionOf(arms)
      }
      return null
    }
    const targetShape = this.table.get(this.typeAt(target)).shape
    const containsArrayDescriptor = (shape: StructuralShape, visited = new Set<StructuralTypeId>()): boolean => {
      if (shape.kind === 'array') return true
      const children =
        shape.kind === 'union'
          ? shape.members
          : (shape.kind === 'declared' || shape.kind === 'class-instance') && shape.body !== null
            ? [shape.body]
            : []
      return children.some((id) => {
        if (visited.has(id)) return false
        visited.add(id)
        return containsArrayDescriptor(this.table.get(id).shape, visited)
      })
    }
    const valueId = valueIdOfShape(targetShape)
    if (valueId === null) return null
    // An indexed accessor descriptor omits writable. Array<T> alone does
    // not prove each current own index remains a data property.
    const writableId =
      containsArrayDescriptor(targetShape) && literalKey !== 'length'
        ? unionOf([boolId, intern({ kind: 'primitive', primitive: 'undefined' })])
        : boolId
    const descriptor = intern({
      kind: 'object',
      members: [
        { key: { kind: 'string', value: 'value' }, type: valueId, optional: false, readonly: false, accessor: null },
        { key: { kind: 'string', value: 'writable' }, type: writableId, optional: false, readonly: false, accessor: null },
        { key: { kind: 'string', value: 'enumerable' }, type: boolId, optional: false, readonly: false, accessor: null },
        { key: { kind: 'string', value: 'configurable' }, type: boolId, optional: false, readonly: false, accessor: null }
      ],
      index: [],
      membersDropped: false
    })
    return intern({ kind: 'union', members: [descriptor, intern({ kind: 'primitive', primitive: 'undefined' })] })
  }

  // `X.prototype` on an ambient constructor. The checker types the slot as the
  // INSTANCE type, and following that answer makes `Date.prototype` a Date --
  // the same carrier as `new Date()`, which is exactly the object it is not:
  // reflection over it (`hasOwnProperty`, `getOwnPropertyDescriptor`, the
  // property helper's delete/restore) asks about the prototype's OWN
  // members. `bindHostObjectClosure` registers the slot's declaration as a
  // protocol of its own; this anchors a declared shape on that declaration,
  // carrying the instance's body so the member reads keep their signatures.
  prototypeObjectTypeAt(node: ts.Node): StructuralTypeId | null {
    if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'prototype') return null
    const receiverType = this.checker.getTypeAtLocation(node.expression)
    if (receiverType.getConstructSignatures().length === 0) return null
    const slot = this.checker.getPropertyOfType(receiverType, 'prototype')
    const declaration = slot?.valueDeclaration ?? slot?.declarations?.[0]
    if (!slot || !declaration || !declaration.getSourceFile().isDeclarationFile) return null
    const instanceType = this.checker.getTypeOfSymbolAtLocation(slot, declaration)
    // `String.prototype.trim.call(s)` borrows the INSTANCE method: the read
    // off the prototype is the method the instance carrier already renders,
    // and the borrow lowers through it (`deferredFunctionCallCalleeOf`). A
    // prototype whose methods dispatch on a boxed receiver in the target
    // (`receiverDispatchingPrototypes`) has no use for that path: its own
    // method IS the borrow, brand check included, for a Date receiver and for
    // the this-value cases alike -- and the instance path never rendered the
    // `X.prototype` operand it needs (a handle into an instance cell).
    const member = node.parent
    if (ts.isPropertyAccessExpression(member) && member.expression === node) {
      const borrow = member.parent
      if (ts.isPropertyAccessExpression(borrow) && borrow.expression === member && borrowedPrototypeMethodNames.has(borrow.name.text)) {
        if (
          !receiverDispatchingPrototypes.has(instanceType.getSymbol()?.name ?? '') ||
          receiverGenericPrototypeMembers.has(member.name.text)
        ) {
          return null
        }
      }
    }
    const instanceId = this.typeOf(instanceType)
    if (this.table.isOpen(instanceId) || !this.table.reusable(instanceId)) return null
    const instance = this.table.get(instanceId).shape
    // `Object.prototype`: the ONE ambient instance interface `typeOf`
    // deliberately collapses to `any` everywhere else
    // (`derived-expression-type.ts`'s `isGlobalObjectInterface` -- a
    // `: Object`-typed value states nothing, and that collapse is measured
    // and load-bearing, so it must keep firing for every OTHER read of this
    // exact `ts.Type`). This one occurrence names the SLOT itself, not an
    // ordinary Object-typed value: the declared shape it anchors is keyed by
    // the `prototype` slot's own declaration id, never by `instanceType`'s
    // shared identity, so it can safely carry a body the collapsed cache does
    // not. `Object`'s instance interface declares no DATA members at all --
    // `toString`/`valueOf`/`hasOwnProperty`/`isPrototypeOf`/
    // `propertyIsEnumerable`/`toLocaleString` are all methods -- so an empty
    // ambient body is the exact starting point `prototypeMethodBodyOf` needs
    // to inject them, the same way an ordinary ambient interned body is for
    // Date/RegExp/Boolean/String/Number.
    const dataBody =
      instance.kind === 'declared'
        ? instance.body
        : isGlobalObjectInterface(this.checker, declaration, instanceType)
          ? this.table.intern({ kind: 'object', members: [], index: [], membersDropped: true })
          : null
    if (instance.kind !== 'declared' && dataBody === null) return null
    const id = this.identities.declarationIdOf(declaration)
    const { id: anchor, fresh } = this.table.anchor(`declared:${id}:`)
    if (fresh)
      this.table.complete(anchor, {
        kind: 'declared',
        declaration: id,
        typeArguments: [],
        body: this.prototypeMethodBodyOf(dataBody, instanceType)
      })
    return anchor
  }

  // The prototype object's body: the instance's data members, plus every
  // method the instance interface declares -- an ambient body is interned
  // DATA-ONLY (`membersDropped`), and the prototype is exactly the object
  // whose own members those methods are. A prototype method read as a VALUE
  // takes its receiver from whoever calls it -- `getTime.call(0)`,
  // `getTime.call(new Date())` -- and 21.4.4's `thisTimeValue(this value)`
  // decides at that moment whether it is a Date. An interface method's
  // signature carries no receiver (its `this` is the instance, implicitly,
  // never a physical slot), so the prototype's copy of each method states
  // one: `any`, the carrier that holds every value a caller may pass. The
  // emitted callable (`hostPrototypeMethodValueText`) performs the brand
  // check on it.
  prototypeMethodBodyOf(body: StructuralTypeId | null, instanceType: ts.Type): StructuralTypeId | null {
    if (body === null) return null
    const shape = this.table.get(body).shape
    if (shape.kind !== 'object') return body
    const receiver = this.table.intern({ kind: 'primitive', primitive: 'any' })
    const methods: StructuralMember[] = []
    for (const symbol of this.checker.getPropertiesOfType(instanceType)) {
      const method = symbol.declarations?.find(ts.isMethodSignature)
      if (!method || shape.members.some((member) => member.key.kind === 'string' && member.key.value === symbol.getName())) continue
      const type = this.table.get(this.typeOf(this.checker.getTypeOfSymbolAtLocation(symbol, method))).shape
      if (type.kind !== 'signature' || type.call.length === 0) continue
      // An overloaded method (`toLocaleDateString(): string` beside
      // `(locales?, options?): string`) is one function object with one
      // frame; the copy states its widest overload, which every narrower
      // call fits through its optionals.
      const widest = type.call.reduce((best, signature) => (signature.parameters.length > best.parameters.length ? signature : best))
      methods.push({
        key: { kind: 'string', value: symbol.getName() },
        type: this.table.intern({ ...type, call: [{ ...widest, thisParameter: receiver }] }),
        optional: false,
        readonly: false,
        accessor: null
      })
    }
    return this.table.intern({ ...shape, members: [...shape.members, ...methods], membersDropped: false })
  }

  // A method read off the prototype object (`Date.prototype.getTime`, or
  // `obj.getTime` where `obj` is the prototype through a parameter) is the
  // prototype's own copy of it -- the receiver-taking signature above -- not
  // the instance's, which is what the checker answers for the access.
  prototypeObjectMemberTypeAt(
    node: ts.Node,
    visiting: Set<ts.ParameterDeclaration> = new Set<ts.ParameterDeclaration>()
  ): StructuralTypeId | null {
    if (!ts.isPropertyAccessExpression(node)) return null
    const receiver = this.prototypeObjectTypeAt(node.expression) ?? this.prototypeObjectParameterTypeAt(node.expression, visiting)
    if (receiver === null || this.table.isOpen(receiver) || !this.table.reusable(receiver)) return null
    const shape = this.table.get(receiver).shape
    const arms = shape.kind === 'union' ? shape.members : [receiver]
    const members: StructuralTypeId[] = []
    for (const arm of arms) {
      if (this.table.isOpen(arm) || !this.table.reusable(arm)) return null
      const declared = this.table.get(arm).shape
      if (declared.kind !== 'declared' || declared.body === null || this.table.isOpen(declared.body)) return null
      const body = this.table.get(declared.body).shape
      if (body.kind !== 'object') return null
      const member = body.members.find((candidate) => candidate.key.kind === 'string' && candidate.key.value === node.name.text)
      if (!member) return null
      if (!members.includes(member.type)) members.push(member.type)
    }
    return members.length === 1 ? members[0]! : this.table.intern({ kind: 'union', members })
  }

  // A local initialized to the prototype object or one of its methods
  // (`var getTime = Date.prototype.getTime`) and never written again holds
  // exactly that value: the declaration and every read of it answer the
  // prototype's own type, ahead of the local census, whose ts.Type-space
  // answer is the instance's. Asked at the declaration AND at each reference
  // so the cell and its reads cannot disagree (the trap the note at the top
  // of `typeAt` describes).
  prototypeObjectLocalTypeAt(node: ts.Node): StructuralTypeId | null {
    const declaration = ts.isVariableDeclaration(node)
      ? node
      : ts.isIdentifier(node) && !ts.isVariableDeclaration(node.parent)
        ? (this.checker.getSymbolAtLocation(node)?.valueDeclaration ?? null)
        : null
    if (declaration === null || !ts.isVariableDeclaration(declaration) || !declaration.initializer || !ts.isIdentifier(declaration.name))
      return null
    const initializer = declaration.initializer
    if (!ts.isPropertyAccessExpression(initializer)) return null
    const writes = this.flow?.writesToDeclaration(declaration) ?? null
    // Only a WHOLE-slot write re-binds the cell; `f[k] = v` on the held method
    // (a writability helper writing `length`) is a member write on
    // the function object the cell keeps holding.
    if (writes === null || writes.some((write) => write.slot === 'whole' && write.value !== initializer)) return null
    return this.prototypeObjectMemberTypeAt(initializer) ?? this.prototypeObjectTypeAt(initializer)
  }

  // An authenticated intrinsic accessor getter (`intrinsic-accessor-getter.ts`)
  // is the builtin function itself, not the ambient `PropertyDescriptor.get():
  // any` the checker reports: a receiver-taking getter, `this: any` as every
  // prototype method read as a value states it (`prototypeMethodBodyOf`),
  // answering the tag or `undefined` (23.2.3.38). A local initialized to it
  // and never re-bound holds that same function, so the cell, its reads and
  // the initializer agree (`prototypeObjectLocalTypeAt`'s rule).
  intrinsicAccessorGetterTypeAt(node: ts.Node): StructuralTypeId | null {
    const declaration = ts.isVariableDeclaration(node)
      ? node
      : ts.isIdentifier(node) && !ts.isVariableDeclaration(node.parent)
        ? (this.checker.getSymbolAtLocation(node)?.valueDeclaration ?? null)
        : null
    let root: ts.Node = node
    if (declaration !== null) {
      if (!ts.isVariableDeclaration(declaration) || !declaration.initializer || !ts.isIdentifier(declaration.name)) return null
      const initializer = declaration.initializer
      const writes = this.flow?.writesToDeclaration(declaration) ?? null
      if (writes === null || writes.some((write) => write.slot === 'whole' && write.value !== initializer)) return null
      root = unwrapErasedExpression(initializer)
    }
    if (intrinsicAccessorGetterChainOf(this.checker, root) === null) return null
    const receiver = this.table.intern({ kind: 'primitive', primitive: 'any' })
    const tag = this.table.intern({
      kind: 'union',
      members: [
        this.table.intern({ kind: 'primitive', primitive: 'string' }),
        this.table.intern({ kind: 'primitive', primitive: 'undefined' })
      ]
    })
    return this.table.intern({
      kind: 'signature',
      call: [{ parameters: [], minimumArity: 0, thisParameter: receiver, result: tag }],
      construct: []
    })
  }

  // A parameter every call site hands `X.prototype` to, and every read of it:
  // the census bound it to the checker's image of the argument (the instance
  // type), so it is re-asked here from the argument expressions themselves.
  // Disagreeing callers retain every source arm: a checker join cannot erase
  // one prototype handle or a method's physical receiver from that union.
  prototypeObjectParameterTypeAt(
    node: ts.Node,
    visiting: Set<ts.ParameterDeclaration> = new Set<ts.ParameterDeclaration>()
  ): StructuralTypeId | null {
    const parameter = ts.isParameter(node)
      ? node
      : ts.isIdentifier(node) && !ts.isParameter(node.parent)
        ? (this.checker.getSymbolAtLocation(node)?.valueDeclaration ?? null)
        : null
    if (parameter === null || !ts.isParameter(parameter) || visiting.has(parameter)) return null
    const passed = this.parameters.argumentsAt?.(parameter) ?? null
    if (passed === null || passed.length === 0) return null
    visiting.add(parameter)
    try {
      const prototypeArms = passed.map(
        (argument) =>
          this.prototypeObjectTypeAt(argument) ??
          this.prototypeObjectMemberTypeAt(argument, visiting) ??
          this.prototypeObjectLocalTypeAt(argument) ??
          this.prototypeObjectParameterTypeAt(argument, visiting)
      )
      // Only a proven prototype origin justifies this alternate join.
      // An ordinary parameter walk may revisit an owner still reserved by
      // the surrounding physical layout inference.
      if (prototypeArms.every((arm) => arm === null)) return null
      const members: StructuralTypeId[] = []
      for (const [index, argument] of passed.entries()) {
        const id = prototypeArms[index] ?? this.typeOf(this.layoutTypeAt(argument))
        if (!this.table.reusable(id)) return null
        // The enclosing walk still owns this reservation. Preserve its
        // identity without reading an incomplete shape.
        const shape = this.table.isOpen(id) ? null : this.table.get(id).shape
        for (const arm of shape?.kind === 'union' ? shape.members : [id]) if (!members.includes(arm)) members.push(arm)
      }
      return members.length === 1 ? members[0]! : this.table.intern({ kind: 'union', members })
    } finally {
      visiting.delete(parameter)
    }
  }

  // Created on first use (see `selfReferential`).
  resolvingArgumentSources: Set<ts.SignatureDeclaration> | undefined
  implicitArgumentsSourceTypeAt(declaration: ts.SignatureDeclaration, frame: ImplicitArgumentsTuple): StructuralTypeId | null {
    if (frame.sourcePositions === undefined || this.resolvingArgumentSources?.has(declaration)) return null
    ;(this.resolvingArgumentSources ??= new Set()).add(declaration)
    try {
      const join = (sources: readonly ts.Expression[]): StructuralTypeId | null => {
        const members: StructuralTypeId[] = []
        for (const source of sources) {
          const id = this.typeAt(source)
          const shape = this.table.get(id).shape
          for (const arm of shape.kind === 'union' ? shape.members : [id]) {
            const sourceShape = this.table.get(arm).shape
            const widened =
              sourceShape.kind === 'literal' ? this.table.intern({ kind: 'primitive', primitive: sourceShape.primitive }) : arm
            if (!members.includes(widened)) members.push(widened)
          }
        }
        if (frame.sourceUndefined) {
          const undefinedId = this.table.intern({ kind: 'primitive', primitive: 'undefined' })
          if (!members.includes(undefinedId)) members.push(undefinedId)
        }
        return members.length === 0 ? null : members.length === 1 ? members[0]! : this.table.intern({ kind: 'union', members })
      }
      if (frame.frame === 'array') {
        const element = join(frame.sourcePositions.flat())
        return element === null ? null : this.table.intern({ kind: 'array', element, readonly: false, extension: [] })
      }
      const elements: TupleElement[] = []
      for (const [position] of frame.elements.entries()) {
        const type = join(frame.sourcePositions[position] ?? [])
        if (type === null) return null
        elements.push({ type, optional: position >= frame.required, rest: false, variadic: false })
      }
      return this.table.intern({ kind: 'tuple', readonly: false, elements })
    } finally {
      this.resolvingArgumentSources.delete(declaration)
    }
  }

  // The SIGNATURE side of the `bivariant-slot-parameter` rule: the slot's
  // parameter is the physical one, so the ABI publishes it.
  bivariantSlotParameterAt(parameter: ts.ParameterDeclaration): StructuralTypeId | null {
    const slot = bivariantSlotParameterTypeOf(this.checker, parameter)
    return slot === null ? null : this.typeOf(slot)
  }

  private recordArrayElementTypes: WeakMap<readonly ts.ObjectLiteralExpression[], StructuralTypeId | null> | undefined
  private activeRecordArrayWriters: Set<readonly ts.ObjectLiteralExpression[]> | undefined
  private recordArrayDebugSites: Set<string> | undefined

  private traceRecordArrayAt(node: ts.Node, stage: string): void {
    const watch = this.recordArrayWatch
    if (!watch) return
    const bindingName = ts.isIdentifier(node)
      ? node
      : ts.isParameter(node) || ts.isVariableDeclaration(node)
        ? node.name
        : ts.isArrayLiteralExpression(node) && ts.isVariableDeclaration(node.parent)
          ? node.parent.name
          : null
    if (!bindingName || !ts.isIdentifier(bindingName) || bindingName.text !== watch) return
    const file = node.getSourceFile()
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
    const site = `${file.fileName}:${line} ${ts.SyntaxKind[node.kind]} ${stage}`
    const known = (this.recordArrayDebugSites ??= new Set())
    if (known.has(site)) return
    known.add(site)
    process.stderr.write(`[ARRAY-STORAGE-ALTERNATIVES] structural=${site}\n`)
  }

  projectedRecordArrayElementAt(node: ts.Node): StructuralTypeId | null {
    const sources = this.collections.recordArrayWritersAt(node)
    if (sources === null) {
      this.traceRecordArrayAt(node, 'unpublished')
      return null
    }
    const report = (stage: string) => this.traceRecordArrayAt(node, `${stage} sources=${sources.length}`)
    const memo = (this.recordArrayElementTypes ??= new WeakMap())
    const cached = memo.get(sources)
    if (cached !== undefined) {
      report(cached === null ? 'cached-unmapped' : `cached-${cached}`)
      return cached
    }
    report('map-entry')
    const active = (this.activeRecordArrayWriters ??= new Set())
    if (active.has(sources)) {
      report('recursive')
      memo.set(sources, null)
      return null
    }
    active.add(sources)
    let result: StructuralTypeId | null = null
    try {
      const members = new Set<StructuralTypeId>()
      const arraysByKey = new Map<string, StructuralTypeId>()
      let differentChildStorage = false
      for (const source of sources) {
        const id = this.typeAt(source)
        if (memo.get(sources) === null || this.table.isOpen(id)) {
          report(memo.get(sources) === null ? 'recursive-writer' : 'open-writer')
          return null
        }
        const carrier = this.table.get(id).shape
        const shape = carrier.kind === 'object-anchor' && !this.table.isOpen(carrier.body) ? this.table.get(carrier.body).shape : carrier
        if (shape.kind !== 'object' || shape.membersDropped) {
          report(`writer-${shape.kind}`)
          return null
        }
        members.add(id)
        for (const entry of shape.members) {
          if (entry.key.kind !== 'string' || entry.accessor !== null || this.table.isOpen(entry.type)) continue
          const type = this.table.get(entry.type).shape
          if (type.kind !== 'array' || type.readonly) continue
          const earlier = arraysByKey.get(entry.key.value)
          if (earlier === undefined) arraysByKey.set(entry.key.value, entry.type)
          else if (earlier !== entry.type) differentChildStorage = true
        }
      }
      if (differentChildStorage && members.size > 1) result = this.table.intern({ kind: 'union', members: [...members] })
      report(result === null ? `undifferentiated-${arraysByKey.size}-keys-${members.size}-writers` : 'mapped')
      return result
    } finally {
      active.delete(sources)
      memo.set(sources, result)
    }
  }

  initializedArrayStorageOf(node: ts.Node) {
    const declaration =
      ts.isVariableDeclaration(node) || ts.isParameter(node) ? node : ts.isIdentifier(node) ? this.flow?.targetOf(node)?.declaration : null
    return declaration && (ts.isVariableDeclaration(declaration) || ts.isParameter(declaration))
      ? (this.collections.initializedArrayStorageForBinding?.(declaration) ?? null)
      : null
  }

  /** One storage layout for array allocations, alias reads and formal slots. */
  initializedArrayBindingTypeAt(node: ts.Node): StructuralTypeId | null {
    const concat = this.literalConcatInputAt(node)
    if (concat !== null) return concat
    const binding =
      ts.isVariableDeclaration(node) || ts.isParameter(node)
        ? node
        : ts.isIdentifier(node)
          ? this.flow?.targetOf(node)?.declaration
          : undefined
    if (
      binding &&
      ts.isVariableDeclaration(binding) &&
      binding.initializer &&
      ts.isAsExpression(binding.initializer) &&
      ts.isArrayLiteralExpression(binding.initializer.expression) &&
      this.flow &&
      this.sourceProof
    ) {
      const flow = this.flow
      const use = flow.referencesToDeclaration(binding).find((ref) => ref !== binding.name)?.parent
      const callback =
        use && ts.isPropertyAccessExpression(use) && ts.isCallExpression(use.parent) && use.parent.expression === use
          ? use.parent.arguments[0]
          : undefined
      if (callback) {
        const receiver = this.literalMapReceiverAt(callback)
        if (receiver) return this.typeOf(receiver)
      }
    }
    if (binding && ts.isVariableDeclaration(binding) && binding.initializer && ts.isCallExpression(binding.initializer)) {
      const allocated = this.sizedArrayAllocationTypeAt(binding.initializer)
      if (
        allocated !== null &&
        !this.flow?.writesToDeclaration(binding).some((write) => write.slot === 'whole' && write.value !== binding.initializer)
      )
        return allocated
    }
    const storage = this.initializedArrayStorageOf(node)
    if (!storage) {
      this.traceRecordArrayAt(node, 'binding-storage-unpublished')
      if (!binding) return null
      if (ts.isParameter(binding)) return this.sizedArrayFormalTypeAt(binding)
      return ts.isVariableDeclaration(binding) ? this.savedInitializedArrayBindingTypeAt(node, binding) : null
    }
    const element = this.projectedRecordArrayElementAt(node) ?? this.typeOf(storage.element)
    const array = this.table.intern({ kind: 'array', element, readonly: false, extension: [] })
    this.traceRecordArrayAt(node, `binding-storage-element id=${element}`)
    return storage.absences.length === 0
      ? array
      : this.table.intern({ kind: 'union', members: [array, ...storage.absences.map((absence) => this.typeOf(absence))] })
  }

  private readonly sizedArrayAllocations = new WeakMap<ts.CallExpression, StructuralTypeId | null>()
  private readonly sizedArrayFormals = new WeakMap<ts.ParameterDeclaration, StructuralTypeId | null>()

  readonly sizedArrayAllocationTypeAt = (allocation: ts.CallExpression): StructuralTypeId | null => {
    const flow = this.flow
    const callee = unwrapErasedExpression(allocation.expression)
    if (
      !flow ||
      !this.sourceProof ||
      (allocation.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      !ts.isIdentifier(callee) ||
      callee.text !== 'Array' ||
      allocation.arguments.length !== 1
    )
      return null
    const binding = allocation.parent
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      binding.initializer !== allocation ||
      binding.type ||
      ts.getJSDocType(binding) ||
      !ts.isIdentifier(binding.name)
    )
      return null
    const checked = this.checker.getTypeAtLocation(allocation)
    const element = this.checker.getIndexTypeOfType(checked, ts.IndexKind.Number)
    if (!this.checker.isArrayType(checked) || !element || (element.flags & ts.TypeFlags.Any) === 0) return null
    const cached = this.sizedArrayAllocations.get(allocation)
    if (cached !== undefined && (cached === null || this.table.reusable(cached))) return cached
    this.sizedArrayAllocations.set(allocation, null)
    let sealed = false
    const result = this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      sealed = true
      const source = sourceValueSessionOf(this.checker, flow)
      const stores = source.sizedArrayStoredValueOriginsOf(allocation)
      if (!stores?.length) return null
      const members = new Set([this.typeOf(this.checker.getUndefinedType())])
      for (const root of stores) {
        const type = this.sourceOriginTransportTypeAt(root)
        if (type === null) return null
        members.add(type)
      }
      if (members.size < 2) return null
      const element = this.table.intern({ kind: 'union', members: [...members] })
      return this.table.intern({ kind: 'array', element, readonly: false, extension: [] })
    })
    if (!sealed) this.sizedArrayAllocations.delete(allocation)
    else this.sizedArrayAllocations.set(allocation, result)
    return result
  }

  private sizedArrayFormalTypeAt(formal: ts.ParameterDeclaration): StructuralTypeId | null {
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      !formal.parent ||
      !ts.isFunctionDeclaration(formal.parent) ||
      (formal.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      !ts.isIdentifier(formal.name) ||
      formal.type ||
      formal.initializer ||
      formal.dotDotDotToken ||
      ts.getJSDocType(formal) ||
      ts.getJSDocParameterTags(formal).length ||
      (this.checker.getTypeAtLocation(formal).flags & ts.TypeFlags.Any) === 0
    )
      return null
    const cached = this.sizedArrayFormals.get(formal)
    if (cached !== undefined && (cached === null || this.table.reusable(cached))) return cached
    this.sizedArrayFormals.set(formal, null)
    if (
      !flow.referencesToDeclaration(formal).some((read) => {
        const access = read.parent
        return (
          !!access &&
          ts.isElementAccessExpression(access) &&
          access.expression === read &&
          (this.checker.getTypeAtLocation(access.argumentExpression).flags & ts.TypeFlags.NumberLike) !== 0
        )
      })
    )
      return null
    let sealed = false
    const result = this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      sealed = true
      const source = sourceValueSessionOf(this.checker, flow)
      const entries = source.closedParameterEntrySourcesOf(formal)
      if (!entries?.length || entries.some((entry) => readsStatedDynamicValue(this.parameters.statedTypeAt, entry))) return null
      const roots = source.parameterValuesOf(formal)
      if (roots?.length !== 1 || !ts.isCallExpression(roots[0]!)) return null
      return this.sizedArrayAllocationTypeAt(roots[0]!)
    })
    if (!sealed) this.sizedArrayFormals.delete(formal)
    else this.sizedArrayFormals.set(formal, result)
    return result
  }

  inferredArrayStorageTypeAt(node: ts.Node): StructuralTypeId | null {
    const initialized = this.initializedArrayBindingTypeAt(node)
    if (initialized !== null) {
      this.traceRecordArrayAt(node, `storage-initialized id=${initialized}`)
      return initialized
    }
    const element = inferredArrayElementAt(this.checker, this.collections, this.layoutTypeAt, node)
    if (element === null) {
      this.traceRecordArrayAt(node, 'storage-no-inferred-element')
      return null
    }
    const physical = this.projectedRecordArrayElementAt(node) ?? this.typeOf(element)
    const array = this.table.intern({ kind: 'array', element: physical, readonly: false, extension: [] })
    this.traceRecordArrayAt(node, `storage-inferred element=${physical} array=${array}`)
    if (ts.isArrayLiteralExpression(node)) return array
    const layout = this.layoutTypeAt(node)
    const absences = layout.isUnion() ? layout.types.filter((arm) => (arm.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0) : []
    return absences.length === 0
      ? array
      : this.table.intern({ kind: 'union', members: [array, ...absences.map((absence) => this.typeOf(absence))] })
  }

  private readonly freshReturnedArrayTypes = new WeakMap<ts.ArrayLiteralExpression, StructuralTypeId | null>()
  readonly freshReturnedArrayLayouts = new Set<StructuralTypeId>()

  freshReturnedArrayTypeAt(array: ts.ArrayLiteralExpression): StructuralTypeId | null {
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      (array.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      array.elements.length < 2 ||
      array.elements.some((item) => ts.isSpreadElement(item) || ts.isOmittedExpression(item))
    )
      return null
    let position: ts.Expression = array
    while (ts.isParenthesizedExpression(position.parent)) position = position.parent
    if (!ts.isReturnStatement(position.parent) || position.parent.expression !== position) return null
    const owner = ts.findAncestor(position, ts.isFunctionLike)
    if (
      !owner ||
      (!ts.isFunctionExpression(owner) && !ts.isFunctionDeclaration(owner)) ||
      owner.type ||
      owner.typeParameters ||
      owner.asteriskToken ||
      ts.getJSDocReturnType(owner) ||
      ts.getJSDocType(owner) ||
      owner.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    const raw = this.checker.getTypeAtLocation(array)
    const contextual = this.checker.getContextualType(array)
    if (
      !this.checker.isArrayType(raw) ||
      (contextual && contextual !== raw) ||
      (ts.isFunctionExpression(owner) && this.checker.getContextualType(owner))
    )
      return null
    // A populated slot can have a nullish checker floor. A private computed
    // result can also be erased by the checker while already carrying a
    // settled native layout at the array write.
    const needsNativeStorageProof = (item: ts.Expression, type: ts.Type): boolean => {
      if (
        (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 ||
        (ts.isPropertyAccessExpression(item) &&
          !ts.isPropertyAccessChain(item) &&
          (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0)
      )
        return true
      const read = unwrapErasedExpression(item)
      if (!ts.isIdentifier(read) || !isStrictContext(read, flow.buildIsStrict)) return false
      const binding = flow.targetOf(read)?.declaration
      if (
        !binding ||
        !ts.isVariableDeclaration(binding) ||
        !binding.initializer ||
        binding.type ||
        ts.getJSDocType(binding) ||
        ts.findAncestor(binding, ts.isFunctionLike) !== owner ||
        !functionLocalBindingWritesAreComplete(flow, binding)
      )
        return false
      const writes = flow.writesToDeclaration(binding).filter((write) => write.slot === 'whole' && write.site !== binding)
      const write = writes[0]
      if (writes.length !== 1 || write?.edge !== 'identifier-assignment' || !write.value) return false
      return (sequencedBindingValueOf(flow, read, binding) ?? dominatingBindingValueOf(flow, read, binding)) === write.value
    }
    if (!array.elements.some((item) => needsNativeStorageProof(item, this.checker.getTypeAtLocation(item)))) return null
    const previous = this.freshReturnedArrayTypes.get(array)
    if (previous !== undefined && (previous === null || this.table.reusable(previous))) return previous
    this.freshReturnedArrayTypes.set(array, null)
    let sealed = false
    const result = this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      sealed = true
      const completions = callableCompletionValuesOf(flow, owner)
      if (completions?.length !== 1 || completions[0] !== array) return null
      const session = sourceValueSessionOf(this.checker, flow)
      const initial = new Set<ts.Node>()
      const elements = new Set<StructuralTypeId>()
      const insert = (id: StructuralTypeId): boolean => {
        if (!this.table.reusable(id) || this.table.isOpen(id)) return false
        const shape = this.table.get(id).shape
        if (shape.kind === 'union') return shape.members.every(insert)
        if (shape.kind === 'primitive' && ['any', 'unknown', 'never', 'void'].includes(shape.primitive)) return false
        elements.add(shape.kind === 'literal' ? this.table.intern({ kind: 'primitive', primitive: shape.primitive }) : id)
        return true
      }
      let refined = false
      for (const item of array.elements) {
        const origins = session.valuesOf(item)
        if (!origins?.length) return null
        for (const origin of origins) initial.add(origin)
        const carrier = this.typeAt(item)
        const checked = this.checker.getTypeAtLocation(item)
        refined ||= needsNativeStorageProof(item, checked) && carrier !== this.typeOf(checked)
        if (!insert(carrier)) return null
      }
      if (!refined) return null
      const stored = session.arrayStoredValueOriginsOf(array)
      if (!stored?.length || stored.some((value) => !initial.has(value) && !ts.isVoidExpression(value))) return null
      if (stored.some(ts.isVoidExpression)) elements.add(this.typeOf(this.checker.getUndefinedType()))
      const members = [...elements]
      const element = members.length === 1 ? members[0]! : this.table.intern({ kind: 'union', members })
      return this.table.intern({ kind: 'array', element, readonly: false, extension: [] })
    })
    // A checker element union can retain a mutable field's initializer
    // while losing its actual values. An erased source slot already has a
    // lifetime carrier. Use that carrier for the allocation and signature
    // when the closed positional proof above did not apply.
    if (sealed && result === null) {
      const element = this.checker.getIndexTypeOfType(raw, ts.IndexKind.Number)
      if (element && element.isUnion() && element.types.some((arm) => (arm.flags & ts.TypeFlags.Null) !== 0)) {
        for (const item of array.elements) {
          if (!ts.isPropertyAccessExpression(item) || !ts.isIdentifier(item.expression)) continue
          const checked = this.checker.getTypeAtLocation(item)
          if ((checked.flags & (ts.TypeFlags.Null | ts.TypeFlags.Any)) === 0) continue
          const field = this.physicalOwnFieldCarrierAt(item)
          if (!field || field !== this.typeAt(item)) continue
          const shape = this.table.get(field).shape
          if (shape.kind !== 'primitive' || (shape.primitive !== 'any' && shape.primitive !== 'unknown')) continue
          const layout = this.table.intern({ kind: 'array', element: field, readonly: false, extension: [] })
          this.freshReturnedArrayTypes.set(array, layout)
          return layout
        }
      }
    }
    if (sealed) this.freshReturnedArrayTypes.set(array, result)
    else this.freshReturnedArrayTypes.delete(array)
    if (result !== null) this.freshReturnedArrayLayouts.add(result)
    return result
  }

  private freshReturnedArrayResultAt(node: ts.Node, active = new Set<ts.Node>()): StructuralTypeId | null {
    if ((!ts.isFunctionDeclaration(node) && !ts.isFunctionExpression(node)) || !node.body) return null
    const tail = node.body.statements.at(-1)
    if (!tail || !ts.isReturnStatement(tail) || !tail.expression) return null
    const returned = unwrapErasedExpression(tail.expression)
    if (ts.isArrayLiteralExpression(returned)) return this.freshReturnedArrayTypeAt(returned)
    const concat = this.literalArrayReturnAt(node)
    if (concat !== null) return concat
    if (
      !this.flow ||
      (node.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      node.type ||
      node.typeParameters ||
      node.asteriskToken ||
      ts.getJSDocReturnType(node) ||
      ts.getJSDocType(node) ||
      node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword) ||
      (ts.isFunctionExpression(node) && this.checker.getContextualType(node)) ||
      !ts.isCallExpression(returned) ||
      !ts.isIdentifier(returned.expression) ||
      returned.arguments.some(ts.isSpreadElement) ||
      active.has(node)
    )
      return null
    const completions = callableCompletionValuesOf(this.flow, node)
    if (completions?.length !== 1 || completions[0] !== returned) return null
    // A private tail relay returns this exact allocation. Reuse its array
    // layout rather than adapt its shared identity to a checker-only Array<any>.
    active.add(node)
    try {
      return this.directInferredCallResultAt(returned, (callee) => this.freshReturnedArrayResultAt(callee, active))
    } finally {
      active.delete(node)
    }
  }

  private readonly freshReturnedArrayPositions = new WeakMap<ts.BindingElement | ts.ElementAccessExpression, StructuralTypeId | null>()
  private readonly activeFreshReturnedArrayIndexes = new WeakSet<ts.ElementAccessExpression>()

  freshReturnedArrayIndexAt(read: ts.ElementAccessExpression, layout?: StructuralTypeId): StructuralTypeId | null {
    if (ts.isOptionalChain(read) || this.activeFreshReturnedArrayIndexes.has(read)) return null
    const receiver = unwrapErasedExpression(read.expression)
    const declaration = ts.isIdentifier(receiver) ? this.flow?.targetOf(receiver)?.declaration : undefined
    // An unrebound rest binding holds the array packed for this invocation.
    // It cannot observe an Array allocation returned by another callable.
    if (
      declaration &&
      ts.isParameter(declaration) &&
      declaration.dotDotDotToken &&
      this.flow?.writesToDeclaration(declaration).every((write) => write.slot !== 'whole' || write.edge === 'call-argument')
    )
      return null
    const key = unwrapErasedExpression(read.argumentExpression)
    if (!ts.isNumericLiteral(key) && !ts.isStringLiteralLike(key)) return null
    const index = Number(key.text)
    if (!Number.isInteger(index) || index < 0 || index >= 0xffffffff || (ts.isStringLiteralLike(key) && String(index) !== key.text))
      return null
    const known = this.freshReturnedArrayPositions.get(read)
    if (known !== undefined && (known === null || this.table.reusable(known))) return known
    this.activeFreshReturnedArrayIndexes.add(read)
    try {
      const source = layout ?? this.localUnionAt(read.expression) ?? this.typeAt(read.expression)
      return this.freshReturnedArrayLayouts.has(source) ? this.freshReturnedArrayPositionAt(read, read.expression, index, source) : null
    } finally {
      this.activeFreshReturnedArrayIndexes.delete(read)
    }
  }

  freshReturnedArrayIndexBindingAt(node: ts.Node): StructuralTypeId | null {
    const declaration = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? this.flow?.targetOf(node)?.declaration : undefined
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !declaration.initializer ||
      !ts.isElementAccessExpression(declaration.initializer) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.Const) === 0
    )
      return null
    return this.freshReturnedArrayIndexAt(declaration.initializer)
  }

  readonly freshReturnedArrayBindingAt = (node: ts.Node): StructuralTypeId | null => {
    const flow = this.flow
    if (!flow || !this.sourceProof) return null
    const element = ts.isBindingElement(node) ? node : ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : undefined
    if (
      !element ||
      !ts.isBindingElement(element) ||
      element.dotDotDotToken ||
      element.initializer ||
      !ts.isIdentifier(element.name) ||
      !ts.isArrayBindingPattern(element.parent)
    )
      return null
    const declaration = element.parent.parent
    if (
      ts.isVariableDeclaration(declaration) &&
      !declaration.initializer &&
      !declaration.type &&
      ts.isVariableDeclarationList(declaration.parent) &&
      declaration.parent.flags & ts.NodeFlags.Const &&
      ts.isForOfStatement(declaration.parent.parent) &&
      element.parent.elements.indexOf(element) === 1
    ) {
      const plan = this.literalEntriesAt(declaration.parent.parent.expression)
      const storage = plan && this.table.get(plan.storage).shape
      if (storage?.kind === 'array') return storage.element
    }
    // A fresh callback literal stored in an explicitly typed array is read
    // with the array's contextual receiver frame. No intervening evaluation
    // can empty the slot before this simple binding pattern reads it.
    if (
      ts.isVariableDeclaration(declaration) &&
      declaration.type &&
      ts.isArrayTypeNode(declaration.type) &&
      ts.isVariableDeclarationList(declaration.parent) &&
      (declaration.parent.flags & ts.NodeFlags.Const) !== 0 &&
      declaration.initializer &&
      ts.isArrayLiteralExpression(declaration.initializer) &&
      element.parent.elements.every(
        (item) => ts.isBindingElement(item) && !item.initializer && !item.dotDotDotToken && ts.isIdentifier(item.name)
      ) &&
      declaration.initializer.elements.length >= element.parent.elements.length &&
      declaration.initializer.elements.every((item) => {
        const source = unwrapErasedExpression(item)
        return ts.isArrowFunction(source) || ts.isFunctionExpression(source)
      })
    ) {
      const signature = this.checker.getTypeFromTypeNode(declaration.type.elementType).getCallSignatures()
      if (signature.length !== 1 || !signature[0]!.thisParameter) return null
      const array = this.table.get(this.typeAt(declaration.type)).shape
      if (array.kind !== 'array') return null
      return this.sourceProof(() => {
        const ledger = deferredIntrinsicProtocolLedgerOf(flow)
        if (
          !ledger?.sealedQueryAcceptance() ||
          !ledger.requirePrototypeKeys('Array', { names: ['@@iterator', 'next'], arrayIndices: true }, element)
        )
          return null
        return array.element
      })
    }
    if (
      !ts.isVariableDeclaration(declaration) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.Const) === 0 ||
      !declaration.initializer ||
      !ts.isCallExpression(declaration.initializer) ||
      ts.isCallChain(declaration.initializer)
    )
      return null
    const initializer = declaration.initializer
    const layout = this.typeAt(initializer)
    const carried = this.erasedArrayPatternCallResultAt(initializer)
    if (carried !== null && (this.checker.getTypeAtLocation(element).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
      const undefinedType = this.typeOf(this.checker.getUndefinedType())
      return this.table.intern({ kind: 'union', members: [carried.element, undefinedType] })
    }
    if (!this.freshReturnedArrayLayouts.has(layout)) return null
    return this.freshReturnedArrayPositionAt(element, initializer, element.parent.elements.indexOf(element), layout)
  }

  private freshReturnedArrayPositionAt(
    site: ts.BindingElement | ts.ElementAccessExpression,
    receiver: ts.Expression,
    index: number,
    layout: StructuralTypeId
  ): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof) return null
    const previous = this.freshReturnedArrayPositions.get(site)
    if (previous !== undefined && (previous === null || this.table.reusable(previous))) return previous
    this.freshReturnedArrayPositions.set(site, null)
    let sealed = false
    const result = this.sourceProof(() => {
      const ledger = deferredIntrinsicProtocolLedgerOf(flow)
      if (!ledger?.sealedQueryAcceptance()) return null
      sealed = true
      const session = sourceValueSessionOf(this.checker, flow)
      const destructuring = ts.isBindingElement(site)
      if (destructuring) {
        if (!ledger.requirePrototypeKeys('Array', { names: ['@@iterator', 'next'], arrayIndices: true }, site)) return null
        const iterator = session.memberValuesOf(receiver, '@@iterator')
        if (!iterator || iterator.some((value) => !ts.isVoidExpression(value))) return null
      } else {
        const keys = { names: [String(index)] }
        if (!ledger.requirePrototypeKeys('Array', keys, site) || !ledger.requirePrototypeKeys('Object', keys, site)) return null
      }
      const roots = session.valuesOf(receiver)
      if (!roots?.length) return null
      const stored = session.memberValuesOf(receiver, String(index))
      if (!stored?.length) return null
      const origins = new Set<ts.Node>()
      const members = new Set<StructuralTypeId>()
      for (const root of roots) {
        if (!ts.isArrayLiteralExpression(root) || this.freshReturnedArrayTypeAt(root) !== layout) return null
        const item = root.elements[index]
        if (!item || ts.isSpreadElement(item) || ts.isOmittedExpression(item)) return null
        if (!destructuring && !session.originalArrayElementsAreUnchanged(root)) return null
        const inputs = session.valuesOf(item)
        if (!inputs?.length) return null
        for (const input of inputs) origins.add(input)
        members.add(this.typeAt(item))
      }
      if (stored.some((origin) => !origins.has(origin) && !ts.isVoidExpression(origin))) return null
      if (stored.some(ts.isVoidExpression)) members.add(this.typeOf(this.checker.getUndefinedType()))
      return members.size === 1 ? [...members][0]! : this.table.intern({ kind: 'union', members: [...members] })
    })
    if (sealed) this.freshReturnedArrayPositions.set(site, result)
    else this.freshReturnedArrayPositions.delete(site)
    return result
  }

  returnedEmptyArrayTypeAt(array: ts.ArrayLiteralExpression): StructuralTypeId | null {
    if (array.elements.length !== 0 || (array.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    let position: ts.Expression = array
    while (ts.isParenthesizedExpression(position.parent)) position = position.parent
    if (!ts.isReturnStatement(position.parent) || position.parent.expression !== position) return null
    const owner = ts.findAncestor(position.parent, ts.isFunctionLike)
    if (
      !owner ||
      !ts.isFunctionDeclaration(owner) ||
      owner.asteriskToken ||
      owner.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    // This array escapes only through the function's normal return channel.
    // Allocate it in that channel's one array layout instead of converting
    // an already allocated Array<any> after evaluating the literal.
    const signature = this.checker.getSignatureFromDeclaration(owner)
    if (!signature) return null
    const result = this.signatureOf(signature).result
    if (this.table.isOpen(result)) return null
    const shape = this.table.get(result).shape
    if (shape.kind === 'array') return result
    if (shape.kind !== 'union' || shape.members.some((member) => this.table.isOpen(member))) return null
    const present = shape.members.filter((member) => {
      const arm = this.table.get(member).shape
      return arm.kind !== 'primitive' || (arm.primitive !== 'null' && arm.primitive !== 'undefined')
    })
    return present.length === 1 && this.table.get(present[0]!).shape.kind === 'array' ? present[0]! : null
  }

  private savedInitializedArrayBindingTypeAt(node: ts.Node, binding: ts.VariableDeclaration): StructuralTypeId | null {
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      binding.type ||
      ts.getJSDocType(binding) ||
      !ts.isIdentifier(binding.name) ||
      (binding.flags & ts.NodeFlags.JavaScriptFile) === 0
    )
      return null
    const saved = binding.initializer && unwrapErasedExpression(binding.initializer)
    const statement = binding.parent.parent
    if (!saved || !ts.isIdentifier(saved) || !ts.isVariableStatement(statement) || statement.declarationList.declarations.length !== 1)
      return null
    const block = statement.parent
    if (!ts.isBlock(block) || block.statements.length !== 3 || block.statements[0] !== statement) return null
    const owner = block.parent
    if (
      !ts.isFunctionDeclaration(owner) ||
      owner.body !== block ||
      owner.asteriskToken ||
      owner.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    const cell = flow.targetOf(saved)?.declaration
    if (
      !cell ||
      !ts.isVariableDeclaration(cell) ||
      cell.type ||
      ts.getJSDocType(cell) ||
      cell.initializer?.kind !== ts.SyntaxKind.NullKeyword ||
      !ts.isVariableStatement(cell.parent.parent) ||
      !ts.isSourceFile(cell.parent.parent.parent)
    )
      return null
    const resetStatement = block.statements[1]!
    const tail = block.statements[2]!
    if (!ts.isExpressionStatement(resetStatement) || !ts.isReturnStatement(tail) || !tail.expression) return null
    const reset = unwrapErasedExpression(resetStatement.expression)
    const returned = unwrapErasedExpression(tail.expression)
    if (
      !ts.isBinaryExpression(reset) ||
      reset.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      reset.right.kind !== ts.SyntaxKind.NullKeyword ||
      !ts.isIdentifier(reset.left) ||
      flow.targetOf(reset.left)?.declaration !== cell ||
      !ts.isIdentifier(returned) ||
      flow.targetOf(returned)?.declaration !== binding ||
      (node !== binding && node !== binding.name && node !== returned) ||
      flow.writesToDeclaration(binding).some((write) => write.slot === 'whole' && write.value !== binding.initializer)
    )
      return null
    // The local snapshots the original allocation. A checker array type
    // cannot reconstruct that mutable storage or certify any of its writers.
    return this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      const session = sourceValueSessionOf(this.checker, flow)
      const origins = session.valuesOf(saved)
      if (!origins?.length) return null
      let array: StructuralTypeId | undefined
      const arms = new Set<StructuralTypeId>()
      for (const root of origins) {
        if (root.kind === ts.SyntaxKind.NullKeyword) arms.add(this.typeOf(this.checker.getNullType()))
        else if (ts.isVoidExpression(root)) arms.add(this.typeOf(this.checker.getUndefinedType()))
        else {
          if (
            !ts.isArrayLiteralExpression(root) ||
            this.collections.arrayElementAt(root) === null ||
            session.arrayStoredValueOriginsOf(root) === null
          )
            return null
          const layout = this.typeAt(root)
          if (this.table.isOpen(layout)) return null
          const shape = this.table.get(layout).shape
          if (shape.kind !== 'array' || shape.readonly || (array && layout !== array) || this.table.isOpen(shape.element)) return null
          const element = this.table.get(shape.element).shape
          if (
            element.kind === 'primitive' &&
            (element.primitive === 'any' || element.primitive === 'unknown' || element.primitive === 'never')
          )
            return null
          array = layout
          arms.add(layout)
        }
      }
      return array ? (arms.size === 1 ? array : this.table.intern({ kind: 'union', members: [...arms] })) : null
    })
  }

  readonly inferredArrayResultAt = (node: ts.Node): StructuralTypeId | null => {
    const cached = this.inferredArrayResults.get(node)
    if (cached !== undefined && (cached === null || this.table.reusable(cached))) return cached
    // A provisional empty entry also breaks recursion from a return's storage.
    this.inferredArrayResults.set(node, null)
    try {
      const result = inferredArrayResultTypeAt(
        this.checker,
        this.table,
        (value) => this.inferredArrayStorageTypeAt(value),
        (value) => this.initializedArrayBindingTypeAt(value),
        (type) => this.typeOf(type),
        this.parameters.typeAt(node),
        node
      )
      this.inferredArrayResults.set(node, result)
      return result
    } catch (error) {
      this.inferredArrayResults.delete(node)
      throw error
    }
  }
  private readonly inferredArrayResults = new WeakMap<ts.Node, StructuralTypeId | null>()

  private freshCopyCallableResultAt(node: ts.Node): StructuralTypeId | null {
    if (!this.flow || !ts.isFunctionDeclaration(node) || node.type || ts.getJSDocReturnType(node)) return null
    if ((node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0) {
      if (
        ts.getJSDocType(node) ||
        node.asteriskToken ||
        node.typeParameters ||
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
      )
        return null
      const last = node.body?.statements.at(-1)
      if (!last || !ts.isReturnStatement(last) || !last.expression || !ts.isCallExpression(last.expression)) return null
      const copied = denseArrayFromCopyAt(this.checker, last.expression)
      if (!copied) return null
      const returned = callableCompletionValuesOf(this.flow, node)
      return returned?.length === 1 && returned[0] === last.expression ? this.typeOf(copied) : null
    }
    const values = callableCompletionValuesOf(this.flow, node)
    if (!values?.length) return null
    const arms = new Set<StructuralTypeId>()
    for (const value of values) {
      if (!ts.isIdentifier(value)) return null
      const type = this.localUnions.freshCopyReadTypeAt(value)
      if (type === null) return null
      arms.add(type)
    }
    return arms.size === 1 ? [...arms][0]! : this.table.intern({ kind: 'union', members: [...arms] })
  }

  private readonly typeofCallableChoices = new WeakMap<
    ts.ConditionalExpression,
    {
      readonly call: ts.CallExpression
      readonly value: ts.Identifier
      readonly callable: StructuralTypeId
      readonly other: StructuralTypeId
      readonly result: StructuralTypeId
    } | null
  >()
  private readonly typeofCallableActionTypes = new Map<ts.ParameterDeclaration, StructuralTypeId>()
  private typeofCallableActionTypeAt(node: ts.Node): StructuralTypeId | null {
    if (!this.flow || (!ts.isParameter(node) && !ts.isIdentifier(node))) return null
    const parameter = ts.isParameter(node) ? node : this.flow.targetOf(node)?.declaration
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      parameter.type ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length > 0
    )
      return null
    const known = this.typeofCallableActionTypes.get(parameter)
    if (known && this.table.reusable(known)) return known
    const body = parameter.parent
    const statement = body.body?.statements.length === 1 ? body.body.statements[0] : undefined
    if (!statement || !ts.isReturnStatement(statement) || !statement.expression) return null
    const expression = unwrapErasedExpression(statement.expression)
    if (!ts.isConditionalExpression(expression)) return null
    this.typeofCallableChoiceOf(expression)
    return this.typeofCallableActionTypes.get(parameter) ?? null
  }

  private readonly activeTypeofCallableChoices = new Set<ts.ConditionalExpression>()

  private typeofCallableChoiceOf(node: ts.ConditionalExpression) {
    const flow = this.flow
    if (!flow) return null
    const owner = ts.findAncestor(node, ts.isFunctionLike)
    if (
      !owner ||
      !ts.isFunctionDeclaration(owner) ||
      (owner.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      owner.type ||
      ts.getJSDocReturnType(owner) ||
      ts.getJSDocType(owner) ||
      owner.body?.statements.length !== 1 ||
      !ts.isReturnStatement(owner.body.statements[0]!) ||
      owner.body.statements[0]!.expression !== node
    )
      return null
    const test = unwrapErasedExpression(node.condition)
    if (!ts.isBinaryExpression(test)) return null
    const equal = test.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
    if (!equal && test.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return null
    const left = unwrapErasedExpression(test.left)
    const right = unwrapErasedExpression(test.right)
    const kind = ts.isTypeOfExpression(left) ? left : ts.isTypeOfExpression(right) ? right : null
    const name = kind === left ? right : left
    if (!kind || !ts.isStringLiteralLike(name) || name.text !== 'function') return null
    const observed = unwrapErasedExpression(kind.expression)
    const call = unwrapErasedExpression(equal ? node.whenTrue : node.whenFalse)
    const value = unwrapErasedExpression(equal ? node.whenFalse : node.whenTrue)
    if (
      !ts.isIdentifier(observed) ||
      !ts.isCallExpression(call) ||
      ts.isCallChain(call) ||
      !ts.isIdentifier(call.expression) ||
      !ts.isIdentifier(value) ||
      call.arguments.some(ts.isSpreadElement)
    )
      return null
    const binding = flow.targetOf(observed)?.declaration
    if (!binding || flow.targetOf(call.expression)?.declaration !== binding || flow.targetOf(value)?.declaration !== binding) return null
    const known = this.typeofCallableChoices.get(node)
    if (known && [known.callable, known.other, known.result].every((id) => this.table.reusable(id))) return known
    if (this.activeTypeofCallableChoices.has(node)) return null
    this.activeTypeofCallableChoices.add(node)
    try {
      const callable = new Set<StructuralTypeId>()
      const other = new Set<StructuralTypeId>()
      const results = new Set<StructuralTypeId>()
      const addResult = (id: StructuralTypeId): boolean => {
        if (!this.table.reusable(id) || this.table.isOpen(id)) return false
        const shape = this.table.get(id).shape
        if (shape.kind === 'union') return shape.members.every(addResult)
        if (shape.kind === 'primitive' && ['any', 'unknown', 'never'].includes(shape.primitive)) return false
        results.add(
          shape.kind === 'primitive' && shape.primitive === 'void' ? this.table.intern({ kind: 'primitive', primitive: 'undefined' }) : id
        )
        return true
      }
      const split = (id: StructuralTypeId): boolean => {
        if (!this.table.reusable(id) || this.table.isOpen(id)) return false
        const shape = this.table.get(id).shape
        if (shape.kind === 'union') return shape.members.every(split)
        const signatures = structuralCallSignatures(this.table, id)
        if (signatures?.length) {
          callable.add(id)
          return signatures.every((signature) => addResult(signature.result))
        }
        // A constructor still answers "function", and an opaque shape can
        // contain either branch. Neither is evidence for the value arm.
        if (
          shape.kind !== 'literal' &&
          shape.kind !== 'primitive' &&
          shape.kind !== 'object' &&
          shape.kind !== 'object-anchor' &&
          shape.kind !== 'array'
        )
          return false
        if (!addResult(id)) return false
        other.add(id)
        return true
      }
      const current = this.typeAt(observed)
      const currentShape = this.table.get(current).shape
      let actionStorage: StructuralTypeId[] | null = null
      if (
        currentShape.kind === 'primitive' &&
        currentShape.primitive === 'any' &&
        ts.isParameter(binding) &&
        !binding.type &&
        !ts.getJSDocType(binding) &&
        ts.getJSDocParameterTags(binding).length === 0 &&
        this.sourceProof
      ) {
        actionStorage = this.sourceProof(() => {
          if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
          const actuals = sourceValueSessionOf(this.checker, flow).closedParameterEntrySourcesOf(binding)
          return actuals?.length && actuals.length <= 8 ? actuals.map((actual) => this.typeAt(actual)) : null
        })
      }
      if (!(actionStorage ?? [current]).every(split) || callable.size === 0 || other.size === 0) return null
      const join = (members: Set<StructuralTypeId>) =>
        members.size === 1 ? [...members][0]! : this.table.intern({ kind: 'union', members: [...members] })
      const answer = { call, value, callable: join(callable), other: join(other), result: join(results) }
      if (actionStorage && ts.isParameter(binding)) this.typeofCallableActionTypes.set(binding, join(new Set([...callable, ...other])))
      this.typeofCallableChoices.set(node, answer)
      return answer
    } finally {
      this.activeTypeofCallableChoices.delete(node)
    }
  }

  private typeofCallableChoiceTypeAt(node: ts.Node): StructuralTypeId | null {
    if (ts.isConditionalExpression(node)) return this.typeofCallableChoiceOf(node)?.result ?? null
    if (!ts.isIdentifier(node) && !ts.isCallExpression(node)) return null
    const branch = ts.isIdentifier(node) && ts.isCallExpression(node.parent) && node.parent.expression === node ? node.parent : node
    const parent = outermostErasureOf(branch).parent
    if (!ts.isConditionalExpression(parent)) return null
    const choice = this.typeofCallableChoiceOf(parent)
    if (!choice) return null
    if (choice.value === node) return choice.other
    if (choice.call === branch && branch !== node) return choice.callable
    if (choice.call !== node) return null
    const signatures = structuralCallSignatures(this.table, choice.callable)
    return signatures ? structuralCallCompletionResult(this.table, signatures) : null
  }

  private typeofCallableChoiceReturnAt(node: ts.Node): StructuralTypeId | null {
    if (
      !ts.isFunctionDeclaration(node) ||
      !node.body ||
      node.type ||
      node.asteriskToken ||
      node.typeParameters ||
      ts.getJSDocReturnType(node) ||
      ts.getJSDocType(node) ||
      node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    const statement = node.body.statements.length === 1 ? node.body.statements[0] : undefined
    if (!statement || !ts.isReturnStatement(statement) || !statement.expression) return null
    const value = unwrapErasedExpression(statement.expression)
    return ts.isConditionalExpression(value) ? (this.typeofCallableChoiceOf(value)?.result ?? null) : null
  }

  private readonly callableChoiceLoopStates = new WeakMap<ts.VariableDeclaration, StructuralTypeId | null>()
  private callableChoiceLoopStateAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || (!ts.isIdentifier(node) && !ts.isVariableDeclaration(node))) return null
    const declaration = ts.isVariableDeclaration(node) ? node : flow.targetOf(node)?.declaration
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      !declaration.initializer ||
      (declaration.flags & ts.NodeFlags.JavaScriptFile) === 0
    )
      return null
    const prior = this.callableChoiceLoopStates.get(declaration)
    if (prior !== undefined && (prior === null || this.table.reusable(prior))) return prior
    const owner = ts.findAncestor(declaration, ts.isFunctionLike)
    if (!owner) return null
    const sources = localBindingValuesOf(flow, declaration)
    if (sources?.length !== 2 || !sources.includes(declaration.initializer)) return null
    if (
      flow
        .referencesToDeclaration(declaration)
        .some(
          (read) =>
            ts.isIdentifier(read) && read !== declaration.name && !variableInitializationPrecedesRead(this.checker, flow, declaration, read)
        )
    )
      return null
    const step = sources.find((source) => source !== declaration.initializer)
    if (
      !step ||
      !ts.isCallExpression(step) ||
      !ts.isIdentifier(step.expression) ||
      !step.arguments.some((arg) => ts.isIdentifier(arg) && flow.targetOf(arg)?.declaration === declaration) ||
      ts.findAncestor(step, ts.isFunctionLike) !== owner
    )
      return null
    this.callableChoiceLoopStates.set(declaration, null)
    try {
      const completed = this.typeofCallableChoiceTargetAt(step)
      if (completed === null) return null
      const members = new Set<StructuralTypeId>()
      const collect = (id: StructuralTypeId): boolean => {
        if (!this.table.reusable(id) || this.table.isOpen(id)) return false
        const shape = this.table.get(id).shape
        if (shape.kind === 'union') return shape.members.every(collect)
        if (shape.kind === 'primitive' && ['any', 'unknown', 'never', 'void'].includes(shape.primitive)) return false
        members.add(shape.kind === 'literal' ? this.table.intern({ kind: 'primitive', primitive: shape.primitive }) : id)
        return true
      }
      if (!collect(this.typeAt(declaration.initializer)) || !collect(completed)) return null
      const type = members.size === 1 ? [...members][0]! : this.table.intern({ kind: 'union', members: [...members] })
      this.callableChoiceLoopStates.set(declaration, type)
      return type
    } finally {
      if (this.callableChoiceLoopStates.get(declaration) === null) this.callableChoiceLoopStates.delete(declaration)
    }
  }

  private callableChoiceLoopReturnAt(node: ts.Node): StructuralTypeId | null {
    if (
      !this.flow ||
      !ts.isFunctionDeclaration(node) ||
      !node.body ||
      node.type ||
      ts.getJSDocReturnType(node) ||
      ts.getJSDocType(node) ||
      node.asteriskToken ||
      node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    const completed = callableCompletionValuesOf(this.flow, node)
    return completed?.length === 1 && ts.isIdentifier(completed[0]!) ? this.callableChoiceLoopStateAt(completed[0]!) : null
  }

  private readonly callableChoiceStateFormals = new Map<ts.ParameterDeclaration, StructuralTypeId | null>()
  private callableChoiceStateFormalAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof || (!ts.isParameter(node) && !ts.isIdentifier(node))) return null
    const parameter = ts.isParameter(node) ? node : flow.targetOf(node)?.declaration
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      parameter.type ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length > 0
    )
      return null
    const known = this.callableChoiceStateFormals.get(parameter)
    if (known !== undefined && (known === null || this.table.reusable(known))) return known
    const statement = parameter.parent.body?.statements.length === 1 ? parameter.parent.body.statements[0] : undefined
    if (!statement || !ts.isReturnStatement(statement) || !statement.expression) return null
    const choice = unwrapErasedExpression(statement.expression)
    if (!ts.isConditionalExpression(choice)) return null
    const result = this.typeofCallableChoiceOf(choice)
    if (!result || !result.call.arguments.some((arg) => ts.isIdentifier(arg) && flow.targetOf(arg)?.declaration === parameter)) return null
    this.callableChoiceStateFormals.set(parameter, null)
    const type = this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      const actuals = sourceValueSessionOf(this.checker, flow).closedParameterEntrySourcesOf(parameter)
      if (!actuals?.length || actuals.length > 8) return null
      const types = actuals.map((actual) => this.callableChoiceLoopStateAt(actual))
      return types[0] !== null && types.every((arm) => arm === types[0]) ? types[0]! : null
    })
    if (type !== null) this.callableChoiceStateFormals.set(parameter, type)
    else this.callableChoiceStateFormals.delete(parameter)
    return type
  }

  readonly moduleDataCellForReceiver = (receiver: ts.Expression): ts.VariableDeclaration | null => {
    if (!this.flow) return null
    const expression = unwrapErasedExpression(receiver)
    const binding = ts.isIdentifier(expression) ? this.flow.targetOf(expression)?.declaration : undefined
    if (binding && ts.isParameter(binding)) {
      if (this.lateReturnedRecordParameterTypeAt(binding) === null) return null
      return this.returnedRecordParameterCells.get(binding) ?? null
    }
    if (binding && ts.isVariableDeclaration(binding)) {
      const storage = this.moduleDataCellStorage.get(binding)
      if (storage && this.table.reusable(storage)) return binding
      if (
        !binding.initializer ||
        binding.type ||
        ts.getJSDocType(binding) ||
        !ts.isIdentifier(expression) ||
        !variableInitializationPrecedesRead(this.checker, this.flow, binding, expression) ||
        this.flow.writesToDeclaration(binding).some((write) => write.slot === 'whole' && write.value !== binding.initializer)
      )
        return null
      return this.moduleDataCellForReturnedCall(unwrapErasedExpression(binding.initializer))
    }
    return this.moduleDataCellForReturnedCall(expression)
  }

  private moduleDataCellForReturnedCall(call: ts.Expression): ts.VariableDeclaration | null {
    if (!this.flow || !ts.isCallExpression(call) || ts.isCallChain(call) || !ts.isIdentifier(call.expression)) return null
    const target = this.checker.getResolvedSignature(call)?.getDeclaration()
    const result = target && this.closedRecordCallResultAt(call)
    if (!target || !result) return null
    const read = this.moduleDataCellReturnRead(target)
    const declaration = read && this.moduleDataCellStorageAt(read) === result ? this.flow.targetOf(read)?.declaration : null
    return declaration && ts.isVariableDeclaration(declaration) ? declaration : null
  }

  private moduleDataCellReturnRead(node: ts.Node): ts.Identifier | null {
    const flow = this.flow
    if (
      !ts.isFunctionDeclaration(node) ||
      !node.body ||
      !flow ||
      node.type ||
      ts.getJSDocReturnType(node) ||
      ts.getJSDocType(node) ||
      node.asteriskToken ||
      node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    const tail = node.body.statements.at(-1)
    if (!tail || !ts.isReturnStatement(tail) || !tail.expression) return null
    const read = unwrapErasedExpression(tail.expression)
    if (!ts.isIdentifier(read)) return null
    const binding = flow.targetOf(read)?.declaration
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      binding.initializer?.kind !== ts.SyntaxKind.NullKeyword ||
      !ts.isVariableStatement(binding.parent.parent) ||
      !ts.isSourceFile(binding.parent.parent.parent)
    )
      return null
    const sharesStorage = (part: ts.Node): boolean => {
      if (ts.isFunctionLike(part)) return true
      if (ts.isReturnStatement(part)) {
        const expression = part.expression && unwrapErasedExpression(part.expression)
        return !!expression && ts.isIdentifier(expression) && flow.targetOf(expression)?.declaration === binding
      }
      return ts.forEachChild(part, (child) => (sharesStorage(child) ? undefined : false)) !== false
    }
    return sharesStorage(node.body) ? read : null
  }

  // The checker does not execute nested function writes in its control
  // flow. An uninitialized local it reports as undefined at return can
  // still contain any of those writes. Keep the absent arm even if the
  // nested call appears unconditional: a callback may never run.
  capturedPrimitiveCellAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || (node.flags & ts.NodeFlags.JavaScriptFile) !== 0) return null
    const binding = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : undefined
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      binding.type ||
      binding.initializer ||
      !ts.isIdentifier(binding.name) ||
      !ts.isVariableDeclarationList(binding.parent) ||
      !(binding.parent.flags & ts.NodeFlags.Let) ||
      !ts.isVariableStatement(binding.parent.parent) ||
      ts.getJSDocType(binding) ||
      !functionLocalBindingWritesAreComplete(flow, binding)
    )
      return null
    const owner = ts.findAncestor(binding, ts.isFunctionLike)
    if (
      !owner ||
      !ts.isFunctionDeclaration(owner) ||
      !owner.body ||
      owner.type ||
      owner.asteriskToken ||
      owner.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ||
      ts.getJSDocReturnType(owner)
    )
      return null
    const tail = owner.body.statements.at(-1)
    if (
      !tail ||
      !ts.isReturnStatement(tail) ||
      !tail.expression ||
      !ts.isIdentifier(tail.expression) ||
      flow.targetOf(tail.expression)?.declaration !== binding ||
      !(this.checker.getTypeAtLocation(tail.expression).flags & ts.TypeFlags.Undefined)
    )
      return null
    const writes = flow.writesToDeclaration(binding)
    if (
      !writes.length ||
      !writes.every(
        (w) =>
          w.edge === 'identifier-assignment' &&
          w.slot === 'whole' &&
          w.value &&
          ts.findAncestor(w.site, ts.isFunctionLike) !== owner &&
          (ts.isStringLiteral(w.value) ||
            ts.isNumericLiteral(w.value) ||
            w.value.kind === ts.SyntaxKind.TrueKeyword ||
            w.value.kind === ts.SyntaxKind.FalseKeyword)
      )
    )
      return null
    const values = callableCompletionValuesOf(flow, owner)
    if (values?.length !== 1 || values[0] !== tail.expression) return null
    const arms = new Set(writes.map((w) => this.typeOf(this.checker.getBaseTypeOfLiteralType(this.checker.getTypeAtLocation(w.value!)))))
    arms.add(this.typeOf(this.checker.getUndefinedType()))
    return this.table.intern({ kind: 'union', members: [...arms] })
  }

  private capturedPrimitiveReturnAt(node: ts.Node): StructuralTypeId | null {
    if (!ts.isFunctionDeclaration(node) || !node.body) return null
    const tail = node.body.statements.at(-1)
    if (!tail || !ts.isReturnStatement(tail) || !tail.expression || !ts.isIdentifier(tail.expression)) return null
    const binding = this.flow?.targetOf(tail.expression)?.declaration
    return binding &&
      ts.isVariableDeclaration(binding) &&
      !binding.initializer &&
      !binding.type &&
      ts.findAncestor(binding, ts.isFunctionLike) === node
      ? this.capturedPrimitiveCellAt(binding)
      : null
  }

  capturedRecordReturnReadAt(read: ts.Identifier): StructuralTypeId | null {
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      (read.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      !ts.isReturnStatement(outermostErasureOf(read).parent)
    )
      return null
    const binding = flow.targetOf(read)?.declaration
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      binding.type ||
      ts.getJSDocType(binding) ||
      binding.initializer?.kind !== ts.SyntaxKind.NullKeyword
    )
      return null
    const initializer = this.sourceProof(() =>
      deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()
        ? (sourceValueSessionOf(this.checker, flow).capturedReadAliasOf(read)?.initializer ?? null)
        : null
    )
    // Both branches may have installed the same local allocation immediately
    // before this Get. Use the same alias that the binding producer cites.
    if (initializer && ts.isObjectLiteralExpression(initializer)) {
      const layout = this.typeAt(initializer)
      if (this.table.reusable(layout)) {
        const shape = this.table.get(layout).shape
        if (shape.kind === 'object' || shape.kind === 'object-anchor') return layout
      }
    }
    return null
  }

  private moduleDataCellReturnAt(node: ts.Node): StructuralTypeId | null {
    const primitive = this.capturedPrimitiveReturnAt(node)
    if (primitive !== null) return primitive
    const read = this.moduleDataCellReturnRead(node)
    if (read === null) return null
    const flow = this.flow
    const completion = flow && ts.isFunctionDeclaration(node) ? callableCompletionSummaryOf(flow, node) : null
    if (
      completion?.execution === 'sync' &&
      !completion.mayCompleteUndefined &&
      completion.values.length === 1 &&
      unwrapErasedExpression(completion.values[0]!) === read
    ) {
      const local = this.capturedRecordReturnReadAt(read)
      if (local !== null) return local
    }
    return this.moduleDataCellStorageAt(read)
  }

  private readonly privateRecordFactoryResults = new WeakMap<ts.FunctionDeclaration, StructuralTypeId | null>()

  private privateRecordFactoryResultAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof || !ts.isFunctionDeclaration(node)) return null
    const known = this.privateRecordFactoryResults.get(node)
    if (known !== undefined && (known === null || this.table.reusable(known))) return known
    const state = returnedRecordBindingOf(flow, node)
    if (!state) return null
    const signature = this.checker.getSignatureFromDeclaration(node)
    if (!signature || (this.checker.getReturnTypeOfSignature(signature).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0)
      return null
    this.privateRecordFactoryResults.set(node, null)
    let sealed = false
    const result = this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      sealed = true
      const source = sourceValueSessionOf(this.checker, flow)
      const carriers = this.originalRecordPayloadShape(recurrentRecordFactoryResultsOf(source, node, state))
      return carriers ? (carriers.length === 1 ? carriers[0]! : this.table.intern({ kind: 'union', members: carriers })) : null
    })
    if (sealed) this.privateRecordFactoryResults.set(node, result)
    else this.privateRecordFactoryResults.delete(node)
    return result
  }

  private completeCallableSumReturnAt(node: ts.Node): StructuralTypeId | null {
    if (!ts.isFunctionDeclaration(node) && !ts.isFunctionExpression(node) && !ts.isArrowFunction(node)) return null
    if (
      !node.body ||
      node.type ||
      ts.getJSDocReturnType(node) ||
      ts.getJSDocType(node) ||
      node.asteriskToken ||
      node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    const expression = ts.isBlock(node.body)
      ? node.body.statements.length === 1 && ts.isReturnStatement(node.body.statements[0]!)
        ? node.body.statements[0]!.expression
        : undefined
      : node.body
    if (!expression) return null
    const call = unwrapErasedExpression(expression)
    if (!ts.isCallExpression(call) || ts.isCallChain(call) || !ts.isPropertyAccessExpression(call.expression)) return null
    if (call.expression.name.text === 'call' || call.expression.name.text === 'apply') return null
    if ((this.checker.getTypeAtLocation(call).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return null
    if (this.completeCallableSumReturns.has(node)) return null
    this.completeCallableSumReturns.add(node)
    try {
      const signatures = structuralCallSignatures(this.table, this.typeAt(call.expression))
      return signatures && signatures.length > 1 ? structuralCallCompletionResult(this.table, signatures) : null
    } finally {
      this.completeCallableSumReturns.delete(node)
    }
  }
  private readonly completeCallableSumReturns = new Set<ts.Node>()

  // An inferred function returning the intrinsic descriptor directly has
  // the same concrete data/accessor layout as its sole completion. Widening
  // to the library PropertyDescriptor here loses that shape at the return.
  private readonly computingDescriptorResults = new WeakSet<ts.FunctionDeclaration>()
  private inferredDescriptorResultAt(node: ts.Node): StructuralTypeId | null {
    if (
      !this.flow ||
      !ts.isFunctionDeclaration(node) ||
      !node.body ||
      node.type ||
      node.typeParameters?.length ||
      ts.getJSDocReturnType(node) ||
      ts.getJSDocType(node) ||
      this.computingDescriptorResults.has(node)
    )
      return null
    const last = node.body.statements.at(-1)
    if (!last || !ts.isReturnStatement(last) || !last.expression || !ts.isCallExpression(last.expression)) return null
    const call = last.expression
    if (ts.isCallChain(call)) return null
    const direct =
      ts.isPropertyAccessExpression(call.expression) &&
      (call.expression.name.text === 'getOwnPropertyDescriptor' || call.expression.name.text === 'getOwnPropertyDescriptors')
    // The library spelling only bounds the search through forwarding calls.
    // Authorization still comes from the original authenticated intrinsic,
    // with an exact function declaration and one completion at every hop.
    if (!direct && this.checker.getNonNullableType(this.checker.getTypeAtLocation(call)).getSymbol()?.name !== 'PropertyDescriptor')
      return null
    const values = callableCompletionValuesOf(this.flow, node)
    if (values?.length !== 1 || values[0] !== call) return null
    this.computingDescriptorResults.add(node)
    try {
      const forwarded = (declaration: ts.FunctionDeclaration) => this.inferredDescriptorResultAt(declaration)
      return (
        this.objectDescriptorReturnTypeAt(call) ??
        this.directInferredCallResultAt(call, forwarded) ??
        this.namespaceCallResultAt(call, forwarded)
      )
    } finally {
      this.computingDescriptorResults.delete(node)
    }
  }

  private nativeStringCallableResultAt(node: ts.Node): StructuralTypeId | null {
    if (
      !this.flow ||
      !this.nativeSourceLayoutTypeAt ||
      !ts.isFunctionDeclaration(node) ||
      node.type ||
      ts.getJSDocReturnType(node) ||
      (node.flags & ts.NodeFlags.JavaScriptFile) === 0
    )
      return null
    const values = callableCompletionValuesOf(this.flow, node)
    if (!values) return null
    let hasNativeCall = false
    for (const value of values) {
      let candidate = value
      if (ts.isBinaryExpression(candidate) && candidate.operatorToken.kind === ts.SyntaxKind.EqualsToken)
        candidate = unwrapErasedExpression(candidate.right)
      if (ts.isCallExpression(candidate)) {
        const type = this.nativeSourceLayoutTypeAt(candidate)
        if (!type || (type.flags & ts.TypeFlags.StringLike) === 0) return null
        hasNativeCall = true
        continue
      }
      if (ts.isStringLiteralLike(candidate)) continue
      if (!ts.isIdentifier(candidate)) return null
      const read = outermostErasureOf(candidate)
      const exit = read.parent
      const branch = exit.parent
      if (!ts.isReturnStatement(exit) || !ts.isIfStatement(branch) || branch.thenStatement !== exit) return null
      const selector = unwrapErasedExpression(branch.expression)
      const binding = this.flow.targetOf(candidate)?.declaration
      if (!binding || !ts.isIdentifier(selector) || this.flow.targetOf(selector)?.declaration !== binding) return null
      const type = this.nativeSourceLayoutTypeAt(candidate)
      if (!type || (this.checker.getNonNullableType(type).flags & ts.TypeFlags.StringLike) === 0) return null
    }
    return hasNativeCall ? this.table.intern({ kind: 'primitive', primitive: 'string' }) : null
  }

  inferredCallStorageValueAt(node: ts.Node): StructuralTypeId | null {
    const callResultOf = (call: ts.Node) =>
      this.literalMapAt(call)?.result ??
      this.closedRecordCallResultAt(call) ??
      this.inferredArrayCallResultAt(call) ??
      this.freshCopyCallResultAt(call) ??
      this.nativeStringCallResultAt(call) ??
      this.typeofCallableChoiceCallResultAt(call)
    if (ts.isIdentifier(node) || ts.isVariableDeclaration(node)) {
      const declaration = ts.isVariableDeclaration(node) ? node : this.checker.getSymbolAtLocation(node)?.valueDeclaration
      if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.type || ts.getJSDocType(declaration)) return null
      const initializer = declaration.initializer
      if (!initializer || !ts.isCallExpression(initializer) || !this.flow) return null
      const result = callResultOf(initializer)
      if (result === null) return null
      const assignments = localBindingValuesOf(this.flow, declaration)
      if (assignments?.length !== 1 || assignments[0] !== initializer) return null
      if (
        ts.isIdentifier(node) &&
        node !== declaration.name &&
        !variableInitializationPrecedesRead(this.checker, this.flow, declaration, node)
      )
        return null
      return result
    }
    return callResultOf(node)
  }

  private directInferredCallResultAt<T>(call: ts.Node, resultOf: (declaration: ts.FunctionDeclaration) => T | null): T | null {
    if (!this.flow || !ts.isCallExpression(call) || ts.isCallChain(call) || !ts.isIdentifier(call.expression)) return null
    const callee = this.checker.getSymbolAtLocation(call.expression)
    const declaration = callee?.valueDeclaration
    if (!callee || declaration === undefined || !ts.isFunctionDeclaration(declaration)) return null
    const result = resultOf(declaration)
    if (result === null) return null
    if (this.flow.writesToSymbol(callee).some((write) => write.slot === 'whole')) return null
    const resolved = this.checker.getResolvedSignature(call)?.getDeclaration()
    return declaration === resolved ? result : null
  }
  private readonly freshMemberArrayCalls = new WeakSet<ts.CallExpression>()
  private freshMemberArrayCallResultAt(call: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      !ts.isCallExpression(call) ||
      ts.isCallChain(call) ||
      !ts.isPropertyAccessExpression(call.expression) ||
      call.typeArguments?.length ||
      (call.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      this.freshMemberArrayCalls.has(call)
    )
      return null
    const raw = this.checker.getTypeAtLocation(call)
    const [element] = this.checker.isArrayType(raw) ? this.checker.getTypeArguments(raw as ts.TypeReference) : []
    if (!element) return null
    const erasedElement = (element.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0
    const contextual = this.checker.getContextualType(call)
    if (!erasedElement && contextual && contextual !== raw) return null
    this.freshMemberArrayCalls.add(call)
    try {
      return this.sourceProof(() => {
        if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
        // A closed checker element can also be stale: it describes the
        // pre-assignment local rather than the value stored at return. Only
        // open the member dispatch proof if its checker declaration already
        // shows a settled fresh allocation with a different layout.
        if (!erasedElement) {
          const declaration = this.checker.getResolvedSignature(call)?.getDeclaration()
          if (!declaration || this.freshReturnedArrayResultAt(declaration) === null) return null
        }
        const targets = sourceValueSessionOf(this.checker, flow).valuesOf(call.expression)
        if (!targets?.length) return null
        const layouts = new Set<StructuralTypeId>()
        for (const target of targets) {
          const layout = this.freshReturnedArrayResultAt(target)
          if (layout === null) return null
          layouts.add(layout)
        }
        // Every possible own callable yields a proven fresh array. Keep its
        // original layout and identity through the selected invocation.
        return layouts.size === 1 ? [...layouts][0]! : this.table.intern({ kind: 'union', members: [...layouts] })
      })
    } finally {
      this.freshMemberArrayCalls.delete(call)
    }
  }

  readonly inferredArrayCallResultAt = (call: ts.Node): StructuralTypeId | null =>
    this.literalMapAt(call)?.storage ??
    this.literalConcatAt(call)?.storage ??
    this.literalEntriesAt(call)?.signature.result ??
    this.namespaceCallResultAt(call, (declaration) => this.literalArrayReturnAt(declaration)) ??
    this.directInferredCallResultAt(
      call,
      (declaration) => this.freshReturnedArrayResultAt(declaration) ?? this.inferredArrayResultAt(declaration)
    ) ??
    this.freshMemberArrayCallResultAt(call)
  private typeofCallableChoiceTargetAt(node: ts.Node): StructuralTypeId | null {
    const direct = this.directInferredCallResultAt(node, (declaration) => this.typeofCallableChoiceReturnAt(declaration))
    if (direct !== null) return direct
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      !ts.isCallExpression(node) ||
      ts.isCallChain(node) ||
      !ts.isIdentifier(node.expression) ||
      node.arguments.some(ts.isSpreadElement)
    )
      return null
    const callee = node.expression
    const binding = flow.targetOf(callee)?.declaration
    if (!binding || !ts.isParameter(binding) || binding.type || ts.getJSDocType(binding)) return null
    return this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      const targets = sourceValueSessionOf(this.checker, flow).valuesOf(callee)
      return targets?.length === 1 && ts.isFunctionDeclaration(targets[0]!) ? this.typeofCallableChoiceReturnAt(targets[0]!) : null
    })
  }
  readonly typeofCallableChoiceCallResultAt = (call: ts.Node): StructuralTypeId | null =>
    this.typeofCallableChoiceTargetAt(call) ??
    this.directInferredCallResultAt(call, (declaration) => this.callableChoiceLoopReturnAt(declaration))
  readonly freshCopyCallResultAt = (call: ts.Node): StructuralTypeId | null =>
    this.directInferredCallResultAt(call, (declaration) => this.freshCopyCallableResultAt(declaration))
  readonly closedRecordCallResultAt = (call: ts.Node): StructuralTypeId | null =>
    this.boundRecordInvocationResultAt(call) ??
    this.namespaceCallResultAt(
      call,
      (declaration) => this.capturedPrimitiveReturnAt(declaration) ?? this.inferredDescriptorResultAt(declaration)
    ) ??
    this.directInferredCallResultAt(
      call,
      (declaration) =>
        this.moduleDataCellReturnAt(declaration) ??
        this.privateRecordFactoryResultAt(declaration) ??
        this.inferredDescriptorResultAt(declaration)
    )
  readonly nativeStringCallResultAt = (call: ts.Node): StructuralTypeId | null =>
    this.directInferredCallResultAt(call, (declaration) => this.nativeStringCallableResultAt(declaration))

  unstatedNeverArrayStorage(node: ts.Node): StructuralTypeId {
    const anyArray = this.table.intern({
      kind: 'array',
      element: this.table.intern({ kind: 'primitive', primitive: 'any' }),
      readonly: false,
      extension: []
    })
    const raw = this.layoutTypeAt(node)
    if (!this.checker.isArrayType(raw)) {
      const members: StructuralTypeId[] = [anyArray]
      if ((raw.flags & ts.TypeFlags.Null) !== 0 || (raw.isUnion() && raw.types.some((t) => (t.flags & ts.TypeFlags.Null) !== 0)))
        members.push(this.table.intern({ kind: 'primitive', primitive: 'null' }))
      if ((raw.flags & ts.TypeFlags.Undefined) !== 0 || (raw.isUnion() && raw.types.some((t) => (t.flags & ts.TypeFlags.Undefined) !== 0)))
        members.push(this.table.intern({ kind: 'primitive', primitive: 'undefined' }))
      if (members.length > 1) return this.table.intern({ kind: 'union', members })
    }
    return anyArray
  }

  // The signature and body of a refused component must agree on its element.
  refusedArrayParameterTypeAt(parameter: ts.ParameterDeclaration): StructuralTypeId | null {
    if (!unstatedNeverArray(this.checker, this.collections, this.layoutTypeAt, parameter)) return null
    return this.unstatedNeverArrayStorage(parameter)
  }

  /** A callable type with the receiver its signatures state removed: what `Function.prototype.bind` produces. */
  withoutReceiver(id: StructuralTypeId): StructuralTypeId {
    const shape = this.table.get(id).shape
    if (shape.kind === 'union') return this.table.intern({ ...shape, members: shape.members.map((a0) => this.withoutReceiver(a0)) })
    if (shape.kind !== 'signature' || shape.call.every((call) => call.thisParameter === null)) return id
    return this.table.intern({ ...shape, call: shape.call.map((call) => ({ ...call, thisParameter: null })) })
  }

  private boundClassMethodAt(node: ts.CallExpression): ts.Type | null {
    if (!ts.isPropertyAccessExpression(node.expression)) return null
    const receiver = unwrapErasedExpression(node.expression.expression)
    if (
      ts.isPropertyAccessExpression(receiver) &&
      !ts.isCallChain(node) &&
      node.arguments.length === 1 &&
      !ts.isSpreadElement(node.arguments[0]!)
    ) {
      // Binding just `this` keeps a concrete method's default/optional
      // arguments even when its structural contract marks them required.
      const actual = this.layoutTypeAt(receiver)
      if (
        actual !== this.checker.getTypeAtLocation(receiver) &&
        actual === concreteMethodReadOf(this.checker, this.layoutTypeAt(receiver.expression), receiver.name.text, receiver)
      )
        return actual
    }
    return null
  }

  boundRecordInvocationResultAt(call: ts.Node): StructuralTypeId | null {
    if (!ts.isCallExpression(call) || ts.isCallChain(call) || !ts.isIdentifier(call.expression)) return null
    const local = this.flow?.targetOf(call.expression)?.declaration
    if (!local || !inferredConstBinding(local) || !local.initializer || !ts.isCallExpression(local.initializer)) return null
    const bind = local.initializer
    if (!this.builtinBindSignatureAt(bind.expression)) return null
    const actual = this.boundClassMethodAt(bind)?.getCallSignatures()[0]?.getReturnType()
    if (!actual || !(actual.flags & ts.TypeFlags.Object)) return null
    const stated = this.checker.getTypeAtLocation(call)
    if (!(stated.flags & ts.TypeFlags.Object) || stated === actual || !this.checker.isTypeAssignableTo(actual, stated)) return null
    return actual.getProperties().some((member) => !this.checker.getPropertyOfType(stated, member.name)) ? this.typeOf(actual) : null
  }

  boundCallResultAt(node: ts.Node): StructuralTypeId | null {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || !this.builtinBindSignatureAt(node.expression))
      return null
    const applied = this.finiteAppliedBindFrameAt(node)
    if (applied) return applied.result
    const actual = this.boundClassMethodAt(node)
    if (actual) return this.withoutReceiver(this.typeOf(actual))
    const stated = this.withoutReceiver(this.typeOf(this.checker.getTypeAtLocation(node)))
    const flow = this.flow
    const member = node.expression
    const receiver = unwrapErasedExpression(member.expression)
    if (!flow || !this.sourceProof || ts.isCallChain(node) || !ts.isIdentifier(receiver) || node.arguments.some(ts.isSpreadElement))
      return stated
    const binding = this.checker.getSymbolAtLocation(receiver)?.valueDeclaration
    const owner = binding && ts.isFunctionDeclaration(binding) ? binding : null
    const selected = this.table.get(stated).shape
    if (
      (!owner && (!binding || !ts.isVariableDeclaration(binding))) ||
      (owner && (!owner.body || owner.typeParameters?.length)) ||
      selected.kind !== 'signature' ||
      selected.call.length !== 1 ||
      selected.construct.length !== 0 ||
      selected.call[0]!.parameters.some((parameter) => parameter.rest || parameter.argumentsFrame)
    )
      return stated
    const source = this.table.get(this.typeAt(owner ?? receiver)).shape
    const signature = source.kind === 'signature' && source.call.length === 1 && source.construct.length === 0 ? source.call[0] : undefined
    if (!signature || signature.parameters.some((parameter) => parameter.rest || parameter.argumentsFrame)) return stated
    const prefix = Math.max(0, node.arguments.length - 1)
    const parameters = signature.parameters.slice(prefix)
    const previous = selected.call[0]!
    if (
      parameters.length !== previous.parameters.length ||
      (signature.result === previous.result && parameters.every((parameter, index) => parameter.slot === previous.parameters[index]!.slot))
    )
      return stated
    // The settled ABI can differ from its raw checker type after parameter or
    // return inference. Every selected target must agree on the source frame.
    return (
      this.sourceProof(() => {
        const session = sourceValueSessionOf(this.checker, flow)
        if (owner) {
          if (session.ordinaryDirectBindTargetOf(member) !== owner) return null
        } else {
          const targets = session.ordinaryFiniteBindTargetsOf(member)
          if (
            !targets?.every((target) => {
              if (target.typeParameters?.length) return false
              const held = this.table.get(this.typeAt(target)).shape
              if (held.kind !== 'signature' || held.call.length !== 1 || held.construct.length !== 0) return false
              const frame = held.call[0]!
              return (
                frame.result === signature.result &&
                frame.thisParameter === signature.thisParameter &&
                frame.minimumArity === signature.minimumArity &&
                frame.parameters.length === signature.parameters.length &&
                frame.parameters.every(
                  (parameter, index) => !parameter.rest && !parameter.argumentsFrame && parameter.slot === signature.parameters[index]!.slot
                )
              )
            })
          )
            return null
        }
        return this.table.intern({
          kind: 'signature',
          call: [
            {
              parameters,
              minimumArity: Math.max(0, signature.minimumArity - prefix),
              thisParameter: null,
              result: signature.result
            }
          ],
          construct: []
        })
      }) ?? stated
    )
  }

  private finiteAppliedBindFrameAt(call: ts.CallExpression): { receiver: StructuralTypeId; result: StructuralTypeId } | null {
    const flow = this.flow
    const { expression, arguments: args } = call
    if (
      !flow ||
      !this.sourceProof ||
      !ts.isPropertyAccessExpression(expression) ||
      ts.isCallChain(call) ||
      args.length < 2 ||
      args.some(ts.isSpreadElement) ||
      !this.builtinBindSignatureAt(expression)
    )
      return null
    const receiver = unwrapErasedExpression(expression.expression)
    if (!ts.isIdentifier(receiver)) return null
    const binding = flow.targetOf(receiver)?.declaration
    if (!binding || !ts.isVariableDeclaration(binding)) return null
    const raw = this.table.get(this.typeAt(receiver)).shape
    if (raw.kind !== 'union' && raw.kind !== 'signature') return null
    return this.sourceProof(() => {
      const targets = sourceValueSessionOf(this.checker, flow).ordinaryFiniteBindTargetsOf(expression)
      if (!targets || targets.length < 2) return null
      const prefix = args.length - 1
      const frames: SignatureShape[] = []
      for (const target of targets) {
        const held = this.table.get(this.typeAt(target)).shape
        if (target.typeParameters?.length || held.kind !== 'signature' || held.call.length !== 1 || held.construct.length !== 0) return null
        const frame = held.call[0]!
        if (frame.thisParameter || frame.parameters.length < prefix || frame.parameters.some((p) => p.rest || p.argumentsFrame)) return null
        frames.push(frame)
      }
      const first = frames[0]!
      const distinctPrefixes = frames.some((frame) =>
        frame.parameters.slice(0, prefix).some((parameter, index) => parameter.slot !== first.parameters[index]!.slot)
      )
      const suffix = first.parameters.slice(prefix)
      const minimumArity = Math.max(0, first.minimumArity - prefix)
      if (
        !frames.every(
          (frame) =>
            frame.result === first.result &&
            Math.max(0, frame.minimumArity - prefix) === minimumArity &&
            frame.parameters.length === first.parameters.length &&
            frame.parameters.slice(prefix).every((p, index) => p.slot === suffix[index]!.slot)
        )
      )
        return null
      const captures = distinctPrefixes
        ? args.slice(1).map((argument) => {
            const type = this.typeAt(argument)
            return { type, slot: type, optional: false, rest: false, hasInitializer: false }
          })
        : first.parameters.slice(0, prefix)
      if (captures.some((capture) => this.table.isOpen(capture.type))) return null
      const signature = { parameters: suffix, minimumArity, thisParameter: null, result: first.result }
      return {
        receiver: this.table.intern({
          kind: 'signature',
          call: [{ ...signature, minimumArity: minimumArity + prefix, parameters: [...captures, ...suffix] }],
          construct: []
        }),
        result: this.table.intern({ kind: 'signature', call: [signature], construct: [] })
      }
    })
  }

  readonly finiteAppliedBindReceiverAt = (call: ts.CallExpression): StructuralTypeId | null =>
    this.finiteAppliedBindFrameAt(call)?.receiver ?? null

  /**
   * `const readFile = host.readFile.bind(host)`: the cell, and every read of
   * it, holds what the bind produced. The checker types both with the
   * METHOD's own type (the same object `OmitThisParameter` hands back), so
   * the answer comes from the initializer while there are no other whole-cell
   * writes. A later write may store a method that still needs a receiver.
   */
  boundCellResultAt(node: ts.Node): StructuralTypeId | null {
    const declaration = ts.isVariableDeclaration(node)
      ? node
      : ts.isIdentifier(node)
        ? this.checker.getSymbolAtLocation(node)?.valueDeclaration
        : undefined
    if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.type !== undefined || !declaration.initializer) return null
    const flags = ts.getCombinedNodeFlags(declaration)
    if ((flags & ts.NodeFlags.Const) === 0) {
      if ((flags & ts.NodeFlags.Let) === 0 || !this.flow || declaration.getSourceFile().isDeclarationFile) return null
      const owner = ts.findAncestor(declaration, ts.isFunctionLike)
      if (
        !owner ||
        mayExposeBinding(owner) ||
        this.flow.writesToDeclaration(declaration).some((write) => write.slot === 'whole' && write.site !== declaration)
      )
        return null
    }
    return this.boundCallResultAt(declaration.initializer)
  }

  /** The one `Function.prototype.bind` overload this call site resolved to, or `null` where the read is not that. */
  builtinBindSignatureAt(node: ts.Node): ts.Signature | null {
    if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'bind') return null
    const call = node.parent
    if (!ts.isCallExpression(call) || call.expression !== node) return null
    // `host.realpath?.bind(host)`: an optional link's own type is the union
    // with the absence, which declares no call signature at all -- the
    // callable this binds is the payload.
    const receiver = this.checker.getNonNullableType(this.checker.getTypeAtLocation(node.expression))
    if (this.checker.getSignaturesOfType(receiver, ts.SignatureKind.Call).length === 0) return null
    if (this.checker.getNonNullableType(this.checker.getTypeAtLocation(node)).getCallSignatures().length < 2) return null
    const resolved = this.checker.getResolvedSignature(call)
    // Only the ambient declaration's own overloads: a program declaring its
    // own `bind` member keeps whatever its declaration states.
    return resolved?.declaration?.getSourceFile().isDeclarationFile ? resolved : null
  }

  /** Whether `node` is a `for (const key in object)` head the loop declares, or a read of one. */
  forInKeyAt(node: ts.Node): boolean {
    // The declaration node itself is what `producers/bindings.ts` asks for the
    // cell's carrier; an identifier is every read of it.
    const declarations = ts.isVariableDeclaration(node)
      ? [node]
      : ts.isIdentifier(node)
        ? (this.checker.getSymbolAtLocation(node)?.declarations ?? [])
        : []
    const declaration = declarations.length === 1 ? declarations[0] : undefined
    if (!declaration || !ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name)) return false
    const list = declaration.parent
    if (!ts.isVariableDeclarationList(list)) return false
    const statement = list.parent
    return ts.isForInStatement(statement) && statement.initializer === list
  }

  /**
   * What a binding pattern's own INITIALIZER is worth to the pattern.
   *
   * Normally the initializer expression itself, which is what the pattern
   * destructures. An `as`/`satisfies`/`!`/`<T>x` wrapper is the exception, and
   * only when what it wraps is an ARRAY: those wrappers evaluate to nothing of
   * their own (`producers/erasure.ts`), so `citeExpressionResult` cites the
   * WRAPPED expression's result -- and the pattern that then reads that result
   * by index was being typed off the assertion instead. The shape is
   * exactly: `const [createEvents,
   * options] = args as [(c: Ctx) => Events, number?]` over a rest parameter,
   * whose value is one Array. `lower-destructuring.ts` refused the pair --
   * 'an array binding pattern's source resolved to "array-object(...)", but its
   * own iterator-record result selected "record(...)"' -- and it was right to:
   * the two really did describe different values.
   *
   * The assertion is not discarded, it is put where it belongs. A tuple
   * assertion over an array states the ARITY and the per-position types the
   * program is claiming, which the element reads still take from the pattern's
   * raw checker type (`producers/destructuring.ts`'s `elementTypeOf` asks
   * `isTupleType` of it); what it cannot state is a different CARRIER, because
   * `as` performs no conversion. Gated on the wrapped value actually being an
   * array so nothing else moves: an assertion over a `foo()` whose own type is
   * `unknown` keeps answering from the assertion, where it is the only thing
   * that states anything at all.
   */
  readonly erasedArrayPatternCallResultAt = (
    initializer: ts.Node
  ): { readonly type: StructuralTypeId; readonly element: StructuralTypeId } | null => {
    const flow = this.flow
    const holder = initializer.parent
    if (
      !flow ||
      !this.sourceProof ||
      !ts.isVariableDeclaration(holder) ||
      !ts.isArrayBindingPattern(holder.name) ||
      holder.initializer !== initializer ||
      holder.type ||
      ts.getJSDocType(holder) ||
      !ts.isCallExpression(initializer) ||
      ts.isCallChain(initializer)
    )
      return null
    const checker = this.table.get(this.typeAt(initializer)).shape
    if (checker.kind !== 'primitive' || (checker.primitive !== 'any' && checker.primitive !== 'unknown')) return null
    const signatures = structuralCallSignatures(this.table, this.typeAt(initializer.expression))
    const type = signatures && structuralCallCompletionResult(this.table, signatures)
    if (type === null) return null
    const result = this.table.get(type).shape
    const arms = result.kind === 'union' ? result.members.map((arm) => this.table.get(arm).shape) : [result]
    const present = arms.filter((arm) => arm.kind !== 'primitive' || (arm.primitive !== 'null' && arm.primitive !== 'undefined'))
    const array = present[0]
    if (present.length !== 1 || array?.kind !== 'array') return null
    // The positional fast path needs the actual returned arrays' ordinary
    // iterator behavior. A structural Array signature alone does not exclude
    // an own iterator replacement or mutation of the stock protocol.
    return this.sourceProof(() => {
      const ledger = deferredIntrinsicProtocolLedgerOf(flow)
      if (
        !ledger?.sealedQueryAcceptance() ||
        !ledger.requirePrototypeKeys('Array', { names: ['@@iterator', 'next'], arrayIndices: true }, initializer)
      )
        return null
      const session = sourceValueSessionOf(this.checker, flow)
      const roots = session.valuesOf(initializer)
      if (!roots?.some(ts.isArrayLiteralExpression)) return null
      for (const root of roots) {
        if (root.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(root)) continue
        if (!ts.isArrayLiteralExpression(root)) return null
        const own = session.memberValuesOf(root, '@@iterator')
        if (!own || own.some((value) => !ts.isVoidExpression(value))) return null
      }
      return { type, element: array.element }
    })
  }

  patternSourceTypeAt(initializer: ts.Expression): StructuralTypeId {
    const erased = unwrapErasedExpression(initializer)
    if (erased === initializer) {
      const type = this.typeAt(initializer)
      return this.erasedArrayPatternCallResultAt(initializer)?.type ?? type
    }
    const source = this.typeAt(erased)
    return this.table.get(source).shape.kind === 'array' ? source : this.typeAt(initializer)
  }

  /**
   * The object a literal with spreads builds, member by member, or `null` when
   * some part has no single closed shape here. A written key is its
   * initializer's widened type; a spread contributes the source's own data
   * members -- a class instance's fields, never its prototype's accessors --
   * optional throughout when the source may be `undefined`/`null`, which copy
   * nothing. A later key overwrites an earlier one in place, as the object's
   * property order does; an optional spread member can leave the earlier
   * value standing, so the two join.
   */
  spreadLiteralShapeOf(node: ts.ObjectLiteralExpression): StructuralTypeId | null {
    const members: StructuralMember[] = []
    const place = (member: StructuralMember): void => {
      const at = members.findIndex((held) => this.sameKey(held.key, member.key))
      if (at < 0) {
        members.push(member)
        return
      }
      const held = members[at]!
      members[at] = member.optional
        ? { ...member, type: this.table.intern({ kind: 'union', members: [held.type, member.type] }), optional: held.optional }
        : member
    }
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        if (emptySpreadOperand(this.checker, property.expression)) continue
        const spread = this.spreadMembersOf(this.typeAt(property.expression))
        if (spread === null) return null
        for (const member of spread) place(member)
        continue
      }
      if (ts.isShorthandPropertyAssignment(property)) {
        if (property.objectAssignmentInitializer) return null
        place({
          key: { kind: 'string', value: property.name.text },
          type: this.typeAt(property.name),
          optional: false,
          readonly: false,
          accessor: null
        })
        continue
      }
      if (!ts.isPropertyAssignment(property)) return null
      const name = property.name
      if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) return null
      const written = this.checker.getTypeAtLocation(property.initializer)
      const type =
        written.flags & ts.TypeFlags.Literal
          ? this.typeOf(this.checker.getBaseTypeOfLiteralType(written))
          : this.typeAt(property.initializer)
      place({ key: { kind: 'string', value: name.text }, type, optional: false, readonly: false, accessor: null })
    }
    const own = this.table.intern({ kind: 'object', members, index: [], membersDropped: false })
    // In the copy whose record IS one of the seed's stand-ins, the literal
    // builds that very arm, so the binding holds it as itself.
    const standIn = this.standIns.recordsOf(node)?.find((record) => this.typeOf(record) === own)
    return standIn === undefined ? own : this.table.intern({ kind: 'object', members, index: [], membersDropped: false, standIn: true })
  }

  /**
   * The object a literal builds when one of its spreads copies an OPEN source
   * -- a type with an index signature -- or `null` when no spread does.
   *
   * TypeScript's spread type drops the source's index signatures once the
   * literal writes a key of its own (`{ ...doc, extra }` over an
   * `interface Doc extends { [key: string]: any }` is a closed object
   * to the checker), but `CopyDataProperties` (ECMA-262 7.3.25) copies every
   * own enumerable key the source holds, so the value carries keys that closed
   * type does not list. A carrier derived from that type has nowhere to put
   * them. The literal is the written and named members, in order, over the
   * sources' index signatures: the checker's type with the open half restored.
   * Two open sources must agree on each key domain's value type; anything
   * this cannot state exactly declines to the checker's answer.
   */
  openSpreadLiteralShapeOf(node: ts.ObjectLiteralExpression): StructuralTypeId | null {
    const members: StructuralMember[] = []
    const index: StructuralIndexShape[] = []
    const place = (member: StructuralMember): void => {
      const at = members.findIndex((held) => this.sameKey(held.key, member.key))
      if (at < 0) {
        members.push(member)
        return
      }
      const held = members[at]!
      members[at] = member.optional
        ? { ...member, type: this.table.intern({ kind: 'union', members: [held.type, member.type] }), optional: held.optional }
        : member
    }
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        const source = this.typeAt(property.expression)
        const sourceShape = this.table.get(source).shape
        const present =
          sourceShape.kind === 'union'
            ? sourceShape.members.filter((member) => {
                const arm = this.table.get(member).shape
                return !(arm.kind === 'primitive' && (arm.primitive === 'undefined' || arm.primitive === 'null'))
              })
            : [source]
        if (present.length !== 1) return null
        const armShape = this.table.get(present[0]!).shape
        const body = armShape.kind === 'declared' ? armShape.body : armShape.kind === 'class-instance' ? null : present[0]!
        const object = body === null ? null : this.table.get(body).shape
        if (object?.kind !== 'object' || object.membersDropped) return null
        const optional = sourceShape.kind === 'union'
        for (const member of object.members) place({ ...member, readonly: false, accessor: null, ...(optional ? { optional: true } : {}) })
        for (const entry of object.index) {
          if (entry.runtimeMembers !== undefined || entry.finite === true) return null
          const held = index.find((existing) => existing.key === entry.key)
          if (held === undefined) index.push({ key: entry.key, value: entry.value, readonly: false })
          else if (held.value !== entry.value) return null
        }
        continue
      }
      if (ts.isShorthandPropertyAssignment(property)) {
        if (property.objectAssignmentInitializer) return null
        place({
          key: { kind: 'string', value: property.name.text },
          type: this.typeAt(property.name),
          optional: false,
          readonly: false,
          accessor: null
        })
        continue
      }
      if (!ts.isPropertyAssignment(property)) return null
      const name = property.name
      if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) return null
      const written = this.checker.getTypeAtLocation(property.initializer)
      const type =
        written.flags & ts.TypeFlags.Literal
          ? this.typeOf(this.checker.getBaseTypeOfLiteralType(written))
          : this.typeAt(property.initializer)
      place({ key: { kind: 'string', value: name.text }, type, optional: false, readonly: false, accessor: null })
    }
    if (index.length === 0) return null
    return this.table.intern({ kind: 'object', members, index, membersDropped: false })
  }

  /**
   * The names each file declares with a spreading object literal, so a read
   * of any other name -- nearly every identifier -- is answered without a
   * symbol lookup.
   */
  spreadLiteralCellNamesOf(file: ts.SourceFile): ReadonlySet<string> {
    const known = spreadLiteralCellNames.get(file)
    if (known !== undefined) return known
    const names = new Set<string>()
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
        let initializer: ts.Expression = node.initializer
        while (ts.isParenthesizedExpression(initializer)) initializer = initializer.expression
        if (ts.isObjectLiteralExpression(initializer) && initializer.properties.some(ts.isSpreadAssignment)) names.add(node.name.text)
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
    spreadLiteralCellNames.set(file, names)
    return names
  }

  /** `object-literal-spreading-an-open-source`'s answer for a spreading literal, a `const` it initializes, or a read of that `const`. */
  openSpreadResolutionOf(node: ts.Node): StructuralTypeId | null {
    const literal = ts.isObjectLiteralExpression(node) ? node : this.openSpreadCellInitializerOf(node)
    if (literal === null || !literal.properties.some(ts.isSpreadAssignment)) return null
    const checked = this.checker.getTypeAtLocation(literal)
    if ((checked.flags & ts.TypeFlags.Any) !== 0) return null
    // The checker includes Array.prototype and length in { ...array }.
    // A plain array's only enumerable own properties are numeric keys.
    // Give the literal and its inferred const cell the same index layout.
    const only = literal.properties.length === 1 ? literal.properties[0] : undefined
    if (only && ts.isSpreadAssignment(only) && this.checker.isArrayType(this.checker.getTypeAtLocation(only.expression))) {
      const source = this.table.get(this.typeAt(only.expression)).shape
      if (source.kind === 'array' && source.extension.length === 0)
        return this.table.intern({
          kind: 'object',
          members: [],
          membersDropped: false,
          index: [{ key: 'number', value: source.element, readonly: false }]
        })
    }
    if (this.checker.getIndexInfosOfType(checked).length > 0) return null
    return this.openSpreadLiteralShapeOf(literal)
  }

  /** The object literal a `const` with no written type is initialized with, for the declaration or a read of it. */
  openSpreadCellInitializerOf(node: ts.Node): ts.ObjectLiteralExpression | null {
    if (ts.isIdentifier(node) && !this.spreadLiteralCellNamesOf(node.getSourceFile()).has(node.text)) return null
    const declaration = ts.isVariableDeclaration(node)
      ? node
      : ts.isIdentifier(node) && ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
        ? this.checker.getShorthandAssignmentValueSymbol(node.parent)?.valueDeclaration
        : ts.isIdentifier(node) && !ts.isVariableDeclaration(node.parent)
          ? this.checker.getSymbolAtLocation(node)?.valueDeclaration
          : undefined
    if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.type !== undefined || !declaration.initializer) return null
    if (!ts.isIdentifier(declaration.name) || (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) === 0) return null
    let initializer: ts.Expression = declaration.initializer
    while (ts.isParenthesizedExpression(initializer)) initializer = initializer.expression
    return ts.isObjectLiteralExpression(initializer) ? initializer : null
  }

  sameKey(left: StructuralMember['key'], right: StructuralMember['key']): boolean {
    // Each kind narrowed on both sides: a cast of one key to the other's kind is no read a native build can make.
    if (left.kind === 'symbol') return right.kind === 'symbol' && left.declaration === right.declaration
    if (left.kind === 'string') return right.kind === 'string' && left.value === right.value
    return right.kind === 'number' && left.value === right.value
  }

  spreadMembersOf(source: StructuralTypeId): readonly StructuralMember[] | null {
    const shape = this.table.get(source).shape
    if (shape.kind === 'union') {
      const present = shape.members.filter((member) => {
        const arm = this.table.get(member).shape
        return !(arm.kind === 'primitive' && (arm.primitive === 'undefined' || arm.primitive === 'null'))
      })
      if (present.length !== 1) return null
      const members = this.spreadMembersOf(present[0]!)
      return members === null ? null : members.map((member): StructuralMember => ({ ...member, optional: true }))
    }
    const classInstance = shape.kind === 'class-instance'
    const body = shape.kind === 'class-instance' || shape.kind === 'declared' ? shape.body : source
    const object = body === null ? null : this.table.get(body).shape
    // A class body is enumerated data-only, so its dropped members are the
    // prototype's methods, which a spread never copies; anywhere else a
    // dropped member is an own property this shape does not list.
    if (object?.kind !== 'object' || (object.membersDropped && !classInstance) || object.index.length > 0) return null
    // A private name is a PrivateElement, not an own property, so
    // CopyDataProperties never sees it.
    return object.members
      .filter(
        (member) => !classInstance || (member.accessor === null && !(member.key.kind === 'string' && isPrivateNameKey(member.key.value)))
      )
      .map((member): StructuralMember => ({ ...member, readonly: false, accessor: null }))
  }

  /**
   * Whether a literal spreads a class instance declaring a TypeScript
   * `private`/`protected` instance field.
   *
   * The checker's spread type drops those members -- the modifier is an
   * access check, and outside the class the copy may not name them -- but the
   * modifier is erased: the field is an ordinary own enumerable property, and
   * CopyDataProperties copies it. A carrier derived from the checker's type
   * would have nowhere to put it, and `JSON.stringify({ ...instance })` or
   * `Object.keys` over the copy would silently lose it.
   */
  spreadsNonPublicClassField(node: ts.ObjectLiteralExpression): boolean {
    return node.properties.some((property) => {
      if (!ts.isSpreadAssignment(property)) return false
      const source = this.checker.getNonNullableType(this.checker.getTypeAtLocation(property.expression))
      return source
        .getProperties()
        .some((member) =>
          (member.declarations ?? []).some(
            (declaration) =>
              (ts.isPropertyDeclaration(declaration) || ts.isParameter(declaration)) &&
              !ts.isPrivateIdentifier(declaration.name) &&
              (ts.getCombinedModifierFlags(declaration) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0 &&
              (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Static) === 0
          )
        )
    })
  }

  /**
   * Every step of `typeAt`, in the order the chain asked them.
   *
   * the frontend's evidence-policy tables. This was thirty-nine `if (answer)
   * return answer` statements whose ORDER was the answer wherever two of them
   * could speak for one node -- and which of them could was not written down
   * anywhere, because an `if` states no domain. Stating each step as a rule
   * that names the FORMS it serves makes the domain a declaration: a rule that
   * cannot answer for a node is never asked, and two rules claiming one form
   * are a disagreement `GEA_STRUCTURAL_DISAGREEMENT` can name, rather than a
   * precedence nobody chose.
   *
   * Order is preserved exactly as the chain had it, so this port changes no
   * answer. `forms: null` means the step's own first test is not a node-kind
   * test, so its domain is still unknown and order still decides for it; each
   * one is a row this phase owes a form, and the count of them is the honest
   * measure of how far the port has got.
   */
  /**
   * A reference `x instanceof Map` narrowed out of a declared union whose one
   * map arm is a `ReadonlyMap<K, V>` -- an `isMap(t: SortSpec)` written as
   * `t instanceof Map && t.size > 0`. `ReadonlyMap` is not a subtype of `Map`
   * (it has no `set`), so the checker narrows to a synthesized `Map<any, any>`
   * that no arm of the union is, and reading the arm as that would ask for a
   * boxing view of a typed map. The only arm whose runtime value can pass the
   * test IS that map arm -- every other arm's carrier cannot hold a Map -- so
   * the read is that arm, exactly as a narrowing to a named arm would be.
   */
  instanceofMapArmAt(node: ts.Node): ts.Type | null {
    if (!ts.isIdentifier(node)) return null
    const narrowed = this.checker.getTypeAtLocation(node)
    if (!isStandardInterfaceType(this.checker, node, 'Map', narrowed)) return null
    if (((narrowed as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) === 0) return null
    const typeArguments = this.checker.getTypeArguments(narrowed as ts.TypeReference)
    if (typeArguments.length !== 2 || !typeArguments.every((argument) => (argument.flags & ts.TypeFlags.Any) !== 0)) return null
    const symbol = this.checker.getSymbolAtLocation(node)
    if (!symbol) return null
    const declared = this.checker.getTypeOfSymbol(symbol)
    if (!declared.isUnion()) return null
    const maps = declared.types.filter(
      (member) =>
        isStandardInterfaceType(this.checker, node, 'Map', member) || isStandardInterfaceType(this.checker, node, 'ReadonlyMap', member)
    )
    return maps.length === 1 && maps[0] !== narrowed ? maps[0]! : null
  }

  /**
   * An `any` binding read where a guard narrowed it to lib's `ArrayBufferView`
   * -- `ArrayBuffer.isView(value) || value instanceof ArrayBuffer` over
   * `value: any`, then `value.byteLength`. The interface leaves open WHICH view
   * sits behind it, so its generated record is a carrier no typed array or
   * DataView reaches: converting the box into it admits nothing and stops the
   * program. The value the guard tested is the box itself, whose payload keeps
   * its exact view identity, so the read stays the binding's own dynamic
   * carrier and a member read goes through the box's property protocol. Only a
   * binding whose own type is still `any` after the census qualifies -- a
   * binding the call graph proved concrete keeps that answer.
   */
  anyReadNarrowedToOpenViewAt(node: ts.Node): StructuralTypeId | null {
    if (!ts.isIdentifier(node)) return null
    const narrowed = this.checker.getTypeAtLocation(node)
    if (!(narrowed.isUnion() ? narrowed.types : [narrowed]).some(isLibArrayBufferViewType)) return null
    const declaration = this.checker.getSymbolAtLocation(node)?.valueDeclaration
    if (!declaration || !(ts.isParameter(declaration) || ts.isVariableDeclaration(declaration)) || !ts.isIdentifier(declaration.name))
      return null
    if ((this.checker.getTypeAtLocation(declaration.name).flags & ts.TypeFlags.Any) === 0) return null
    const own = this.typeAt(declaration.name)
    const shape = this.table.get(own).shape
    return shape.kind === 'primitive' && shape.primitive === 'any' ? own : null
  }

  /**
   * A binding of, or an un-narrowed read of, an overload implementation's
   * parameter some overload lets callers omit: it holds `undefined` whatever
   * the implementation's annotation says (`isOverloadOmissibleParameter`), so
   * the binding, its reads and the callable's slot all admit it. A read the
   * checker narrowed keeps its narrowed type; the conversion from the binding
   * then states the check.
   */
  overloadOmissibleParameterAt(node: ts.Node): StructuralTypeId | null {
    if (ts.isParameter(node)) {
      if (!isOverloadOmissibleParameter(node)) return null
      return this.typeOf(this.checker.getNullableType(this.absentSubstitutedTypeAt(node), ts.TypeFlags.Undefined))
    }
    if (!ts.isIdentifier(node)) return null
    const symbol = this.checker.getSymbolAtLocation(node)
    const declaration = symbol?.valueDeclaration
    if (!symbol || !declaration || !ts.isParameter(declaration) || declaration.name === node) return null
    if (!isOverloadOmissibleParameter(declaration)) return null
    const read = this.absentSubstitutedTypeAt(node)
    if (read !== this.checker.getTypeOfSymbol(symbol)) return null
    return this.typeOf(this.checker.getNullableType(read, ts.TypeFlags.Undefined))
  }

  readonly mutableMethods = createMutableMethodResolver(
    this.checker,
    this.table,
    this.flow,
    this.signatureOf,
    (node) => this.typeAt(node),
    (node) => this.rawTypeAt(node)
  )

  readonly preparedRules = prepareStructuralRules(structuralRules, this)
  // Decided once per mapper, never per node: `typeAt` is asked for essentially
  // every node in the program, and reading an environment variable there would
  // make the instrument's own cost the thing it measures.
  readonly recordDisagreement = structuralDisagreementsEnabled()
    ? (disagreement: StructuralDisagreement) => {
        this.disagreements.push(disagreement)
      }
    : undefined

  // Without `strictNullChecks` the checker's type states nothing about
  // absence, so a field or local whose writers store `null`/`undefined` holds
  // them beside that type -- see `sloppy-absence.ts`. Every mention of the
  // cell asks here, so its declaration and its reads stay one carrier.
  withSloppyAbsence(node: ts.Node, id: StructuralTypeId): StructuralTypeId {
    return withAbsences(this.table, id, this.sloppyAbsence.absencesAt(node))
  }
  readonly jsonStringifyMayHaveNoJsonFormAt = (node: ts.CallExpression): boolean =>
    jsonStringifyMayHaveNoJsonForm(this.checker, node, (argument) => {
      const visited = new Set<StructuralTypeId>()
      const mayHaveNoJsonForm = (id: StructuralTypeId): boolean => {
        if (visited.has(id)) return false
        visited.add(id)
        const shape = this.closedShapeAt(id)
        if (shape?.kind === 'union') return shape.members.some(mayHaveNoJsonForm)
        if (shape?.kind === 'declared' && shape.body !== null) return mayHaveNoJsonForm(shape.body)
        return shape?.kind === 'primitive' && shape.primitive === 'undefined'
      }
      return mayHaveNoJsonForm(this.typeAt(argument))
    })

  typeAt(node: ts.Node): StructuralTypeId {
    if (ts.isCallExpression(node)) {
      const allocated = this.sizedArrayAllocationTypeAt(node)
      if (allocated !== null) return allocated
    }
    const savedCell = this.relayCursorAt(node) ?? this.savedModuleCellCarrierAt(node)
    if (savedCell !== null) return savedCell
    const sidecarRelay = this.nativeSidecarRelayTypeAt(node)
    if (sidecarRelay !== null) return sidecarRelay
    const choice =
      this.typeofCallableChoiceTypeAt(node) ??
      this.callableChoiceLoopStateAt(node) ??
      this.callableChoiceStateFormalAt(node) ??
      this.typeofCallableActionTypeAt(node)
    if (choice !== null) return choice
    const mixedAddition = mixedNumberLiteralAdditionTypeOf(this.checker, node, (operand) => this.parameters.typeAt(operand))
    if (mixedAddition !== null) return this.typeOf(mixedAddition)
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? this.flow?.targetOf(node)?.declaration : undefined
    const constructorParameter =
      parameter && ts.isParameter(parameter) ? this.mutableFields.constructorStorageParameterTypeAt(parameter) : null
    if (constructorParameter !== null) return constructorParameter
    const sourceParameter =
      this.lateSourceParameterTypeAt(node) ??
      this.physicalFieldComparisonFormalAt(node) ??
      this.physicalNamedReadFormalAt(node) ??
      this.nativeSidecarPayloadParameterAt(node) ??
      this.originalRecordInitializerParameterAt(node) ??
      this.lateReturnedRecordParameterTypeAt(node) ??
      this.sourceSelectedParameterTypeAt(node)
    if (sourceParameter !== null) {
      if (sourceSelectedParameterWatch && parameter && ts.isParameter(parameter))
        traceSourceSelectedParameter(parameter, node, 'source parameter selected', sourceParameter)
      return sourceParameter
    }
    // A read a user predicate narrowed only by answering false, handing its
    // value on, keeps the arms that predicate removed: see
    // `predicate-false-arms.ts`.
    const type = this.withForeignArms(
      this.withForeignArms(
        this.withSloppyAbsence(
          node,
          this.preparedRules.resolve(node, this.recordDisagreement) ?? this.typeOf(this.absentSubstitutedTypeAt(node))
        ),
        this.suppressedWrites.armsAt(node)
      ),
      predicateFalseArmsAt(this.checker, node)
    )
    const settled = this.projectNativeSidecarPayloadRead(node, type) ?? this.settledParameterTypeAt(node, type)
    if (sourceSelectedParameterWatch && parameter && ts.isParameter(parameter))
      traceSourceSelectedParameter(parameter, node, 'fallback parameter carrier', settled)
    // Propagating a JS receiver can expose only the constructor's null
    // initializer. For an erased read, include the already mapped writes
    // of every live receiver arm. Nullish receivers themselves throw.
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      settled === this.typeOf(this.checker.getNullType()) &&
      (this.checker.getTypeAtLocation(node).flags & ts.TypeFlags.Any) !== 0
    ) {
      const field = this.physicalOwnFieldCarrierAt(node)
      if (field && field !== settled) {
        const shape = this.table.get(field).shape
        if (this.containsDynamicCarrier(field) || (shape.kind === 'union' && shape.members.includes(settled))) return field
      }
    }
    return settled
  }
  private readonly nativeSidecarPayloadParameters = new WeakMap<ts.ParameterDeclaration, StructuralTypeId | null>()
  private readonly nativeSidecarPayloadReads = new WeakMap<ts.Identifier, StructuralTypeId | null>()
  private readonly nativeSidecarRelays = new WeakMap<ts.VariableDeclaration, StructuralTypeId>()
  private readonly activeNativeSidecarRelays = new WeakSet<ts.VariableDeclaration>()

  readonly nativeSidecarRelayPropertyTypeAt = (read: ts.PropertyAccessExpression): StructuralTypeId | null =>
    this.nativeSidecarRelayTypeAt(read)

  private sidecarRelayBindingOf(node: ts.Node): ts.VariableDeclaration | null {
    const flow = this.flow
    if (
      !flow ||
      (!ts.isIdentifier(node) && !ts.isVariableDeclaration(node) && !ts.isPropertyAccessExpression(node)) ||
      (node.flags & ts.NodeFlags.JavaScriptFile) === 0
    )
      return null
    const read = ts.isPropertyAccessExpression(node) ? outermostErasureOf(node) : null
    const assignment = read?.parent
    const target =
      read &&
      assignment &&
      ts.isBinaryExpression(assignment) &&
      assignment.right === read &&
      assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(assignment.left)
        ? assignment.left
        : node
    const binding = ts.isVariableDeclaration(target) ? target : ts.isIdentifier(target) ? flow.targetOf(target)?.declaration : undefined
    return binding &&
      ts.isVariableDeclaration(binding) &&
      ts.isIdentifier(binding.name) &&
      !binding.initializer &&
      !binding.type &&
      !ts.getJSDocType(binding) &&
      ts.isVariableDeclarationList(binding.parent) &&
      (binding.parent.flags & ts.NodeFlags.Let) !== 0
      ? binding
      : null
  }

  private nativeSidecarRelayTypeAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    const binding = this.sidecarRelayBindingOf(node)
    if (!flow || !binding || this.activeNativeSidecarRelays.has(binding)) return null
    const known = this.nativeSidecarRelays.get(binding)
    if (known && this.table.reusable(known)) return known
    this.activeNativeSidecarRelays.add(binding)
    try {
      for (const reference of flow.referencesToDeclaration(binding)) {
        if (!ts.isIdentifier(reference)) continue
        const argument = outermostErasureOf(reference)
        const call = argument.parent
        if (
          !ts.isExpression(argument) ||
          !ts.isCallExpression(call) ||
          ts.isCallChain(call) ||
          !ts.isIdentifier(call.expression) ||
          call.arguments.some(ts.isSpreadElement)
        )
          continue
        const index = call.arguments.indexOf(argument)
        if (index < 0) continue
        const target = flow.targetOf(call.expression)?.declaration
        if (!target || !ts.isFunctionDeclaration(target)) continue
        const formal = runtimeParametersOf(target)[index]
        if (formal && this.nativeSidecarPayloadParameterAt(formal) !== null) {
          const layout = this.nativeSidecarRelays.get(binding)
          if (layout && this.table.reusable(layout)) return layout
        }
      }
      return null
    } finally {
      this.activeNativeSidecarRelays.delete(binding)
    }
  }

  private sequencedSidecarRelayOf(actual: ts.Expression): { binding: ts.VariableDeclaration; read: ts.PropertyAccessExpression } | null {
    const flow = this.flow
    const use = unwrapErasedExpression(actual)
    if (!flow || !ts.isIdentifier(use)) return null
    const binding = this.sidecarRelayBindingOf(use)
    if (!binding || !functionLocalBindingWritesAreComplete(flow, binding)) return null
    const writes = flow.writesToDeclaration(binding).filter((write) => write.slot === 'whole')
    if (writes.length !== 1 || writes[0]?.edge !== 'identifier-assignment') return null
    const assignment = writes[0].site
    if (!ts.isBinaryExpression(assignment) || assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
    const source = unwrapErasedExpression(assignment.right)
    if (!ts.isPropertyAccessExpression(source) || ts.isPropertyAccessChain(source)) return null
    if (
      flow
        .referencesToDeclaration(binding)
        .some(
          (reference) =>
            reference !== binding.name &&
            reference !== assignment.left &&
            (!ts.isIdentifier(reference) || sequencedBindingValueOf(flow, reference, binding) !== assignment.right)
        )
    )
      return null
    return { binding, read: source }
  }

  readonly nativeSidecarPayloadMemberReadCandidateAt = (read: ts.Identifier): boolean => this.sidecarPayloadStoreOfRead(read) !== null

  private prefixedSidecarPayloadStoreOf(read: ts.Identifier): ts.ElementAccessExpression | null {
    const value = outermostErasureOf(read)
    const store = value.parent
    if (!this.flow || !ts.isBinaryExpression(store) || store.right !== value || store.operatorToken.kind !== ts.SyntaxKind.EqualsToken)
      return null
    const target = unwrapErasedExpression(store.left)
    return ts.isElementAccessExpression(target) &&
      !ts.isElementAccessChain(target) &&
      sourcePrefixedPropertyKey(this.checker, this.flow, target.argumentExpression) !== null
      ? target
      : null
  }

  private sidecarPayloadStoreOfRead(node: ts.Identifier): ts.ElementAccessExpression | null {
    const flow = this.flow
    if (!flow || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const direct = this.prefixedSidecarPayloadStoreOf(node)
    if (!direct && (!ts.isPropertyAccessExpression(node.parent) || node.parent.expression !== node)) return null
    const binding = flow.targetOf(node)?.declaration
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      binding.type ||
      ts.getJSDocType(binding) ||
      !binding.initializer ||
      !ts.isPropertyAccessExpression(binding.initializer)
    )
      return null
    if (direct) return direct
    const owner = ts.findAncestor(node, ts.isFunctionLike)
    for (const reference of flow.referencesToDeclaration(binding)) {
      if (!ts.isIdentifier(reference) || ts.findAncestor(reference, ts.isFunctionLike) !== owner) continue
      const store = this.prefixedSidecarPayloadStoreOf(reference)
      const clause = store && ts.findAncestor(store, ts.isCaseClause)
      if (clause && ts.findAncestor(node, (ancestor) => ancestor === clause)) return store
    }
    return null
  }

  private originalRecordPayloadShape(values: readonly ts.Node[] | null): readonly StructuralTypeId[] | null {
    if (!values?.length) return null
    const shapes = new Set<StructuralTypeId>()
    let original: ts.ObjectLiteralExpression | undefined
    for (const root of values) {
      if (root.kind === ts.SyntaxKind.NullKeyword) shapes.add(this.typeOf(this.checker.getNullType()))
      else if (ts.isVoidExpression(root)) shapes.add(this.typeOf(this.checker.getUndefinedType()))
      else {
        if (!ts.isObjectLiteralExpression(root) || (root.flags & ts.NodeFlags.Synthesized) !== 0 || (original && original !== root))
          return null
        original = root
        const layout = this.typeAt(root)
        if (!this.table.reusable(layout) || this.table.isOpen(layout)) return null
        const shape = this.table.get(layout).shape
        if ((shape.kind !== 'object' || shape.membersDropped || shape.members.length === 0) && shape.kind !== 'object-anchor') return null
        shapes.add(layout)
      }
    }
    return original ? [...shapes] : null
  }

  private hasNativeSidecarPayloadArms(layout: StructuralTypeId, payload: readonly StructuralTypeId[]): boolean {
    const arms = new Set<StructuralTypeId>()
    const collect = (id: StructuralTypeId) => {
      if (!this.table.reusable(id) || this.table.isOpen(id)) return
      const shape = this.table.get(id).shape
      if (shape.kind === 'union') shape.members.forEach(collect)
      else arms.add(id)
    }
    collect(layout)
    return payload.every((id) => arms.has(id))
  }

  private readonly originalRecordInitializerParameters = new WeakMap<ts.ParameterDeclaration, StructuralTypeId>()
  private readonly activeRecordInitializerParameters = new WeakSet<ts.ParameterDeclaration>()

  private originalRecordInitializerFieldOf(parameter: ts.ParameterDeclaration): ts.PropertyAssignment | null {
    if (!this.flow) return null
    const uses = this.flow.referencesToDeclaration(parameter).filter((reference) => reference !== parameter.name)
    if (uses.length !== 1) return null
    const reference = outermostErasureOf(uses[0]!)
    const field = reference.parent
    if (
      !ts.isPropertyAssignment(field) ||
      field.initializer !== reference ||
      (!ts.isIdentifier(field.name) && !ts.isStringLiteralLike(field.name)) ||
      field.name.text === '__proto__' ||
      !ts.isObjectLiteralExpression(field.parent) ||
      field.parent.properties.some(ts.isSpreadAssignment)
    )
      return null
    const literal = outermostErasureOf(field.parent)
    const assignment = literal.parent
    return ts.isBinaryExpression(assignment) &&
      assignment.right === literal &&
      assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(assignment.left) &&
      ts.findAncestor(assignment, ts.isFunctionLike) === parameter.parent
      ? field
      : null
  }

  private originalRecordInitializerParameterAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof) return null
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : undefined
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isIdentifier(parameter.name) ||
      parameter.type ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length ||
      (parameter.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      (this.checker.getTypeAtLocation(parameter).flags & ts.TypeFlags.Any) === 0 ||
      this.activeRecordInitializerParameters.has(parameter)
    )
      return null
    const cached = this.originalRecordInitializerParameters.get(parameter)
    if (cached && this.table.reusable(cached)) return cached
    const body = parameter.parent
    if (
      ts.isMethodDeclaration(body) &&
      isDeferredPrototypeMethod(body) &&
      ts.isIdentifier(body.name) &&
      ts.isClassLike(body.parent) &&
      body.parent.name
    ) {
      const owner = this.checker.getSymbolAtLocation(body.parent.name)
      const installed = deferredPrototypeBodyOf(flow, body)
      const formal = installed && runtimeParametersOf(installed)[runtimeParametersOf(body).indexOf(parameter)]
      const family =
        formal &&
        owner &&
        sourceClassCallableMemberPlanOf(
          this.checker,
          flow,
          {
            kind: 'declared',
            receiver: this.checker.getDeclaredTypeOfSymbol(owner)
          },
          body.name.text
        )
      if (
        !formal ||
        !family ||
        !family.declarations.every((member) => ts.isMethodDeclaration(member) && deferredPrototypeBodyOf(flow, member) === installed)
      )
        return null
      const type = this.originalRecordInitializerParameterAt(formal)
      if (type !== null) this.originalRecordInitializerParameters.set(parameter, type)
      return type
    }
    if (!ts.isFunctionDeclaration(body) && !ts.isFunctionExpression(body)) return null
    if (flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')) return null
    const field = this.originalRecordInitializerFieldOf(parameter)
    const relay = field
      ? null
      : flow.referencesToDeclaration(parameter).find((reference) => {
          const call = reference.parent
          if (
            !ts.isCallExpression(call) ||
            ts.isCallChain(call) ||
            !ts.isIdentifier(call.expression) ||
            ts.findAncestor(reference, ts.isFunctionLike) !== body ||
            call.arguments.some(ts.isSpreadElement)
          )
            return false
          const ordinal = call.arguments.findIndex((argument) => argument === reference)
          const target = flow.targetOf(call.expression)?.declaration
          const formal = ordinal >= 0 && target && ts.isFunctionDeclaration(target) ? runtimeParametersOf(target)[ordinal] : undefined
          return !!formal && this.originalRecordInitializerFieldOf(formal) !== null
        })
    if (!field && !relay) return null
    this.activeRecordInitializerParameters.add(parameter)
    try {
      const type = this.sourceProof(() => {
        if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
        const source = sourceValueSessionOf(this.checker, flow)
        if (!source.closedParameterEntrySourcesOf(parameter)?.length) return null
        const values = source.parameterValuesOf(parameter)
        const carriers = this.originalRecordPayloadShape(values)
        if (!carriers) return null
        if (field && ts.isObjectLiteralExpression(field.parent) && (ts.isIdentifier(field.name) || ts.isStringLiteralLike(field.name))) {
          const stored = source.memberStorageValuesOf(field.parent, field.name.text)
          if (!values || !stored || !values.every((value) => stored.includes(value))) return null
        }
        return carriers.length === 1 ? carriers[0]! : this.table.intern({ kind: 'union', members: carriers })
      })
      if (type !== null) this.originalRecordInitializerParameters.set(parameter, type)
      return type
    } finally {
      this.activeRecordInitializerParameters.delete(parameter)
    }
  }

  private physicalOwnFieldCarrierAt(read: ts.PropertyAccessExpression): StructuralTypeId | null {
    if (ts.isPropertyAccessChain(read)) return null
    const members = new Set<StructuralTypeId>()
    const add = (owner: StructuralTypeId): boolean => {
      if (!this.table.reusable(owner) || this.table.isOpen(owner)) return false
      const shape = this.table.get(owner).shape
      if (shape.kind === 'union') return shape.members.every(add)
      if (shape.kind === 'primitive') return shape.primitive === 'null' || shape.primitive === 'undefined'
      if ((shape.kind === 'declared' || shape.kind === 'object-anchor') && shape.body !== null) return add(shape.body)
      if (shape.kind !== 'object' || shape.membersDropped) return false
      const field = shape.members.find(({ key }) => key.kind === 'string' && key.value === read.name.text)
      if (!field || field.accessor !== null || !this.table.reusable(field.type) || this.table.isOpen(field.type)) return false
      members.add(field.type)
      if (field.optional) members.add(this.typeOf(this.checker.getUndefinedType()))
      return true
    }
    if (!add(this.typeAt(read.expression)) || members.size === 0) return null
    return members.size === 1 ? [...members][0]! : this.table.intern({ kind: 'union', members: [...members] })
  }

  private containsDynamicCarrier(type: StructuralTypeId): boolean {
    const shape = this.table.get(type).shape
    if (shape.kind === 'union') return shape.members.some((member) => this.containsDynamicCarrier(member))
    return shape.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown')
  }

  private nativeSidecarPayloadParameterAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof || (!ts.isParameter(node) && !ts.isIdentifier(node))) return null
    const parameter = ts.isParameter(node) ? node : flow.targetOf(node)?.declaration
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      !ts.isIdentifier(parameter.name) ||
      parameter.type ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length ||
      (parameter.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      (this.checker.getTypeAtLocation(parameter).flags & ts.TypeFlags.Any) === 0
    )
      return null
    const known = this.nativeSidecarPayloadParameters.get(parameter)
    if (known !== undefined && (known === null || this.table.reusable(known))) return known
    const watch = process.env['GEA_DEBUG_SIDECAR_PAYLOAD']
    const watched = watch !== undefined && watch === `${parameter.parent.name?.text}.${parameter.name.text}`
    const trace = (stage: string, detail?: unknown): null => {
      if (watched) console.error('[SIDECAR-PAYLOAD]', watch, stage, JSON.stringify(detail))
      return null
    }
    this.nativeSidecarPayloadParameters.set(parameter, null)
    const target = flow
      .referencesToDeclaration(parameter)
      .map((read) =>
        ts.isIdentifier(read) && ts.findAncestor(read, ts.isFunctionLike) === parameter.parent
          ? this.prefixedSidecarPayloadStoreOf(read)
          : null
      )
      .find((access) => access !== null)
    if (!target) return trace('store-candidate-missing')
    if (flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument'))
      return trace('formal-overwritten')
    let sealed = false
    const proof: { readonly type: StructuralTypeId; readonly relays: ReadonlyMap<ts.VariableDeclaration, StructuralTypeId> } | null =
      this.sourceProof(() => {
        if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
        sealed = true
        const source = sourceValueSessionOf(this.checker, flow)
        const owners = source.nativeSidecarWriterOwnerTypesOf(target)
        if (!owners) return trace('native-writer-owners-open')
        if (watched)
          trace(
            'native-writer-owners',
            owners.map((type) => this.checker.typeToString(type))
          )
        const actuals = source.closedParameterEntrySourcesOf(parameter)
        if (!actuals?.length || actuals.length > 8) return trace('entered-actuals-open', actuals?.length)
        const payload = this.originalRecordPayloadShape(source.parameterValuesOf(parameter))
        if (!payload) return trace('original-record-payload-open')
        if (watched) trace('original-record-payload', payload)
        const relays = new Map<ts.VariableDeclaration, StructuralTypeId>()
        const transport = new Set(payload)
        for (const actual of actuals) {
          const values = this.originalRecordPayloadShape(source.valuesOf(actual))
          if (!values || !values.every((id) => payload.includes(id))) return trace('actual-originals-open', actual.getText())
          const layout = this.typeAt(actual)
          const relay = this.sequencedSidecarRelayOf(actual)
          if (relay) {
            const guarded = this.originalRecordPayloadShape(source.guardedFieldReadValuesOf(relay.read))
            const physical = this.physicalOwnFieldCarrierAt(relay.read)
            if (physical !== null && this.containsDynamicCarrier(physical) && this.hasNativeSidecarPayloadArms(physical, values)) {
              // The original field can transport an already-dynamic value.
              // A named record witness is insufficient to narrow that arm
              // away. Keep the existing tagged carrier through the relay.
              const shape = this.table.get(physical).shape
              if (shape.kind === 'union') for (const arm of shape.members) transport.add(arm)
              else transport.add(physical)
              relays.set(relay.binding, physical)
              if (watched) trace('native-field-transport', { read: relay.read.getText(), physical })
              continue
            }
            const held = this.mutableFieldReadTypeAt(relay.read) ?? this.typeAt(relay.read)
            if (
              guarded &&
              guarded.length === values.length &&
              guarded.every((id) => values.includes(id)) &&
              this.hasNativeSidecarPayloadArms(held, guarded)
            ) {
              const selected = guarded.length === 1 ? guarded[0]! : this.table.intern({ kind: 'union', members: guarded })
              relays.set(relay.binding, selected)
              if (watched) trace('actual-reaching-write', { read: relay.read.getText(), held, selected })
              continue
            }
            if (watched) trace('reaching-field-layout-missing-original', { read: relay.read.getText(), held, guarded, values })
          }
          if (!this.hasNativeSidecarPayloadArms(layout, values))
            return trace('actual-layout-missing-original', { actual: actual.getText(), layout, values })
          if (watched) trace('actual-layout', { actual: actual.getText(), layout, values })
        }
        const layout = transport.size === 1 ? [...transport][0]! : this.table.intern({ kind: 'union', members: [...transport] })
        if (watched) trace('projected', layout)
        return { type: layout, relays }
      })
    const type = proof?.type ?? null
    for (const [binding, layout] of proof?.relays ?? []) this.nativeSidecarRelays.set(binding, layout)
    if (sealed) this.nativeSidecarPayloadParameters.set(parameter, type)
    else this.nativeSidecarPayloadParameters.delete(parameter)
    return type
  }

  private projectNativeSidecarPayloadRead(node: ts.Node, carrier: StructuralTypeId): StructuralTypeId | null {
    const flow = this.flow
    if (
      !flow ||
      !this.sourceProof ||
      !ts.isIdentifier(node) ||
      (node.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      !this.table.reusable(carrier) ||
      this.table.isOpen(carrier) ||
      this.table.get(carrier).shape.kind !== 'union'
    )
      return null
    const known = this.nativeSidecarPayloadReads.get(node)
    if (known !== undefined && (known === null || this.table.reusable(known))) return known
    this.nativeSidecarPayloadReads.set(node, null)
    const target = this.sidecarPayloadStoreOfRead(node)
    if (!target) return null
    let sealed = false
    const result: StructuralTypeId | null = this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      sealed = true
      const source = sourceValueSessionOf(this.checker, flow)
      if (!source.nativeSidecarWriterOwnerTypesOf(target)) return null
      const payload = this.originalRecordPayloadShape(source.valuesOf(node))
      if (!payload || !this.hasNativeSidecarPayloadArms(carrier, payload)) return null
      return payload.length === 1 ? payload[0]! : this.table.intern({ kind: 'union', members: payload })
    })
    if (sealed) this.nativeSidecarPayloadReads.set(node, result)
    else this.nativeSidecarPayloadReads.delete(node)
    return result
  }
  private readonly returnedRecordParameters = new WeakMap<ts.ParameterDeclaration, StructuralTypeId | null>()
  private readonly returnedRecordParameterCells = new WeakMap<ts.ParameterDeclaration, ts.VariableDeclaration>()

  private lateReturnedRecordParameterTypeAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof || (!ts.isParameter(node) && !ts.isIdentifier(node))) return null
    const parameter = ts.isParameter(node) ? node : flow.targetOf(node)?.declaration
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      (parameter.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      !ts.isIdentifier(parameter.name) ||
      parameter.type ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length ||
      (this.checker.getTypeAtLocation(parameter).flags & ts.TypeFlags.Any) === 0
    )
      return null
    const known = this.returnedRecordParameters.get(parameter)
    if (known !== undefined && (known === null || this.table.reusable(known))) return known
    const factoryState = returnedRecordBindingOf(flow, parameter.parent) === parameter
    const references = flow.referencesToDeclaration(parameter)
    const erased = this.parameters.typeAt(parameter)
    const collectionCallback = (reference: ts.Node): boolean => {
      const value = outermostErasureOf(reference)
      const call = value.parent
      return (
        ts.isCallExpression(call) &&
        call.arguments[0] === value &&
        ts.isPropertyAccessExpression(call.expression) &&
        call.expression.name.text === 'forEach'
      )
    }
    const readsRecord =
      !factoryState &&
      (!erased || (erased.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0) &&
      flow.referencesToDeclaration(parameter.parent).some((reference) => {
        if (collectionCallback(reference)) return true
        const callee = outermostErasureOf(reference)
        const call = callee.parent
        if (!ts.isCallExpression(call) || call.expression !== callee || call.arguments.some(ts.isSpreadElement)) return false
        const argument = call.arguments[runtimeParametersOf(parameter.parent).indexOf(parameter)]
        if (!argument) return false
        const actual = unwrapErasedExpression(argument)
        if (!ts.isIdentifier(actual)) return false
        const binding = flow.targetOf(actual)?.declaration
        return (
          !!binding &&
          ((ts.isVariableDeclaration(binding) &&
            binding.initializer?.kind === ts.SyntaxKind.NullKeyword &&
            ts.isVariableStatement(binding.parent.parent) &&
            ts.isSourceFile(binding.parent.parent.parent)) ||
            (ts.isParameter(binding) && flow.referencesToDeclaration(binding.parent).some(collectionCallback)))
        )
      })
    const returnedField = references.some((reference) => {
      const read = reference.parent
      if (!ts.isPropertyAccessExpression(read) || ts.isPropertyAccessChain(read) || read.expression !== reference) return false
      const array = read.parent
      return (
        ts.isArrayLiteralExpression(array) &&
        ts.isReturnStatement(array.parent) &&
        array.parent.expression === array &&
        ts.findAncestor(array, ts.isFunctionLike) === parameter.parent
      )
    })
    const returnedObjectPayload = references.find((reference) => {
      const read = outermostErasureOf(reference)
      const entry = read.parent
      if (!ts.isPropertyAssignment(entry) || entry.initializer !== read || !ts.isObjectLiteralExpression(entry.parent)) return false
      const literal = outermostErasureOf(entry.parent)
      return (
        ts.isReturnStatement(literal.parent) &&
        literal.parent.expression === literal &&
        ts.findAncestor(literal.parent, ts.isFunctionLike) === parameter.parent
      )
    })
    const snapshotReferences = returnedObjectPayload
      ? references.filter((reference) => reference !== parameter.name && reference !== returnedObjectPayload)
      : []
    const reference = snapshotReferences.length === 1 ? snapshotReferences[0] : undefined
    const access = reference?.parent
    const snapshot =
      access &&
      ts.isPropertyAccessExpression(access) &&
      !ts.isPropertyAccessChain(access) &&
      access.expression === reference &&
      ts.findAncestor(access, ts.isFunctionLike) === parameter.parent &&
      returnedObjectTestsMemberSnapshotAbsence(access, this.checker)
        ? access
        : null
    if (!factoryState && !readsRecord && !returnedField && !snapshot) return null
    this.returnedRecordParameters.set(parameter, null)
    let sealed = false
    const type = this.sourceProof(() => {
      if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
      sealed = true
      const session = sourceValueSessionOf(this.checker, flow)
      if (factoryState) {
        if (this.privateRecordFactoryResultAt(parameter.parent) === null) return null
        const carriers = this.originalRecordPayloadShape(session.parameterValuesOf(parameter))
        return carriers ? (carriers.length === 1 ? carriers[0]! : this.table.intern({ kind: 'union', members: carriers })) : null
      }
      if (readsRecord && !returnedField && !snapshot) {
        const values = session.parameterValuesOf(parameter)
        const original = values?.find(ts.isObjectLiteralExpression)
        const factory = original && ts.findAncestor(original, ts.isFunctionLike)
        if (!factory || this.privateRecordFactoryResultAt(factory) === null) return null
        // Every entered call and later rebinding must admit the same exact
        // record layout. The source query closes direct and collection calls
        // together and refuses an unknown caller or replacement writer.
        const carriers = this.originalRecordPayloadShape(values)
        return carriers ? (carriers.length === 1 ? carriers[0]! : this.table.intern({ kind: 'union', members: carriers })) : null
      }
      const actuals = session.closedParameterEntrySourcesOf(parameter)
      if (!actuals?.length || actuals.length > 8) return null
      if (returnedObjectPayload && snapshot) {
        if (!session.literalMemberGetIsAbsent(snapshot)) return null
        const values = session.valuesOf(returnedObjectPayload)
        const original = values?.[0]
        if (
          values?.length !== 1 ||
          !original ||
          !ts.isObjectLiteralExpression(original) ||
          (original.flags & ts.NodeFlags.Synthesized) !== 0
        )
          return null
        const layout = this.typeAt(original)
        if (!this.table.reusable(layout) || this.table.isOpen(layout)) return null
        const shape = this.table.get(layout).shape
        if ((shape.kind !== 'object' || shape.membersDropped || shape.members.length === 0) && shape.kind !== 'object-anchor') return null
        return actuals.every((actual) => this.typeAt(actual) === layout) ? layout : null
      }
      const members = new Set<StructuralTypeId>()
      let hasRecord = false
      const cellLayouts = new Map<ts.VariableDeclaration, StructuralTypeId>()
      const include = (id: StructuralTypeId): boolean => {
        if (!this.table.reusable(id) || this.table.isOpen(id)) return false
        const shape = this.table.get(id).shape
        if (shape.kind === 'union') return shape.members.every(include)
        if ((shape.kind === 'object' && !shape.membersDropped && shape.members.length > 0) || shape.kind === 'object-anchor')
          hasRecord = true
        else if (shape.kind !== 'primitive' || (shape.primitive !== 'null' && shape.primitive !== 'undefined')) return false
        members.add(id)
        return true
      }
      for (const actual of actuals) {
        const value = unwrapErasedExpression(actual)
        const declaration = ts.isIdentifier(value) ? flow.targetOf(value)?.declaration : undefined
        const local = declaration && ts.isVariableDeclaration(declaration) ? declaration : null
        const initializer = local ? local.initializer : value
        if (!initializer || !ts.isCallExpression(initializer) || ts.isCallChain(initializer)) return null
        if (
          local &&
          (!ts.isIdentifier(value) ||
            local.type ||
            ts.getJSDocType(local) ||
            !variableInitializationPrecedesRead(this.checker, flow, local, value) ||
            flow.writesToDeclaration(local).some((write) => write.slot === 'whole' && write.value !== initializer))
        )
          return null
        // The already-published call result and its actual argument must
        // agree. Carry that storage, without an assertion or backing change.
        const carrier = this.typeAt(actual)
        if (carrier !== this.typeAt(initializer)) return null
        const moduleCell = this.moduleDataCellForReturnedCall(initializer)
        if (moduleCell !== null && this.closedRecordCallResultAt(initializer) === carrier) cellLayouts.set(moduleCell, carrier)
        else if (!include(carrier)) return null
      }
      if (!hasRecord && cellLayouts.size === 0) return null
      if (!hasRecord && members.size === 0 && cellLayouts.size === 1) {
        const [cell, layout] = [...cellLayouts][0]!
        this.returnedRecordParameterCells.set(parameter, cell)
        return layout
      }
      for (const cell of cellLayouts.values()) {
        const shape = this.table.get(cell).shape
        if (shape.kind === 'union') for (const arm of shape.members) members.add(arm)
        else members.add(cell)
      }
      return members.size === 1 ? [...members][0]! : this.table.intern({ kind: 'union', members: [...members] })
    })
    if (type === null) this.returnedRecordParameterCells.delete(parameter)
    if (sealed) this.returnedRecordParameters.set(parameter, type)
    else this.returnedRecordParameters.delete(parameter)
    return type
  }
  private readonly physicalFieldComparisonFormals = new WeakMap<ts.ParameterDeclaration, StructuralTypeId>()
  private readonly activePhysicalFieldComparisonFormals = new WeakSet<ts.ParameterDeclaration>()

  private physicalFieldComparisonFormalAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof) return null
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : undefined
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      !ts.isIdentifier(parameter.name) ||
      parameter.type ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length > 0 ||
      (parameter.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      this.activePhysicalFieldComparisonFormals.has(parameter)
    )
      return null
    const known = this.physicalFieldComparisonFormals.get(parameter)
    if (known && this.table.reusable(known)) return known
    let comparesNumber = false
    for (const reference of flow.referencesToDeclaration(parameter)) {
      if (reference === parameter.name) continue
      const value = outermostErasureOf(reference)
      const comparison = value.parent
      if (
        !ts.isBinaryExpression(comparison) ||
        (comparison.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
          comparison.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
      )
        return null
      const other = comparison.left === value ? comparison.right : comparison.left
      if (!ts.isNumericLiteral(unwrapErasedExpression(other))) return null
      comparesNumber = true
    }
    if (!comparesNumber) return null
    this.activePhysicalFieldComparisonFormals.add(parameter)
    try {
      const result = this.sourceProof(() => {
        if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
        const actuals = sourceValueSessionOf(this.checker, flow).closedParameterEntrySourcesOf(parameter)
        if (actuals?.length !== 1) return null
        const actual = unwrapErasedExpression(actuals[0]!)
        if (
          !ts.isPropertyAccessExpression(actual) ||
          ts.isPropertyAccessChain(actual) ||
          (this.checker.getTypeAtLocation(actual).flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Any)) === 0
        )
          return null
        const carrier = this.typeAt(actual)
        // A shared mutable slot may also be genuinely dynamic. Pass
        // through its existing value for the comparison, without first
        // asserting that the initializer is its only possible value.
        const field = this.physicalOwnFieldCarrierAt(actual)
        if (field && this.containsDynamicCarrier(field) && !this.table.isOpen(carrier) && this.table.reusable(carrier)) {
          if (this.containsDynamicCarrier(carrier)) return carrier
          if (carrier === this.typeOf(this.checker.getNullType())) return field
        }
        if (!this.table.reusable(carrier) || this.table.isOpen(carrier) || this.table.get(carrier).shape.kind !== 'union') return null
        let hasNumber = false
        const closed = (id: StructuralTypeId): boolean => {
          if (!this.table.reusable(id) || this.table.isOpen(id)) return false
          const shape = this.table.get(id).shape
          if (shape.kind === 'union') return shape.members.every(closed)
          if (shape.kind === 'primitive') {
            hasNumber ||= shape.primitive === 'number'
            return !['any', 'unknown', 'never'].includes(shape.primitive)
          }
          hasNumber ||= shape.kind === 'literal' && shape.primitive === 'number'
          return true
        }
        // The checker sees only this field's initializer. The already
        // evaluated Get has the slot's native storage layout, whose numeric
        // arm is observable in the callee's strict comparison.
        return closed(carrier) && hasNumber ? carrier : null
      })
      if (result !== null) this.physicalFieldComparisonFormals.set(parameter, result)
      return result
    } finally {
      this.activePhysicalFieldComparisonFormals.delete(parameter)
    }
  }

  private readonly physicalNamedReadFormals = new WeakMap<ts.ParameterDeclaration, StructuralTypeId>()
  private readonly activePhysicalNamedReadFormals = new WeakSet<ts.ParameterDeclaration>()
  private readonly physicalNamedReadMembers = new WeakMap<ts.ParameterDeclaration, readonly string[]>()

  private physicalNamedReadFormalAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof) return null
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : undefined
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      !ts.isIdentifier(parameter.name) ||
      parameter.type ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length > 0 ||
      (parameter.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      (this.checker.getTypeAtLocation(parameter).flags & ts.TypeFlags.Any) === 0 ||
      this.activePhysicalNamedReadFormals.has(parameter)
    )
      return null
    const known = this.physicalNamedReadFormals.get(parameter)
    if (known && this.table.reusable(known)) return known
    const settled = this.parameters.typeAt(parameter)
    if (settled && (settled.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0)
      return null
    const ownerName = parameter.parent.name?.text
    let members = this.physicalNamedReadMembers.get(parameter)
    if (members === undefined) {
      const names = new Set<string>()
      for (const reference of flow.referencesToDeclaration(parameter)) {
        if (reference === parameter.name) continue
        const read = outermostErasureOf(reference)
        const access = read.parent
        if (!ts.isPropertyAccessExpression(access) || ts.isPropertyAccessChain(access) || access.expression !== read) continue
        const observed = outermostErasureOf(access)
        if (
          ts.isPropertyAccessExpression(observed.parent) &&
          observed.parent.expression === observed &&
          ts.findAncestor(reference, ts.isFunctionLike) === parameter.parent
        )
          names.add(access.name.text)
      }
      members = [...names]
      this.physicalNamedReadMembers.set(parameter, members)
    }
    if (!members.some((name) => sourceNativeResultPropertyKnown(flow, name))) return null

    this.activePhysicalNamedReadFormals.add(parameter)
    try {
      const result = this.sourceProof(() => {
        if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
        const actuals = sourceValueSessionOf(this.checker, flow).closedParameterEntrySourcesOf(parameter)
        if (!actuals?.length || actuals.length > 8) return null
        const members = new Set<StructuralTypeId>()
        let present = false
        const add = (id: StructuralTypeId): boolean => {
          if (!this.table.reusable(id) || this.table.isOpen(id)) return false
          const shape = this.table.get(id).shape
          if (shape.kind === 'union') return shape.members.every(add)
          if (shape.kind === 'declared') present = true
          else if (shape.kind !== 'primitive' || (shape.primitive !== 'null' && shape.primitive !== 'undefined')) return false
          members.add(id)
          return true
        }
        // The provider-backed read nominates the query. The independently
        // closed entry's existing carriers, including nullish arms, decide it.
        for (const actual of actuals) {
          if (readsStatedDynamicValue(this.parameters.statedTypeAt, actual)) return null
          const carrier = this.typeAt(actual)
          if (ownerName && process.env.GEA_DEBUG_NATIVE_READ_RELAY === ownerName)
            console.error(
              '[NATIVE-READ-RELAY]',
              actual.getText(),
              carrier,
              this.table.reusable(carrier) && !this.table.isOpen(carrier) ? this.table.get(carrier).shape.kind : 'unavailable'
            )
          if (!add(carrier)) return null
        }
        if (!present) return null
        return members.size === 1 ? [...members][0]! : this.table.intern({ kind: 'union', members: [...members] })
      })
      if (result !== null) this.physicalNamedReadFormals.set(parameter, result)
      return result
    } finally {
      this.activePhysicalNamedReadFormals.delete(parameter)
    }
  }

  private lateSourceParameterTypeAt(node: ts.Node): StructuralTypeId | null {
    if (!this.nativeSourceLayoutTypeAt || (!ts.isParameter(node) && !ts.isIdentifier(node))) return null
    const declaration = ts.isParameter(node) ? node : this.flow?.targetOf(node)?.declaration
    if (!declaration || !ts.isParameter(declaration)) return null
    const recovered = this.nativeSourceLayoutTypeAt(declaration)
    if (!recovered) return null
    return (ts.isIdentifier(node) ? this.lateSourceParameterArgumentTypeAt(node, recovered) : null) ?? this.typeOf(recovered)
  }
  private readonly sourceSelectedParameters = new WeakMap<
    ts.ParameterDeclaration,
    { readonly storage: StructuralTypeId; readonly reads: ReadonlyMap<ts.Identifier, StructuralTypeId> } | null
  >()
  private sourceOriginTransportTypeAt(root: ts.Node): StructuralTypeId | null {
    const type =
      root.kind === ts.SyntaxKind.NullKeyword
        ? this.typeOf(this.checker.getNullType())
        : ts.isVoidExpression(root)
          ? this.typeOf(this.checker.getUndefinedType())
          : ts.isStringLiteralLike(root)
            ? this.typeOf(this.checker.getStringType())
            : ts.isNumericLiteral(root)
              ? this.typeOf(this.checker.getNumberType())
              : root.kind === ts.SyntaxKind.TrueKeyword || root.kind === ts.SyntaxKind.FalseKeyword
                ? this.typeOf(this.checker.getBooleanType())
                : root.parent && (root.flags & ts.NodeFlags.Synthesized) === 0
                  ? this.typeAt(root)
                  : null
    return type !== null && this.table.reusable(type) && !this.table.isOpen(type) && !this.containsDynamicCarrier(type) ? type : null
  }
  private sourceSelectedParameterTypeAt(node: ts.Node): StructuralTypeId | null {
    const flow = this.flow
    if (!flow || !this.sourceProof) return null
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : undefined
    const trace =
      sourceSelectedParameterWatch && parameter && ts.isParameter(parameter)
        ? (stage: string, detail?: string) => traceSourceSelectedParameter(parameter, node, stage, detail)
        : undefined
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !parameter.parent ||
      (parameter.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      !ts.isIdentifier(parameter.name) ||
      parameter.type ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length ||
      (this.checker.getTypeAtLocation(parameter).flags & ts.TypeFlags.Any) === 0
    ) {
      trace?.('formal not eligible', parameter ? String(this.checker.getTypeAtLocation(parameter).flags) : '')
      return null
    }
    const body = parameter.parent
    const returned = ts.isFunctionExpression(body) ? outermostErasureOf(body) : null
    const returnedClosure = returned && returned.parent && ts.isReturnStatement(returned.parent) && returned.parent.expression === returned
    if (!ts.isFunctionDeclaration(body) && !returnedClosure) return null
    const known = this.sourceSelectedParameters.get(parameter)
    if (known !== undefined && (known === null || this.table.reusable(known.storage))) {
      trace?.('cached', known?.storage ?? 'open')
      return known === null ? null : ((ts.isIdentifier(node) ? known.reads.get(node) : undefined) ?? known.storage)
    }
    const stated = (expression: ts.Expression): boolean => {
      if (readsStatedDynamicValue(this.parameters.statedTypeAt, expression)) return true
      let written = expression
      while (ts.isParenthesizedExpression(written) || ts.isNonNullExpression(written) || ts.isSatisfiesExpression(written)) {
        if (ts.isParenthesizedExpression(written) && ts.getJSDocTypeTag(written)) return true
        written = written.expression
      }
      return ts.isAsExpression(written) || ts.isTypeAssertionExpression(written)
    }
    const writes = flow.writesToDeclaration(parameter).filter((write) => write.slot === 'whole' && write.edge !== 'call-argument')
    if (
      !writes.every(
        (write) =>
          write.edge === 'identifier-assignment' &&
          write.value &&
          ts.findAncestor(write.site, ts.isFunctionLike) === parameter.parent &&
          !stated(write.value)
      )
    ) {
      trace?.('open rebinding or stated RHS')
      return null
    }
    const uses = flow.referencesToDeclaration(parameter).filter((reference) => reference !== parameter.name)
    const references = uses.filter(
      (reference): reference is ts.Identifier =>
        ts.isIdentifier(reference) &&
        ts.findAncestor(reference, ts.isFunctionLike) === parameter.parent &&
        !writes.some((write) => ts.isBinaryExpression(write.site) && unwrapErasedExpression(write.site.left) === reference) &&
        !stated(outermostErasureOf(reference) as ts.Expression)
    )
    const relays: { readonly call: ts.CallExpression; readonly index: number; readonly direct?: ts.FunctionDeclaration }[] = []
    if (!writes.length && uses.length === references.length && (!returnedClosure || references.length === 1)) {
      for (const reference of references) {
        const call = reference.parent
        if (
          !call ||
          !ts.isCallExpression(call) ||
          ts.isCallChain(call) ||
          call.arguments.some(ts.isSpreadElement) ||
          !ts.isIdentifier(call.expression)
        )
          continue
        const index = call.arguments.indexOf(reference)
        if (index < 0) continue
        const binding = flow.targetOf(call.expression)?.declaration
        if (returnedClosure && binding && ts.isFunctionDeclaration(binding)) relays.push({ call, index, direct: binding })
        else if (
          !returnedClosure &&
          binding &&
          ts.isVariableDeclaration(binding) &&
          binding.initializer &&
          ts.isCallExpression(unwrapErasedExpression(binding.initializer))
        )
          relays.push({ call, index })
      }
    }
    const forwardsWholeEntry = relays.length > 0 && relays.length === uses.length
    if (returnedClosure && !forwardsWholeEntry) return null
    const stores = writes.length
      ? references.filter((reference) => {
          const store = reference.parent
          return (
            !!store &&
            ts.isBinaryExpression(store) &&
            store.right === reference &&
            store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isPropertyAccessExpression(store.left) &&
            !ts.isPropertyAccessChain(store.left) &&
            !sequencedBindingValueOf(flow, reference, parameter) &&
            !dominatingBindingValueOf(flow, reference, parameter)
          )
        })
      : []
    const actualReads = references.filter((reference) => {
      const call = reference.parent
      if (!call || !ts.isCallExpression(call) || !call.arguments.includes(reference) || !ts.isIdentifier(call.expression)) return false
      const owner = ts.findAncestor(call, (ancestor) => ts.isCaseClause(ancestor) || ts.isFunctionLike(ancestor))
      return !!owner && ts.isCaseClause(owner)
    })
    this.sourceSelectedParameters.set(parameter, null)
    trace?.('candidates', `stores=${stores.length} actuals=${actualReads.length} relays=${relays.length} writes=${writes.length}`)
    if (!stores.length && !actualReads.length && !forwardsWholeEntry) return null
    let sealed = false
    const proof = this.sourceProof(() => {
      const ledger = deferredIntrinsicProtocolLedgerOf(flow)
      if (!ledger?.sealedQueryAcceptance()) {
        trace?.('before seal')
        return null
      }
      sealed = true
      const source = sourceValueSessionOf(this.checker, flow)
      const guardedCalls = new Map<ts.Identifier, StructuralTypeId>()
      for (const read of actualReads) {
        const type = ledger.guard(
          () => {
            const target = source.guardedOwnDataReceiverArgumentTypeOf(read)
            return target && source.closedParameterEntrySourcesOf(parameter, read)?.length ? target : null
          },
          (value) => value !== null
        )
        if (type !== null) guardedCalls.set(read, this.typeOf(type))
      }
      if (!stores.length && !guardedCalls.size && !forwardsWholeEntry) return null
      const inputs = source.closedParameterEntrySourcesOf(parameter, undefined, true)
      if (!inputs?.length || inputs.some(stated)) {
        trace?.('open or stated entries', `entries=${inputs?.length ?? 'open'}`)
        return null
      }
      const full = source.parameterValuesOf(parameter)
      if (!full?.length) {
        trace?.('open formal origins', `entries=${inputs.length} origins=${full?.length ?? 'open'}`)
        return null
      }
      const ids = new Map<ts.Node, StructuralTypeId>()
      for (const root of full) {
        const type = this.sourceOriginTransportTypeAt(root)
        if (type === null) {
          trace?.('open origin carrier', ts.SyntaxKind[root.kind])
          return null
        }
        ids.set(root, type)
      }
      const held = new Set(ids.values())
      trace?.('formal carriers', [...held].join(','))
      if (held.size < 2) return null
      const storage = this.table.intern({ kind: 'union', members: [...held] })
      if (forwardsWholeEntry) {
        const admissible = ledger.guard(
          () =>
            relays.every(({ call, index, direct }) => {
              const targets = direct ? [direct] : source.invocationTargetsOf(call)
              if (!targets?.length) return false
              return targets.every((body) => {
                const formal = runtimeParametersOf(body)[index]
                if (!formal) return false
                // An aliased call can relay to an already authenticated
                // returned closure. It does not get to pick an ABI from the
                // ambient checker spelling of that callable.
                const target = direct ? this.typeAt(formal) : this.sourceSelectedParameterTypeAt(formal)
                if (target === null || !this.table.reusable(target) || this.table.isOpen(target) || this.containsDynamicCarrier(target))
                  return false
                const shape = this.table.get(target).shape
                const arms = shape.kind === 'union' ? new Set(shape.members) : new Set([target])
                return [...held].every((member) => arms.has(member))
              })
            }),
          Boolean
        )
        if (admissible) return { storage, reads: new Map() }
        if (!stores.length && !guardedCalls.size) return null
      }
      const selected = new Map<ts.Identifier, StructuralTypeId>()
      const publishRead = (read: ts.Identifier, expected?: StructuralTypeId): void => {
        const layout = ledger.guard(
          () => {
            const origins = source.valuesOf(read)
            if (!origins?.length) {
              trace?.('open store read origins', `origins=${origins?.length ?? 'open'}`)
              return null
            }
            const carriers = new Set<StructuralTypeId>()
            for (const origin of origins) {
              const carrier = ids.get(origin)
              if (carrier === undefined) {
                trace?.('store origin outside formal', ts.SyntaxKind[origin.kind])
                return null
              }
              carriers.add(carrier)
            }
            if (carriers.size === held.size) {
              // A guarded rebinding need not narrow the value at this store.
              // If none of its RHS expressions complete normally, the
              // closed entry domain reaches the Set unchanged.
              if (
                !stores.includes(read) ||
                !isStrictContext(read, flow.buildIsStrict) ||
                !writes.every((write) => source.hasNoNormalValue(write.value!))
              ) {
                trace?.('equal carrier domain without abrupt rebinding')
                return null
              }
            }
            const layout = carriers.size === 1 ? [...carriers][0]! : this.table.intern({ kind: 'union', members: [...carriers] })
            return expected === undefined || layout === expected ? layout : null
          },
          (layout) => layout !== null
        )
        if (layout !== null) selected.set(read, layout)
      }
      for (const store of stores) publishRead(store)
      for (const [actual, type] of guardedCalls) publishRead(actual, type)
      if (!selected.size) return null
      for (const read of references) if (!stores.includes(read) && !guardedCalls.has(read)) publishRead(read)
      return { storage, reads: selected }
    })
    if (!sealed) this.sourceSelectedParameters.delete(parameter)
    else this.sourceSelectedParameters.set(parameter, proof)
    trace?.('result', proof?.storage ?? (sealed ? 'open after seal' : 'open before seal'))
    return proof === null ? null : ((ts.isIdentifier(node) ? proof.reads.get(node) : undefined) ?? proof.storage)
  }
  private sourceSelectedParameterReadTypeAt(node: ts.Identifier): StructuralTypeId | null {
    const binding = this.flow?.targetOf(node)?.declaration
    if (!binding || !ts.isParameter(binding)) return null
    this.sourceSelectedParameterTypeAt(binding)
    return this.sourceSelectedParameters.get(binding)?.reads.get(node) ?? null
  }
  private lateSourceParameterArgumentTypeAt(node: ts.Identifier, stored?: ts.Type): StructuralTypeId | null {
    if (!this.nativeSourceLayoutTypeAt || !ts.isCallExpression(node.parent) || !node.parent.arguments.includes(node)) return null
    const declaration = this.flow?.targetOf(node)?.declaration
    if (!declaration || !ts.isParameter(declaration)) return null
    const carrier = stored ?? this.nativeSourceLayoutTypeAt(declaration)
    if (!carrier) return null
    const narrowed = this.nativeSourceLayoutTypeAt(node)
    return narrowed && narrowed !== carrier && this.checker.isTypeAssignableTo(narrowed, carrier) ? this.typeOf(narrowed) : null
  }
  rawTypeAt(node: ts.Node): ts.Type {
    // A binding pattern is the reference half of binding its source and has no
    // independent value type. TypeScript does not support every direct
    // `getTypeAtLocation` query on these pattern nodes, so expose the same raw
    // source type that `typeAt` above interns.
    if (ts.isArrayBindingPattern(node) || ts.isObjectBindingPattern(node)) {
      const parent = node.parent
      if (ts.isVariableDeclaration(parent) && parent.initializer) return this.rawTypeAt(parent.initializer)
      if (ts.isParameter(parent) || ts.isBindingElement(parent)) return this.rawTypeAt(parent)
    }
    return this.absentSubstitutedTypeAt(node)
  }

  resolvedSignatureTypeOf(signature: ts.Signature, kind: 'call' | 'construct', resultOverride?: ts.Type): StructuralTypeId {
    return this.table.intern({
      kind: 'signature',
      call: kind === 'call' ? [this.signatureOf(signature, resultOverride)] : [],
      construct: kind === 'construct' ? [this.signatureOf(signature, resultOverride)] : []
    })
  }

  private settledParameterTypeAt(node: ts.Node, current: StructuralTypeId): StructuralTypeId {
    if ((!ts.isParameter(node) && !ts.isIdentifier(node)) || this.table.isOpen(current)) return current
    const layout = this.table.get(current).shape
    // Exhausting the declared alternatives answers reachability, not the
    // contents of the parameter cell. A caller can pass a different string
    // through an enum assertion, and a fallback must still observe it.
    if (layout.kind === 'primitive' && layout.primitive === 'never' && ts.isIdentifier(node)) {
      const parameter = this.flow?.targetOf(node)?.declaration
      if (
        parameter &&
        ts.isParameter(parameter) &&
        ts.isIdentifier(parameter.name) &&
        node !== parameter.name &&
        parameter.type &&
        !parameter.questionToken &&
        !parameter.dotDotDotToken &&
        !parameter.initializer
      ) {
        const declared = this.checker.getTypeAtLocation(parameter)
        if (
          declared.isUnion() &&
          (declared.types.every((arm) => arm.isStringLiteral()) || declared.types.every((arm) => arm.isNumberLiteral()))
        )
          return this.typeAt(parameter)
      }
    }
    if (layout.kind !== 'primitive' || (layout.primitive !== 'any' && layout.primitive !== 'unknown')) return current
    const parameter = ts.isParameter(node) ? node : this.flow?.targetOf(node)?.declaration
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      parameter.type ||
      ts.getJSDocType(parameter) ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      !ts.isIdentifier(parameter.name) ||
      (parameter.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0
    )
      return current
    const bound = this.parameters.typeAt(parameter)
    const arms = this.parameters.unionArmsAt(parameter)
    if (bound === null && arms === null) return current
    if (node !== parameter && node !== parameter.name) {
      // Only a read the settled census agrees still denotes this layout
      // can share it. A narrower read or another write remains point-valued.
      const readArms = arms && this.parameters.unionArmsAt(node)
      if (
        this.parameters.typeAt(node) !== bound ||
        (arms && (!readArms || arms.length !== readArms.length || arms.some((arm, index) => arm !== readArms[index])))
      )
        return current
    }
    // A plain parameter initializes its cell directly from the incoming frame.
    // Once the census binds this unstated JS parameter, use the signature's
    // own parameter selection even if an earlier generic layout lookup fell
    // back to the checker before that entry storage was available.
    const symbol = this.checker.getSymbolAtLocation(parameter.name)
    if (!symbol) return current
    const cell = this.structuralParts.parameterOf(symbol).type
    // The census agrees this read denotes the cell, but a guard the checker
    // saw may still have narrowed it: under `Array.isArray(shapes)` the read
    // is `any[]`, and only the cell's array arm can be what it holds.
    return ts.isIdentifier(node) && node !== parameter.name
      ? narrowedUnionReadOf(this.checker, this.table, node, parameter.name, cell)
      : cell
  }

  toMapper(): StructuralMapper {
    const mapper: StructuralMapper = {
      forSpecialization: this.mapperFor,
      substituteTypeParameter: this.substituteTypeParameter,
      typeOf: (a0) => this.typeOf(a0),
      typeAt: (a0) => this.typeAt(a0),
      nativeSidecarPayloadMemberReadCandidateAt: this.nativeSidecarPayloadMemberReadCandidateAt,
      nativeSidecarRelayPropertyTypeAt: this.nativeSidecarRelayPropertyTypeAt,
      indexedStorageTypeAt: (a0) => this.indexedStorageTypeAt(a0),
      sizedArrayAllocationTypeAt: this.sizedArrayAllocationTypeAt,
      indexedStorageResultAt: (a0) => this.indexedStorageResultAt(a0),
      inferredArrayCallResultAt: this.inferredArrayCallResultAt,
      freshReturnedArrayBindingAt: this.freshReturnedArrayBindingAt,
      freshReturnedArrayIndexAt: (node) => this.freshReturnedArrayIndexAt(node),
      erasedArrayPatternCallResultAt: this.erasedArrayPatternCallResultAt,
      typeofCallableChoiceCallResultAt: this.typeofCallableChoiceCallResultAt,
      freshCopyCallResultAt: this.freshCopyCallResultAt,
      closedRecordCallResultAt: this.closedRecordCallResultAt,
      moduleDataCellForReceiver: this.moduleDataCellForReceiver,
      nativeStringCallResultAt: this.nativeStringCallResultAt,
      jsonStringifyMayHaveNoJsonFormAt: this.jsonStringifyMayHaveNoJsonFormAt,
      statedAnyBindingLayoutAt: this.anyBindingConsumerLayoutAt,
      mutableMethodStorageTypeAt: this.mutableMethods.storageTypeAt,
      mutableMethodReadTypeAt: this.mutableMethods.readTypeAt,
      mutableFieldStorageTypeOf: this.mutableFieldStorageTypeOf,
      mutableFieldReadTypeAt: this.mutableFieldReadTypeAt,
      mutableConstructedReceiverAt: this.mutableFields.constructedReceiverAt,
      propertySnapshotTypeAt: this.propertySnapshotTypeAt,
      ordinaryNamedDataReadAt: this.mutableFields.ordinaryNamedDataReadAt,
      ordinaryNamedDataWriteAt: this.mutableFields.ordinaryNamedDataWriteAt,
      bindingReadNarrowingAt: this.bindingReadNarrowingAt,
      boundCallResultAt: (a0) => this.boundCallResultAt(a0),
      finiteAppliedBindReceiverAt: this.finiteAppliedBindReceiverAt,
      constructResultAt: this.constructResultAt,
      ordinaryOwnCallableInvocationAt: this.ordinaryOwnCallableInvocationAt,
      evolvingArrayMemberTypeAt: (a0) => this.evolvingArrayMemberTypeAt(a0),
      objectDescriptorReturnTypeAt: (a0) => this.objectDescriptorReturnTypeAt(a0),
      returnsArrayLiteralAt: (call) =>
        this.directInferredCallResultAt(call, (declaration) => {
          if (
            !declaration.body ||
            declaration.body.statements.length !== 1 ||
            declaration.asteriskToken ||
            (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Async) !== 0 ||
            (!ts.isExternalModule(declaration.getSourceFile()) && !ts.findAncestor(declaration, ts.isFunctionLike))
          )
            return null
          const statement = declaration.body.statements[0]!
          return ts.isReturnStatement(statement) &&
            statement.expression &&
            ts.isArrayLiteralExpression(unwrapErasedExpression(statement.expression))
            ? true
            : null
        }) === true,
      assignedArrayAt: (call) => this.assignedArrayAt(call),
      privateSpreadArray: (use) => this.privateSpreadArray(use),
      instanceTypeAt: (node) => {
        if (!ts.isClassExpression(node)) return this.typeAt(node)
        const construct = this.checker.getTypeAtLocation(node).getConstructSignatures()[0]
        return construct ? this.typeOf(construct.getReturnType()) : this.typeAt(node)
      },
      valueTypeAt: (node) => {
        const primitive = this.capturedPrimitiveCellAt(node)
        if (primitive !== null) return primitive
        const native = this.nativeSourceLayoutTypeAt?.(node)
        if (native) return this.typeOf(native)
        const initializedArray = this.initializedArrayBindingTypeAt(node)
        if (initializedArray !== null) return initializedArray
        const localUnion = this.localUnionAt(node)
        if (localUnion) return localUnion
        const accessor = accessorSignatureOf(this.checker, node)
        if (accessor) return this.table.intern({ kind: 'signature', call: [this.signatureOf(accessor)], construct: [] })
        // An overload set's implementation declares the one signature that
        // physically exists -- see `implementationSignatureOf`. Asked before the
        // symbol-level answer below, which is every overload and no single
        // convention.
        const implementation = implementationSignatureOf(this.checker, node)
        if (implementation) return this.table.intern({ kind: 'signature', call: [this.signatureOf(implementation)], construct: [] })
        // A `?`-marked method WITH A BODY allocates its function object
        // unconditionally -- see `optionalMethodSignatureOf`. Asked before the
        // symbol-level answer below, which is `T | undefined` for an optional
        // member whether read through the symbol or the node, and states a
        // fact about READING the member, never about whether this declaration's
        // own allocation runs.
        const optionalMethod = optionalMethodSignatureOf(this.checker, node)
        if (optionalMethod) return this.table.intern({ kind: 'signature', call: [this.signatureOf(optionalMethod)], construct: [] })
        // A return census answers the RESULT of a callable declaration, never
        // the value allocated for the declaration itself. `layoutTypeAt` reads
        // that census for ordinary nodes, so asking it directly of an arrow or
        // function expression whose stated upper bound was refined returns the
        // concrete result type (an Array for `(): Iterable<T> => [...]`) and
        // would publish an Array allocation where the source allocates a
        // function. Rebuild the callable shape from its own signature here;
        // `signatureOf` consults the same composed census for the result slot,
        // preserving both facts without letting one replace the other.
        if (
          (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
          (this.parameters.typeAt(node) !== null || this.parameters.unionArmsAt(node) !== null)
        ) {
          const signature = this.checker.getSignatureFromDeclaration(node)
          if (signature) return this.table.intern({ kind: 'signature', call: [this.signatureOf(signature)], construct: [] })
        }
        const declared = declaredValueTypeOf(this.checker, node)
        if (declared) {
          // A binding ANNOTATED with an overloaded type but INITIALIZED with one
          // function has exactly one physical convention -- the initializer's.
          // `structural-parts.ts`'s `memberOf` already asks this for a member;
          // a module-level `const` is the same fact spelled at file scope, and
          // `export const parseBody: ParseBody = async (...)` over an
          // overloaded `ParseBody` is the case that showed the two answers apart.
          return this.typeOf(physicalInitializerTypeOf(this.checker, node, declared, this.parameters) ?? declared)
        }
        const layout = this.layoutTypeAt(node)
        // A function LITERAL contextually typed by an overload set. Only a
        // `function` declaration merges into several conventions; an arrow or a
        // function expression is one function with one signature, whatever the
        // position expecting it declares -- so the literal's own signature is
        // the answer, exactly as `implementationSignatureOf` above answers the
        // merged-declaration spelling of the same fact.
        //
        // The overload set is not always written as one. `[].map` over a UNION
        // of two array types resolves to a callback parameter that is the
        // INTERSECTION of the two arms' callbacks -- contravariance -- and an
        // intersection of callables is exactly an overload set.
        // `this.#matchResult[0].map(([[, route]]) => route)` over such a union
        // is that, and the arrow written there has one parameter list.
        //
        // Gated on the layout actually carrying more than one signature, so an
        // ordinary arrow keeps resolving through `layoutTypeAt` untouched.
        if (
          process.env.GEA_DEBUG_VALUETYPE &&
          (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
          node.getText().includes(process.env.GEA_DEBUG_VALUETYPE)
        ) {
          console.error('[DEBUG valueTypeAt]', node.getText().slice(0, 80))
          console.error('  declared(before):', declared)
          console.error('  layout sig count:', layout.getCallSignatures().length)
          console.error('  layout typeToString:', this.checker.typeToString(layout))
          const own = this.checker.getSignatureFromDeclaration(node)
          console.error('  own signature exists:', !!own)
          if (own) {
            for (const p of own.getParameters()) {
              const t = this.checker.getTypeOfSymbolAtLocation(p, node)
              console.error(
                '    param',
                p.getName(),
                this.checker.typeToString(t, undefined, ts.TypeFormatFlags.NoTruncation),
                'isTuple:',
                this.checker.isTupleType(t)
              )
            }
          }
        }
        // TRIED AND MEASURED DEAD (2026-09-03): widening this `> 1` gate to
        // also fire on an unannotated trailing rest -- `newResponse:
        // NewResponse = (...args) => ...` over an overloaded `NewResponse`, whose `layout` here is ONE
        // TypeScript-joined signature (`args_0: any, args_1?: any, args_2?:
        // unknown`), the checker's own collapse of a bare-rest literal against
        // several overloads, done before this function runs. Preferring `own`
        // there is a no-op: isolated A/B byte-identical -- `own`'s contextual type for the rest
        // parameter is EQUALLY `any`/`unknown`-degraded by that same join, so
        // `own`/`layout` are two views of one already-lossy checker answer,
        // not two to disagree between. Also checked: the call-site census
        // (`StructuralPartsInput.parameters`) never binds a rest parameter's
        // declaration either (`bound` null for every such `...args`,
        // confirmed directly). The richer per-position record `abiBlockers`
        // reports seeing comes from neither path -- likely the `args as
        // Parameters<NewResponse>` cast at its one use site, narrowing a
        // DIFFERENT operand. Separate work; do not retry this selection point.
        if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && layout.getCallSignatures().length > 1) {
          const own = this.checker.getSignatureFromDeclaration(node)
          if (own) return this.table.intern({ kind: 'signature', call: [this.signatureOf(own)], construct: [] })
        }
        return this.typeOf(layout)
      },
      resolvedSignatureTypeOf: (signature, kind, resultOverride) => this.resolvedSignatureTypeOf(signature, kind, resultOverride),
      rawTypeAt: (a0) => this.rawTypeAt(a0),
      patternReadTypeAt: (element) => this.parameters.patternReadTypeAt?.(element) ?? null,
      dictionaryAssignmentReadAt: (node) => this.freshDictionaries.absentReads.get(node),
      structuralDisagreements: this.disagreements,
      structuralFormViolations: this.preparedRules.formViolations,
      classCopies: () =>
        new Map([...this.classCopyKeys].map(([root, copies]) => [root, [...copies.values()].sort((a, b) => a.ordinal - b.ordinal)]))
    }
    // A declaration's value type gets the same absence its mentions do (`typeAt`
    // above); only a build without `strictNullChecks` supplies a census at all.
    if (this.sloppyAbsence === noSloppyAbsence && this.suppressedWrites === emptySuppressedWriteArmCensus) return mapper
    return {
      ...mapper,
      valueTypeAt: (node) =>
        this.withForeignArms(this.withSloppyAbsence(node, mapper.valueTypeAt(node)), this.suppressedWrites.armsAt(node))
    }
  }
}

const buildMapper = (
  checker: ts.TypeChecker,
  identities: IdentityTable,
  table: StructuralTypeTable,
  instantiations: InstantiationCensus,
  specializations: SpecializationCensus,
  path: SpecializationPath,
  bindingPath: SpecializationPath,
  mapperFor: (path: SpecializationPath, bindingPath?: SpecializationPath) => StructuralMapper,
  programParameters: ParameterBindingCensus,
  absent: AbsentGlobalCensus,
  collections: CollectionBindingCensus,
  bags: ObjectBagCensus,
  flow: ValueFlowIndex | undefined,
  storageTypeOf: RecordStorageFamilies,
  freshDictionaries: FreshDictionaryStorageCensus,
  families: InterfaceFamilyCensus,
  moduleRecords: CommonJsModuleRecordCensus,
  declaredMembers: DeclaredMemberCensus,
  isIntrinsicDescriptorCall: (call: ts.CallExpression) => boolean,
  standIns: RecordStandInArmCensus,
  linkFamilies: RecordLinkFamilyCensus,
  aliasRecurrence: AliasRecurrence<StructuralTypeId>,
  instantiatedMembers: InstantiatedMembers,
  viewIndependentKeyOf: (type: ts.Type) => string | null,
  sharedCompleted: Map<ts.Type, StructuralTypeId>,
  classCopyKeys: Map<DeclarationId, Map<number, ClassCopyKey>>,
  disagreements: StructuralDisagreement[],
  sloppyAbsence: SloppyAbsenceCensus,
  suppressedWrites: SuppressedWriteArmCensus,
  assertedArguments: AssertedArgumentArmCensus,
  symbolSlots: SymbolKeyedThisSlotCensus,
  ordinaryOwnCallableSourceAt: ((call: ts.CallExpression) => SourceCallableObject | null) | undefined,
  accessorDescriptorAt: ((call: ts.CallExpression) => SourceAccessorDescriptor | null) | undefined,
  nativeSourceLayoutTypeAt: ((node: ts.Node) => ts.Type | null) | undefined,
  layoutTypeAtFor: (path: SpecializationPath, parameters: ParameterBindingCensus) => (node: ts.Node) => ts.Type,
  sourceProof: (<T>(work: () => T | null) => T | null) | undefined,
  nativePropertyInitializerAt: ((node: ts.Expression, read: (node: ts.Node) => StructuralTypeId) => StructuralTypeId | null) | undefined,
  brandedSequence?: (type: ts.IntersectionType) => ts.Type | undefined
): StructuralMapper =>
  new StructuralView(
    checker,
    identities,
    table,
    instantiations,
    specializations,
    path,
    bindingPath,
    mapperFor,
    programParameters,
    absent,
    collections,
    bags,
    flow,
    storageTypeOf,
    freshDictionaries,
    families,
    moduleRecords,
    declaredMembers,
    isIntrinsicDescriptorCall,
    standIns,
    linkFamilies,
    aliasRecurrence,
    instantiatedMembers,
    viewIndependentKeyOf,
    sharedCompleted,
    classCopyKeys,
    disagreements,
    sloppyAbsence,
    suppressedWrites,
    assertedArguments,
    symbolSlots,
    ordinaryOwnCallableSourceAt,
    accessorDescriptorAt,
    nativeSourceLayoutTypeAt,
    layoutTypeAtFor,
    sourceProof,
    nativePropertyInitializerAt,
    brandedSequence
  ).toMapper()

/**
 * `JSON.stringify(value)` from the default lib over a value that may have no
 * JSON form, so the call may return `undefined` although the lib declares
 * `string`. One predicate for the structural rule that publishes the wider
 * type and the invocation producer that licenses it.
 */
const jsonStringifyMayHaveNoJsonForm = (
  checker: ts.TypeChecker,
  node: ts.CallExpression,
  normalizedArgumentMayBeUndefined: (argument: ts.Expression) => boolean
): boolean => {
  const callee = unwrapErasedExpression(node.expression)
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'stringify') return false
  const owner = unwrapErasedExpression(callee.expression)
  if (!ts.isIdentifier(owner) || owner.text !== 'JSON') return false
  const declarations = checker.getSymbolAtLocation(owner)?.declarations ?? []
  if (declarations.length === 0 || !declarations.every((declaration) => declaration.getSourceFile().hasNoDefaultLib)) return false
  const argument = node.arguments[0]
  if (argument === undefined) return true
  const mayHaveNoJsonForm = (type: ts.Type): boolean =>
    type.isUnion()
      ? type.types.some(mayHaveNoJsonForm)
      : (type.flags &
          (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Undefined | ts.TypeFlags.Void | ts.TypeFlags.ESSymbolLike)) !==
          0 || type.getCallSignatures().length > 0
  return mayHaveNoJsonForm(checker.getTypeAtLocation(argument)) || normalizedArgumentMayBeUndefined(argument)
}
