import type {
  DeclarationId,
  FunctionId,
  OperationId,
  RegionId,
  ResultRole,
  SemanticResultId,
  StructuralTypeId
} from '../../identity/ids.js'
import type { ConversionRoleTarget, SemanticOperation } from './operations.js'
import type { SemanticGraph } from './graph.js'

/**
 * Who executes an operation.
 *
 * A function caller and a region caller are different identities. `null` is not
 * a caller: an operation with no owner is a normalization defect, because every
 * expression in a program executes inside some function body, module body,
 * initializer, or static block.
 */
export type SemanticCaller =
  { readonly kind: 'function'; readonly functionId: FunctionId } | { readonly kind: 'region'; readonly regionId: RegionId }

/**
 * Where an operand's value comes from.
 *
 * `result` is the ordinary case: the value another operation published. A
 * `constant` carries its own value. `absent` records an operand position the
 * language defines but this site does not fill -- an omitted array element, a
 * missing `else` -- and is distinct from an operand whose value is `undefined`.
 *
 * `parameter` is the fourth, and it exists because a formal parameter's value
 * is genuinely none of the other three: the caller's frame supplies it, so no
 * operation in this body publishes it (`result` is wrong), and its value is
 * not data known here (`constant` is wrong). Spelling it `absent` would say
 * the position is unfilled, which is how a parameter ends up read from a cell
 * nothing ever wrote.
 *
 * `receiver` is the same fact for `this`. `ResolveThisBinding` reads the
 * running execution context's function environment, which the caller
 * established -- so it is supplied by the frame exactly as a parameter is, and
 * it carries no ordinal because a convention has at most one receiver.
 */
/**
 * Which of the language's literal forms a constant is.
 *
 * The text alone cannot say: the string literal `'undefined'` and the language
 * value `undefined` both spell themselves `undefined`, and `typeof x !==
 * 'undefined'` puts the first one in every program that guards an ambient
 * global. Reading the text and guessing is how the absent value and a five-
 * letter string become the same operand, so the form is carried rather than
 * inferred.
 */
export type ConstantLiteral = 'string' | 'number' | 'bigint' | 'boolean' | 'null' | 'undefined'

export type OperandSource =
  | { readonly kind: 'result'; readonly result: SemanticResultId }
  | { readonly kind: 'constant'; readonly text: string; readonly literal: ConstantLiteral }
  | { readonly kind: 'absent' }
  | { readonly kind: 'parameter'; readonly ordinal: number }
  | { readonly kind: 'receiver' }

/**
 * Whether an operand is executed here.
 *
 * `runtime` operands are evaluated by this operation, in the order they appear.
 * `provenance` operands are already covered by another operand and must not be
 * evaluated twice: a member call's callee is one runtime step, and its receiver
 * is recorded for authority without being re-evaluated.
 * `conditional` operands are evaluated only when the guard result is taken,
 * which is how short-circuiting stays a semantic fact rather than an emitter
 * convention.
 */
export type OperandEvaluation =
  | { readonly kind: 'runtime' }
  | { readonly kind: 'provenance' }
  | { readonly kind: 'conditional'; readonly guard: SemanticResultId; readonly takenWhen: 'truthy' | 'falsy' | 'nullish' | 'present' }

