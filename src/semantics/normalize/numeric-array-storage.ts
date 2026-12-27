import ts from '#typescript'
import { checkerUnionOf } from '../checker-union.js'
import { typedArrayInstanceInterfaceNames } from '../host-protocols.js'
import { isStandardInterfaceType } from './derived-expression-type.js'
import type { ValueFlowIndex } from './flow/model.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import { sourceBindingWritesAreComplete } from './flow/value-provenance.js'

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
  const storageOf = (binding: ts.ParameterDeclaration | ts.VariableDeclaration): ts.Type | null => {
    const known = resolved.get(binding)
    if (known !== undefined) return known
    resolved.set(binding, null)
    if (!binding.type || !ts.isIdentifier(binding.name)) return null
    const stated = checker.getTypeFromTypeNode(binding.type)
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
        for (const arm of type.isUnion() ? type.types : [type]) {
          const symbol = arm.getSymbol()
          if (
            arm.getNumberIndexType()?.flags !== ts.TypeFlags.Number ||
            !checker.isTypeAssignableTo(arm, stated) ||
            (!checker.isArrayType(arm) &&
              (!symbol ||
                !typedArrayInstanceInterfaceNames.includes(symbol.name) ||
                !symbol.declarations?.some((declaration) => declaration.getSourceFile().hasNoDefaultLib) ||
                !isStandardInterfaceType(checker, input, symbol.name, arm)))
          )
            return null
          carriers.add(arm)
        }
      }
      return checkerUnionOf(checker, [...carriers])
    })
    resolved.set(binding, result)
    return result
  }
  return (node) => {
    const declaration = bindingOf(node)
    return declaration ? storageOf(declaration) : null
  }
}
