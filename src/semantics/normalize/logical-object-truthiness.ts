import ts from '#typescript'
import { sourceNativeGlobalOf, sourceNativeGlobalSymbol } from '../host-declaration-provenance.js'
import { deferredIntrinsicProtocolLedgerOf } from './deferred-intrinsic-protocols.js'
import type { ValueFlowIndex } from './flow/model.js'
import { primitiveBinaryResults, sourceValueSessionOf } from './flow/source-value-session.js'
import { unwrapErasedExpression } from './producers/erasure.js'

/** Every normal value comes from an actual object-producing operation. The
 * shared source session owns caller, missing/default argument, local writer,
 * return and receiver completeness; checker non-nullability is not evidence.
 * Callers must discharge the session's deferred intrinsic obligations.
 */
export const logicalLeftObjectTruthyAt = (checker: ts.TypeChecker, flow: ValueFlowIndex, expression: ts.Expression): boolean => {
  const result = unwrapErasedExpression(expression)
  // These operations may run user code while evaluating their operands.
  // Their normal result is still primitive, regardless of what that code does.
  if (
    (ts.isBinaryExpression(result) && primitiveBinaryResults.has(result.operatorToken.kind)) ||
    ts.isPrefixUnaryExpression(result) ||
    ts.isPostfixUnaryExpression(result) ||
    ts.isTypeOfExpression(result) ||
    ts.isVoidExpression(result) ||
    ts.isDeleteExpression(result) ||
    ts.isTemplateExpression(result)
  )
    return false
  const values = sourceValueSessionOf(checker, flow).valuesOf(expression)
  const isOwnedSingletonObject = (value: ts.Node): boolean => {
    if (!ts.isIdentifier(value)) return false
    const host = sourceNativeGlobalOf(flow, value)
    const symbol = host?.nativeCarrierHasSingletonIdentity && sourceNativeGlobalSymbol(checker, value, host)
    return (
      !!host &&
      !!symbol &&
      (checker.getTypeAtLocation(symbol.valueDeclaration.name).flags & ts.TypeFlags.Object) !== 0 &&
      deferredIntrinsicProtocolLedgerOf(flow)?.include([{ intrinsic: 'HostGlobal', hostGlobalBinding: host, location: value }]) === true
    )
  }
  return (
    values !== null &&
    values.length > 0 &&
    values.every(
      (value) =>
        ts.isObjectLiteralExpression(value) ||
        ts.isArrayLiteralExpression(value) ||
        ts.isNewExpression(value) ||
        ts.isRegularExpressionLiteral(value) ||
        ts.isClassExpression(value) ||
        ts.isClassDeclaration(value) ||
        ts.isArrowFunction(value) ||
        ((ts.isFunctionDeclaration(value) || ts.isFunctionExpression(value) || ts.isMethodDeclaration(value)) &&
          value.body !== undefined) ||
        isOwnedSingletonObject(value)
    )
  )
}
