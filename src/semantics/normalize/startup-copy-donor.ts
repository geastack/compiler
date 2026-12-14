import ts from '#typescript'
import type { ValueFlowIndex } from './flow/model.js'
import { isModuleExportedDeclaration, isTypePositionReference, runtimeParametersOf } from './flow/targets.js'
import { sourceBindingValuesOf } from './flow/value-provenance.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { isStrictContext } from './producers/shared.js'

interface StartupCopyAuthority {
  readonly scopeIsClosed: (file: ts.SourceFile) => boolean
  readonly authenticatesCopy: (call: ts.CallExpression, keys: readonly string[]) => boolean
  readonly directEntriesOf: (body: ts.FunctionDeclaration) => readonly ts.CallExpression[] | null
  readonly initializedBeforeRead: (binding: ts.VariableDeclaration, read: ts.Identifier) => boolean
}

/**
 * Upper bound on the first observation of one or more fresh tables. Copy
 * donors remain private only if every unsupported use is ordered later by
 * the caller. In particular this walk does not assert runtime key integrity.
 */
export const startupCopyDonorExposuresOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  initial: readonly ts.ObjectLiteralExpression[],
  authority: StartupCopyAuthority
): readonly ts.Expression[] | null => {
  const pending = new Set<ts.Expression>(initial)
  const exposures = new Set<ts.Expression>()
  const shapes = new Map<ts.Expression, readonly string[] | null>()
  const privateBindings = new Map<ts.VariableDeclaration, ts.Expression | null>()
  const copies = new Map<ts.CallExpression, readonly string[] | null>()
  const privateFormals = new Map<ts.FunctionDeclaration, readonly ts.ParameterDeclaration[] | null>()
  let remaining = 128
  const stableInitializerOf = (binding: ts.VariableDeclaration): ts.Expression | null => {
    const known = privateBindings.get(binding)
    if (known !== undefined) return known
    const values = sourceBindingValuesOf(checker, flow, binding)
    const result =
      binding.initializer &&
      ts.isIdentifier(binding.name) &&
      !isModuleExportedDeclaration(checker, binding, null) &&
      values?.length === 1 &&
      values[0] === binding.initializer
        ? binding.initializer
        : null
    privateBindings.set(binding, result)
    return result
  }
  const keysOf = (expression: ts.Expression): readonly string[] | null => {
    const node = unwrapErasedExpression(expression)
    const known = shapes.get(node)
    if (known !== undefined) return known
    if (--remaining < 0 || !authority.scopeIsClosed(node.getSourceFile()) || !isStrictContext(node, flow.buildIsStrict)) return null
    shapes.set(node, null)
    let result: readonly string[] | null = null
    if (ts.isObjectLiteralExpression(node)) {
      const keys = new Set<string>()
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) return null
        if (!ts.isIdentifier(property.name) && !ts.isStringLiteralLike(property.name)) return null
        if (property.name.text === '__proto__') return null
        keys.add(property.name.text)
      }
      result = [...keys]
    } else if (ts.isCallExpression(node)) result = copyKeysOf(node)
    else if (ts.isIdentifier(node)) {
      const binding = flow.targetOf(node)?.declaration
      if (binding && ts.isVariableDeclaration(binding) && authority.initializedBeforeRead(binding, node)) {
        const initializer = stableInitializerOf(binding)
        if (initializer) result = keysOf(initializer)
      }
    }
    if (result !== null) {
      shapes.set(node, result)
      pending.add(node)
    }
    return result
  }
  const copyKeysOf = (copy: ts.CallExpression): readonly string[] | null => {
    const known = copies.get(copy)
    if (known !== undefined) return known
    copies.set(copy, null)
    const [target, ...donors] = copy.arguments
    if (
      ts.isCallChain(copy) ||
      !target ||
      !ts.isObjectLiteralExpression(unwrapErasedExpression(target)) ||
      !donors.length ||
      donors.some(ts.isSpreadElement)
    )
      return null
    const initial = keysOf(target)
    if (initial === null) return null
    const keys = new Set(initial)
    const installed = new Set<string>()
    for (const donor of donors) {
      const names = keysOf(donor)
      if (names === null) return null
      for (const name of names) {
        keys.add(name)
        if (!initial.includes(name)) installed.add(name)
      }
    }
    if (!authority.authenticatesCopy(copy, [...installed])) return null
    const result = [...keys]
    copies.set(copy, result)
    return result
  }
  const joinBinding = (binding: ts.VariableDeclaration | ts.ParameterDeclaration): boolean => {
    const references = flow.referencesToDeclaration(binding)
    if (references.length > remaining) return false
    for (const reference of references) {
      if (reference !== binding.name && !isTypePositionReference(reference)) pending.add(reference)
    }
    return true
  }
  const transportFormalAt = (call: ts.CallExpression, operand: ts.Expression): ts.ParameterDeclaration | undefined => {
    if (ts.isCallChain(call) || !ts.isIdentifier(call.expression) || call.arguments.some(ts.isSpreadElement)) return undefined
    const body = flow.targetOf(call.expression)?.declaration
    if (!body || !ts.isFunctionDeclaration(body) || !authority.directEntriesOf(body)?.includes(call)) return undefined
    let formals = privateFormals.get(body)
    if (formals === undefined) {
      const parameters = runtimeParametersOf(body)
      const usesArguments = (node: ts.Node): boolean =>
        (ts.isIdentifier(node) && node.text === 'arguments') || ts.forEachChild(node, usesArguments) === true
      formals =
        parameters.every(
          (parameter) =>
            ts.isIdentifier(parameter.name) &&
            !parameter.initializer &&
            !parameter.dotDotDotToken &&
            flow.writesToDeclaration(parameter).every((write) => write.slot !== 'whole' || write.edge === 'call-argument')
        ) && !usesArguments(body)
          ? parameters
          : null
      privateFormals.set(body, formals)
    }
    return formals?.[call.arguments.indexOf(operand)]
  }
  if (initial.some((literal) => keysOf(literal) === null)) return null
  for (const expression of pending) {
    if (--remaining < 0 || !authority.scopeIsClosed(expression.getSourceFile()) || !isStrictContext(expression, flow.buildIsStrict))
      return null
    const operand = outermostErasureOf(expression)
    if (!ts.isExpression(operand)) return null
    const use = operand.parent
    if (ts.isVariableDeclaration(use) && stableInitializerOf(use) === operand) {
      if (!joinBinding(use)) return null
      continue
    }
    if (ts.isCallExpression(use) && use.arguments.includes(operand)) {
      if (copyKeysOf(use) !== null) pending.add(use)
      else {
        const formal = transportFormalAt(use, operand)
        if (formal) {
          if (!joinBinding(formal)) return null
        } else exposures.add(operand)
      }
      continue
    }
    exposures.add(operand)
  }
  return exposures.size ? [...exposures] : null
}
