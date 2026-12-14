import ts from '#typescript'
import { deferredIntrinsicProtocolLedgerOf } from '../deferred-intrinsic-protocols.js'
import { unwrapErasedExpression } from '../producers/erasure.js'
import { privateDirectArgumentsOf } from '../property-key-domain.js'
import { callableCompletionSummaryOf } from './callable-completions.js'
import { collectionStoredValuesOf } from './collection-value-continuation.js'
import type { ValueFlowIndex } from './model.js'
import { sourceCallableObjectOf } from './source-callable-own-data.js'
import { dominatingBindingValueOf, sequencedBindingValueOf } from './value-provenance.js'

/** Possible original record allocations of already-covered storage writers.
 * The caller owns the store/copy closure and the undefined element arm. */
export const recordFactoryWriterOriginsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  writers: readonly ts.Expression[]
): readonly ts.ObjectLiteralExpression[] | null => {
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (!ledger || writers.length === 0) return null
  const pending = new Set(writers.map(unwrapErasedExpression))
  const roots = new Set<ts.ObjectLiteralExpression>()
  for (const expression of pending) {
    if (pending.size > 64) return null
    if (ts.isObjectLiteralExpression(expression)) {
      roots.add(expression)
      continue
    }
    if (ts.isVoidExpression(expression)) continue
    let sources: readonly ts.Expression[] | null = null
    if (ts.isIdentifier(expression)) {
      const binding = flow.targetOf(expression)?.declaration
      if (!binding || (!ts.isVariableDeclaration(binding) && !ts.isParameter(binding))) return null
      const store = sequencedBindingValueOf(flow, expression, binding) ?? dominatingBindingValueOf(flow, expression, binding)
      sources = store ? [store] : ts.isParameter(binding) ? privateDirectArgumentsOf(checker, flow, binding, expression) : null
    } else if (ts.isCallExpression(expression) && !ts.isCallChain(expression) && !expression.arguments.some(ts.isSpreadElement)) {
      const callee = unwrapErasedExpression(expression.expression)
      if (ts.isIdentifier(callee)) {
        const target = sourceCallableObjectOf(checker, flow, callee)
        const completion = target && callableCompletionSummaryOf(flow, target)
        sources = completion?.execution === 'sync' ? completion.values : null
      } else {
        // A stock map Get can miss. The array layout already includes
        // undefined, and the complete map writer inventory supplies the
        // possible present records without observing their own payloads.
        sources = collectionStoredValuesOf(
          checker,
          flow,
          expression,
          (plan) => plan.deferred && ledger.requirePrototypeKeys(plan.intrinsic, plan.prototypeKeys, plan.location)
        )
      }
    }
    if (!sources?.length) return null
    for (const source of sources) pending.add(unwrapErasedExpression(source))
  }
  return roots.size ? [...roots] : null
}
