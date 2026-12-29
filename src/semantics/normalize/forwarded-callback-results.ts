import ts from '#typescript'
import { callableCompletionValuesOf } from './flow/callable-completions.js'
import type { ValueFlowIndex } from './flow/model.js'
import { mayExposeBinding } from './flow/value-provenance.js'
import { sealedDirectCallSitesOf } from './property-key-domain.js'

/** A contextually void callback may return a value. When a private function
 * forwards that completion, the stored callback and every forwarding frame
 * must preserve the same result. Restrict recovery to inline signatures and
 * fresh, single-use operands so no other writer shares the convention. */
export const forwardedCallbackResults = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  returns: ReadonlyMap<ts.FunctionDeclaration, ts.CallExpression>
): ReadonlyMap<ts.SignatureDeclaration, ts.Type> => {
  const results = new Map<ts.SignatureDeclaration, ts.Type>()
  const onlyRead = (binding: ts.VariableDeclaration | ts.ParameterDeclaration, use: ts.Expression) =>
    flow.referencesToDeclaration(binding).every((site) => site === binding.name || site === use)

  const callbackResult = (owner: ts.FunctionDeclaration, call: ts.CallExpression, slot: ts.FunctionTypeNode): ts.Type | null => {
    if (slot.type.kind !== ts.SyntaxKind.VoidKeyword || !ts.isIdentifier(call.expression)) return null
    let input = call.expression
    const binding = flow.targetOf(input)?.declaration
    let key: string | null = null
    if (binding && ts.isVariableDeclaration(binding)) {
      const read = binding.initializer
      if (
        !ts.isVariableDeclarationList(binding.parent) ||
        !(binding.parent.flags & ts.NodeFlags.Const) ||
        binding.type ||
        !onlyRead(binding, input) ||
        !read ||
        !ts.isPropertyAccessExpression(read) ||
        ts.isPropertyAccessChain(read) ||
        !ts.isIdentifier(read.expression)
      )
        return null
      input = read.expression
      key = read.name.text
    }
    const parameter = flow.targetOf(input)?.declaration
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      parameter.parent !== owner ||
      !ts.isIdentifier(parameter.name) ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      parameter.questionToken ||
      !onlyRead(parameter, input)
    )
      return null
    if (
      key === null
        ? slot.parent !== parameter
        : !ts.isPropertySignature(slot.parent) ||
          slot.parent.parent !== parameter.type ||
          !ts.isIdentifier(slot.parent.name) ||
          slot.parent.name.text !== key
    )
      return null
    const sites = sealedDirectCallSitesOf(checker, flow, owner)
    if (!sites?.length || mayExposeBinding(owner)) return null
    const first = owner.parameters[0]!.name
    const index = owner.parameters.indexOf(parameter) - Number(ts.isIdentifier(first) && first.text === 'this')
    let result: ts.Type | undefined
    for (const site of sites) {
      if (flow.callSiteOf(site)?.checkerDeclaration !== owner) return null
      let actual = site.arguments[index]
      if (!actual) return null
      if (key !== null) {
        if (!ts.isObjectLiteralExpression(actual) || actual.properties.length !== 1) return null
        const property = actual.properties[0]!
        if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name) || property.name.text !== key) return null
        actual = property.initializer
      }
      if (!ts.isArrowFunction(actual) && !ts.isFunctionExpression(actual)) return null
      const signature = checker.getSignatureFromDeclaration(actual)
      if (!signature) return null
      const returned = checker.getReturnTypeOfSignature(signature)
      if (!(returned.flags & (ts.TypeFlags.String | ts.TypeFlags.Number | ts.TypeFlags.Boolean)) || (result && result !== returned))
        return null
      result = returned
    }
    return result ?? null
  }

  const forwarding = new Map<ts.FunctionDeclaration, ts.FunctionDeclaration[]>()
  for (const [owner, call] of returns) {
    const target = flow.callSiteOf(call)?.checkerDeclaration
    if (!target || !ts.isIdentifier(call.expression) || ts.isCallChain(call)) continue
    if (ts.isFunctionDeclaration(target)) {
      if (flow.targetOf(call.expression)?.declaration !== target) continue
      const callers = forwarding.get(target) ?? []
      callers.push(owner)
      forwarding.set(target, callers)
    } else if (ts.isFunctionTypeNode(target)) {
      const result = callbackResult(owner, call, target)
      if (result) {
        results.set(target, result)
        results.set(owner, result)
      }
    }
  }
  // Map iteration includes new entries. Each owner has exactly one return
  // source, so a cycle with no proved callback cannot start propagation.
  for (const [target, result] of results) {
    if (!ts.isFunctionDeclaration(target) || !forwarding.has(target) || !sealedDirectCallSitesOf(checker, flow, target)) continue
    for (const owner of forwarding.get(target)!) results.set(owner, result)
  }
  return results
}

export const forwardedReturnCall = (flow: ValueFlowIndex, owner: ts.FunctionDeclaration): ts.CallExpression | null => {
  if (!owner.body || owner.type || ts.getJSDocReturnType(owner)) return null
  const last = owner.body.statements.at(-1)
  if (!last || !ts.isReturnStatement(last) || !last.expression || !ts.isCallExpression(last.expression)) return null
  const completions = callableCompletionValuesOf(flow, owner)
  return completions?.length === 1 && completions[0] === last.expression ? last.expression : null
}
