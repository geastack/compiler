import ts from '#typescript'
import type { ValueFlowIndex } from './flow/model.js'
import { sourceModuleInitializationIsAcyclic, sourceModuleInitializationPrecedesSite } from './flow/source-commonjs-exports.js'
import { statementCompletionPrecedesRead } from './property-key-domain.js'
import { intrinsicStaticMemberIsIntact, literalScalarStaticMemberOf, type IntrinsicStaticMemberContext } from './intrinsic-static-member.js'
import {
  deferredIntrinsicProtocolLedgerOf,
  failedIntrinsicProtocolRequirements,
  intrinsicProtocolValidator
} from './deferred-intrinsic-protocols.js'
import { intactIntrinsicPrototypeKeysType } from './intrinsic-prototype.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { stockLiteralStringSplitOf } from './stock-array-operation.js'

const isNumericLiteralOperand = (operand: ts.Expression): boolean => {
  const expression = unwrapErasedExpression(operand)
  return (
    ts.isNumericLiteral(expression) ||
    (ts.isPrefixUnaryExpression(expression) &&
      (expression.operator === ts.SyntaxKind.PlusToken || expression.operator === ts.SyntaxKind.MinusToken) &&
      ts.isNumericLiteral(unwrapErasedExpression(expression.operand)))
  )
}

const primitiveResultWithoutUserEffects = (
  context: IntrinsicStaticMemberContext,
  expression: ts.Expression,
  budget = 4
): 'number' | 'string' | null => {
  if (budget === 0) return null
  const operand = unwrapErasedExpression(expression)
  if (isNumericLiteralOperand(operand)) return 'number'
  if (ts.isStringLiteralLike(operand)) return 'string'
  if (!ts.isCallExpression(operand) || ts.isCallChain(operand)) return null
  const method = unwrapErasedExpression(operand.expression)
  if (!ts.isPropertyAccessExpression(method) || ts.isPropertyAccessChain(method)) return null
  const { checker } = context
  const receiver = unwrapErasedExpression(method.expression)
  const { text: name } = method.name
  if (name === 'random' && operand.arguments.length === 0 && ts.isIdentifier(receiver) && receiver.text === 'Math') {
    return intrinsicStaticMemberIsIntact(context, checker.getSymbolAtLocation(receiver), checker.getSymbolAtLocation(method.name), method)
      ? 'number'
      : null
  }
  // These methods consume only the primitive receiver's internal value and
  // coerce the supplied numeric operands. The literals rule out user hooks.
  const owner =
    name === 'toString' && operand.arguments.length <= 1 ? 'Number' : name === 'slice' && operand.arguments.length <= 2 ? 'String' : null
  if (!owner || !operand.arguments.every(isNumericLiteralOperand)) return null
  if (primitiveResultWithoutUserEffects(context, receiver, budget - 1) !== (owner === 'Number' ? 'number' : 'string')) return null
  const prototype = intactIntrinsicPrototypeKeysType(context, owner, { names: [name] }, method)
  const member = prototype && checker.getPropertyOfType(prototype, name)
  return member?.declarations?.length && member.declarations.every((site) => context.isStandardLibraryDeclaration?.(site) === true)
    ? 'string'
    : null
}

export const literalSymbolRegistryMemberOf = (call: ts.CallExpression): ts.PropertyAccessExpression | null => {
  const member = literalScalarStaticMemberOf(call)
  return member?.name.text === 'for' ? member : null
}

/** Whether this direct intrinsic call can be removed from the opaque-call
 * effect inventory after the mutation census has run. Some bindings can be
 * authenticated for a specific startup position even after a later write. */
export const startupIntrinsicCallHasNoUserEffects = (
  context: IntrinsicStaticMemberContext,
  flow: ValueFlowIndex,
  call: ts.CallExpression
): boolean => {
  const callee = call.expression
  if (primitiveResultWithoutUserEffects(context, call) !== null) return true
  const split = stockLiteralStringSplitOf(context.checker, call, flow)
  if (split) return failedIntrinsicProtocolRequirements(context, split.requirements).length === 0
  // Error without options and RegExp with primitive pattern and flags
  // allocate without an object coercion, cause lookup or pattern protocol.
  // Their fixed constructor prototype slots cannot run user code either.
  // Authenticate the binding without relying on the call's own stamps.
  if (
    !ts.isCallChain(call) &&
    ts.isIdentifier(callee) &&
    ((callee.text === 'Error' && call.arguments.length <= 1) || (callee.text === 'RegExp' && call.arguments.length <= 2)) &&
    call.arguments.every(ts.isStringLiteralLike)
  )
    return (
      failedIntrinsicProtocolRequirements(context, [{ intrinsic: callee.text, standardGlobalBinding: true, location: callee }]).length === 0
    )

  const scalar = literalScalarStaticMemberOf(call)
  if (!scalar) return false
  const { checker } = context
  const owner = checker.getSymbolAtLocation(scalar.expression)
  const member = checker.getSymbolAtLocation(scalar.name)
  const watch = process.env.GEA_DEBUG_SYMBOL_STARTUP
  const trace = watch && scalar.name.text === 'for' && call.getText() === watch
  const result = (stage: string, accepted: boolean): boolean => {
    if (trace) process.stderr.write(`[SYMBOL-STARTUP] ${stage} accepted=${accepted}\n`)
    return accepted
  }
  // A sealed program-wide result is sufficient even when the source's
  // initialization order cannot be used to distinguish competing effects.
  if (intrinsicStaticMemberIsIntact(context, owner, member, scalar)) return result('whole realm member', true)
  const position = outermostErasureOf(call)
  const parent = position.parent
  const statement =
    ts.isExpressionStatement(parent) && parent.expression === position
      ? parent
      : ts.isVariableDeclaration(parent) && parent.initializer === position && ts.isVariableDeclarationList(parent.parent)
        ? parent.parent.parent
        : null
  const file = call.getSourceFile()
  if (!statement || (!ts.isExpressionStatement(statement) && !ts.isVariableStatement(statement)) || statement.parent !== file)
    return result('top-level statement', false)
  if (!sourceModuleInitializationIsAcyclic(flow, file)) return result('module initialization order', false)
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  const validate = intrinsicProtocolValidator(context)
  const accepts = (requirement: Parameters<typeof validate>[0][number]): boolean => validate([requirement]).length === 0
  return result(
    'ordered realm member',
    intrinsicStaticMemberIsIntact(
      context,
      owner,
      member,
      scalar,
      undefined,
      (site) =>
        ts.isExpression(site) &&
        (site.getSourceFile() === file
          ? statementCompletionPrecedesRead(checker, flow, statement, site)
          : sourceModuleInitializationPrecedesSite(flow, file, site)),
      (compute) => {
        if (!ledger) return compute()
        const order = ledger.capture(compute, accepts)
        return order.value && order.requirements.every(accepts)
      }
    )
  )
}
