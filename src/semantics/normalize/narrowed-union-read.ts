import ts from '#typescript'
import type { StructuralTypeId } from '../../identity/ids.js'
import type { StructuralTypeTable } from '../model/structural-type-table.js'

// The kinds of value a checker type admits, coarse enough that the census's
// own members can be sorted into them without mapping either type system
// onto the other. `array` is split from other objects because
// `Array.isArray` is exactly that split.
type ValueKind = 'boolean' | 'number' | 'string' | 'bigint' | 'symbol' | 'null' | 'undefined' | 'array' | 'object'

const kindsOf = (checker: ts.TypeChecker, type: ts.Type): ReadonlySet<ValueKind> | null => {
  const kinds = new Set<ValueKind>()
  for (const member of type.isUnion() ? type.types : [type]) {
    const flags = member.flags
    if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter | ts.TypeFlags.Instantiable)) return null
    if (flags & ts.TypeFlags.BooleanLike) kinds.add('boolean')
    else if (flags & ts.TypeFlags.NumberLike) kinds.add('number')
    else if (flags & ts.TypeFlags.StringLike) kinds.add('string')
    else if (flags & ts.TypeFlags.BigIntLike) kinds.add('bigint')
    else if (flags & ts.TypeFlags.ESSymbolLike) kinds.add('symbol')
    else if (flags & ts.TypeFlags.Null) kinds.add('null')
    else if (flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) kinds.add('undefined')
    else if (flags & ts.TypeFlags.Never) continue
    else if (checker.isArrayType(member) || checker.isTupleType(member)) kinds.add('array')
    else if (flags & ts.TypeFlags.Object && member.getCallSignatures().length === 0) {
      // `object`, `Object`, `{}` and array-like interfaces may hold an array.
      const symbol = member.getSymbol()
      if (symbol && (symbol.flags & ts.SymbolFlags.Class) !== 0) kinds.add('object')
      else if (member.getProperties().some((property) => property.name === 'length')) return null
      else kinds.add('object')
    } else return null
  }
  return kinds
}

const allKinds: ReadonlySet<ValueKind> = new Set<ValueKind>([
  'boolean',
  'number',
  'string',
  'bigint',
  'symbol',
  'null',
  'undefined',
  'array',
  'object'
])

const memberKindOf = (table: StructuralTypeTable, id: StructuralTypeId): ValueKind | null => {
  const shape = table.get(id).shape
  if (shape.kind === 'primitive' || shape.kind === 'literal')
    return ['boolean', 'number', 'string', 'bigint', 'symbol', 'null', 'undefined'].includes(shape.primitive)
      ? (shape.primitive as ValueKind)
      : null
  if (shape.kind === 'unique-symbol') return 'symbol'
  if (shape.kind === 'array' || shape.kind === 'tuple') return 'array'
  if (shape.kind === 'object' || shape.kind === 'object-anchor' || shape.kind === 'class-instance') return 'object'
  return null
}

/**
 * The members of a census-completed union a read can still hold.
 *
 * A writer union completed from source is the cell's storage, not the value
 * at one read: `if (x instanceof Grid)` and `if (!Array.isArray(x)) throw`
 * narrow the read, and the checker's type there already carries that
 * narrowing. Drop a member only for a kind the binding's own declared type
 * admits and this read's type no longer does, so a checker that is stale
 * about the writes (the reason the census owns them) never removes one.
 *
 * The cell is a local (`structural-local-union.ts`) or an unstated JavaScript
 * parameter the call-site census bound (`structural.ts`'s
 * `settledParameterTypeAt`). three's `WebGLRenderer` reads `volume.texture`
 * under `volume instanceof NativeLightProbeGrid`, `volume` holding
 * `boolean | NativeLightProbeGrid | null`; `ShapeGeometry`'s `toJSON(shapes)`
 * indexes `shapes[ i ]` under `Array.isArray( shapes )`, `shapes` holding
 * `Shape | Shape[]`. Kept whole, either read reaches a union arm with no
 * native member to read.
 */
export const narrowedUnionReadOf = (
  checker: ts.TypeChecker,
  table: StructuralTypeTable,
  node: ts.Identifier,
  declarationName: ts.Node,
  result: StructuralTypeId
): StructuralTypeId => {
  const shape = table.get(result).shape
  if (shape.kind !== 'union' || ts.isCallExpression(node.parent)) return result
  const atRead = kindsOf(checker, checker.getTypeAtLocation(node))
  if (atRead === null) return result
  // A binding the checker could only type `any` admits every kind, and a
  // read of it that is not `any` was narrowed by a runtime guard.
  const declaredType = checker.getTypeAtLocation(declarationName)
  const declared = (declaredType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 ? allKinds : kindsOf(checker, declaredType)
  if (declared === null) return result
  const kept = shape.members.filter((id) => {
    const kind = memberKindOf(table, id)
    return kind === null || atRead.has(kind) || !declared.has(kind)
  })
  if (kept.length === shape.members.length || kept.length === 0) return result
  return kept.length === 1 ? kept[0]! : table.intern({ kind: 'union', members: kept })
}
