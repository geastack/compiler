import ts from '#typescript'
import { sourceNativeGlobalOf, sourceNativeGlobalSymbol } from '../host-declaration-provenance.js'
import type { ValueFlowIndex } from './flow/model.js'
import { isModuleExportedDeclaration, isTypePositionReference } from './flow/targets.js'
import { sourceBindingValuesOf } from './flow/value-provenance.js'
import type { IntrinsicProtocolRequirement } from './deferred-intrinsic-protocols.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'

/** Source entries capable of activating one callback attached to an owned
 * native channel. The complete pair inventory also includes earlier sends:
 * installing a callback on an endpoint with pending data can schedule it. */
export const hostDeferredChannelSendSites = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  callback: ts.Expression
): { readonly sites: readonly ts.CallExpression[]; readonly requirement: IntrinsicProtocolRequirement } | null => {
  const installed = outermostErasureOf(callback)
  const registration = installed.parent
  if (
    !ts.isBinaryExpression(registration) ||
    registration.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
    registration.right !== installed ||
    !ts.isPropertyAccessExpression(registration.left) ||
    ts.isOptionalChain(registration.left)
  )
    return null

  const stableLocal = (reference: ts.Identifier): ts.VariableDeclaration | null => {
    const binding = flow.targetOf(reference)?.declaration
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      !binding.initializer ||
      !ts.isIdentifier(binding.name) ||
      isModuleExportedDeclaration(checker, binding, null)
    )
      return null
    const values = sourceBindingValuesOf(checker, flow, binding)
    return values?.length === 1 && values[0] === binding.initializer ? binding : null
  }
  const receiver = unwrapErasedExpression(registration.left.expression)
  const receiverBinding = ts.isIdentifier(receiver) ? stableLocal(receiver) : null
  const endpoint = receiverBinding ? unwrapErasedExpression(receiverBinding.initializer!) : receiver
  if (!ts.isPropertyAccessExpression(endpoint) || ts.isOptionalChain(endpoint) || !ts.isIdentifier(endpoint.expression)) return null
  const channel = stableLocal(endpoint.expression)
  if (!channel || !channel.initializer) return null
  const allocation = unwrapErasedExpression(channel.initializer)
  if (!ts.isNewExpression(allocation) || allocation.arguments?.length || !ts.isIdentifier(allocation.expression)) return null
  const constructor = allocation.expression
  const host = sourceNativeGlobalOf(flow, constructor)
  const contract = host?.constructionCreatesDeferredChannel
  if (
    !contract ||
    !host ||
    !sourceNativeGlobalSymbol(checker, constructor, host) ||
    registration.left.name.text !== contract.callbackProperty ||
    !contract.endpoints.includes(endpoint.name.text)
  )
    return null
  const opposite = contract.endpoints.find((port) => port !== endpoint.name.text)
  if (opposite === undefined) return null

  const sites: ts.CallExpression[] = []
  let observedRegistration = false
  const consumePort = (use: ts.Expression, portName: string): boolean => {
    const port = outermostErasureOf(use)
    const member = port.parent
    if (!ts.isPropertyAccessExpression(member) || member.expression !== port || ts.isOptionalChain(member)) return false
    if (member === registration.left && portName === endpoint.name.text) {
      observedRegistration = true
      return true
    }
    if (portName !== opposite || member.name.text !== contract.sendMethod) return false
    const callee = outermostErasureOf(member)
    const call = callee.parent
    if (
      !ts.isCallExpression(call) ||
      call.expression !== callee ||
      ts.isOptionalChain(call) ||
      call.arguments.length !== 1 ||
      ts.isSpreadElement(call.arguments[0]!)
    )
      return false
    sites.push(call)
    return true
  }
  const stableReferences = (binding: ts.VariableDeclaration): readonly ts.Expression[] =>
    flow.referencesToDeclaration(binding).filter((reference) => reference !== binding.name && !isTypePositionReference(reference))
  for (const reference of stableReferences(channel)) {
    const use = outermostErasureOf(reference)
    const access = use.parent
    if (
      !ts.isPropertyAccessExpression(access) ||
      access.expression !== use ||
      ts.isOptionalChain(access) ||
      !contract.endpoints.includes(access.name.text)
    )
      return null
    const port = outermostErasureOf(access)
    const declaration = port.parent
    if (ts.isVariableDeclaration(declaration) && declaration.initializer === port && ts.isIdentifier(declaration.name)) {
      if (
        stableLocal(declaration.name) !== declaration ||
        !stableReferences(declaration).every((use) => consumePort(use, access.name.text))
      )
        return null
    } else if (!consumePort(access, access.name.text)) return null
  }
  return observedRegistration && sites.length > 0
    ? {
        sites,
        requirement: {
          intrinsic: 'HostGlobal',
          location: constructor,
          hostGlobalBinding: host,
          hostDeferredChannelCapture: { flow, callback }
        }
      }
    : null
}
