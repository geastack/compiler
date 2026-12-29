import ts from '#typescript'
import type { DeclarationId } from '../../../identity/ids.js'
import { normalCompletion, pureEffects, type OperandSource, type SemanticOperand } from '../../model/operands.js'
import type { ControlOperation } from '../../model/operations.js'
import type { CensusCandidate } from '../census.js'
import type { CandidateContribution } from '../contribution.js'
import type { ProducerContext } from '../producer-context.js'
import { resolveExpressionOperand } from './boundary.js'
import { blocked, mintOperationId, operand } from './mint.js'

/**
 * The two loops driven by a boolean test -- `while`/counted `for`, and
 * `do`/`while` -- extracted from `control.ts` so that one file does not carry
 * both the whole control family and the block shapes its loops need.
 *
 * They are one module because they are one decision stated twice: the same
 * condition, cited the same way from the same producer, differing only in
 * which end of the iteration it sits at. `for`-`of`/`for`-`in` stay in
 * `control.ts` with `mintIteratorSteps`, since their iteration is a protocol
 * rather than a test.
 */

/** A loop this producer cannot serve, as the contribution its family returns. */
const blockedContribution = (candidate: CensusCandidate, reason: string): CandidateContribution => ({
  kind: 'blocked',
  blocker: blocked(candidate.id, 'control', reason, null)
})

export const contributeLoopCondition = (
  context: ProducerContext,
  candidate: CensusCandidate,
  condition: ts.Expression | undefined
): CandidateContribution | { readonly operand: SemanticOperand | null } => {
  if (!condition) return { operand: null }
  const guard = resolveExpressionOperand(context, condition)
  if (!guard) return blockedContribution(candidate, 'no normalized operation identifies the loop condition value')
  return { operand: operand('condition', 0, guard.source, guard.type) }
}

/**
 * The `let` bindings a `for` statement's head declares, in declaration order.
 * `const` is left out: the language copies it too, but a copy of a binding
 * nothing can write is indistinguishable from the original.
 */
const perIterationBindingsOf = (context: ProducerContext, initializer: ts.ForInitializer | undefined): DeclarationId[] => {
  if (!initializer || !ts.isVariableDeclarationList(initializer) || (initializer.flags & ts.NodeFlags.Let) === 0) return []
  const declarations: DeclarationId[] = []
  const visit = (node: ts.VariableDeclaration | ts.BindingElement): void => {
    if (ts.isIdentifier(node.name)) {
      declarations.push(context.identities.declarationIdOf(node))
      return
    }
    for (const element of node.name.elements) if (ts.isBindingElement(element)) visit(element)
  }
  for (const declaration of initializer.declarations) visit(declaration)
  return declarations
}

export const contributePlainLoop = (
  context: ProducerContext,
  candidate: CensusCandidate,
  condition: ts.Expression | undefined,
  head?: ts.ForInitializer
): CandidateContribution => {
  const perIterationBindings = perIterationBindingsOf(context, head)
  const resolvedCondition = contributeLoopCondition(context, candidate, condition)
  if ('kind' in resolvedCondition) return resolvedCondition
  const id = mintOperationId(context.ordinals, candidate.id, 'control')
  const operation: ControlOperation = {
    family: 'control',
    id,
    form: 'loop',
    ...(perIterationBindings.length > 0 ? { perIterationBindings } : {}),
    caller: candidate.caller,
    // As for the tail test, only a truthy constant is unconditional.
    operands: resolvedCondition.operand && !isTruthyConstant(resolvedCondition.operand.source) ? [resolvedCondition.operand] : [],
    results: [],
    completion: normalCompletion,
    effects: pureEffects,
    evaluationOrdinal: candidate.evaluationOrdinal
  }
  return { kind: 'operations', operations: [operation], edges: [] }
}

const isTruthyConstant = (source: OperandSource): boolean => {
  if (source.kind !== 'constant') return false
  switch (source.literal) {
    case 'boolean':
      return source.text === 'true'
    case 'string':
      return source.text.length > 0
    case 'number':
      return Boolean(Number(source.text))
    case 'bigint':
      return BigInt(source.text) !== 0n
    default:
      return false
  }
}

/**
 * `do { body } while (cond)` -- the one tail-tested loop the language spells.
 *
 * Structurally this is `contributePlainLoop` with the test moved to the other
 * end, and that is the whole of the difference: the same `'condition'` operand
 * naming the same citable result, minted under `'loop-tail'` so every consumer
 * that has to place a block knows which end the test sits at. The body is not
 * gated on the condition at all (`gating.ts` puts it in the loop scope with no
 * guard above it), which is exactly ECMA-262 14.7.2's `DoWhileLoopEvaluation`:
 * the statement runs, and only then is the expression evaluated to decide
 * whether to repeat.
 *
 * A condition that is a compile-time constant publishes no result to cite, so
 * there is nothing for the back edge's branch to test. A truthy literal has
 * an unconditional back edge, exactly as `while (true)` does. A falsy
 * literal stays on the loop as an explicit folded exit.
 */
export const contributeTailTestedLoop = (
  context: ProducerContext,
  candidate: CensusCandidate,
  condition: ts.Expression
): CandidateContribution => {
  const resolvedCondition = contributeLoopCondition(context, candidate, condition)
  if ('kind' in resolvedCondition) return resolvedCondition
  const conditionOperand = resolvedCondition.operand
  if (conditionOperand && conditionOperand.source.kind !== 'result' && conditionOperand.source.kind !== 'constant') {
    return blockedContribution(candidate, 'a do-while test needs a citable value or a constant for its back edge')
  }
  const id = mintOperationId(context.ordinals, candidate.id, 'control')
  const operation: ControlOperation = {
    family: 'control',
    id,
    form: 'loop-tail',
    caller: candidate.caller,
    // A truthy constant carries no operand, so the back edge stays
    // unconditional -- the same shape `while (true)` already lowers to.
    operands: conditionOperand && !isTruthyConstant(conditionOperand.source) ? [conditionOperand] : [],
    results: [],
    completion: normalCompletion,
    effects: pureEffects,
    evaluationOrdinal: candidate.evaluationOrdinal
  }
  return { kind: 'operations', operations: [operation], edges: [] }
}