/** One input to an operation, with its shape and its evaluation behavior. */
export interface SemanticOperand {
  /** The role this operand fills in its operation, e.g. `receiver`, `argument`. */
  readonly role: string
  /** Position within a repeated role, so argument order survives normalization. */
  readonly ordinal: number
  readonly source: OperandSource
  readonly type: StructuralTypeId
  readonly evaluation: OperandEvaluation
  /**
   * For a `spread-argument` operand only: the index its range copy starts
   * from, when the positions before it were read explicitly. An open-ended
   * tuple `[A, ...B[]]` spread into `f(a: A, ...rest: B[])` reads `[0]` as
   * its own positional argument and range-copies the tail from 1
   * (`spread-arguments.ts`). Absent means 0, the whole source.
   */
  readonly from?: number
  /**
   * The program's own type assertion (`x as T`, `<T>x`) wraps the expression
   * this operand cites. The assertion is erased -- it evaluates nothing and
   * changes no value, which is why the operand cites the wrapped expression's
   * result and carries its type -- but it is also the author STATING which
   * arm of a union the value holds here, the same promise `@gea-exact-arms`
   * makes for a whole body (`ConversionRoleTarget.owner`'s `exact-arm`). A
   * lowering that must put the value into a slot that is exactly one arm of
   * its union, and that the census has no sound per-arm answer for, may take
   * the stated arm -- checked at runtime, a `TypeError` when the assertion
   * was false. A getter that returns `this.#ctx as Context` off a
   * `EventLike | Context` field is the case: the
   * class arm has no view as the interface, so without the assertion the
   * store is refused, and with it the store is the projection the author
   * wrote. An assertion to `any`/`unknown` states no arm and is not marked.
   */
  readonly asserted?: true
  /** This actual passed the sealed Array.isArray guard for the same binding revision. */
  readonly guardedArrayArgument?: true
  /** This indexed copy reads a monomorphic constructed view from a wider field slot. */
  readonly constructedTypedArrayInput?: true
  /** Closed source proof selects existing native leaves before text conversion. */
  readonly guardedTextOperand?: { readonly kind: 'typeof'; readonly types: readonly string[] } | { readonly kind: 'non-array' }
  /**
   * A JSDoc type assertion (`/** @type {T} *\/ (x)`) wraps the expression this
   * operand cites -- the JavaScript spelling of `asserted`'s promise. It is a
   * separate mark because `asserted` selects conversions a JSDoc cast never
   * selected; it is read only by the asserted-view entry (`lower-operands.ts`),
   * for an operand with no conversion into its slot otherwise.
   */
  readonly jsdocAsserted?: true
  /**
   * This operand reads the receiver as the native collection its class
   * extends, for a member only that collection declares: `super.get(k)` in a
   * class extending `Map`, or `lower.size` where no class `lower` can be
   * redeclares `size`. The member is the native object's by the language's
   * own lookup, so the view upcasts even where the class family redeclares
   * OTHER collection members (`class-ref.nativeBaseOverridden`), which an
   * ordinary store into a collection slot may not.
   */
  readonly nativeBaseView?: true
  /**
   * A `return`'s value or a call argument that names a fresh array no other
   * reference can observe again (`unshared-array-result.ts`'s
   * `unsharedReturnedArray`/`unsharedArrayArgument`, the array kind of
   * `fresh-table-last-use.ts`): an array literal, or a `const` local built
   * from one, filled and read in place, handed on as its last use. Its
   * elements may be moved ONCE into the slot's element carrier
   * (`ConvertOperation.rebuild`'s `unshared-array`, releasing the source),
   * which for an array another alias could reach would lose that alias's
   * writes.
   */
  readonly unsharedFreshArray?: true
  /**
   * A call argument naming a local array the caller alone holds, bound to a
   * formal the callee only READS (`unshared-array-result.ts`'s
   * `readOnlyArrayArgumentAt`): the callee can neither write it, keep it nor
   * compare it, and nothing else reaches it while the callee runs, so it
   * cannot tell the caller's array from an element-wise copy. The argument
   * may be rebuilt at the formal's element carrier, each element crossing by
   * identity; the caller's array is left as it was.
   */
  readonly readOnlyArrayArgument?: true
  /** An instance array field entering an explicitly ReadonlyArray method
   * parameter. Storage candidate only, never evidence of a pure reader. */
  readonly readonlyArrayFieldInput?: true
  /**
   * A store's `value` operand that names a fresh open table no other
   * reference can observe again (`fresh-table-last-use.ts`): a `const` local
   * built from an object literal, filled through keyed writes, and stored
   * here as its last use. Its entries may be copied ONCE into the slot's
   * entry carrier (`ConvertOperation.rebuild`'s `unshared-dictionary`), which
   * for a table another alias could reach would lose that alias's writes.
   */
  readonly unsharedFreshTable?: true
}

/** One result an operation publishes, keyed by the role it fills. */
export interface SemanticResult {
  readonly id: SemanticResultId
  readonly role: ResultRole
  readonly type: StructuralTypeId
}

/**
 * How an operation can complete.
 *
 * Abrupt completion is part of the operation, not an emitter concern. An
 * operation that can throw and one that cannot are different semantics, and a
 * consumer that assumes normal completion must be able to see the difference.
 */
export interface CompletionBehavior {
  readonly canThrow: boolean
  readonly canReturn: boolean
  readonly canBreak: boolean
  readonly canContinue: boolean
  readonly canSuspend: boolean
}

export const normalCompletion: CompletionBehavior = Object.freeze({
  canThrow: false,
  canReturn: false,
  canBreak: false,
  canContinue: false,
  canSuspend: false
})

export const throwingCompletion: CompletionBehavior = Object.freeze({
  canThrow: true,
  canReturn: false,
  canBreak: false,
  canContinue: false,
  canSuspend: false
})

