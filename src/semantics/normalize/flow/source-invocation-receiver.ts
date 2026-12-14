import ts from '#typescript'
import { isStrictContext } from '../producers/shared.js'
import { unwrapErasedExpression } from '../producers/erasure.js'
import type { FlowInvocationOperands, ValueFlowIndex } from './model.js'
import { literalSourcePropertyKeyOf } from './source-property-key.js'

export type SourceInvocationReceiverFact =
  | { readonly kind: 'expression'; readonly expression: ts.Expression; readonly conversion: 'identity' | 'sloppy-this' }
  | { readonly kind: 'undefined'; readonly reason: 'strict-direct' | 'strict-missing-this-argument' }
  | {
      readonly kind: 'global-object'
      readonly reason: 'sloppy-direct' | 'sloppy-missing-this-argument' | 'sloppy-nullish-this-argument'
      readonly expression?: ts.Expression
    }
  | { readonly kind: 'lexical'; readonly source: 'arrow'; readonly owner: ts.Node | null }
  | { readonly kind: 'lexical'; readonly source: 'super-member'; readonly owner: ts.Node; readonly static: boolean }
  | { readonly kind: 'lexical'; readonly source: 'super-constructor'; readonly owner: ts.Node }
  | { readonly kind: 'constructed'; readonly call: ts.NewExpression }
  | {
      readonly kind: 'unsupported'
      readonly reason: 'unindexed-call' | 'unresolved-super-home' | 'nullish-member-base' | 'inconsistent-own-member-frame'
    }

const unwrapped = (expression: ts.Expression): ts.Expression => {
  let current = unwrapErasedExpression(expression)
  while (ts.isParenthesizedExpression(current)) current = unwrapErasedExpression(current.expression)
  return current
}

const definitelyNullish = (flow: ValueFlowIndex, expression: ts.Expression): boolean => {
  const value = unwrapped(expression)
  if (value.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(value)) return true
  if (!ts.isIdentifier(value) || value.text !== 'undefined') return false
  const declaration = flow.targetOf(value)?.declaration
  return !declaration || declaration.getSourceFile().hasNoDefaultLib
}

const lexicalOwnerOf = (flow: ValueFlowIndex, body: ts.ArrowFunction): ts.Node | null => {
  let indexedOwner: ts.Node | null = null
  const findIndexedReference = (node: ts.Node): void => {
    if (indexedOwner) return
    if (node !== body && (ts.isClassLike(node) || (ts.isFunctionLike(node) && !ts.isArrowFunction(node)))) return
    if (node.kind === ts.SyntaxKind.ThisKeyword || node.kind === ts.SyntaxKind.SuperKeyword) {
      indexedOwner = flow.receiverOwnerOf(node)
      if (indexedOwner) return
    }
    ts.forEachChild(node, findIndexedReference)
  }
  findIndexedReference(body.body)
  if (indexedOwner) return indexedOwner

  let branch: ts.Node = body
  for (let current: ts.Node | undefined = body.parent; current; branch = current, current = current.parent) {
    if (
      (ts.isMethodDeclaration(current) ||
        ts.isGetAccessorDeclaration(current) ||
        ts.isSetAccessorDeclaration(current) ||
        ts.isPropertyDeclaration(current)) &&
      current.name === branch
    )
      continue
    if (ts.isArrowFunction(current)) continue
    if (ts.isFunctionLike(current) || ts.isPropertyDeclaration(current) || ts.isClassStaticBlockDeclaration(current)) return current
    if (ts.isSourceFile(current)) return current
  }
  return null
}

/** Frame construction does not admit a target. A source proof may replace
 * the checker's reading only with operands spelled by this call.
 */
