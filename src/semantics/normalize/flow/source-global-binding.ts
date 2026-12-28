import ts from '#typescript'
import type { ValueFlowIndex } from './model.js'
import type { CensusCandidate } from '../census.js'
import { outermostErasureOf } from '../producers/erasure.js'
import { mayExposeBinding } from './value-provenance.js'
import { sourceInvocationReceiverOf } from './source-invocation-receiver.js'
import { closedScriptScopeOf, isTypePositionReference } from './targets.js'
import { deferredIntrinsicProtocolLedgerOf, sourceGlobalBindingSymbolOf } from '../deferred-intrinsic-protocols.js'
import { sourceCommonJsScopeIsClosed } from './source-commonjs-exports.js'

export const sourceCallableBindingIsScriptGlobal = (
  flow: ValueFlowIndex,
  declaration: ts.SignatureDeclaration
): declaration is ts.FunctionDeclaration & { readonly parent: ts.SourceFile } =>
  ts.isFunctionDeclaration(declaration) &&
  ts.isSourceFile(declaration.parent) &&
  !ts.isExternalModule(declaration.parent) &&
  !sourceCommonJsScopeIsClosed(flow, declaration.parent)

/** A global-owned callable needs both a complete Script realm and an exact
 * binding-integrity obligation. Its consumers still prove every actual use
 * and caller; neither the realm boundary nor mutation integrity proves those.
 */
export const sourceGlobalCallableBindingIsClosed = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  declaration: ts.SignatureDeclaration
): boolean => {
  if (!sourceCallableBindingIsScriptGlobal(flow, declaration)) return true
  const file = declaration.parent
  if (
    declaration.name === undefined ||
    declaration.body === undefined ||
    file.isDeclarationFile ||
    closedScriptScopeOf(flow)?.files.has(file) !== true ||
    !flow.callableBodyIsIndexed(declaration)
  )
    return false
  if (sourceGlobalBindingSymbolOf(checker, declaration) === null) return false
  return deferredIntrinsicProtocolLedgerOf(flow)?.requireSourceGlobalBinding(declaration) === true
}

/** A captured Script var has one actual initializer and no later whole
 * writer. This closes its binding, not the consumers of the initialized
 * value; those still use the source session's allocation/use closure.
 * @semanticCategory generic-primitive
 */
export const sourceGlobalVariableBindingIsClosed = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  declaration: ts.VariableDeclaration
): boolean => {
  if (
    sourceGlobalBindingSymbolOf(checker, declaration) === null ||
    closedScriptScopeOf(flow)?.files.has(declaration.getSourceFile()) !== true
  )
    return false
  const writes = flow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
  if (
    writes.length !== 1 ||
    writes[0]?.edge !== 'declaration-initializer' ||
    writes[0].site !== declaration ||
    writes[0].value !== declaration.initializer
  )
    return false
  return deferredIntrinsicProtocolLedgerOf(flow)?.requireSourceGlobalBinding(declaration) === true
}

/** OrdinaryCallBindThis replaces a missing receiver with the realm global
 * only in non-strict functions. A global function is also a property, so
 * closure over the lexical references alone cannot prove all its entries.
 * Reject any indirect observation of that property or the global object.
 */
export const directGlobalReceiverOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  references: readonly CensusCandidate[],
  intrinsicGlobal: (node: ts.Node) => boolean
): ((reference: ts.Node) => boolean) => {
  let observed: Set<string> | null | undefined
  const globalPropertyObserved = (name: string): boolean => {
    if (observed === undefined) {
      observed = new Set()
      for (const { node } of references) {
        if (node.kind !== ts.SyntaxKind.ThisKeyword && !intrinsicGlobal(node)) continue
        const base = outermostErasureOf(node)
        const access = base.parent
        if (!ts.isPropertyAccessExpression(access) || access.expression !== base) {
          observed = null
          break
        }
        observed.add(access.name.text)
      }
    }
    return observed === null || observed.has(name)
  }
  const direct = new WeakMap<ts.FunctionDeclaration, boolean>()
  const onlyDirect = (owner: ts.FunctionDeclaration): boolean => {
    if (!owner.name || globalPropertyObserved(owner.name.text) || mayExposeBinding(owner)) return false
    let called = false
    for (const reference of flow.referencesToDeclaration(owner)) {
      if (reference === owner.name || isTypePositionReference(reference)) continue
      const target = outermostErasureOf(reference)
      const call = target.parent
      // The flow index treats an erased namespace expression as publishing
      // all its values. A static selection of another key after erasure
      // observes only that key, as checked by globalPropertyObserved above.
      if (
        intrinsicGlobal(reference) &&
        ts.isPropertyAccessExpression(call) &&
        call.expression === target &&
        call.name.text !== owner.name.text
      )
        continue
      if (
        !ts.isCallExpression(call) ||
        call.expression !== target ||
        ts.isCallChain(call) ||
        flow.callSiteOf(call)?.checkerDeclaration !== owner
      )
        return false
      const receiver = sourceInvocationReceiverOf(flow, call, owner)
      if (receiver.kind !== 'global-object' || receiver.reason !== 'sloppy-direct') return false
      called = true
    }
    return called
  }
  return (reference) => {
    const owner = flow.receiverOwnerOf(reference)
    if (!owner || !ts.isFunctionDeclaration(owner) || !sourceCallableBindingIsScriptGlobal(flow, owner)) return false
    const parameter = owner.parameters[0]
    if (
      !parameter ||
      !ts.isIdentifier(parameter.name) ||
      parameter.name.text !== 'this' ||
      parameter.type?.kind !== ts.SyntaxKind.AnyKeyword
    )
      return false
    let eligible = direct.get(owner)
    if (eligible === undefined) {
      eligible = onlyDirect(owner)
      direct.set(owner, eligible)
    }
    return eligible && sourceGlobalCallableBindingIsClosed(checker, flow, owner)
  }
}