/**
 * Observable effects of an operation.
 *
 * These are semantic facts used to order and join operations, never a licence
 * to skip evaluation. An operation with no recorded effect may still be
 * ordered by an evaluation edge.
 */
export interface EffectBehavior {
  readonly readsMutableState: boolean
  readonly writesMutableState: boolean
  readonly allocates: boolean
  readonly callsUserCode: boolean
}

export const pureEffects: EffectBehavior = Object.freeze({
  readsMutableState: false,
  writesMutableState: false,
  allocates: false,
  callsUserCode: false
})

/** Fields every normalized operation carries regardless of its family. */
export interface SemanticOperationBase {
  readonly id: OperationId
  readonly caller: SemanticCaller
  readonly operands: readonly SemanticOperand[]
  readonly results: readonly SemanticResult[]
  readonly completion: CompletionBehavior
  readonly effects: EffectBehavior
  /** Exact storage targets published by the producer for operand conversion roles it owns. */
  readonly conversionRoles?: readonly ConversionRoleTarget[]
  /**
   * The order this operation's own evaluation occupies within its caller. It
   * orders siblings; it is not a source offset and carries no file position.
   */
  readonly evaluationOrdinal: number
}

/** The operand filling one role, or `undefined` when the site omits it. */
export const operandOf = (operation: SemanticOperationBase, role: string, ordinal = 0): SemanticOperand | undefined =>
  operation.operands.find((operand) => operand.role === role && operand.ordinal === ordinal)

/** The result filling one role, or `undefined` when the operation omits it. */
export const resultOf = (operation: SemanticOperationBase, role: ResultRole): SemanticResult | undefined =>
  operation.results.find((result) => result.role === role)

/** An always-present optional Get publishes the evaluated value under both result roles. */
export const evaluatedResultIdentityOf = (operation: SemanticOperation, result: SemanticResultId): SemanticResultId | undefined =>
  operation.family === 'property' &&
  operation.internalMethod === 'get' &&
  operation.shortCircuitAlwaysPresent === true &&
  resultOf(operation, 'short-circuit')?.id === result
    ? resultOf(operation, 'value')?.id
    : result

/** The operands this operation actually evaluates, in evaluation order. */
export const runtimeOperands = (operation: SemanticOperationBase): readonly SemanticOperand[] =>
  operation.operands.filter((operand) => operand.evaluation.kind !== 'provenance')

/** The evaluated operand whose identity an operation's value result preserves. */
export const identityOperandOf = (operation: SemanticOperation): SemanticOperand | undefined => {
  if (operation.family === 'binding' && (operation.action === 'initialize' || operation.action === 'write'))
    return operandOf(operation, operation.action === 'initialize' ? 'initializer' : 'value')
  // Property stores publish the receiver after the write. The enclosing
  // assignment computation separately publishes the assigned value.
  if (operation.family === 'property' && (operation.internalMethod === 'set' || operation.internalMethod === 'define-own-property'))
    return operandOf(operation, 'receiver')
  // Normalization gives compound assignments a binary computation and logical
  // assignments a logical computation; only plain `=` has this identity form.
  if (operation.family === 'computation' && (operation.form === 'assignment' || operation.form === 'comma'))
    return runtimeOperands(operation).at(-1)
  if (operation.family === 'invocation' && operation.intrinsicReturnIdentity === 'argument0') return operandOf(operation, 'argument', 0)
  return undefined
}

const immutableInitializers = new WeakMap<ReadonlyMap<OperationId, SemanticOperation>, ReadonlyMap<DeclarationId, SemanticOperand | null>>()

/** A const read or a read with proven initialization aliases its one actual initializer. */
export const immutableBindingInitializerOf = (
  graph: Pick<SemanticGraph, 'operations'>,
  operation: SemanticOperation,
  provenInitialization = false
): SemanticOperand | undefined => {
  if (operation.family !== 'binding' || operation.action !== 'read' || (operation.mutable && !provenInitialization)) return undefined
  let initializers = immutableInitializers.get(graph.operations)
  if (initializers === undefined) {
    const collected = new Map<DeclarationId, SemanticOperand | null>()
    for (const candidate of graph.operations.values()) {
      if (candidate.family !== 'binding' || (candidate.action !== 'initialize' && candidate.action !== 'write')) continue
      collected.set(
        candidate.declaration,
        candidate.action === 'initialize' && !collected.has(candidate.declaration) ? (operandOf(candidate, 'initializer') ?? null) : null
      )
    }
    initializers = collected
    immutableInitializers.set(graph.operations, initializers)
  }
  return initializers.get(operation.declaration) ?? undefined
}
