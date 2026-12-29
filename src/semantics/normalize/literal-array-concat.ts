import ts from '#typescript'
import { deferredIntrinsicProtocolLedgerOf } from './deferred-intrinsic-protocols.js'
import type { ValueFlowIndex } from './flow/model.js'
import { sourceBindingWritesAreComplete } from './flow/value-provenance.js'
import { variableInitializationPrecedesRead } from './property-key-domain.js'

/** One ordinary fresh receiver and its only consumer. Every input array
 * is a distinct literal and no input escapes. Their elements can therefore
 * share a native union, including the fresh array the call returns. */
export interface LiteralArrayConcat {
  readonly signature: ts.Signature
  readonly elements: readonly ts.Type[]
  readonly spreads: boolean
  readonly appends: boolean
}

const soleLiteralReceiver = (checker: ts.TypeChecker, flow: ValueFlowIndex, call: ts.CallExpression, method: string) => {
  const member = call.expression
  if (
    !ts.isPropertyAccessExpression(member) ||
    member.name.text !== method ||
    !ts.isIdentifier(member.expression) ||
    ts.isOptionalChain(call) ||
    ts.isOptionalChain(member) ||
    call.typeArguments?.length
  )
    return null
  const receiver = member.expression
  const binding = soleArrayLiteralBinding(checker, flow, receiver)
  if (!binding?.type) return null
  const type = checker.getTypeAtLocation(receiver)
  if (!checker.isArrayType(type) || !((type.getNumberIndexType()?.flags ?? 0) & ts.TypeFlags.Any)) return null
  return binding.initializer
}

/** A local literal with precisely one read cannot be extended or have
 * indexed properties deleted before its consumer. */
export const soleArrayLiteralBinding = (checker: ts.TypeChecker, flow: ValueFlowIndex, receiver: ts.Identifier) => {
  const binding = flow.targetOf(receiver)?.declaration
  if (
    !binding ||
    !ts.isVariableDeclaration(binding) ||
    !ts.isIdentifier(binding.name) ||
    !binding.initializer ||
    !ts.isArrayLiteralExpression(binding.initializer) ||
    !ts.isVariableDeclarationList(binding.parent) ||
    !(binding.parent.flags & ts.NodeFlags.Const) ||
    !ts.findAncestor(binding, ts.isFunctionLike) ||
    !sourceBindingWritesAreComplete(checker, flow, binding) ||
    flow.referencesToDeclaration(binding).some((read) => read !== binding.name && read !== receiver) ||
    !variableInitializationPrecedesRead(checker, flow, binding, receiver)
  )
    return null
  return { type: binding.type, initializer: binding.initializer }
}

/** A local any[] annotated over a populated literal that only the standard
 * entries() reads can keep its concrete element storage. No writer or
 * escaping alias may observe the narrower array. */
export function literalArrayEntriesOf(checker: ts.TypeChecker, flow: ValueFlowIndex, call: ts.CallExpression) {
  if (call.arguments.length || !ts.isForOfStatement(call.parent) || call.parent.expression !== call || call.parent.awaitModifier)
    return null
  const literal = soleLiteralReceiver(checker, flow, call, 'entries')
  if (!literal?.elements.length || literal.elements.some((item) => ts.isOmittedExpression(item) || ts.isSpreadElement(item))) return null
  const storage = checker.getTypeAtLocation(literal)
  const element = storage.getNumberIndexType()
  if (!checker.isArrayType(storage) || !element || element.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never))
    return null
  const member = checker.getPropertyOfType(storage, 'entries')
  const signatures = member && checker.getTypeOfSymbolAtLocation(member, literal).getCallSignatures()
  const signature = signatures?.length === 1 ? signatures[0] : null
  const declaration = signature?.getDeclaration()
  if (
    !signature ||
    !declaration ||
    declaration !== checker.getResolvedSignature(call)?.getDeclaration() ||
    !declaration.getSourceFile().hasNoDefaultLib ||
    !ts.isMethodSignature(declaration) ||
    !ts.isInterfaceDeclaration(declaration.parent) ||
    declaration.parent.name.text !== 'Array' ||
    declaration.parameters.length
  )
    return null
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (
    !ledger?.sealedQueryAcceptance() ||
    !ledger.requireMember('Array', 'prototype', call) ||
    !ledger.requirePrototypeKeys('Array', { names: ['entries', '@@iterator', 'next'], arrayIndices: true }, call)
  )
    return null
  return { storage, signature }
}

export function literalArrayConcatOf(checker: ts.TypeChecker, flow: ValueFlowIndex, call: ts.CallExpression): LiteralArrayConcat | null {
  const literal = soleLiteralReceiver(checker, flow, call, 'concat')
  if (!literal) return null
  const signature = checker.getResolvedSignature(call)
  const declaration = signature?.getDeclaration()
  if (
    !signature ||
    !declaration ||
    !declaration.getSourceFile().hasNoDefaultLib ||
    !ts.isMethodSignature(declaration) ||
    !ts.isInterfaceDeclaration(declaration.parent) ||
    declaration.parent.name.text !== 'Array' ||
    declaration.parameters.length !== 1 ||
    !declaration.parameters[0]?.dotDotDotToken
  )
    return null
  const items = new Set<ts.Type>()
  const primitive = (node: ts.Expression): boolean => {
    const type = checker.getTypeAtLocation(node)
    if (!(type.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike))) return false
    items.add(checker.getBaseTypeOfLiteralType(type))
    return true
  }
  if (!literal.elements.every(primitive)) return null
  let spreads = false,
    appends = false
  for (const arg of call.arguments) {
    if (ts.isArrayLiteralExpression(arg)) {
      if (!arg.elements.every(primitive)) return null
      spreads = true
    } else {
      if (ts.isSpreadElement(arg) || !primitive(arg)) return null
      appends = true
    }
  }
  if (!items.size) return null
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (
    !ledger?.sealedQueryAcceptance() ||
    !ledger.requireMember('Array', 'prototype', call) ||
    !ledger.requireMember('Array', '@@species', call) ||
    !ledger.requireMember('Object', 'prototype', call) ||
    !ledger.requirePrototypeKeys(
      'Array',
      { names: ['concat', 'constructor', '@@species', '@@isConcatSpreadable'], arrayIndices: true },
      call
    ) ||
    !ledger.requirePrototypeKeys('Object', { names: ['@@isConcatSpreadable'], numeric: true }, call)
  )
    return null
  return { signature, elements: [...items], spreads, appends }
}
