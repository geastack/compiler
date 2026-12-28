import ts from '#typescript'
import { deferredIntrinsicProtocolLedgerOf } from '../deferred-intrinsic-protocols.js'
import type { ValueFlowIndex } from './model.js'
import { functionLocalBindingWritesAreComplete } from './value-provenance.js'

/** A variadic any signature can hide an explicit primitive receiver. When
 * every use is a closed call/apply frame of that literal, retain the native
 * function and receive thisArg directly. Escaping functions, missing thisArg,
 * or unknown argument packs still require the declared callable protocol. */
export function sourceNativeExplicitInvocationTypeAt(checker: ts.TypeChecker, flow: ValueFlowIndex, node: ts.Node): ts.Type | null {
  const binding = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : null
  if (
    !binding ||
    !ts.isVariableDeclaration(binding) ||
    !binding.type ||
    !binding.initializer ||
    !ts.isFunctionExpression(binding.initializer) ||
    !ts.isIdentifier(binding.name) ||
    !ts.isVariableDeclarationList(binding.parent) ||
    !(binding.parent.flags & ts.NodeFlags.Const)
  )
    return null
  const body = binding.initializer
  const self = body.parameters[0]
  if (
    body.name ||
    body.typeParameters ||
    body.asteriskToken ||
    body.modifiers?.length ||
    body.parameters.length !== 1 ||
    !self?.type ||
    !ts.isIdentifier(self.name) ||
    self.name.text !== 'this' ||
    !functionLocalBindingWritesAreComplete(flow, binding)
  )
    return null
  const receiver = checker.getTypeAtLocation(self)
  if (!(receiver.flags & (ts.TypeFlags.Number | ts.TypeFlags.String | ts.TypeFlags.Boolean))) return null
  const annotation = checker.getTypeAtLocation(binding)
  const signatures = annotation.getCallSignatures()
  const declared = signatures[0]
  const pack = declared?.parameters[0]?.valueDeclaration
  if (
    signatures.length !== 1 ||
    !declared ||
    declared.thisParameter ||
    declared.typeParameters ||
    declared.parameters.length !== 1 ||
    !pack ||
    !ts.isParameter(pack) ||
    !pack.dotDotDotToken ||
    pack.type?.kind !== ts.SyntaxKind.AnyKeyword ||
    !(declared.getReturnType().flags & ts.TypeFlags.Any) ||
    annotation.getProperties().length ||
    annotation.getConstructSignatures().length
  )
    return null
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (!ledger) return null
  const reads = flow.referencesToDeclaration(binding).filter((n) => n !== binding.name)
  if (!reads.length) return null
  for (const read of reads) {
    const access = read.parent
    if (
      !ts.isPropertyAccessExpression(access) ||
      access.expression !== read ||
      ts.isPropertyAccessChain(access) ||
      (access.name.text !== 'call' && access.name.text !== 'apply')
    )
      return null
    const call = access.parent
    if (!ts.isCallExpression(call) || call.expression !== access || ts.isCallChain(call)) return null
    const frame = flow.callSiteOf(call)?.explicitThis
    if (!frame || frame.callee !== read || !frame.receiver || ts.isSpreadElement(frame.receiver) || frame.args.length !== 0) return null
    const actual = checker.getTypeAtLocation(frame.receiver)
    if (
      actual.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown) ||
      !checker.isTypeAssignableTo(actual, receiver) ||
      !ledger.requirePrototypeKeys('Function', { names: [access.name.text] }, call)
    )
      return null
  }
  return checker.getTypeAtLocation(body)
}
