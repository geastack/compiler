import ts from '#typescript'
import { checkerUnionOf } from '../checker-union.js'
import { typedArrayInstanceInterfaceNames } from '../host-protocols.js'
import { isStandardInterfaceType } from './derived-expression-type.js'
import type { ValueFlowIndex } from './flow/model.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import { sourceBindingWritesAreComplete } from './flow/value-provenance.js'
import { intrinsicArrayCallbackFrameOf } from './flow/intrinsic-array-callback-frames.js'
import { deferredIntrinsicProtocolLedgerOf } from './deferred-intrinsic-protocols.js'

/**
 * An ArrayLike annotation describes the reads a consumer can perform, not a
 * second object to allocate for them. If every writer of a binding supplies
 * a numeric array, carry those objects themselves. A union keeps each view's
 * offset, storage, identity and element conversion rules across the call.
 *
 * A numeric index signature by itself proves none of that. Unknown callers,
 * plain records and arrays with unknown elements retain the declared layout.
 */
export const numericArrayStorageResolver = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  receipt: <T>(work: () => T | null) => T | null
): ((node: ts.Node) => ts.Type | null) => {
  const resolved = new WeakMap<ts.Declaration, ts.Type | null>()
  const bindingOf = (node: ts.Node): ts.ParameterDeclaration | ts.VariableDeclaration | null => {
    const declaration = ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : node
    return declaration && (ts.isParameter(declaration) || ts.isVariableDeclaration(declaration)) ? declaration : null
  }
  const numericCarrier = (value: ts.Type, stated: ts.Type, anchor: ts.Expression): boolean =>
    (value.isUnion() ? value.types : [value]).every((arm) => {
      const symbol = arm.getSymbol()
      return (
        arm.getNumberIndexType()?.flags === ts.TypeFlags.Number &&
        checker.isTypeAssignableTo(arm, stated) &&
        (checker.isArrayType(arm) ||
          (!!symbol &&
            typedArrayInstanceInterfaceNames.includes(symbol.name) &&
            !!symbol.declarations?.some((declaration) => declaration.getSourceFile().hasNoDefaultLib) &&
            isStandardInterfaceType(checker, anchor, symbol.name, arm)))
      )
    })
  // ReadonlyArray leaves its elements mutable. Only a fresh projection
  // whose records have no other holder can narrow a field this way.
  const freshRecords = (input: ts.Expression): boolean => {
    if (!ts.isCallExpression(input)) return false
    const site = flow.callSiteOf(input)
    if (!site) return false
    const result = intrinsicArrayCallbackFrameOf(checker, flow, site)
    if (result.kind !== 'frame' || result.frame.identity !== 'standard-array-member' || result.frame.method !== 'map') return false
    const callback = result.frame.callback
    if (!ts.isArrowFunction(callback)) return false
    let body: ts.Node = callback.body
    while (ts.isParenthesizedExpression(body)) body = body.expression
    if (
      !ts.isObjectLiteralExpression(body) ||
      !body.properties.every((property) => ts.isPropertyAssignment(property) && ts.isIdentifier(property.name))
    )
      return false
    return deferredIntrinsicProtocolLedgerOf(flow)?.include(result.frame.protocolRequirements) === true
  }
  // An object binding extracts fields without exposing the record. A
  // forwarding callee must close the same proof at its precise formal.
  const recordsOnlyDestructured = (binding: ts.ParameterDeclaration, active: Set<ts.ParameterDeclaration>): boolean => {
    if (active.has(binding) || !ts.isIdentifier(binding.name)) return false
    active.add(binding)
    const symbol = checker.getSymbolAtLocation(binding.name)
    if (!symbol) return false
    for (const reference of new Set([...flow.referencesToDeclaration(binding), ...flow.referencesToSymbol(symbol)])) {
      if (reference === binding.name) continue
      const owner = reference.parent
      if (
        ts.isForOfStatement(owner) &&
        owner.expression === reference &&
        !owner.awaitModifier &&
        ts.isVariableDeclarationList(owner.initializer) &&
        owner.initializer.flags & ts.NodeFlags.Const &&
        owner.initializer.declarations.length === 1 &&
        ts.isObjectBindingPattern(owner.initializer.declarations[0]!.name)
      )
        continue
      if (!ts.isCallExpression(owner) || owner.arguments.some(ts.isSpreadElement)) return false
      const targets = sourceValueSessionOf(checker, flow).invocationTargetsOf(owner)
      const parameter =
        targets?.length === 1
          ? targets[0]!.parameters.filter((p) => !ts.isIdentifier(p.name) || p.name.text !== 'this')[owner.arguments.indexOf(reference)]
          : null
      if (!parameter || parameter.dotDotDotToken || !recordsOnlyDestructured(parameter, active)) return false
    }
    active.delete(binding)
    return true
  }
  // An exported declaration may have no closed caller set. Its direct
  // entries can still suggest a concrete parameter *layout*: the destructuring
  // proof precludes replacing records, and the ordinary ABI entry conversion
  // must still certify every caller, including a callback or indirect entry.
  const directLayoutInputs = (binding: ts.ParameterDeclaration): readonly ts.Expression[] | null => {
    const owner = binding.parent
    if (
      !ts.isFunctionDeclaration(owner) ||
      !owner.name ||
      !owner.body ||
      !owner.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    )
      return null
    const ordinal = owner.parameters.filter((p) => !ts.isIdentifier(p.name) || p.name.text !== 'this').indexOf(binding)
    if (ordinal < 0) return null
    const inputs: ts.Expression[] = []
    for (const site of flow.calls) {
      if (site.checkerDeclaration !== owner && !site.targets.includes(owner)) continue
      const call = site.call
      if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression) || call.arguments.some(ts.isSpreadElement)) return null
      const symbol = checker.getSymbolAtLocation(call.expression)
      const target = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
      const value = call.arguments[ordinal]
      if (!value || target?.valueDeclaration !== owner) return null
      inputs.push(value)
    }
    return inputs.length ? inputs : null
  }
  // A read-only array can carry records with numeric views as fields.
  // Keep the actual element layout only when every other field agrees and
  // the source frame is closed, including forwarding through other formals.
  const recordArrayOf = (binding: ts.ParameterDeclaration, stated: ts.Type): ts.Type | null => {
    if (
      !isStandardInterfaceType(checker, binding, 'ReadonlyArray', stated) ||
      binding.questionToken ||
      binding.initializer ||
      binding.dotDotDotToken
    )
      return null
    const element = stated.getNumberIndexType()
    if (!element || !(element.flags & ts.TypeFlags.Object)) return null
    const fields = element.getProperties()
    const indexed = fields.filter((field) =>
      isStandardInterfaceType(checker, binding, 'ArrayLike', checker.getTypeOfSymbolAtLocation(field, binding))
    )
    if (!indexed.length) return null
    return receipt(() => {
      const inputs = sourceValueSessionOf(checker, flow).closedParameterEntrySourcesOf(binding) ?? directLayoutInputs(binding)
      if (!inputs?.length || !recordsOnlyDestructured(binding, new Set())) return null
      let actual: ts.Type | null = null
      for (const input of inputs) {
        const forwarded = bindingOf(input)
        const value =
          forwarded && ts.isParameter(forwarded) ? storageOf(forwarded) : freshRecords(input) ? checker.getTypeAtLocation(input) : null
        if (!value) return null
        if (actual && actual !== value) return null
        if (!checker.isArrayType(value) || !checker.isTypeAssignableTo(value, stated)) return null
        const held = value.getNumberIndexType()
        if (!held || held.getProperties().length !== fields.length) return null
        for (const field of fields) {
          const member = held.getProperty(field.name)
          if (!member || member.flags & (ts.SymbolFlags.Optional | ts.SymbolFlags.Accessor)) return null
          const expected = checker.getTypeOfSymbolAtLocation(field, binding)
          const source = checker.getTypeOfSymbolAtLocation(member, input)
          if (indexed.includes(field) ? !numericCarrier(source, expected, input) : !checker.isTypeAssignableTo(expected, source))
            return null
        }
        actual = value
      }
      return actual
    })
  }
  const storageOf = (binding: ts.ParameterDeclaration | ts.VariableDeclaration): ts.Type | null => {
    const known = resolved.get(binding)
    if (known !== undefined) return known
    resolved.set(binding, null)
    if (!binding.type || !ts.isIdentifier(binding.name)) return null
    const stated = checker.getTypeFromTypeNode(binding.type)
    if (ts.isParameter(binding) && checker.isArrayType(stated)) {
      const type = recordArrayOf(binding, stated)
      resolved.set(binding, type)
      return type
    }
    if (
      !(stated.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) ||
      checker.isArrayType(stated) ||
      checker.isTupleType(stated) ||
      stated.getNumberIndexType()?.flags !== ts.TypeFlags.Number ||
      stated.getStringIndexType() ||
      stated.getCallSignatures().length ||
      stated.getConstructSignatures().length ||
      stated.getProperties().some((field) => !['length', 'byteLength', 'byteOffset', 'buffer'].includes(field.name))
    )
      return null
    const result = receipt(() => {
      const inputs: ts.Expression[] = []
      if (ts.isParameter(binding)) {
        if (binding.questionToken || binding.initializer || binding.dotDotDotToken) return null
        const actuals = sourceValueSessionOf(checker, flow).closedParameterEntrySourcesOf(binding)
        if (!actuals?.length) return null
        inputs.push(...actuals)
      } else {
        if (!binding.initializer || !sourceBindingWritesAreComplete(checker, flow, binding)) return null
        inputs.push(binding.initializer)
        for (const write of flow.writesToDeclaration(binding)) {
          if (write.slot !== 'whole' || write.edge === 'declaration-initializer') continue
          if (write.edge !== 'identifier-assignment' || !write.value) return null
          inputs.push(write.value)
        }
      }
      const carriers = new Set<ts.Type>()
      for (const input of inputs) {
        // A forwarding parameter can itself be annotated ArrayLike. Only
        // follow its separately closed entry, with cycles left unproven.
        const forwarded = bindingOf(input)
        const type = (forwarded ? storageOf(forwarded) : null) ?? checker.getTypeAtLocation(input)
        if (!numericCarrier(type, stated, input)) return null
        for (const arm of type.isUnion() ? type.types : [type]) carriers.add(arm)
      }
      return checkerUnionOf(checker, [...carriers])
    })
    resolved.set(binding, result)
    return result
  }
  return (node) => {
    const field = ts.isIdentifier(node) ? flow.targetOf(node)?.declaration : node
    if (field && ts.isBindingElement(field) && ts.isObjectBindingPattern(field.parent) && !field.initializer && !field.dotDotDotToken) {
      const key = field.propertyName ?? field.name
      const owner = field.parent.parent
      if (
        ts.isIdentifier(key) &&
        ts.isVariableDeclaration(owner) &&
        ts.isVariableDeclarationList(owner.parent) &&
        owner.parent.flags & ts.NodeFlags.Const &&
        ts.isForOfStatement(owner.parent.parent)
      ) {
        const input = bindingOf(owner.parent.parent.expression)
        if (input && ts.isParameter(input)) {
          const record = storageOf(input)?.getNumberIndexType()
          const member = record?.getProperty(key.text)
          if (member) return checker.getTypeOfSymbolAtLocation(member, input)
        }
      }
    }
    const declaration = bindingOf(node)
    return declaration ? storageOf(declaration) : null
  }
}
