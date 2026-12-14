import type ts from '#typescript'
import { operationId, semanticResultId, type OperationId, type StructuralTypeId } from '../../../identity/ids.js'
import { normalCompletion, pureEffects, type OperandSource } from '../../model/operands.js'
import type { ComputationOperation } from '../../model/operations.js'
import type { CensusCandidate } from '../census.js'
import type { ProducerContext } from '../producer-context.js'
import { mintResult, operand } from './mint.js'
import type { CitationFacts } from './references.js'

/** A literal condition has no ordinary operation. The conditional producer
 * publishes this value coordinate; subtree gating cites exactly that result. */
export const constantConditionalGuardId = (condition: ts.Expression, facts: CitationFacts) =>
  operationId(facts.identities.nodeIdOf(condition), 'computation', 0)

export const constantConditionalGuardResult = (condition: ts.Expression, facts: CitationFacts) =>
  semanticResultId(constantConditionalGuardId(condition, facts), 'value')

/** A nonliteral conditional already owns computation 0 for its result. */
export const provenConditionalGuardId = (node: ts.ConditionalExpression | ts.BinaryExpression, facts: CitationFacts) =>
  operationId(facts.identities.nodeIdOf(node), 'computation', 1)

/** Preserve evaluation of the guard even when its branch decision is known. */
export const materializeConditionGuard = (
  context: ProducerContext,
  candidate: CensusCandidate,
  id: OperationId,
  source: OperandSource,
  type: StructuralTypeId,
  truth: boolean | null
): ComputationOperation => {
  const operands = [operand('value', 0, source, type)]
  const resultType = truth === null ? type : context.table.intern({ kind: 'primitive', primitive: 'boolean' })
  if (truth !== null) operands.push(operand('value', 1, { kind: 'constant', literal: 'boolean', text: String(truth) }, resultType))
  return {
    id,
    family: 'computation',
    form: 'comma',
    operator: ',',
    caller: candidate.caller,
    evaluationOrdinal: candidate.evaluationOrdinal,
    operands,
    results: [mintResult(id, 'value', resultType)],
    completion: normalCompletion,
    effects: pureEffects
  }
}