export const ordinaryOwnInvocationOperandsMatch = (
  call: ts.CallExpression | ts.NewExpression,
  operands: FlowInvocationOperands
): boolean => {
  if (!ts.isCallExpression(call)) return false
  const callee = unwrapped(call.expression)
  if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return false
  if (operands.explicitThis)
    return (
      !ts.isCallChain(call) &&
      ts.isPropertyAccessExpression(callee) &&
      !ts.isPropertyAccessChain(callee) &&
      callee.name.text === 'call' &&
      operands.kind === 'call' &&
      operands.dispatch.kind === 'direct' &&
      operands.callee === callee.expression &&
      operands.receiver === (call.arguments[0] ?? null) &&
      !call.arguments.some(ts.isSpreadElement) &&
      operands.args.length === Math.max(0, call.arguments.length - 1) &&
      operands.args.every((argument, ordinal) => argument === call.arguments[ordinal + 1])
    )
  const key = ts.isPropertyAccessExpression(callee)
    ? ts.isPrivateIdentifier(callee.name)
      ? null
      : callee.name.text
    : literalSourcePropertyKeyOf(callee.argumentExpression)
  return (
    key !== null &&
    operands.kind === 'call' &&
    operands.callee === callee &&
    operands.receiver === callee.expression &&
    operands.dispatch.kind === 'member' &&
    operands.dispatch.lookup === callee.expression &&
    operands.dispatch.key === key &&
    operands.args.length === call.arguments.length &&
    operands.args.every((argument, ordinal) => argument === call.arguments[ordinal])
  )
}

/** Project only JavaScript's receiver binding rules for one already-admitted
 * invocation/body pair. It deliberately states coercion; proving the source
 * value is a native object belongs to the consumer's existing graph proof. */
export const sourceInvocationReceiverOf = (
  flow: ValueFlowIndex,
  call: ts.CallExpression | ts.NewExpression,
  body: ts.SignatureDeclaration,
  ordinaryOwnOperands?: FlowInvocationOperands
): SourceInvocationReceiverFact => {
  const site = flow.callSiteOf(call)
  if (!site) return { kind: 'unsupported', reason: 'unindexed-call' }
  if (ordinaryOwnOperands !== undefined && !ordinaryOwnInvocationOperandsMatch(call, ordinaryOwnOperands))
    return { kind: 'unsupported', reason: 'inconsistent-own-member-frame' }
  const operands = ordinaryOwnOperands ?? site.operands
  if (ts.isNewExpression(call)) return { kind: 'constructed', call }

  if (operands.dispatch.kind === 'super-constructor') {
    return operands.dispatch.home
      ? { kind: 'lexical', source: 'super-constructor', owner: operands.dispatch.home }
      : { kind: 'unsupported', reason: 'unresolved-super-home' }
  }
  if (ts.isArrowFunction(body)) return { kind: 'lexical', source: 'arrow', owner: lexicalOwnerOf(flow, body) }
  const strict = isStrictContext(body, flow.buildIsStrict)
  if (operands.explicitThis) {
    const receiver = operands.receiver
    if (receiver === null)
      return strict
        ? { kind: 'undefined', reason: 'strict-missing-this-argument' }
        : { kind: 'global-object', reason: 'sloppy-missing-this-argument' }
    if (definitelyNullish(flow, receiver) && !strict)
      return { kind: 'global-object', reason: 'sloppy-nullish-this-argument', expression: receiver }
    return { kind: 'expression', expression: receiver, conversion: strict ? 'identity' : 'sloppy-this' }
  }

  if (operands.dispatch.kind === 'lexical-super') {
    return operands.dispatch.home
      ? { kind: 'lexical', source: 'super-member', owner: operands.dispatch.home, static: operands.dispatch.static }
      : { kind: 'unsupported', reason: 'unresolved-super-home' }
  }

  if (operands.dispatch.kind === 'member') {
    const receiver = operands.receiver
    if (receiver === null) return { kind: 'unsupported', reason: 'unindexed-call' }
    if (definitelyNullish(flow, receiver)) return { kind: 'unsupported', reason: 'nullish-member-base' }
    return { kind: 'expression', expression: receiver, conversion: strict ? 'identity' : 'sloppy-this' }
  }

  return strict ? { kind: 'undefined', reason: 'strict-direct' } : { kind: 'global-object', reason: 'sloppy-direct' }
}
