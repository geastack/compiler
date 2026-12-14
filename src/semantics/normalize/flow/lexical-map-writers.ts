import ts from '#typescript'
import { isStandardGlobalValue } from '../derived-expression-type.js'
import { deferredIntrinsicProtocolLedgerOf } from '../deferred-intrinsic-protocols.js'
import { sealedDirectCallSitesOf, privateDirectArgumentsOf } from '../property-key-domain.js'
import { outermostErasureOf, unwrapErasedExpression } from '../producers/erasure.js'
import { isStrictContext } from '../producers/shared.js'
import { callableCompletionSummaryOf } from './callable-completions.js'
import type { ValueFlowIndex } from './model.js'
import { collectionResultIsDiscarded } from './native-collection-protocol.js'
import { isModuleExportedDeclaration, isTypePositionReference, runtimeParametersOf } from './targets.js'
import {
  dominatingBindingValueOf,
  sequencedBindingValueOf,
  sourceBindingValuesOf,
  sourceBindingWritesAreComplete,
  sourceScopeHasDynamicLookup as hasDynamicLookup
} from './value-provenance.js'
import { seededOriginSolver } from './seeded-origins.js'

const observesArguments = (node: ts.Node): boolean =>
  (ts.isIdentifier(node) && node.text === 'arguments') || ts.forEachChild(node, observesArguments) === true

const memberCallOf = (call: ts.CallExpression): ts.PropertyAccessExpression | null => {
  const member = unwrapErasedExpression(call.expression)
  return !ts.isCallChain(call) &&
    !call.arguments.some(ts.isSpreadElement) &&
    ts.isPropertyAccessExpression(member) &&
    !ts.isPropertyAccessChain(member)
    ? member
    : null
}

/** Complete may-writers for a stock Map lookup, including writers at other keys.
 * A missing entry is always possible. The caller must model it independently.
 * The receipt only describes normal values, not call entry or effect freedom. */
export const lexicalMapGetWriterSourcesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  call: ts.CallExpression,
  parameterSourcesAt: (parameter: ts.ParameterDeclaration, read: ts.Identifier) => readonly ts.Expression[] | null = (parameter, read) =>
    privateDirectArgumentsOf(checker, flow, parameter, read)
): readonly ts.Expression[] | null => {
  const member = memberCallOf(call)
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (member?.name.text !== 'get' || !ledger || hasDynamicLookup(call.getSourceFile())) return null

  return ledger.guard(
    () => {
      const roots = new Set<ts.NewExpression>()
      const writers = new Set<ts.Expression>()
      const reads = new Set<ts.CallExpression>()
      const seen = new Set<ts.Node>()
      let remaining = 512
      const reachingStore = (use: ts.Identifier, binding: ts.ParameterDeclaration | ts.VariableDeclaration) =>
        sequencedBindingValueOf(flow, use, binding) ?? dominatingBindingValueOf(flow, use, binding)
      const privateCalls = (owner: ts.FunctionDeclaration) =>
        hasDynamicLookup(owner.getSourceFile()) ? null : sealedDirectCallSitesOf(checker, flow, owner)
      const directOwner = (entry: ts.CallExpression): ts.FunctionDeclaration | null => {
        const callee = unwrapErasedExpression(entry.expression)
        const owner = ts.isIdentifier(callee) ? flow.targetOf(callee)?.declaration : null
        return owner && ts.isFunctionDeclaration(owner) && privateCalls(owner)?.includes(entry) ? owner : null
      }
      const incomplete = { admitted: false, seed: false, dependencies: [] }
      const through = (dependencies: readonly ts.Expression[] | null) =>
        dependencies === null ? incomplete : { admitted: true, seed: false, dependencies }
      const origins = seededOriginSolver<ts.Expression>((source) => {
        if (--remaining < 0 || hasDynamicLookup(source.getSourceFile())) return incomplete
        const value = unwrapErasedExpression(source)
        if (value !== source) return through([value])
        if (ts.isNewExpression(value)) {
          const callee = unwrapErasedExpression(value.expression)
          if (
            value.arguments?.length ||
            !ts.isIdentifier(callee) ||
            !isStandardGlobalValue(checker, callee, 'Map') ||
            !ledger.requireStandardGlobalBinding('Map', callee)
          )
            return incomplete
          roots.add(value)
          return { admitted: true, seed: true, dependencies: [] }
        }
        if (ts.isIdentifier(value)) {
          const binding = flow.targetOf(value)?.declaration
          if (!binding || (!ts.isParameter(binding) && !ts.isVariableDeclaration(binding))) return incomplete
          if (ts.isVariableDeclaration(binding) && !sourceBindingWritesAreComplete(checker, flow, binding)) return incomplete
          const stored = reachingStore(value, binding)
          return through(
            stored
              ? [stored]
              : ts.isParameter(binding)
                ? parameterSourcesAt(binding, value)
                : sourceBindingValuesOf(checker, flow, binding, undefined, value)
          )
        }
        if (!ts.isCallExpression(value)) return incomplete
        const owner = directOwner(value)
        const completion = owner && callableCompletionSummaryOf(flow, owner)
        return completion?.execution === 'sync' && !completion.mayCompleteUndefined ? through(completion.values) : incomplete
      }, true)
      if (origins(member.expression) !== 'allocated') return null

      const followBinding = (binding: ts.VariableDeclaration | ts.ParameterDeclaration, store?: ts.BinaryExpression): boolean => {
        if (seen.has(store ?? binding)) return true
        seen.add(store ?? binding)
        if (!ts.isIdentifier(binding.name) || isModuleExportedDeclaration(checker, binding, null)) return false
        const owner = ts.findAncestor(binding, ts.isFunctionLike)
        if (!owner || !isStrictContext(owner, flow.buildIsStrict)) return false
        const block = store && 'body' in owner && owner.body && ts.isBlock(owner.body) ? owner.body : null
        const positioned = store && outermostErasureOf(store)
        const statement = positioned?.parent
        if (
          store &&
          (!block ||
            !statement ||
            statement.parent !== block ||
            !(
              (ts.isExpressionStatement(statement) && statement.expression === positioned) ||
              (ts.isForStatement(statement) && statement.initializer === positioned)
            ))
        )
          return false
        if (ts.isVariableDeclaration(binding) && !sourceBindingWritesAreComplete(checker, flow, binding)) return false
        return flow.referencesToDeclaration(binding).every((reference) => {
          if (reference === binding.name || isTypePositionReference(reference) || reference === store?.left) return true
          if (ts.findAncestor(reference, ts.isFunctionLike) !== owner) return false
          if (store && statement) {
            if (reference.end <= statement.pos || (reference.pos >= store.right.pos && reference.end <= store.right.end)) return true
            if (!ts.isIdentifier(reference) || reachingStore(reference, binding) !== store.right) return false
          }
          if (ts.isParameter(binding) && ts.isIdentifier(reference)) {
            const stored = reachingStore(reference, binding)
            let lookup = stored && unwrapErasedExpression(stored)
            if (
              lookup &&
              ts.isBinaryExpression(lookup) &&
              (lookup.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
                lookup.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) &&
              unwrapErasedExpression(lookup.right).kind === ts.SyntaxKind.NullKeyword
            )
              lookup = unwrapErasedExpression(lookup.left)
            if (lookup && ts.isCallExpression(lookup)) {
              const get = memberCallOf(lookup)
              if (get?.name.text === 'get' && ts.isIdentifier(get.expression) && flow.targetOf(get.expression)?.declaration === binding) {
                // A Get cannot return this map: every route that could store
                // the map itself in a key or value is rejected by this walk.
                if (!follow(get.expression)) return false
                return true
              }
            }
          }
          // Visiting uses after other rebindings overapproximates custody. An
          // unsupported use must still refuse, even if it might see another value.
          return follow(reference)
        })
      }
      const follow = (reference: ts.Expression): boolean => {
        if (seen.has(reference)) return true
        seen.add(reference)
        if (--remaining < 0) return false
        const operand = outermostErasureOf(reference)
        const parent = operand.parent
        if (ts.isVariableDeclaration(parent) && parent.initializer === operand) return followBinding(parent)
        if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
          if (parent.left === operand) return true
          if (parent.right !== operand || !ts.isIdentifier(parent.left) || !collectionResultIsDiscarded(parent)) return false
          const binding = flow.targetOf(parent.left)?.declaration
          return !!binding && ts.isVariableDeclaration(binding) && followBinding(binding, parent)
        }
        if (ts.isReturnStatement(parent) && parent.expression === operand) {
          const owner = ts.findAncestor(parent, ts.isFunctionLike)
          if (!owner || !ts.isFunctionDeclaration(owner) || callableCompletionSummaryOf(flow, owner)?.execution !== 'sync') return false
          return privateCalls(owner)?.every(follow) === true
        }
        if (ts.isCallExpression(parent) && parent.arguments.some((arg) => arg === operand)) {
          const owner = directOwner(parent)
          const parameter = owner && runtimeParametersOf(owner)[parent.arguments.indexOf(operand as ts.Expression)]
          return (
            !!owner?.body &&
            !!parameter &&
            !parameter.initializer &&
            !parameter.dotDotDotToken &&
            !owner.parameters.some((formal) => formal.dotDotDotToken) &&
            !observesArguments(owner.body) &&
            followBinding(parameter)
          )
        }
        if (!ts.isPropertyAccessExpression(parent) || parent.expression !== operand || !ts.isCallExpression(parent.parent)) return false
        const invocation = parent.parent
        if (memberCallOf(invocation) !== parent || !ledger.requirePrototypeKeys('Map', { names: [parent.name.text] }, invocation))
          return false
        switch (parent.name.text) {
          case 'get':
            reads.add(invocation)
            return true
          case 'has':
          case 'delete':
          case 'clear':
            return true
          case 'set': {
            const value = invocation.arguments[1]
            if (!value || !collectionResultIsDiscarded(invocation)) return false
            writers.add(value)
            return true
          }
          case 'forEach': {
            const callback = invocation.arguments[0] && unwrapErasedExpression(invocation.arguments[0])
            return (
              invocation.arguments.length === 1 &&
              !!callback &&
              (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) &&
              !callback.parameters.some((parameter) => parameter.dotDotDotToken) &&
              callback.parameters.length <= 2 &&
              !observesArguments(callback.body)
            )
          }
          default:
            return false
        }
      }
      return [...roots].every(follow) && reads.has(call) ? [...writers] : null
    },
    (answer) => answer !== null
  )
}
